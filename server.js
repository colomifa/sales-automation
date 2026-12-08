import express from 'express';
import pg from 'pg';
import nodemailer from 'nodemailer';
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const { Pool } = pg;
const app = express();
const port = process.env.PORT || 8080;
const __dirname = path.dirname(fileURLToPath(import.meta.url));

if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL tanımlı değil. Railway servis değişkenlerini kontrol edin.');
  process.exit(1);
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : undefined,
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000
});

app.use(express.json({ limit: '1mb' }));

import crypto from 'node:crypto';
import { promisify } from 'node:util';
const scrypt = promisify(crypto.scrypt);
app.set('trust proxy', 1);
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const loginAttempts = new Map();
const cookieName = 'satis_session';
const hashPassword = async (password, salt = crypto.randomBytes(16).toString('hex')) => {
  const derived = await scrypt(password, salt, 64);
  return salt + ':' + derived.toString('hex');
};
const verifyPassword = async (password, stored) => {
  const [salt, hash] = String(stored || '').split(':');
  if (!salt || !hash) return false;
  const derived = await scrypt(password, salt, 64);
  const expected = Buffer.from(hash, 'hex');
  return expected.length === derived.length && crypto.timingSafeEqual(expected, derived);
};
const cookieValue = (req, name) => {
  const raw = req.headers.cookie || '';
  const pair = raw.split(';').map(x => x.trim()).find(x => x.startsWith(name + '='));
  return pair ? decodeURIComponent(pair.slice(name.length + 1)) : '';
};
const setSessionCookie = (res, token) => res.cookie(cookieName, token, {
  httpOnly: true, secure: process.env.NODE_ENV === 'production',
  sameSite: 'strict', path: '/', maxAge: SESSION_TTL_MS
});
const clearSessionCookie = res => res.clearCookie(cookieName, {
  httpOnly: true, secure: process.env.NODE_ENV === 'production',
  sameSite: 'strict', path: '/'
});
async function authGuard(req, res, next) {
  try {
    const token = cookieValue(req, cookieName);
    if (!token) return res.status(401).json({ error: 'Oturum açmanız gerekiyor.' });
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const { rows } = await pool.query(`
      SELECT u.id, u.username, u.role
      FROM app_sessions s JOIN app_users u ON u.id = s.user_id
      WHERE s.token_hash = $1 AND s.expires_at > NOW() AND u.active = TRUE
    `, [tokenHash]);
    if (!rows.length) return res.status(401).json({ error: 'Oturum süresi dolmuş. Yeniden giriş yapın.' });
    req.user = rows[0];
    next();
  } catch (error) {
    console.error('Auth check failed:', error.message);
    res.status(500).json({ error: 'Oturum doğrulanamadı.' });
  }
}


async function initializeDatabase() {
  // Keep startup migration small and idempotent. Legacy CRM tables are deliberately
  // retained; switching the UI must never delete existing business data or users.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS app_users (
      id BIGSERIAL PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('admin','member')),
      active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS app_sessions (
      id BIGSERIAL PRIMARY KEY,
      user_id BIGINT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS app_sessions_expiry_idx ON app_sessions(expires_at);
    CREATE TABLE IF NOT EXISTS crm_migrations (
      version INTEGER PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS contact_lists (
      id BIGSERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      source_filename TEXT NOT NULL DEFAULT '',
      imported_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      total_rows INTEGER NOT NULL DEFAULT 0,
      created_by BIGINT REFERENCES app_users(id) ON DELETE SET NULL
    );
    CREATE TABLE IF NOT EXISTS list_contacts (
      id BIGSERIAL PRIMARY KEY,
      list_id BIGINT NOT NULL REFERENCES contact_lists(id) ON DELETE CASCADE,
      first_name TEXT NOT NULL DEFAULT '',
      last_name TEXT NOT NULL DEFAULT '',
      company TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      raw_data JSONB NOT NULL DEFAULT '{}'::jsonb,
      opted_out BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS list_contacts_list_idx ON list_contacts(list_id);
    CREATE TABLE IF NOT EXISTS message_templates (
      id BIGSERIAL PRIMARY KEY,
      channel TEXT NOT NULL CHECK(channel IN ('email','whatsapp')),
      name TEXT NOT NULL,
      subject TEXT NOT NULL DEFAULT '',
      body TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS message_send_logs (
      id BIGSERIAL PRIMARY KEY,
      list_id BIGINT REFERENCES contact_lists(id) ON DELETE SET NULL,
      contact_id BIGINT REFERENCES list_contacts(id) ON DELETE SET NULL,
      template_id BIGINT REFERENCES message_templates(id) ON DELETE SET NULL,
      channel TEXT NOT NULL,
      status TEXT NOT NULL,
      recipient TEXT NOT NULL DEFAULT '',
      error TEXT NOT NULL DEFAULT '',
      sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL DEFAULT ''
    );
  `);

  const userCount = await pool.query('SELECT COUNT(*)::int AS count FROM app_users');
  if (userCount.rows[0].count === 0) {
    if (!process.env.APP_ADMIN_USERNAME || !process.env.APP_ADMIN_PASSWORD || !process.env.SESSION_SECRET) {
      throw new Error('İlk yönetici hesabı için APP_ADMIN_USERNAME, APP_ADMIN_PASSWORD ve SESSION_SECRET tanımlanmalıdır.');
    }
    const passwordHash = await hashPassword(process.env.APP_ADMIN_PASSWORD);
    await pool.query(
      "INSERT INTO app_users (username, password_hash, role) VALUES ($1,$2,'admin')",
      [process.env.APP_ADMIN_USERNAME, passwordHash]
    );
  } else if (process.env.APP_ADMIN_USERNAME && process.env.APP_ADMIN_PASSWORD) {
    const passwordHash = await hashPassword(process.env.APP_ADMIN_PASSWORD);
    await pool.query(
      "UPDATE app_users SET password_hash = $1 WHERE lower(username) = lower($2) AND role = 'admin'",
      [passwordHash, process.env.APP_ADMIN_USERNAME]
    );
  }

  await pool.query('INSERT INTO crm_migrations(version) VALUES(2) ON CONFLICT(version) DO NOTHING');
}

app.post('/api/auth/login', async (req, res) => {
  const username = String(req.body?.username || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  const ip = req.ip || 'unknown';
  const key = ip + ':' + username;
  const state = loginAttempts.get(key) || { count: 0, until: 0 };
  if (state.until > Date.now()) return res.status(429).json({ error: 'Çok fazla başarısız deneme. Birkaç dakika sonra tekrar deneyin.' });
  try {
    const found = await pool.query('SELECT id, username, password_hash, role FROM app_users WHERE lower(username) = lower($1) AND active = TRUE', [username]);
    const valid = found.rowCount && await verifyPassword(password, found.rows[0].password_hash);
    if (!valid) {
      state.count += 1;
      if (state.count >= 6) { state.until = Date.now() + 10 * 60 * 1000; state.count = 0; }
      loginAttempts.set(key, state);
      return res.status(401).json({ error: 'Kullanıcı adı veya şifre hatalı.' });
    }
    loginAttempts.delete(key);
    const token = crypto.randomBytes(32).toString('base64url');
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    await pool.query('INSERT INTO app_sessions (user_id, token_hash, expires_at) VALUES ($1,$2,NOW() + INTERVAL \'7 days\')', [found.rows[0].id, tokenHash]);
    setSessionCookie(res, token);
    res.json({ ok: true, user: { username: found.rows[0].username, role: found.rows[0].role } });
  } catch (error) { console.error('Login failed:', error.message); res.status(500).json({ error: 'Giriş yapılamadı.' }); }
});
app.get('/api/auth/me', authGuard, (req, res) => res.json({ user: req.user }));
app.post('/api/auth/logout', async (req, res) => {
  const token = cookieValue(req, cookieName);
  if (token) await pool.query('DELETE FROM app_sessions WHERE token_hash = $1', [crypto.createHash('sha256').update(token).digest('hex')]).catch(() => {});
  clearSessionCookie(res);
  res.json({ ok: true });
});
app.use('/api', (req, res, next) => {
  if (req.path === '/health' || req.path === '/auth/login' || req.path === '/auth/me' || req.path === '/auth/logout') return next();
  return authGuard(req, res, next);
});
app.get('/api/lusha/status', (_req, res) => res.json({ configured: Boolean(process.env.LUSHA_API_KEY) }));
app.post('/api/lusha/search', async (req, res) => {
  const domain = String(req.body?.domain || '').trim().toLowerCase().replace(/^https?:\/\//,'').replace(/^www\./,'').split('/')[0];
  const titles = Array.isArray(req.body?.titles) ? req.body.titles.map(x => String(x).trim()).filter(Boolean).slice(0,12) : [];
  if (!domain || !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(domain)) return res.status(400).json({ error: 'Geçerli bir firma alan adı girin (ör. firma.com).' });
  if (!process.env.LUSHA_API_KEY) return res.status(503).json({ error: 'Lusha API anahtarı tanımlı değil.' });
  const filters = { companies: { include: { domains: [domain] } } };
  if (titles.length) filters.contacts = { include: { jobTitles: titles } };
  try {
    const response = await fetch('https://api.lusha.com/v3/contacts/prospecting', {
      method: 'POST',
      headers: { 'api_key': process.env.LUSHA_API_KEY, 'Content-Type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify({ pagination: { page: 0, size: 25 }, filters, options: { includePartialProfiles: true, excludeDnc: true } })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      console.error('Lusha search error:', response.status, JSON.stringify(data).slice(0,1200));
      return res.status(response.status === 401 || response.status === 403 ? 502 : response.status).json({ error: response.status === 403 ? 'Lusha bu API özelliğine erişim vermedi. Hesabınızda Prospecting API yetkisini ve planınızı kontrol edin.' : response.status === 401 ? 'Lusha API anahtarı geçersiz.' : (data.message || 'Lusha araması başarısız oldu.') });
    }
    const results = data.results || data.contacts || [];
    await pool.query('INSERT INTO lusha_audit (user_id, action, credits, details) VALUES ($1,$2,$3,$4)', [req.user.id, 'search', Number(data.billing?.creditsCharged || 0), JSON.stringify({ domain, count: results.length })]);
    res.json({ results, billing: data.billing || null, pagination: data.pagination || null });
  } catch (error) { console.error('Lusha search failed:', error.message); res.status(502).json({ error: 'Lusha servisine ulaşılamadı.' }); }
});
app.post('/api/lusha/reveal', async (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? [...new Set(req.body.ids.map(String))].slice(0,10) : [];
  const reveal = Array.isArray(req.body?.reveal) ? req.body.reveal.filter(x => ['emails','phones'].includes(x)) : ['emails'];
  if (!ids.length) return res.status(400).json({ error: 'Açılacak kişi seçilmedi.' });
  if (!reveal.length) return res.status(400).json({ error: 'E-posta veya telefon alanı seçin.' });
  if (!process.env.LUSHA_API_KEY) return res.status(503).json({ error: 'Lusha API anahtarı tanımlı değil.' });
  try {
    const response = await fetch('https://api.lusha.com/v3/contacts/enrich', {
      method: 'POST',
      headers: { 'api_key': process.env.LUSHA_API_KEY, 'Content-Type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify({ ids, reveal, waterfallEnabled: false })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      console.error('Lusha reveal error:', response.status, JSON.stringify(data).slice(0,1200));
      return res.status(response.status === 401 || response.status === 403 ? 502 : response.status).json({ error: response.status === 403 ? 'Lusha bu veri açma işlemini planınızda desteklemiyor veya kredi yetersiz.' : (data.message || 'Kişi bilgileri açılamadı.') });
    }
    const results = data.results || data.contacts || [];
    for (const item of results) {
      const id = String(item.id || item.contactId || '');
      if (!id) continue;
      const emails = item.emails || [];
      const phones = item.phones || [];
      const email = emails.find(x => x.type === 'work')?.email || emails[0]?.email || null;
      const phone = phones.find(x => x.type === 'mobile')?.number || phones.find(x => x.type === 'direct')?.number || phones[0]?.number || null;
      const name = [item.firstName, item.lastName].filter(Boolean).join(' ') || item.fullName || null;
      await pool.query(`INSERT INTO crm_contacts (lusha_id, company_name, full_name, job_title, department, email, phone, linkedin_url, raw_data, revealed_at)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,NOW())
        ON CONFLICT (lusha_id) DO UPDATE SET company_name=EXCLUDED.company_name, full_name=EXCLUDED.full_name, job_title=EXCLUDED.job_title, department=EXCLUDED.department, email=COALESCE(EXCLUDED.email,crm_contacts.email), phone=COALESCE(EXCLUDED.phone,crm_contacts.phone), linkedin_url=COALESCE(EXCLUDED.linkedin_url,crm_contacts.linkedin_url), raw_data=EXCLUDED.raw_data, revealed_at=NOW()`,
        [id, item.company?.name || item.companyName || null, name, item.jobTitle?.title || item.jobTitle || null, item.department || null, email, phone, item.socialLinks?.linkedin || item.linkedinUrl || null, JSON.stringify(item)]);
      await pool.query('INSERT INTO lusha_audit (user_id, action, lusha_contact_id, credits, details) VALUES ($1,$2,$3,$4,$5)', [req.user.id, 'reveal', id, Number(data.billing?.creditsCharged || 0), JSON.stringify({ reveal })]);
    }
    res.json({ results, billing: data.billing || null, saved: results.length });
  } catch (error) { console.error('Lusha reveal failed:', error.message); res.status(502).json({ error: 'Lusha veri açma işlemi tamamlanamadı.' }); }
});
app.get('/api/contacts', async (_req, res) => {
  try {
    const { rows } = await pool.query('SELECT id, lusha_id, company_name, full_name, job_title, department, email, phone, linkedin_url, revealed_at FROM crm_contacts ORDER BY revealed_at DESC NULLS LAST, id DESC LIMIT 1000');
    res.json({ contacts: rows });
  } catch (error) { console.error(error); res.status(500).json({ error: 'Yetkili kişiler alınamadı.' }); }
});


app.get('/api/users', authGuard, async (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Bu işlem için yönetici yetkisi gerekir.' });
  const { rows } = await pool.query('SELECT id, username, role, active, created_at FROM app_users ORDER BY created_at ASC');
  res.json({ users: rows });
});
app.post('/api/users', authGuard, async (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Yeni ekip üyesi eklemek için yönetici yetkisi gerekir.' });
  const username = String(req.body?.username || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  if (!/^[a-z0-9._-]{3,32}$/.test(username)) return res.status(400).json({ error: 'Kullanıcı adı 3–32 karakter olmalı; harf, rakam, nokta, tire kullanın.' });
  if (password.length < 12) return res.status(400).json({ error: 'Şifre en az 12 karakter olmalıdır.' });
  try {
    const passwordHash = await hashPassword(password);
    const { rows } = await pool.query("INSERT INTO app_users (username, password_hash, role) VALUES ($1,$2,'member') RETURNING id, username, role, active, created_at", [username, passwordHash]);
    res.status(201).json({ user: rows[0] });
  } catch (error) {
    if (error.code === '23505') return res.status(409).json({ error: 'Bu kullanıcı adı zaten kullanılıyor.' });
    console.error('Team user create failed:', error.message);
    res.status(500).json({ error: 'Ekip üyesi oluşturulamadı.' });
  }
});

let databaseReady = false;
let databaseStartupError = null;
app.get('/api/health', (_req, res) => {
  // Liveness check: confirms the HTTP server is accepting traffic.
  // Database readiness is exposed for diagnosis without blocking Railway startup.
  res.status(200).json({
    ok: true,
    database: databaseReady ? 'connected' : (databaseStartupError ? 'error' : 'initializing')
  });
});

app.get('/api/companies', async (_req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT id, name, segment, sector, payment_evidence AS payment,
             score, status, contact_name AS contact, source_url, is_demo, created_at
      FROM companies ORDER BY created_at DESC, id DESC
    `);
    res.json({ companies: rows });
  } catch (error) {
    console.error('Company list failed:', error.message);
    res.status(500).json({ error: 'Firma kayıtları alınamadı.' });
  }
});

app.post('/api/companies', async (req, res) => {
  const { name, segment, sector, payment, score, status, contact, source_url } = req.body ?? {};
  if (!name?.trim() || !['B2B', 'E-ticaret'].includes(segment)) {
    return res.status(400).json({ error: 'Firma adı ve geçerli segment zorunludur.' });
  }
  if (!['A', 'B', 'C'].includes(score || 'C')) {
    return res.status(400).json({ error: 'Potansiyel puanı A, B veya C olmalıdır.' });
  }
  try {
    const { rows } = await pool.query(`
      INSERT INTO companies (name, segment, sector, payment_evidence, score, status, contact_name, source_url)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
      RETURNING id, name, segment, sector, payment_evidence AS payment,
                score, status, contact_name AS contact, source_url, is_demo, created_at
    `, [
      name.trim(), segment, sector?.trim() || '', payment?.trim() || 'Araştırılacak',
      score || 'C', status?.trim() || 'Araştırılıyor', contact?.trim() || null,
      source_url?.trim() || null
    ]);
    res.status(201).json({ company: rows[0] });
  } catch (error) {
    console.error('Company create failed:', error.message);
    res.status(500).json({ error: 'Firma kaydedilemedi.' });
  }
});


app.post('/api/discovery/search', async (req, res) => {
  const limit=Math.min(100,Math.max(10,Number(req.body?.limit)||50));
  const sparql=`SELECT ?company ?companyLabel ?website ?description WHERE {
    ?company wdt:P17 wd:Q43; wdt:P31/wdt:P279* wd:Q783794; wdt:P856 ?website.
    OPTIONAL { ?company schema:description ?description. FILTER(LANG(?description)="tr" || LANG(?description)="en") }
    SERVICE wikibase:label { bd:serviceParam wikibase:language "tr,en". }
  } LIMIT ${limit}`;
  try {
    const response=await fetch('https://query.wikidata.org/sparql?query='+encodeURIComponent(sparql),{
      headers:{'Accept':'application/sparql-results+json','User-Agent':'SatisCRMCompanyDiscovery/1.0'},
      signal:AbortSignal.timeout(25000)
    });
    if(!response.ok) return res.status(502).json({error:'Açık şirket veri kaynağı şu anda yanıt vermiyor. Biraz sonra tekrar deneyin.'});
    const data=await response.json();
    const bindings=data.results?.bindings||[];
    let saved=0;
    for(const row of bindings){
      const name=row.companyLabel?.value?.trim(), website=row.website?.value?.trim();
      if(!name||!website) continue;
      const domain=website.replace(/^https?:\/\//i,'').replace(/^www\./i,'').split('/')[0].toLowerCase();
      if(!domain||domain.length>253) continue;
      const sourceUrl=row.company?.value||null, description=row.description?.value||'';
      const exists=await pool.query('SELECT id FROM discovered_companies WHERE lower(domain)=lower($1) OR lower(name)=lower($2) LIMIT 1',[domain,name]);
      if(exists.rowCount){
        await pool.query("UPDATE discovered_companies SET source_url=COALESCE(source_url,$2),updated_at=NOW() WHERE id=$1",[exists.rows[0].id,sourceUrl]);
        continue;
      }
      await pool.query(`INSERT INTO discovered_companies (name,domain,industry,employee_count,city,country,search_sector,raw_data,source_url,lusha_status,updated_at)
        VALUES ($1,$2,$3,NULL,NULL,'Türkiye','Karışık',$4,$5,'unchecked',NOW())`,
        [name,domain,description,JSON.stringify(row),sourceUrl]);
      saved++;
    }
    const {rows}=await pool.query("SELECT COUNT(*)::int AS count FROM discovered_companies WHERE search_sector='Karışık'");
    res.json({count:saved,total:rows[0].count,source:'Wikidata açık şirket kayıtları',lushaCredits:0});
  } catch(error){console.error('Open company discovery failed:',error.message);res.status(502).json({error:'Açık şirket kayıtları alınamadı. Kaynak bağlantısını kontrol edip tekrar deneyin.'});}
});
app.post('/api/discovery/companies/:id/lusha-check', async (req,res)=>{
  const id=Number(req.params.id);
  if(!Number.isSafeInteger(id)||id<=0) return res.status(400).json({error:'Geçersiz firma kaydı.'});
  if(!process.env.LUSHA_API_KEY) return res.status(503).json({error:'Lusha API anahtarı tanımlı değil.'});
  try{
    const found=await pool.query('SELECT id,name,domain FROM discovered_companies WHERE id=$1',[id]);
    if(!found.rowCount) return res.status(404).json({error:'Firma bulunamadı.'});
    const company=found.rows[0];
    if(!company.domain){
      await pool.query("UPDATE discovered_companies SET lusha_status='not_checkable',lusha_checked_at=NOW() WHERE id=$1",[id]);
      return res.json({status:'not_checkable',message:'Firmanın web alan adı bulunmadığı için Lusha kontrolü yapılamadı.'});
    }
    const response=await fetch('https://api.lusha.com/v3/companies/prospecting',{
      method:'POST',headers:{'api_key':process.env.LUSHA_API_KEY,'Content-Type':'application/json','Accept':'application/json'},
      body:JSON.stringify({pagination:{page:0,size:10},filters:{companies:{include:{domains:[company.domain]}}},options:{includePartialProfiles:true}})
    });
    const data=await response.json().catch(()=>({}));
    if(!response.ok){
      const msg=response.status===401?'Lusha API anahtarı geçersiz.':response.status===403?'Lusha Companies Prospecting yetkisi bulunmuyor.':response.status===402?'Lusha kontrolü için kredi yetersiz.':(data.message||'Lusha kontrolü başarısız.');
      return res.status([401,402,403].includes(response.status)?502:response.status).json({error:msg,providerStatus:response.status});
    }
    const results=Array.isArray(data.results)?data.results:Array.isArray(data.data?.results)?data.data.results:[];
    const match=results.find(x=>String(x.domain||x.companyDomain||'').toLowerCase().replace(/^www\./,'')===company.domain)||results[0];
    const lushaId=match?.id||match?.companyId||null, state=match?'found':'not_found';
    await pool.query('UPDATE discovered_companies SET lusha_id=$1,lusha_status=$2,lusha_checked_at=NOW(),raw_data=raw_data || $3::jsonb,updated_at=NOW() WHERE id=$4',
      [lushaId?String(lushaId):null,state,JSON.stringify({lushaCheck:match||null}),id]);
    await pool.query('INSERT INTO lusha_audit (user_id,action,credits,details) VALUES ($1,$2,$3,$4)',[req.user.id,'company_match_check',Number(data.billing?.creditsCharged||0),JSON.stringify({companyId:id,domain:company.domain,found:Boolean(match)})]).catch(()=>{});
    res.json({status:state,credits:Number(data.billing?.creditsCharged||0)});
  }catch(error){console.error('Lusha company match failed:',error.message);res.status(502).json({error:'Lusha kontrol servisine ulaşılamadı.'});}
});
app.get('/api/discovery/companies', async (_req,res)=>{
  try {
    const {rows}=await pool.query('SELECT id,lusha_id,name,domain,industry,employee_count,city,country,search_sector,source_url,lusha_status,lusha_checked_at,created_at FROM discovered_companies ORDER BY updated_at DESC,id DESC LIMIT 500');
    res.json({companies:rows});
  } catch(error){console.error(error);res.status(500).json({error:'Keşfedilen firmalar alınamadı.'});}
});

app.get('/api/discovery/candidates', async (req, res) => {
  try {
    const status = ['pending', 'approved', 'rejected', 'duplicate'].includes(req.query.status) ? req.query.status : null;
    const { rows } = await pool.query(`SELECT id, company_name, segment, website, sector, payment_evidence, source_url, evidence_note, fit_score, review_status, created_at FROM discovery_candidates ${status ? 'WHERE review_status = $1' : ''} ORDER BY created_at DESC, id DESC LIMIT 500`, status ? [status] : []);
    res.json({ candidates: rows });
  } catch (error) {
    console.error('Discovery candidates failed:', error.message);
    res.status(500).json({ error: 'Aday firmalar alınamadı.' });
  }
});

app.post('/api/discovery/candidates', async (req, res) => {
  const { company_name, segment, website, sector, payment_evidence, source_url, evidence_note, fit_score } = req.body ?? {};
  if (!company_name?.trim() || !['B2B', 'E-ticaret'].includes(segment)) return res.status(400).json({ error: 'Firma adı ve geçerli segment zorunludur.' });
  if (!['A', 'B', 'C'].includes(fit_score || 'C')) return res.status(400).json({ error: 'Potansiyel puanı A, B veya C olmalıdır.' });
  try {
    const { rows } = await pool.query(`INSERT INTO discovery_candidates (company_name, segment, website, sector, payment_evidence, source_url, evidence_note, fit_score) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`, [company_name.trim(), segment, website?.trim() || null, sector?.trim() || '', payment_evidence?.trim() || '', source_url?.trim() || null, evidence_note?.trim() || '', fit_score || 'C']);
    res.status(201).json({ candidate: rows[0] });
  } catch (error) {
    console.error('Discovery candidate create failed:', error.message);
    res.status(500).json({ error: 'Aday firma kaydedilemedi.' });
  }
});

app.post('/api/discovery/candidates/:id/approve', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id <= 0) return res.status(400).json({ error: 'Geçersiz aday numarası.' });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const found = await client.query('SELECT * FROM discovery_candidates WHERE id = $1 FOR UPDATE', [id]);
    if (!found.rowCount) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Aday firma bulunamadı.' }); }
    const candidate = found.rows[0];
    if (candidate.review_status !== 'pending') { await client.query('ROLLBACK'); return res.status(409).json({ error: 'Bu aday daha önce değerlendirilmiş.' }); }
    const duplicate = await client.query('SELECT id FROM companies WHERE lower(name) = lower($1) LIMIT 1', [candidate.company_name]);
    if (duplicate.rowCount) {
      await client.query("UPDATE discovery_candidates SET review_status = 'duplicate' WHERE id = $1", [id]);
      await client.query('COMMIT');
      return res.status(409).json({ error: 'Bu firma CRM içinde zaten var.', duplicate: true });
    }
    const inserted = await client.query(`INSERT INTO companies (name, segment, sector, payment_evidence, score, status, source_url) VALUES ($1,$2,$3,$4,$5,'Yeni aday',$6) RETURNING id`, [candidate.company_name, candidate.segment, candidate.sector, candidate.payment_evidence || 'Araştırılacak', candidate.fit_score, candidate.source_url]);
    await client.query("UPDATE discovery_candidates SET review_status = 'approved' WHERE id = $1", [id]);
    await client.query('COMMIT');
    res.json({ ok: true, company_id: inserted.rows[0].id });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Candidate approval failed:', error.message);
    res.status(500).json({ error: 'Aday firma CRM listesine aktarılamadı.' });
  } finally { client.release(); }
});

app.post('/api/discovery/candidates/:id/reject', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id <= 0) return res.status(400).json({ error: 'Geçersiz aday numarası.' });
  try {
    const result = await pool.query("UPDATE discovery_candidates SET review_status = 'rejected' WHERE id = $1 AND review_status = 'pending' RETURNING id", [id]);
    if (!result.rowCount) return res.status(404).json({ error: 'Bekleyen aday bulunamadı.' });
    res.json({ ok: true });
  } catch (error) {
    console.error('Candidate rejection failed:', error.message);
    res.status(500).json({ error: 'Aday reddedilemedi.' });
  }
});

app.get('/api/discovery/jobs', async (_req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM discovery_jobs ORDER BY created_at DESC LIMIT 100');
    res.json({ jobs: rows });
  } catch (error) { console.error(error); res.status(500).json({ error: 'Keşif çalışmaları alınamadı.' }); }
});

app.post('/api/discovery/jobs', async (req, res) => {
  const { title, target_segment, daily_target } = req.body ?? {};
  const target = Number(daily_target ?? 100);
  if (!title?.trim() || !['both', 'B2B', 'E-ticaret'].includes(target_segment) || !Number.isInteger(target) || target < 1 || target > 1000) return res.status(400).json({ error: 'Çalışma adı, segment ve 1–1000 arası günlük hedef girilmelidir.' });
  try {
    const { rows } = await pool.query("INSERT INTO discovery_jobs (title, target_segment, daily_target, status) VALUES ($1,$2,$3,'draft') RETURNING *", [title.trim(), target_segment, target]);
    res.status(201).json({ job: rows[0] });
  } catch (error) {
    console.error('Discovery job creation failed:', error.message);
    res.status(500).json({ error: 'Keşif çalışması oluşturulamadı.' });
  }
});

const safeText = v => String(v ?? '').trim().slice(0, 500);
app.get('/api/lists', authGuard, async (_req,res) => {
  try {
    const q=await pool.query('SELECT l.id,l.name,l.source_filename,l.imported_at,COUNT(c.id)::int AS total_rows FROM contact_lists l LEFT JOIN list_contacts c ON c.list_id=l.id GROUP BY l.id ORDER BY l.imported_at DESC');
    res.json({lists:q.rows});
  } catch(e) {
    console.error('List query failed:',e.message);
    res.status(500).json({error:'Listeler alınamadı.'});
  }
});
app.post('/api/lists', authGuard, async (req,res) => {
  const name=safeText(req.body?.name), filename=safeText(req.body?.filename), rows=Array.isArray(req.body?.rows)?req.body.rows:[];
  if(!name||!rows.length||rows.length>20000)return res.status(400).json({error:'Liste adı ve 1–20.000 kayıt gerekli.'});
  const c=await pool.connect();
  try {
    await c.query('BEGIN');
    const l=await c.query('INSERT INTO contact_lists(name,source_filename,total_rows,created_by) VALUES($1,$2,$3,$4) RETURNING id',[name,filename,rows.length,req.user.id]);
    for(const r of rows){
      const o=r&&typeof r==='object'?r:{};
      const get=(...ks)=>{const k=Object.keys(o).find(x=>ks.includes(x.toLocaleLowerCase('tr-TR')));return k?safeText(o[k]):'';};
      await c.query('INSERT INTO list_contacts(list_id,first_name,last_name,company,email,phone,raw_data) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb)',[l.rows[0].id,get('ad','isim','first_name','firstname'),get('soyad','last_name','lastname'),get('firma','şirket','company','company_name'),get('email','e-posta','eposta','mail'),get('telefon','phone','gsm'),JSON.stringify(o)]);
    }
    await c.query('COMMIT');
    res.status(201).json({id:l.rows[0].id});
  } catch(e) {
    await c.query('ROLLBACK');
    console.error('List import failed:',e.message);
    res.status(500).json({error:'Liste içe aktarılamadı.'});
  } finally {c.release();}
});
app.post('/api/lists/:id/contacts',authGuard,async(req,res)=>{
  const id=Number(req.params.id);
  if(!Number.isSafeInteger(id)||id<1)return res.status(400).json({error:'Geçersiz liste numarası.'});
  const first=safeText(req.body?.first_name),last=safeText(req.body?.last_name),company=safeText(req.body?.company),email=safeText(req.body?.email).toLowerCase(),phone=safeText(req.body?.phone);
  if(!first&&!last&&!company&&!email&&!phone)return res.status(400).json({error:'En az bir iletişim bilgisi gerekli.'});
  if(email&&!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email))return res.status(400).json({error:'Geçerli bir e-posta adresi girin.'});
  try{
    const result=await pool.query('INSERT INTO list_contacts(list_id,first_name,last_name,company,email,phone,raw_data) SELECT id,$2,$3,$4,$5,$6,$7::jsonb FROM contact_lists WHERE id=$1 RETURNING id',[id,first,last,company,email,phone,JSON.stringify({source:'manual'})]);
    if(!result.rowCount)return res.status(404).json({error:'Liste bulunamadı.'});
    await pool.query('UPDATE contact_lists SET total_rows=(SELECT COUNT(*)::int FROM list_contacts WHERE list_id=$1) WHERE id=$1',[id]);
    res.status(201).json({ok:true,id:result.rows[0].id});
  }catch(error){console.error('Manual contact insert failed:',error.message);res.status(500).json({error:'Kişi kaydedilemedi.'});}
});
app.get('/api/lists/:id/contacts',authGuard,async(req,res)=>{
  const id=Number(req.params.id);
  if(!Number.isSafeInteger(id)||id<1)return res.status(400).json({error:'Geçersiz liste numarası.'});
  try{
    const exists=await pool.query('SELECT id FROM contact_lists WHERE id=$1',[id]);
    if(!exists.rowCount)return res.status(404).json({error:'Liste bulunamadı.'});
    const q=await pool.query('SELECT * FROM list_contacts WHERE list_id=$1 ORDER BY id',[id]);
    res.json({contacts:q.rows});
  }catch(e){
    console.error('List contacts query failed:',e.message);
    res.status(500).json({error:'Liste kişileri alınamadı.'});
  }
});
app.delete('/api/lists/:id',authGuard,async(req,res)=>{
  try{await pool.query('DELETE FROM contact_lists WHERE id=$1',[Number(req.params.id)]);res.json({ok:true});}
  catch(e){console.error('List delete failed:',e.message);res.status(500).json({error:'Liste silinemedi.'});}
});
app.get('/api/templates',async(_req,res)=>{try{const q=await pool.query('SELECT * FROM message_templates ORDER BY channel,name');res.json({templates:q.rows});}catch(e){res.status(500).json({error:'Şablonlar alınamadı.'});}});
app.post('/api/templates',async(req,res)=>{const channel=req.body?.channel,name=safeText(req.body?.name),subject=safeText(req.body?.subject),body=String(req.body?.body||'').slice(0,20000);if(!['email','whatsapp'].includes(channel)||!name||!body)return res.status(400).json({error:'Kanal, şablon adı ve mesaj gerekli.'});try{const q=await pool.query('INSERT INTO message_templates(channel,name,subject,body) VALUES($1,$2,$3,$4) RETURNING *',[channel,name,subject,body]);res.status(201).json({template:q.rows[0]});}catch(e){res.status(500).json({error:'Şablon kaydedilemedi.'});}});
app.delete('/api/templates/:id',async(req,res)=>{try{await pool.query('DELETE FROM message_templates WHERE id=$1',[Number(req.params.id)]);res.json({ok:true});}catch(e){res.status(500).json({error:'Şablon silinemedi.'});}});
const encryptSecret = value => {const key=crypto.createHash('sha256').update(String(process.env.SESSION_SECRET||'')).digest(),iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',key,iv),data=Buffer.concat([cipher.update(String(value),'utf8'),cipher.final()]);return [iv.toString('hex'),cipher.getAuthTag().toString('hex'),data.toString('hex')].join(':');};
const decryptSecret = value => {try{const p=String(value||'').split(':'),key=crypto.createHash('sha256').update(String(process.env.SESSION_SECRET||'')).digest(),d=crypto.createDecipheriv('aes-256-gcm',key,Buffer.from(p[0],'hex'));d.setAuthTag(Buffer.from(p[1],'hex'));return Buffer.concat([d.update(Buffer.from(p[2],'hex')),d.final()]).toString('utf8');}catch{return '';}};
app.get('/api/settings/smtp',async(_req,res)=>{try{const q=await pool.query("SELECT key,value FROM app_settings WHERE key LIKE 'smtp_%'");const o=Object.fromEntries(q.rows.map(x=>[x.key,x.value]));res.json({host:o.smtp_host||'',port:o.smtp_port||'587',secure:o.smtp_secure==='true',user:o.smtp_user||'',passwordConfigured:Boolean(o.smtp_password)});}catch(e){res.status(500).json({error:'SMTP ayarları okunamadı.'});}});
app.post('/api/settings/smtp',async(req,res)=>{if(!process.env.SESSION_SECRET)return res.status(500).json({error:'SESSION_SECRET gerekli.'});const o={smtp_host:safeText(req.body?.host),smtp_port:String(Number(req.body?.port)||587),smtp_secure:String(Boolean(req.body?.secure)),smtp_user:safeText(req.body?.user)};if(!o.smtp_host||!o.smtp_user)return res.status(400).json({error:'SMTP sunucusu ve kullanıcı gerekli.'});try{for(const [k,v] of Object.entries(o))await pool.query('INSERT INTO app_settings(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value',[k,v]);if(req.body?.password)await pool.query("INSERT INTO app_settings(key,value) VALUES('smtp_password',$1) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value",[encryptSecret(req.body.password)]);res.json({ok:true});}catch(e){res.status(500).json({error:'SMTP kaydedilemedi.'});}});
const smtpTransport = (o, password) => nodemailer.createTransport({
  host: o.smtp_host,
  port: Number(o.smtp_port) || 587,
  secure: o.smtp_secure === 'true',
  requireTLS: o.smtp_secure !== 'true' && [25, 587].includes(Number(o.smtp_port)),
  connectionTimeout: 15000,
  greetingTimeout: 15000,
  socketTimeout: 30000,
  auth: { user: o.smtp_user, pass: password }
});
app.post('/api/settings/smtp/test', async (_req, res) => {
  try {
    const q = await pool.query("SELECT key,value FROM app_settings WHERE key LIKE 'smtp_%'");
    const o = Object.fromEntries(q.rows.map(x => [x.key, x.value]));
    const password = decryptSecret(o.smtp_password);
    if (!o.smtp_host || !o.smtp_user || !password) return res.status(400).json({ error: 'SMTP ayarları eksik veya parola çözülemedi. Parolayı yeniden kaydedin.' });
    const mailer = smtpTransport(o, password);
    await mailer.verify();
    res.json({ ok: true, message: 'SMTP bağlantısı ve kimlik doğrulaması başarılı.' });
  } catch (e) {
    console.error('SMTP verify failed:', e.code || '', e.message);
    res.status(502).json({ error: 'SMTP bağlantı testi başarısız: ' + String(e.message || 'Bilinmeyen hata').slice(0, 240) });
  }
});
app.post('/api/email/send', async (req, res) => {
  const ids = Array.isArray(req.body?.contactIds) ? [...new Set(req.body.contactIds.map(Number).filter(Number.isInteger))] : [];
  const templateId = Number(req.body?.templateId), listId = Number(req.body?.listId);
  if (!ids.length || ids.length > 500 || !templateId) return res.status(400).json({ error: 'Gönderim için kişi ve e-posta şablonu seçin. Tek seferde en fazla 500 kişi seçilebilir.' });
  try {
    const [t, q] = await Promise.all([
      pool.query("SELECT * FROM message_templates WHERE id=$1 AND channel='email'", [templateId]),
      pool.query("SELECT key,value FROM app_settings WHERE key LIKE 'smtp_%'")
    ]);
    if (!t.rowCount) return res.status(404).json({ error: 'E-posta şablonu bulunamadı.' });
    const o = Object.fromEntries(q.rows.map(x => [x.key, x.value]));
    const password = decryptSecret(o.smtp_password);
    if (!o.smtp_host || !o.smtp_user || !password) return res.status(400).json({ error: 'SMTP ayarları eksik veya kayıtlı parola çözülemedi. E-posta ayarlarından parolayı yeniden kaydedin.' });
    const cs = await pool.query("SELECT * FROM list_contacts WHERE id=ANY($1::bigint[]) AND opted_out=FALSE AND email<>''", [ids]);
    if (!cs.rowCount) return res.status(400).json({ error: 'Seçilen kişilerde gönderime uygun e-posta adresi bulunamadı.' });
    const mailer = smtpTransport(o, password);
    await mailer.verify();
    let sent = 0, failed = 0;
    for (const c of cs.rows) {
      const vars = { ad: c.first_name, soyad: c.last_name, firma: c.company, email: c.email, telefon: c.phone };
      const body = String(t.rows[0].body || '').replace(/\{\{\s*([a-zA-Z_]+)\s*\}\}/g, (_m, key) => vars[key] ?? '');
      const subject = String(t.rows[0].subject || '').replace(/\{\{\s*([a-zA-Z_]+)\s*\}\}/g, (_m, key) => vars[key] ?? '');
      try {
        await mailer.sendMail({ from: o.smtp_user, to: c.email, subject, text: body });
        sent++;
        await pool.query("INSERT INTO message_send_logs(list_id,contact_id,template_id,channel,status,recipient) VALUES($1,$2,$3,'email','sent',$4)", [listId || null, c.id, templateId, c.email]);
      } catch (e) {
        failed++;
        await pool.query("INSERT INTO message_send_logs(list_id,contact_id,template_id,channel,status,recipient,error) VALUES($1,$2,$3,'email','failed',$4,$5)", [listId || null, c.id, templateId, c.email, String(e.message).slice(0, 500)]);
      }
    }
    res.json({ sent, failed, skipped: ids.length - cs.rowCount });
  } catch (e) {
    console.error('Email send failed:', e.code || '', e.message);
    res.status(502).json({ error: 'E-posta gönderimi başarısız: ' + String(e.message || 'Bilinmeyen hata').slice(0, 240) });
  }
});

const imapSettings = async () => {
  const q = await pool.query("SELECT key,value FROM app_settings WHERE key LIKE 'imap_%'");
  return Object.fromEntries(q.rows.map(x => [x.key, x.value]));
};
const imapClient = o => new ImapFlow({
  host: o.imap_host || 'pm.paynkolay.com.tr',
  port: Number(o.imap_port) || 993,
  secure: o.imap_secure !== 'false',
  doSTARTTLS: o.imap_secure === 'false',
  auth: { user: o.imap_user, pass: decryptSecret(o.imap_password) },
  logger: false,
  socketTimeout: 20000,
  connectionTimeout: 15000,
  greetingTimeout: 15000
});
app.get('/api/settings/imap', async (_req,res) => {
  try {
    const o=await imapSettings();
    res.json({host:o.imap_host||'pm.paynkolay.com.tr',port:o.imap_port||'993',secure:o.imap_secure!=='false',user:o.imap_user||'Tuba.uludag@pm.paynkolay.com.tr',passwordConfigured:Boolean(o.imap_password)});
  } catch(e) { res.status(500).json({error:'IMAP ayarları okunamadı.'}); }
});
app.post('/api/settings/imap', async (req,res) => {
  if(!process.env.SESSION_SECRET)return res.status(500).json({error:'SESSION_SECRET gerekli.'});
  const useStartTls = req.body?.secure === false;
  const o={imap_host:safeText(req.body?.host)||'pm.paynkolay.com.tr',imap_port:useStartTls?'143':'993',imap_secure:useStartTls?'false':'true',imap_user:safeText(req.body?.user)};
  if(!o.imap_user)return res.status(400).json({error:'E-posta kullanıcı adı gerekli.'});
  try {
    for(const [k,v] of Object.entries(o)) await pool.query('INSERT INTO app_settings(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value',[k,v]);
    if(req.body?.password) await pool.query("INSERT INTO app_settings(key,value) VALUES('imap_password',$1) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value",[encryptSecret(req.body.password)]);
    res.json({ok:true});
  } catch(e) { res.status(500).json({error:'IMAP ayarları kaydedilemedi.'}); }
});
app.post('/api/settings/imap/test', async (_req,res) => {
  let client;
  try {
    const o=await imapSettings();
    if(!o.imap_user||!o.imap_password)return res.status(400).json({error:'IMAP kullanıcı adı veya parola eksik. Parolayı kaydedin.'});
    console.info('IMAP test starting:', JSON.stringify({host:o.imap_host||'pm.paynkolay.com.tr',port:Number(o.imap_port)||993,security:o.imap_secure==='false'?'STARTTLS':'SSL/TLS'}));
    client=imapClient(o); await client.connect();
    const box=await client.mailboxOpen('INBOX');
    res.json({ok:true,message:'IMAP bağlantısı başarılı. Gelen kutusunda '+(box.exists||0)+' ileti var.'});
  } catch(e) {
    const o=await imapSettings().catch(()=>({}));
    console.error('IMAP verify failed:',JSON.stringify({host:o.imap_host||'pm.paynkolay.com.tr',port:Number(o.imap_port)||993,security:o.imap_secure==='false'?'STARTTLS':'SSL/TLS',code:e.code||'',message:e.message||''}));
    res.status(502).json({error:'IMAP bağlantı testi başarısız: '+String(e.message||'Bilinmeyen hata').slice(0,180)});
  } finally { if(client) await client.logout().catch(()=>{}); }
});
app.get('/api/mail/inbox', async (req,res) => {
  let client;
  try {
    const o=await imapSettings();
    if(!o.imap_user||!o.imap_password)return res.status(400).json({error:'Önce IMAP e-posta ayarlarını kaydedin.'});
    console.info('IMAP inbox starting:', JSON.stringify({host:o.imap_host||'pm.paynkolay.com.tr',port:Number(o.imap_port)||993,security:o.imap_secure==='false'?'STARTTLS':'SSL/TLS'}));
    client=imapClient(o); await client.connect(); await client.mailboxOpen('INBOX');
    const uids=await client.search({all:true},{uid:true});
    const chosen=uids.slice(-Math.min(Math.max(Number(req.query.limit)||40,1),100));
    if(!chosen.length)return res.json({messages:[]});
    const rows=await client.fetchAll(chosen[0]+':'+chosen[chosen.length-1],{uid:true,envelope:true,flags:true,internalDate:true,size:true},{uid:true});
    const allowed=new Set(chosen);
    const messages=rows.filter(m=>allowed.has(m.uid)).sort((a,b)=>b.uid-a.uid).map(m=>({
      uid:m.uid, subject:m.envelope?.subject||'(Konu yok)',
      from:(m.envelope?.from||[]).map(a=>({name:a.name||'',address:[a.mailbox,a.host].filter(Boolean).join('@')})),
      date:m.internalDate||m.envelope?.date||null,
      unread:!(m.flags||new Set()).has('\\Seen'), size:m.size||0
    }));
    res.json({messages});
  } catch(e) {
    const o=await imapSettings().catch(()=>({}));
    console.error('IMAP inbox failed:',JSON.stringify({host:o.imap_host||'pm.paynkolay.com.tr',port:Number(o.imap_port)||993,security:o.imap_secure==='false'?'STARTTLS':'SSL/TLS',code:e.code||'',message:e.message||''}));
    res.status(502).json({error:'Gelen kutusu alınamadı: '+String(e.message||'Bilinmeyen hata').slice(0,180)});
  } finally { if(client) await client.logout().catch(()=>{}); }
});
app.get('/api/mail/:uid', async (req,res) => {
  let client;
  const uid=Number(req.params.uid);
  if(!Number.isSafeInteger(uid)||uid<1)return res.status(400).json({error:'Geçersiz e-posta numarası.'});
  try {
    const o=await imapSettings();
    if(!o.imap_user||!o.imap_password)return res.status(400).json({error:'IMAP ayarları eksik.'});
    client=imapClient(o); await client.connect(); await client.mailboxOpen('INBOX');
    const m=await client.fetchOne(uid,{uid:true,source:true,flags:true,internalDate:true},{uid:true});
    if(!m?.source)return res.status(404).json({error:'E-posta bulunamadı.'});
    const parsed=await simpleParser(m.source);
    res.json({uid,subject:parsed.subject||'(Konu yok)',from:parsed.from?.text||'',to:parsed.to?.text||'',date:parsed.date||m.internalDate||null,text:parsed.text||'',html:parsed.html||'',attachments:(parsed.attachments||[]).map(a=>({filename:a.filename||'ek',contentType:a.contentType,size:a.size}))});
  } catch(e) {
    console.error('IMAP message read failed:',e.code||'',e.message);
    res.status(502).json({error:'E-posta açılamadı: '+String(e.message||'Bilinmeyen hata').slice(0,180)});
  } finally { if(client) await client.logout().catch(()=>{}); }
});

app.get('/api/logs',async(_req,res)=>{try{const q=await pool.query('SELECT * FROM message_send_logs ORDER BY sent_at DESC LIMIT 500');res.json({logs:q.rows});}catch(e){res.status(500).json({error:'Geçmiş alınamadı.'});}});
app.use(express.static(path.join(__dirname, 'dist')));
app.get('*', (_req, res) => res.sendFile(path.join(__dirname, 'dist', 'index.html')));

const server = app.listen(port, '0.0.0.0', () => {
  console.log(`Satis Automation listening on ${port}`);
  initializeDatabase()
    .then(() => {
      databaseReady = true;
      console.log('Database initialization completed.');
    })
    .catch((error) => {
      databaseStartupError = error?.message || String(error);
      console.error('Database initialization failed:', error);
    });
});

process.on('SIGTERM', async () => {
  await pool.end();
  process.exit(0);
});
