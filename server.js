import express from "express";
import pg from "pg";
import path from "node:path";
import crypto from "node:crypto";
import tls from "node:tls";
import { lookup } from "node:dns/promises";
import { ImapFlow } from "imapflow";
import { fileURLToPath } from "node:url";

const { Pool } = pg;
const app = express();
app.set('trust proxy', 1);
const port = Number(process.env.PORT || 3000);
const __dirname = path.dirname(fileURLToPath(import.meta.url));

if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is required");
  process.exit(1);
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL.includes("railway.internal") ? false : { rejectUnauthorized: false },
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
  statement_timeout: 120000,
  query_timeout: 120000,
  idle_in_transaction_session_timeout: 60000
});

app.disable("x-powered-by");
app.use((req,res,next)=>{
  res.setHeader("X-Content-Type-Options","nosniff");
  res.setHeader("Referrer-Policy","same-origin");
  res.setHeader("X-Frame-Options","DENY");
  res.setHeader("Permissions-Policy","camera=(), microphone=(), geolocation=()");
  res.setHeader("Strict-Transport-Security","max-age=31536000; includeSubDomains");
  if(req.path.startsWith("/api/")) res.setHeader("Cache-Control","no-store");
  next();
});
app.use(express.json({ limit: "25mb", strict: true }));
app.use((req,res,next)=>{
  if(!["POST","PUT","PATCH","DELETE"].includes(req.method) || !req.path.startsWith("/api/")) return next();
  const origin=req.get("origin");
  if(origin){
    try { if(new URL(origin).host!==req.get("host")) return res.status(403).json({error:"İstek kaynağı doğrulanamadı."}); }
    catch { return res.status(403).json({error:"İstek kaynağı doğrulanamadı."}); }
  }
  if(req.get("sec-fetch-site")==="cross-site") return res.status(403).json({error:"Siteler arası istek engellendi."});
  next();
});

const ADMIN_PASSWORD = process.env.CRM_ADMIN_PASSWORD;
const sessions = new Map();
const loginAttempts = new Map();
const SESSION_TTL = 12 * 60 * 60 * 1000;

function signSession(expiresAt) {
  return crypto.createHmac("sha256", ADMIN_PASSWORD).update(String(expiresAt)).digest("hex");
}
function authenticated(req) {
  if (!ADMIN_PASSWORD) return false;
  const cookie = req.headers.cookie || "";
  const match = cookie.match(/(?:^|;\s*)crm_session=([^;]+)/);
  if (!match) return false;
  const [expires, signature] = decodeURIComponent(match[1]).split(".");
  const expiry = Number(expires);
  if (!Number.isFinite(expiry) || expiry < Date.now() || !signature) return false;
  const expected = signSession(expiry);
  try {
    return crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
  } catch { return false; }
}
app.get("/api/auth/session", (req, res) => res.json({ authenticated: authenticated(req) }));
app.post("/api/auth/login", (req, res) => {
  if (!ADMIN_PASSWORD) return res.status(503).json({ error: "Giriş henüz yapılandırılmadı." });
  const ip = req.ip || req.socket.remoteAddress || "unknown";
  const attempt = loginAttempts.get(ip) || { count: 0, resetAt: Date.now() + 15 * 60 * 1000 };
  if (attempt.resetAt < Date.now()) { attempt.count = 0; attempt.resetAt = Date.now() + 15 * 60 * 1000; }
  if (attempt.count >= 10) return res.status(429).json({ error: "Çok fazla deneme. 15 dakika sonra tekrar deneyin." });
  const supplied = String(req.body?.password || "");
  let ok = false;
  try { ok = crypto.timingSafeEqual(Buffer.from(supplied), Buffer.from(ADMIN_PASSWORD)); } catch {}
  if (!ok) {
    attempt.count += 1;
    loginAttempts.set(ip, attempt);
    if (loginAttempts.size > 5000) {
      const now = Date.now();
      for (const [key, value] of loginAttempts) if (value.resetAt < now) loginAttempts.delete(key);
      if (loginAttempts.size > 5000) loginAttempts.delete(loginAttempts.keys().next().value);
    }
    return res.status(401).json({ error: "Şifre hatalı." });
  }
  loginAttempts.delete(ip);
  const expiresAt = Date.now() + SESSION_TTL;
  const token = expiresAt + "." + signSession(expiresAt);
  res.setHeader("Set-Cookie", "crm_session=" + encodeURIComponent(token) + "; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=43200");
  res.json({ authenticated: true });
});
app.post("/api/auth/logout", (_req, res) => {
  res.setHeader("Set-Cookie", "crm_session=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0");
  res.json({ authenticated: false });
});
function requireAuth(req, res, next) {
  if (!authenticated(req)) return res.status(401).json({ error: "Oturum açmanız gerekiyor." });
  next();
}

async function initializeDatabase() {
  // Terminate only obsolete preview/schema statements left by earlier deployments.
  const cleanup = await pool.query(`
    SELECT pid, pg_terminate_backend(pid) AS terminated
    FROM pg_stat_activity
    WHERE pid <> pg_backend_pid()
      AND state = 'active'
      AND (
        query LIKE '%LOWER(BTRIM(c.email))=i.email%'
        OR query LIKE 'ALTER TABLE crm_contacts ADD COLUMN IF NOT EXISTS is_in_sales_process%'
        OR query LIKE 'CREATE INDEX IF NOT EXISTS crm_contacts_email_idx%'
      )
  `);
  if (cleanup.rowCount) console.log(`Terminated ${cleanup.rowCount} obsolete database sessions`);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS crm_contacts (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL,
      company TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      revenue TEXT NOT NULL DEFAULT '',
      provider TEXT NOT NULL DEFAULT '',
      commission TEXT NOT NULL DEFAULT '',
      website TEXT NOT NULL DEFAULT '',
      partner TEXT NOT NULL DEFAULT 'N Kolay',
      status TEXT NOT NULL DEFAULT '',
      is_in_sales_process BOOLEAN NOT NULL DEFAULT FALSE,
      reason TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      reminder TEXT NOT NULL DEFAULT '',
      reminder_type TEXT NOT NULL DEFAULT 'Ara',
      reminder_completed BOOLEAN NOT NULL DEFAULT FALSE,
      reminder_completed_at TIMESTAMPTZ,
      source_list TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await pool.query("ALTER TABLE crm_contacts ADD COLUMN IF NOT EXISTS mail_sent_at TIMESTAMPTZ");
  await pool.query("ALTER TABLE crm_contacts ADD COLUMN IF NOT EXISTS rejection_mail_date DATE");
  await pool.query("ALTER TABLE crm_contacts ADD COLUMN IF NOT EXISTS nkolay_member_no TEXT NOT NULL DEFAULT ''");
  await pool.query("ALTER TABLE crm_contacts ADD COLUMN IF NOT EXISTS payout_rate TEXT NOT NULL DEFAULT ''");
  await pool.query("CREATE UNIQUE INDEX IF NOT EXISTS crm_contacts_nkolay_member_no_uidx ON crm_contacts (BTRIM(nkolay_member_no)) WHERE BTRIM(COALESCE(nkolay_member_no, '')) <> ''");
  await pool.query("CREATE TABLE IF NOT EXISTS crm_turnover_uploads (id TEXT PRIMARY KEY, file_name TEXT NOT NULL, period_start DATE NOT NULL, period_end DATE NOT NULL, uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), row_count INTEGER NOT NULL DEFAULT 0)");
  await pool.query("CREATE TABLE IF NOT EXISTS crm_turnover_entries (id BIGSERIAL PRIMARY KEY, upload_id TEXT NOT NULL REFERENCES crm_turnover_uploads(id) ON DELETE CASCADE, member_no TEXT NOT NULL, amount NUMERIC(18,2) NOT NULL, transaction_count BIGINT NOT NULL DEFAULT 0, UNIQUE(upload_id, member_no))");
  await pool.query("CREATE INDEX IF NOT EXISTS crm_turnover_entries_member_idx ON crm_turnover_entries (member_no)");
  // Functional indexes keep normalized email matching fast across imports and CRM lookups.
  await pool.query("CREATE INDEX IF NOT EXISTS crm_contacts_email_normalized_idx ON crm_contacts (LOWER(BTRIM(email)))");
  await pool.query("CREATE INDEX IF NOT EXISTS crm_contacts_status_idx ON crm_contacts (status)");
  await pool.query("CREATE INDEX IF NOT EXISTS crm_contacts_reminder_idx ON crm_contacts (reminder) WHERE BTRIM(COALESCE(reminder, '')) <> ''");
  await pool.query("CREATE TABLE IF NOT EXISTS crm_email_activities (id TEXT PRIMARY KEY, contact_id TEXT, email TEXT NOT NULL, type TEXT NOT NULL, subject TEXT NOT NULL DEFAULT '', details TEXT NOT NULL DEFAULT '', source_uid TEXT UNIQUE, occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW())");
  await pool.query("CREATE TABLE IF NOT EXISTS crm_uploaded_lists (id TEXT PRIMARY KEY, name TEXT NOT NULL, person_count INTEGER NOT NULL DEFAULT 0, list_type TEXT NOT NULL DEFAULT 'Firma listesi', uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW())");
  await pool.query("ALTER TABLE crm_uploaded_lists ADD COLUMN IF NOT EXISTS content_hash TEXT");
  // Collapse legacy duplicate history rows by normalized filename and type; CRM contacts are untouched.
  await pool.query(`WITH ranked AS (
    SELECT id, ROW_NUMBER() OVER (
      PARTITION BY LOWER(BTRIM(name)), list_type
      ORDER BY uploaded_at DESC, id DESC
    ) AS rn
    FROM crm_uploaded_lists
  )
  DELETE FROM crm_uploaded_lists l USING ranked r
  WHERE l.id = r.id AND r.rn > 1`);
  await pool.query("CREATE UNIQUE INDEX IF NOT EXISTS crm_uploaded_lists_name_type_uidx ON crm_uploaded_lists (LOWER(BTRIM(name)), list_type)");
  await pool.query("CREATE UNIQUE INDEX IF NOT EXISTS crm_uploaded_lists_content_hash_type_uidx ON crm_uploaded_lists (content_hash, list_type) WHERE content_hash IS NOT NULL AND content_hash <> ''");
  await pool.query("CREATE TABLE IF NOT EXISTS crm_sent_emails (email TEXT PRIMARY KEY, source TEXT NOT NULL DEFAULT '', first_marked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), last_marked_at TIMESTAMPTZ NOT NULL DEFAULT NOW())");
}

const columns = ["id","email","company","phone","revenue","provider","commission","website","partner","status","is_in_sales_process","reason","notes","reminder","reminder_type","reminder_completed","reminder_completed_at","source_list","mail_sent_at","nkolay_member_no","payout_rate"];
function mapRow(row) {
  return {
    id: row.id, email: row.email, company: row.company, phone: row.phone,
    revenue: row.revenue, provider: row.provider, commission: row.commission,
    website: row.website, partner: row.partner, status: row.status,
    isInSalesProcess: !!row.is_in_sales_process,
    reason: row.reason, rejectionMailDate: row.rejection_mail_date ? String(row.rejection_mail_date).slice(0,10) : "", notes: row.notes, reminder: row.reminder, nkolayMemberNo: row.nkolay_member_no || "", payoutRate: row.payout_rate || "",
    reminderType: row.reminder_type, reminderCompleted: !!row.reminder_completed,
    reminderCompletedAt: row.reminder_completed_at, sourceList: row.source_list || "", mailSentAt: row.mail_sent_at
  };
}

app.get("/api/health", async (_req, res) => {
  try { await pool.query("SELECT 1"); res.json({ ok: true, database: "connected" }); }
  catch (error) { res.status(503).json({ ok: false, error: "Database unavailable" }); }
});



app.get("/api/mail/diagnostics", requireAuth, async (_req, res) => {
  const host = "pm.paynkolay.com.tr";
  const port = 993;
  let addresses = [];
  try {
    addresses = (await lookup(host, { all: true, verbatim: true })).map(item => item.address);
  } catch (error) {
    return res.status(502).json({ ok: false, stage: "dns", error: "DNS çözümlemesi başarısız.", code: error?.code || "DNS_ERROR" });
  }

  const result = await new Promise(resolve => {
    let tcpConnected = false;
    let tlsConnected = false;
    let greeting = "";
    let settled = false;
    const socket = tls.connect({ host, port, servername: host, rejectUnauthorized: true, timeout: 10000 });
    const finish = (error = null) => {
      if (settled) return;
      settled = true;
      const certificate = tlsConnected ? socket.getPeerCertificate() : null;
      socket.destroy();
      resolve({
        tcpConnected,
        tlsConnected,
        greeting: greeting.trim().slice(0, 200),
        certificateCN: certificate?.subject?.CN || null,
        error: error ? { code: error.code || "TLS_ERROR", message: String(error.message || "Bağlantı hatası").slice(0, 180) } : null
      });
    };
    socket.on("connect", () => { tcpConnected = true; });
    socket.on("secureConnect", () => { tlsConnected = true; });
    socket.on("data", chunk => {
      greeting += chunk.toString("utf8");
      if (greeting.includes("\n")) finish();
    });
    socket.on("timeout", () => finish(Object.assign(new Error("Bağlantı zaman aşımı"), { code: "ETIMEDOUT" })));
    socket.on("error", finish);
    socket.on("end", () => finish());
  });

  const ok = result.tcpConnected && result.tlsConnected && /^\* OK/i.test(result.greeting);
  res.status(ok ? 200 : 502).json({
    ok,
    host,
    port,
    dns: addresses,
    tcp: result.tcpConnected ? "connected" : "failed",
    tls: result.tlsConnected ? "connected" : "failed",
    certificateCN: result.certificateCN,
    imapGreeting: result.greeting || null,
    error: result.error
  });
});

app.post("/api/mail/test", requireAuth, async (req, res) => {
  const user = String(req.body?.user || "").trim();
  const pass = String(req.body?.pass || "");
  if (!user || !pass) return res.status(400).json({ error: "E-posta adresi ve parola zorunludur." });
  const client = new ImapFlow({
    host: "pm.paynkolay.com.tr", port: 993, secure: true,
    auth: { user, pass }, logger: false,
    connectionTimeout: 12000, greetingTimeout: 12000, socketTimeout: 15000
  });
  let stage = "sunucuya bağlanma";
  try {
    await client.connect();
    stage = "gelen kutusunu açma";
    const mailbox = await client.mailboxOpen("INBOX");
    await client.logout();
    return res.json({ ok: true, message: "IMAP bağlantısı ve parola doğrulandı.", mailbox: "INBOX", messages: mailbox.exists ?? 0 });
  } catch (error) {
    try { await client.logout(); } catch {}
    const code = String(error?.code || "");
    const response = String(error?.responseText || error?.message || "");
    let message = "IMAP bağlantısı başarısız (" + stage + ").";
    if (["ETIMEDOUT","ECONNRESET","EHOSTUNREACH","ENETUNREACH"].includes(code)) message = "IMAP sunucusuna ağ bağlantısı zaman aşımına uğradı. Sunucu veya ağ güvenlik duvarı 993 portunu engelliyor olabilir.";
    else if (["ECONNREFUSED"].includes(code)) message = "IMAP sunucusu 993 portunda bağlantıyı kabul etmedi.";
    else if (["ENOTFOUND","EAI_AGAIN"].includes(code)) message = "IMAP sunucu adresi çözümlenemedi.";
    else if (/auth|login|password|credentials|authentication/i.test(response)) message = "Sunucuya ulaşıldı ancak e-posta adresi veya parola doğrulanamadı.";
    console.error("IMAP test failed:", code || "IMAP_ERROR", stage);
    return res.status(502).json({ error: message, code: code || undefined });
  }
});


// Private server-to-server proxy for the VPS IMAP bridge.
// The bridge token is never exposed to the browser.
async function mailBridgeRequest(path, method = "GET", payload = {}) {
  const base = String(process.env.MAIL_BRIDGE_URL || "").replace(/\/+$/, "");
  const token = process.env.MAIL_BRIDGE_TOKEN || "";
  if (!base || !token) {
    const error = new Error("Gelen kutusu bağlantısı henüz yapılandırılmadı.");
    error.status = 503;
    throw error;
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetch(base + path, {
      method,
      headers: { Authorization: "Bearer " + token, ...(method === "POST" ? { "Content-Type": "application/json" } : {}) },
      ...(method === "POST" ? { body: JSON.stringify(payload) } : {}),
      signal: controller.signal
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const detail = String(data.detail || data.message || "").trim();
      const summary = String(data.error || "E-posta sunucusundan yanıt alınamadı.").trim();
      const error = new Error(detail && detail !== summary ? summary + " — " + detail : summary);
      error.status = response.status;
      throw error;
    }
    return data;
  } finally { clearTimeout(timeout); }
}
app.post("/api/mail/send", requireAuth, async (req, res) => {
  const to = String(req.body?.to || "").trim();
  const subject = String(req.body?.subject || "").trim().slice(0, 500);
  const textBody = String(req.body?.text || "").trim().slice(0, 30000);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return res.status(400).json({ error: "Geçerli bir alıcı e-posta adresi girin." });
  if (!subject || !textBody) return res.status(400).json({ error: "Konu ve mesaj zorunludur." });
  try {
    const result = await mailBridgeRequest("/api/mail/send", "POST", { to, subject, text: textBody });
    res.json({ ok: true, messageId: result.messageId || null, message: "E-posta gönderim sunucusuna iletildi." });
  } catch (error) {
    console.error("POST /api/mail/send:", error.message);
    res.status(error.status || 502).json({ error: error.message || "E-posta gönderilemedi." });
  }
});

app.get("/api/mail/inbox", requireAuth, async (req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    const limit = Math.max(1, Math.min(1000, Number(req.query.limit) || 30));
    res.json(await mailBridgeRequest("/api/mail/inbox?limit=" + limit));
  } catch (error) {
    console.error("GET /api/mail/inbox:", error.message);
    res.status(error.status || 502).json({ error: error.message || "Gelen kutusu alınamadı." });
  }
});
app.get("/api/mail/message/:uid", requireAuth, async (req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    const uid = encodeURIComponent(String(req.params.uid || ""));
    res.json(await mailBridgeRequest("/api/mail/message/" + uid));
  } catch (error) {
    console.error("GET /api/mail/message:", error.message);
    res.status(error.status || 502).json({ error: error.message || "E-posta açılamadı." });
  }
});
app.post("/api/mail/message/:uid/seen", requireAuth, async (req, res) => {
  try {
    const uid = encodeURIComponent(String(req.params.uid || ""));
    res.json(await mailBridgeRequest("/api/mail/message/" + uid + "/seen", "POST"));
  } catch (error) {
    console.error("POST /api/mail/message/seen:", error.message);
    res.status(error.status || 502).json({ error: error.message || "E-posta okundu olarak işaretlenemedi." });
  }
});

app.get("/api/email-activities", requireAuth, async (_req,res) => { try { const {rows}=await pool.query("SELECT a.*,c.company FROM crm_email_activities a LEFT JOIN LATERAL (SELECT company FROM crm_contacts WHERE LOWER(BTRIM(email))=LOWER(BTRIM(a.email)) ORDER BY updated_at DESC NULLS LAST LIMIT 1) c ON TRUE ORDER BY a.occurred_at DESC LIMIT 2000"); res.json({activities:rows.map(r=>({id:r.id,contactId:r.contact_id,email:r.email,company:r.company,type:r.type,subject:r.subject,details:r.details,occurredAt:r.occurred_at,sourceUid:r.source_uid}))}); } catch(error) { console.error("GET email activities",error); res.status(500).json({error:"E-posta hareketleri alınamadı."}); } });
app.post("/api/email-activities", requireAuth, async (req,res) => { const email=String(req.body?.email||"").trim().toLowerCase(); const type=String(req.body?.type||""); const allowed=["sent","reminder_sent","reply_received","delivery_error"]; if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||!allowed.includes(type)) return res.status(400).json({error:"Geçerli e-posta adresi ve kategori gerekli."}); const subject=String(req.body?.subject||"").slice(0,500); const details=String(req.body?.details||"").slice(0,3000); const sourceUid=String(req.body?.sourceUid||"").slice(0,255)||null; try { const id=crypto.randomUUID(); const {rows}=await pool.query("INSERT INTO crm_email_activities(id,contact_id,email,type,subject,details,source_uid) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (source_uid) DO NOTHING RETURNING id,contact_id,email,type,subject,details,occurred_at,source_uid",[id,String(req.body?.contactId||"")||null,email,type,subject,details,sourceUid]); if(!rows.length) return res.json({ok:true,duplicate:true}); const r=rows[0]; res.json({ok:true,activity:{id:r.id,contactId:r.contact_id,email:r.email,type:r.type,subject:r.subject,details:r.details,occurredAt:r.occurred_at,sourceUid:r.source_uid}}); } catch(error) { console.error("POST email activity",error); res.status(500).json({error:"E-posta hareketi kaydedilemedi."}); } });

app.get("/api/sent-emails", requireAuth, async (_req,res) => { try { const {rows}=await pool.query("SELECT email FROM crm_sent_emails ORDER BY email"); res.json({emails:rows.map(r=>r.email)}); } catch(error) { console.error("GET sent emails",error); res.status(500).json({error:"Gönderilmiş e-posta havuzu alınamadı."}); } });
app.post("/api/sent-emails/preview", requireAuth, async (req,res) => {
  const input=Array.isArray(req.body?.emails)?req.body.emails:[];
  if(input.length>100000) return res.status(413).json({error:"Tek seferde en fazla 100.000 e-posta kontrol edilebilir."});
  const emails=[...new Set(input.map(v=>String(v||"").trim().toLowerCase()).filter(v=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)))];
  if(!emails.length) return res.status(400).json({error:"Geçerli e-posta adresi bulunamadı."});
  try {
    const {rows}=await pool.query("WITH input AS (SELECT DISTINCT UNNEST($1::text[]) AS email) SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM crm_contacts c WHERE LOWER(BTRIM(c.email))=i.email))::int AS existing_in_crm, COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM crm_sent_emails s WHERE LOWER(s.email)=i.email))::int AS previously_sent FROM input i",[emails]);
    const r=rows[0];
    res.json({total:Number(r.total),existingInCrm:Number(r.existing_in_crm),previouslySent:Number(r.previously_sent),newToCrm:Math.max(0,Number(r.total)-Number(r.existing_in_crm))});
  } catch(error) { console.error("POST sent list preview",error); res.status(500).json({error:"Liste CRM ile karşılaştırılamadı."}); }
});
app.post("/api/sent-emails/import", requireAuth, async (req,res) => {
  const input=Array.isArray(req.body?.emails)?req.body.emails:[];
  if(input.length>100000) return res.status(413).json({error:"Tek seferde en fazla 100.000 e-posta aktarılabilir."});
  const emails=[...new Set(input.map(v=>String(v||"").trim().toLowerCase()).filter(v=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)))];
  if(!emails.length) return res.status(400).json({error:"Geçerli e-posta adresi bulunamadı."});
  const client=await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("LOCK TABLE crm_contacts IN SHARE ROW EXCLUSIVE MODE");
    let created=0, marked=0, matched=0;
    const source=String(req.body?.source || "").trim().slice(0,255);
    for(let i=0;i<emails.length;i+=500) {
      const batch=emails.slice(i,i+500);
      await client.query("INSERT INTO crm_sent_emails(email,source,first_marked_at,last_marked_at) SELECT x.email,$2,NOW(),NOW() FROM UNNEST($1::text[]) AS x(email) ON CONFLICT(email) DO UPDATE SET source=EXCLUDED.source,last_marked_at=NOW()",[batch,source]);
    }
    for(let i=0;i<emails.length;i+=500) {
      const batch=emails.slice(i,i+500);
      const updated=await client.query(
        "UPDATE crm_contacts SET status='Mail gönderildi', mail_sent_at=NOW(), updated_at=NOW() WHERE COALESCE(BTRIM(status),'')='' AND LOWER(BTRIM(email))=ANY($1::text[])",
        [batch]
      );
      marked += updated.rowCount || 0;
      const rows=batch.map(email=>({id:crypto.randomUUID(),email,source_list:source}));
      const inserted=await client.query(
        `INSERT INTO crm_contacts (id,email,status,is_in_sales_process,source_list,mail_sent_at)
         SELECT x.id,x.email,'Mail gönderildi',FALSE,x.source_list,NOW()
         FROM jsonb_to_recordset($1::jsonb) AS x(id text,email text,source_list text)
         WHERE NOT EXISTS (
           SELECT 1 FROM crm_contacts c
           WHERE LOWER(BTRIM(c.email))=LOWER(BTRIM(x.email))
         )`,
        [JSON.stringify(rows)]
      );
      created += inserted.rowCount || 0;
      const count=await client.query(
        "SELECT COUNT(DISTINCT LOWER(BTRIM(email)))::int AS count FROM crm_contacts WHERE LOWER(BTRIM(email))=ANY($1::text[])",
        [batch]
      );
      matched += Number(count.rows[0]?.count || 0);
    }
    await client.query("COMMIT");
    res.json({ok:true,imported:emails.length,matched,created,marked,notFound:Math.max(0,emails.length-matched)});
  } catch(error) { await client.query("ROLLBACK"); console.error("POST sent list match",error); res.status(500).json({error:"Gönderim listesi firma havuzuyla eşleştirilemedi."}); }
  finally { client.release(); }
});
app.get("/api/uploaded-lists", requireAuth, async (_req,res) => { try { const {rows}=await pool.query("SELECT id,name,person_count,list_type,uploaded_at FROM crm_uploaded_lists ORDER BY uploaded_at DESC"); res.json({lists:rows.map(r=>({id:r.id,name:r.name,personCount:r.person_count,listType:r.list_type,uploadedAt:r.uploaded_at}))}); } catch(error) { console.error("GET uploaded lists",error); res.status(500).json({error:"Yüklenen listeler alınamadı."}); } });
app.post("/api/uploaded-lists", requireAuth, async (req,res) => {
  const name=String(req.body?.name||"").trim().slice(0,255);
  const count=Number(req.body?.personCount);
  const type=String(req.body?.listType||"Firma listesi").slice(0,80);
  const contentHash=String(req.body?.contentHash||"").trim().toLowerCase();
  if(!name||!Number.isInteger(count)||count<0) return res.status(400).json({error:"Liste adı ve kişi sayısı gerekli."});
  if(contentHash && !/^[a-f0-9]{64}$/.test(contentHash)) return res.status(400).json({error:"Liste içerik doğrulaması geçersiz."});
  const client=await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(71420520)");
    let existing=null;
    if(contentHash) {
      const found=await client.query("SELECT id FROM crm_uploaded_lists WHERE content_hash=$1 AND list_type=$2 LIMIT 1 FOR UPDATE",[contentHash,type]);
      existing=found.rows[0]||null;
    }
    if(!existing) {
      const found=await client.query("SELECT id FROM crm_uploaded_lists WHERE LOWER(BTRIM(name))=LOWER(BTRIM($1)) AND list_type=$2 ORDER BY uploaded_at DESC LIMIT 1 FOR UPDATE",[name,type]);
      existing=found.rows[0]||null;
    }
    let rows;
    if(existing) {
      const result=await client.query(
        "UPDATE crm_uploaded_lists SET name=$2,person_count=$3,content_hash=COALESCE(NULLIF($4,''),content_hash),uploaded_at=NOW() WHERE id=$1 RETURNING id,name,person_count,list_type,uploaded_at",
        [existing.id,name,count,contentHash]
      );
      rows=result.rows;
    } else {
      const result=await client.query(
        "INSERT INTO crm_uploaded_lists(id,name,person_count,list_type,content_hash) VALUES($1,$2,$3,$4,NULLIF($5,'')) RETURNING id,name,person_count,list_type,uploaded_at",
        [crypto.randomUUID(),name,count,type,contentHash]
      );
      rows=result.rows;
    }
    await client.query("COMMIT");
    const r=rows[0];
    res.json({list:{id:r.id,name:r.name,personCount:r.person_count,listType:r.list_type,uploadedAt:r.uploaded_at},updated:!!existing});
  } catch(error) {
    await client.query("ROLLBACK");
    console.error("POST uploaded lists",error);
    res.status(500).json({error:"Liste geçmişi kaydedilemedi."});
  } finally { client.release(); }
});
app.delete("/api/uploaded-lists/:id", requireAuth, async (req,res) => { try { const result=await pool.query("DELETE FROM crm_uploaded_lists WHERE id=$1",[String(req.params.id)]); if(!result.rowCount) return res.status(404).json({error:"Liste bulunamadı."}); res.json({ok:true}); } catch(error) { console.error("DELETE uploaded list",error); res.status(500).json({error:"Liste silinemedi."}); } });

app.post("/api/contacts/clear-sent-status", requireAuth, async (req, res) => {
  if (req.body?.confirm !== true) return res.status(400).json({error:"Bu işlem için açık onay gerekli."});
  try {
    const result = await pool.query(
      "UPDATE crm_contacts SET status='', is_in_sales_process=FALSE, updated_at=NOW() WHERE BTRIM(COALESCE(status,''))='Mail gönderildi'"
    );
    res.json({ ok: true, cleared: result.rowCount || 0 });
  } catch (error) {
    console.error("POST clear sent mail statuses", error);
    res.status(500).json({ error: "Mail gönderildi statüleri temizlenemedi." });
  }
});

app.get("/api/contacts/diagnostics", requireAuth, async (_req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    const validEmail = "POSITION('@' IN LOWER(BTRIM(email))) > 1 AND POSITION('.' IN SUBSTRING(LOWER(BTRIM(email)) FROM POSITION('@' IN LOWER(BTRIM(email))) + 1)) > 1 AND LOWER(BTRIM(email)) NOT LIKE '% %'";
    const { rows } = await pool.query(`
      SELECT
        COUNT(*)::int AS total,
        COUNT(*) FILTER (WHERE COALESCE(BTRIM(status),'')='')::int AS firm_pool,
        COUNT(*) FILTER (WHERE COALESCE(BTRIM(status),'')='')::int AS blank_status,
        COUNT(*) FILTER (WHERE COALESCE(BTRIM(status),'')='' AND ${validEmail})::int AS valid_unsent,
        COUNT(*) FILTER (WHERE COALESCE(BTRIM(status),'')='' AND COALESCE(is_in_sales_process,FALSE)=TRUE AND ${validEmail})::int AS unsent_inside_sales_process,
        COUNT(*) FILTER (WHERE NOT (${validEmail}))::int AS invalid_email,
        COUNT(*) FILTER (WHERE COALESCE(BTRIM(status),'')='' AND COALESCE(is_in_sales_process,FALSE)=TRUE)::int AS blank_status_in_process,
        COUNT(*) FILTER (WHERE COALESCE(BTRIM(status),'')<>'' AND COALESCE(is_in_sales_process,FALSE)=FALSE)::int AS status_outside_process,
        COUNT(*) FILTER (WHERE reminder_completed=TRUE AND COALESCE(BTRIM(reminder),'')='')::int AS completed_without_reminder,
        COUNT(*) FILTER (WHERE reminder_completed=TRUE AND reminder_completed_at IS NULL)::int AS completed_without_timestamp,
        (COUNT(*) - COUNT(DISTINCT LOWER(BTRIM(email))))::int AS duplicate_email_rows
      FROM crm_contacts
    `);
    const r = rows[0] || {};
    res.json({
      total: Number(r.total || 0),
      firmPool: Number(r.firm_pool || 0),
      blankStatus: Number(r.blank_status || 0),
      validUnsent: Number(r.valid_unsent || 0),
      unsentInsideSalesProcess: Number(r.unsent_inside_sales_process || 0),
      invalidEmail: Number(r.invalid_email || 0),
      duplicateEmailRows: Number(r.duplicate_email_rows || 0),
      blankStatusInSalesProcess: Number(r.blank_status_in_process || 0),
      statusOutsideSalesProcess: Number(r.status_outside_process || 0),
      completedWithoutReminder: Number(r.completed_without_reminder || 0),
      completedWithoutTimestamp: Number(r.completed_without_timestamp || 0),
      checkedAt: new Date().toISOString()
    });
  } catch (error) {
    console.error("GET /api/contacts/diagnostics", error);
    res.status(500).json({ error: "Firma havuzu kontrolü yapılamadı." });
  }
});


app.post("/api/contacts/delete-preview", requireAuth, async (req, res) => {
  const raw = Array.isArray(req.body?.emails) ? req.body.emails : [];
  if (raw.length > 100000) return res.status(413).json({ error: "Tek seferde en fazla 100.000 e-posta kontrol edilebilir." });
  const valid = value => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
  const emails = [...new Set(raw.map(value => String(value || "").trim().toLowerCase()).filter(valid))];
  if (!emails.length) return res.status(400).json({ error: "Dosyada geçerli e-posta adresi bulunamadı." });
  try {
    // CRM tablosunu beş kez taramak yerine eşleşen kayıtları bir kez üretip
    // özetleri, statü gruplarını ve örnekleri aynı sorguda hesapla.
    const result = await pool.query(`
      WITH input AS MATERIALIZED (
        SELECT DISTINCT UNNEST($1::text[]) AS email
      ),
      matched AS MATERIALIZED (
        SELECT c.id, LOWER(BTRIM(c.email)) AS email, COALESCE(c.email,'') AS original_email,
               COALESCE(c.company,'') AS company,
               COALESCE(NULLIF(BTRIM(c.status),''),'') AS status,
               COALESCE(c.is_in_sales_process,FALSE) AS in_sales_process,
               c.updated_at
        FROM crm_contacts c
        JOIN input i ON LOWER(BTRIM(c.email)) = i.email
      ),
      summary AS (
        SELECT (SELECT COUNT(*) FROM input)::int AS input_emails,
               COUNT(DISTINCT email)::int AS matched_emails,
               COUNT(*)::int AS matched_contacts,
               COUNT(*) FILTER (WHERE in_sales_process)::int AS in_sales_process
        FROM matched
      ),
      status_groups AS (
        SELECT COALESCE(NULLIF(BTRIM(status),''),'Statüsüz') AS status,
               COUNT(*)::int AS contact_count,
               COUNT(DISTINCT email)::int AS email_count,
               COUNT(*) FILTER (WHERE in_sales_process)::int AS in_sales_process
        FROM matched GROUP BY 1
      ),
      duplicates AS (
        SELECT email, COUNT(*)::int AS contact_count,
               (ARRAY_AGG(company ORDER BY updated_at DESC) FILTER (WHERE company<>''))[1:3] AS companies
        FROM matched GROUP BY email HAVING COUNT(*) > 1
        ORDER BY COUNT(*) DESC LIMIT 100
      ),
      missing AS (
        SELECT i.email FROM input i
        WHERE NOT EXISTS (SELECT 1 FROM matched m WHERE m.email=i.email)
        ORDER BY i.email LIMIT 100
      ),
      details AS (
        SELECT id, original_email, company, status, in_sales_process
        FROM matched
        ORDER BY CASE WHEN status='' THEN 0 ELSE 1 END, company, original_email
        LIMIT 100000
      )
      SELECT
        (SELECT row_to_json(summary) FROM summary) AS summary,
        COALESCE((SELECT json_agg(row_to_json(status_groups) ORDER BY contact_count DESC, status) FROM status_groups),'[]'::json) AS status_breakdown,
        COALESCE((SELECT json_agg(row_to_json(duplicates)) FROM duplicates),'[]'::json) AS duplicate_emails,
        COALESCE((SELECT json_agg(email) FROM missing),'[]'::json) AS not_found_examples,
        COALESCE((SELECT json_agg(json_build_object(
          'id',id,'email',original_email,'company',company,'status',status,
          'in_sales_process',in_sales_process
        )) FROM details),'[]'::json) AS matches
    `, [emails]);
    const row = result.rows[0] || {};
    const s = row.summary || {};
    res.set("Cache-Control", "no-store");
    res.json({
      inputEmails: Number(s.input_emails || 0),
      matchedEmails: Number(s.matched_emails || 0),
      matchedContacts: Number(s.matched_contacts || 0),
      inSalesProcess: Number(s.in_sales_process || 0),
      notFound: Math.max(0, emails.length - Number(s.matched_emails || 0)),
      duplicateEmailGroups: (row.duplicate_emails || []).length,
      duplicateEmails: row.duplicate_emails || [],
      matches: (row.matches || []).map(item => ({
        id: item.id, email: item.email, company: item.company, status: item.status,
        inSalesProcess: item.in_sales_process
      })),
      statusBreakdown: (row.status_breakdown || []).map(item => ({
        status: item.status, contactCount: Number(item.contact_count),
        emailCount: Number(item.email_count), inSalesProcess: Number(item.in_sales_process)
      })),
      notFoundExamples: row.not_found_examples || [],
      checkedAt: new Date().toISOString(),
      deletionPerformed: false
    });
  } catch (error) {
    console.error("POST /api/contacts/delete-preview", error);
    res.status(500).json({ error: "CRM kayıtlarıyla karşılaştırma yapılamadı." });
  }
});

app.post("/api/contacts/delete-selected", requireAuth, async (req,res) => {
  const ids = [...new Set((Array.isArray(req.body?.ids) ? req.body.ids : []).map(v => String(v)).filter(Boolean))];
  if (req.body?.confirm !== true) return res.status(400).json({error:"Silme onayı gerekli."});
  if (!ids.length) return res.status(400).json({error:"Silinecek firma seçilmedi."});
  if (ids.length > 100000) return res.status(413).json({error:"Tek seferde en fazla 100.000 firma silinebilir."});
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await client.query("DELETE FROM crm_contacts WHERE id::text = ANY($1::text[]) RETURNING id", [ids]);
    await client.query("COMMIT");
    res.json({ok:true,deleted:result.rowCount});
  } catch(error) {
    await client.query("ROLLBACK");
    console.error("POST /api/contacts/delete-selected",error);
    res.status(500).json({error:"Seçilen firmalar silinemedi."});
  } finally { client.release(); }
});

app.get("/api/dashboard/summary", requireAuth, async (_req,res) => {
  res.set("Cache-Control","no-store");
  try {
    const {rows}=await pool.query(`
      SELECT COUNT(*)::int AS total,
        COUNT(*) FILTER (WHERE COALESCE(BTRIM(status),'')='')::int AS pool,
        COUNT(*) FILTER (WHERE COALESCE(is_in_sales_process,FALSE))::int AS in_sales,
        COUNT(*) FILTER (WHERE status='Teklif iletildi')::int AS offered,
        COUNT(*) FILTER (WHERE status='Aktif')::int AS active,
        COUNT(*) FILTER (WHERE COALESCE(BTRIM(reminder),'')<>'')::int AS reminders,
        COUNT(*) FILTER (WHERE status='Toplu mail gönderildi')::int AS bulk_sent
      FROM crm_contacts
    `);
    const {rows:statusRows}=await pool.query("SELECT status,COUNT(*)::int AS count FROM crm_contacts GROUP BY status");
    res.json({summary:rows[0]||{},statuses:Object.fromEntries(statusRows.map(r=>[r.status||"",r.count]))});
  } catch(error) { console.error("GET dashboard summary",error); res.status(500).json({error:"Genel bakış özeti alınamadı."}); }
});
app.get("/api/contacts/reminders", requireAuth, async (_req,res) => {
  res.set("Cache-Control","no-store");
  try {
    const {rows}=await pool.query("SELECT id,email,company,reminder,reminder_type,reminder_completed,reminder_completed_at FROM crm_contacts WHERE COALESCE(BTRIM(reminder),'')<>'' ORDER BY reminder ASC");
    res.json({reminders:rows.map(r=>({id:r.id,email:r.email,company:r.company,reminder:r.reminder,reminderType:r.reminder_type,reminderCompleted:!!r.reminder_completed,reminderCompletedAt:r.reminder_completed_at}))});
  } catch(error) { console.error("GET contact reminders",error); res.status(500).json({error:"Hatırlatmalar alınamadı."}); }
});

app.get("/api/turnover", requireAuth, async (_req,res) => {
  try {
    const {rows:uploads}=await pool.query("SELECT id,file_name,period_start,period_end,uploaded_at,row_count FROM crm_turnover_uploads ORDER BY uploaded_at DESC LIMIT 20");
    const latest=uploads[0]||null;
    const previous=uploads[1]||null;
    const {rows}=await pool.query("SELECT c.id AS contact_id,c.company,c.website,c.nkolay_member_no,c.payout_rate,COALESCE(SUM(e.amount),0)::text AS amount,COALESCE(SUM(e.transaction_count),0)::bigint AS transaction_count FROM crm_contacts c LEFT JOIN crm_turnover_entries e ON BTRIM(c.nkolay_member_no)=BTRIM(e.member_no) AND e.upload_id=$1 WHERE BTRIM(COALESCE(c.nkolay_member_no,''))<>'' GROUP BY c.id,c.company,c.website,c.nkolay_member_no,c.payout_rate ORDER BY COALESCE(SUM(e.amount),0) DESC,c.company ASC",[latest?.id||null]);
    const previousResult=previous?await pool.query("SELECT member_no,amount::text AS amount,transaction_count::text AS transaction_count FROM crm_turnover_entries WHERE upload_id=$1",[previous.id]):{rows:[]};
    const latestDate=latest?.uploaded_at?new Date(latest.uploaded_at):null;
    const previousDate=previous?.uploaded_at?new Date(previous.uploaded_at):null;
    const dateKey=date=>{if(!date)return null;const parts=new Intl.DateTimeFormat("en-GB",{timeZone:"Europe/Istanbul",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(date);const part=type=>parts.find(item=>item.type===type)?.value||"";return part("year")+"-"+part("month")+"-"+part("day");};
    const dateToUtc=key=>key?Date.parse(key+"T00:00:00Z"):NaN;
    const daysBetween=latestDate&&previousDate?Math.max(0,Math.round((dateToUtc(dateKey(latestDate))-dateToUtc(dateKey(previousDate)))/86400000)):null;
    res.json({
      uploads,
      comparison:{days:daysBetween,latestDate:latest?.uploaded_at||null,previousDate:previous?.uploaded_at||null,hasPrevious:!!previous},
      entries:rows.map(r=>({contactId:r.contact_id,company:r.company,website:r.website,memberNo:r.nkolay_member_no,amount:Number(r.amount),transactionCount:Number(r.transaction_count),payoutRate:Number(String(r.payout_rate||"").replace(",","."))||0})),
      previousEntries:previousResult.rows.map(r=>({memberNo:r.member_no,amount:Number(r.amount),transactionCount:Number(r.transaction_count)}))
    });
  } catch(error) { console.error("GET turnover",error); res.status(500).json({error:"Ciro raporu alınamadı."}); }
});
app.post("/api/turnover/match-check", requireAuth, async (req,res) => {
  const entries=Array.isArray(req.body?.entries)?req.body.entries:[];
  if(!entries.length||entries.length>20000) return res.status(400).json({error:"Kontrol edilecek ciro satırı bulunamadı veya sınırı aşıyor."});
  const memberNos=[...new Set(entries.map(item=>String(item?.memberNo||"").trim()).filter(Boolean))];
  if(!memberNos.length) return res.status(400).json({error:"Üye işyeri numarası bulunamadı."});
  try {
    const {rows}=await pool.query("SELECT BTRIM(nkolay_member_no) AS member_no,COUNT(*)::int AS contact_count FROM crm_contacts WHERE BTRIM(COALESCE(nkolay_member_no,''))=ANY($1::text[]) GROUP BY BTRIM(nkolay_member_no)",[memberNos]);
    const matched=new Set(rows.filter(row=>row.contact_count===1).map(row=>row.member_no));
    const duplicate=rows.filter(row=>row.contact_count>1).map(row=>row.member_no);
    const unmatchedEntries=entries.filter(item=>!matched.has(String(item?.memberNo||"").trim()));
    const unmatchedAmount=unmatchedEntries.reduce((sum,item)=>{const amount=Number(item?.amount);return sum+(Number.isFinite(amount)&&amount>0?amount:0);},0);
    res.json({totalMemberCount:memberNos.length,matchedCount:memberNos.length-unmatchedEntries.length,unmatchedCount:unmatchedEntries.length,unmatchedAmount,duplicateMemberNos:duplicate,unmatched:unmatchedEntries.slice(0,100)});
  } catch(error) { console.error("POST turnover match-check",error); res.status(500).json({error:"Üye işyeri eşleştirme kontrolü yapılamadı."}); }
});

app.post("/api/turnover/import", requireAuth, async (req,res) => {
  const start=String(req.body?.periodStart||""); const end=String(req.body?.periodEnd||"");
  const fileName=String(req.body?.fileName||"Ciro raporu").slice(0,250);
  const entries=Array.isArray(req.body?.entries)?req.body.entries:[];
  if(!/^\d{4}-\d{2}-\d{2}$/.test(start)||!/^\d{4}-\d{2}-\d{2}$/.test(end)||start>end) return res.status(400).json({error:"Geçerli rapor başlangıç ve bitiş tarihleri gerekli."});
  if(!entries.length||entries.length>20000) return res.status(400).json({error:"Ciro satırları bulunamadı veya sınırı aşıyor."});
  const normalized=new Map();
  for(const item of entries){
    const memberNo=String(item?.memberNo||"").trim(); const amount=Number(item?.amount);
    const transactionCount=Math.max(0,Math.trunc(Number(item?.transactionCount)||0));
    if(!memberNo||!Number.isFinite(amount)||amount<0) continue;
    const current=normalized.get(memberNo)||{memberNo,amount:0,transactionCount:0};
    current.amount+=amount; current.transactionCount+=transactionCount; normalized.set(memberNo,current);
  }
  if(!normalized.size) return res.status(400).json({error:"Geçerli üye işyeri numarası ve tutar bulunamadı."});
  const client=await pool.connect();
  try {
    await client.query("BEGIN");
    const duplicate=await client.query("SELECT BTRIM(nkolay_member_no) AS member_no,COUNT(*)::int AS count FROM crm_contacts WHERE BTRIM(COALESCE(nkolay_member_no,''))<>'' AND BTRIM(nkolay_member_no)=ANY($1::text[]) GROUP BY BTRIM(nkolay_member_no) HAVING COUNT(*)>1",[[...normalized.keys()]]);
    if(duplicate.rowCount) throw new Error("CRM içinde aynı üye işyeri numarası birden fazla firmada kayıtlı.");
    const id=crypto.randomUUID();
    await client.query("INSERT INTO crm_turnover_uploads(id,file_name,period_start,period_end,row_count) VALUES($1,$2,$3,$4,$5)",[id,fileName,start,end,normalized.size]);
    const rows=[...normalized.values()];
    for(let i=0;i<rows.length;i+=300){
      const batch=rows.slice(i,i+300); const values=[];
      const tuples=batch.map((r,j)=>{const o=j*4;values.push(id,r.memberNo,r.amount,r.transactionCount);return "($"+(o+1)+",$"+(o+2)+",$"+(o+3)+",$"+(o+4)+")";});
      await client.query("INSERT INTO crm_turnover_entries(upload_id,member_no,amount,transaction_count) VALUES "+tuples.join(","),values);
    }
    await client.query("COMMIT");
    const {rows:matched}=await pool.query("SELECT COUNT(DISTINCT e.member_no)::int AS count FROM crm_turnover_entries e JOIN crm_contacts c ON BTRIM(c.nkolay_member_no)=BTRIM(e.member_no) WHERE e.upload_id=$1",[id]);
    res.json({ok:true,uploadId:id,memberCount:normalized.size,matched:matched[0]?.count||0,unmatched:normalized.size-(matched[0]?.count||0)});
  } catch(error) { await client.query("ROLLBACK"); console.error("POST turnover import",error); res.status(400).json({error:error.message||"Ciro raporu kaydedilemedi."}); }
  finally { client.release(); }
});


app.get("/api/contacts", requireAuth, async (_req, res) => {
  try {
    const { rows } = await pool.query("SELECT * FROM crm_contacts ORDER BY updated_at DESC");
    res.json(rows.map(mapRow));
  } catch (error) {
    console.error("GET /api/contacts", error);
    res.status(500).json({ error: "Kayıtlar alınamadı." });
  }
});

app.post("/api/contacts/create", requireAuth, async (req, res) => {
  const r = req.body?.record;
  const email = String(r?.email || "").trim().toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: "Geçerli bir e-posta adresi gerekli." });
  const id = String(r?.id || crypto.randomUUID());
  const vals = [
    id, email, r.company || "", r.phone || "", r.revenue || "", r.provider || "",
    r.commission || "", r.website || "", r.partner || "", r.status || "", !!String(r.status || "").trim(),
    r.reason || "", r.notes || "", r.reminder || "", r.reminderType || "Ara", !!r.reminderCompleted, r.reminderCompletedAt || null, r.sourceList || "", r.mailSentAt || null, r.nkolayMemberNo || "", r.payoutRate || ""
  ];
  try {
    const client = await pool.connect();
    let rows;
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(71420519)");
      const duplicate = await client.query("SELECT 1 FROM crm_contacts WHERE LOWER(BTRIM(email))=LOWER(BTRIM($1)) LIMIT 1", [email]);
      if (duplicate.rowCount) { await client.query("ROLLBACK"); return res.status(409).json({error:"Bu e-posta adresi zaten kayıtlı."}); }
      const result = await client.query(
        `INSERT INTO crm_contacts (${columns.join(",")}, updated_at) VALUES (${vals.map((_, i) => "$" + (i + 1)).join(",")}, NOW()) RETURNING *`,
        vals
      );
      rows = result.rows;
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally { client.release(); }
    res.json({ ok: true, record: mapRow(rows[0]) });
  } catch (error) {
    if (error.code === "23505") return res.status(409).json({ error: "Bu e-posta adresi zaten kayıtlı." });
    console.error("POST /api/contacts/create", error);
    res.status(500).json({ error: "Firma kaydedilemedi." });
  }
});

app.patch("/api/contacts/:id", requireAuth, async (req,res) => {
  const r = req.body?.record;
  if (!r || typeof r !== "object") return res.status(400).json({error:"Firma bilgileri gerekli."});
  const email = String(r.email || "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({error:"Geçerli bir e-posta adresi gerekli."});
  const rawRejectionDate = r.rejectionMailDate == null ? "" : String(r.rejectionMailDate).trim();
  let rejectionMailDate = null;
  if (rawRejectionDate) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(rawRejectionDate)) rejectionMailDate = rawRejectionDate;
    else {
      const parsedDate = new Date(rawRejectionDate);
      if (!Number.isNaN(parsedDate.getTime())) rejectionMailDate = parsedDate.toISOString().slice(0,10);
      else return res.status(400).json({error:"Geçersiz red mail tarihi."});
    }
  }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(71420519)");
    const duplicate = await client.query("SELECT 1 FROM crm_contacts WHERE LOWER(BTRIM(email))=LOWER(BTRIM($1)) AND id<>$2 LIMIT 1", [email, req.params.id]);
    if (duplicate.rowCount) { await client.query("ROLLBACK"); return res.status(409).json({error:"Bu e-posta adresi başka bir firmada kayıtlı."}); }
    const {rows} = await client.query(
      `UPDATE crm_contacts SET email=$2, company=$3, phone=$4, revenue=$5, provider=$6, commission=$7, website=$8, partner=$9, status=$10, is_in_sales_process=$11, reason=$12, notes=$13, reminder=$14, reminder_type=$15, reminder_completed=$16, reminder_completed_at=$17, source_list=$18, mail_sent_at=$19, rejection_mail_date=$20, nkolay_member_no=BTRIM(COALESCE($21,'')), payout_rate=BTRIM(COALESCE($22,'')), updated_at=NOW() WHERE id=$1 RETURNING *`,
      [req.params.id,email,r.company||"",r.phone||"",r.revenue||"",r.provider||"",r.commission||"",r.website||"",r.partner||"",r.status||"",!!String(r.status||"").trim(),r.reason||"",r.notes||"",r.reminder||"",r.reminderType||"Ara",!!r.reminderCompleted,r.reminderCompletedAt||null,r.sourceList||"",r.mailSentAt||null,rejectionMailDate,r.nkolayMemberNo||"",r.payoutRate||""]
    );
    if (!rows.length) { await client.query("ROLLBACK"); return res.status(404).json({error:"Firma kaydı bulunamadı."}); }
    await client.query("COMMIT");
    res.json({ok:true,record:mapRow(rows[0])});
  } catch(error) {
    await client.query("ROLLBACK");
    if (error.code === "23505") return res.status(409).json({error:"Bu e-posta adresi başka bir firmada kayıtlı."});
    console.error("PATCH contact",error);
    res.status(500).json({error:"Firma bilgileri güncellenemedi."});
  } finally { client.release(); }
});
app.delete("/api/contacts/:id", requireAuth, async (req,res) => {
  try {
    const result = await pool.query("DELETE FROM crm_contacts WHERE id=$1", [req.params.id]);
    if (!result.rowCount) return res.status(404).json({error:"Firma kaydı bulunamadı."});
    res.json({ok:true});
  } catch(error) {
    console.error("DELETE contact",error);
    res.status(500).json({error:"Firma silinemedi."});
  }
});

app.patch("/api/contacts/:id/reason", requireAuth, async (req,res) => {
  const reason=String(req.body?.reason ?? "").trim();
  const rejectionMailDate=String(req.body?.rejectionMailDate ?? "").trim();
  const allowed=["","Oran yüksek","Özellikler yetersiz","Mevcut sağlayıcıyla devam","Zamanlama uygun değil","Diğer"];
  if(!allowed.includes(reason)) return res.status(400).json({error:"Geçersiz red nedeni."});
  if(rejectionMailDate && !/^\d{4}-\d{2}-\d{2}$/.test(rejectionMailDate)) return res.status(400).json({error:"Geçersiz mail tarihi."});
  try {
    const {rows}=await pool.query("UPDATE crm_contacts SET reason=$2, rejection_mail_date=$3::date, updated_at=NOW() WHERE id=$1 AND status='Teklif reddedildi' RETURNING id",[req.params.id,reason,rejectionMailDate||null]);
    if(!rows.length) return res.status(404).json({error:"Reddedilmiş firma kaydı bulunamadı."});
    res.json({ok:true});
  } catch(error) {
    console.error("PATCH contact reason",error);
    res.status(500).json({error:"Red bilgileri kaydedilemedi."});
  }
});

app.patch("/api/contacts/:id/status", requireAuth, async (req,res) => {
  const status=String(req.body?.status ?? "").trim();
  const allowed=["","Toplu mail gönderildi","İletişime geçilecek","Mail gönderildi","Teklif iletildi","Listede var","Teklif reddedildi","Kabul etti","Aktif","Spam"];
  if(!allowed.includes(status)) return res.status(400).json({error:"Geçersiz firma statüsü."});
  try {
    const {rows}=await pool.query(
      "UPDATE crm_contacts SET status=$2, is_in_sales_process=CASE WHEN $2='' THEN FALSE ELSE TRUE END, reason=CASE WHEN $2='Teklif reddedildi' THEN reason ELSE '' END, updated_at=NOW() WHERE id=$1 RETURNING *",
      [req.params.id,status]
    );
    if(!rows.length) return res.status(404).json({error:"Firma kaydı bulunamadı."});
    res.json({ok:true,record:mapRow(rows[0])});
  } catch(error) {
    console.error("PATCH contact status",error);
    res.status(500).json({error:"Firma statüsü güncellenemedi."});
  }
});

app.patch("/api/contacts/:id/reminder-completion", requireAuth, async (req, res) => {
  try {
    const completed = req.body?.completed === true;
    const { rows } = await pool.query(
      "UPDATE crm_contacts SET reminder_completed = $2, reminder_completed_at = $3, updated_at = NOW() WHERE id = $1 RETURNING *",
      [req.params.id, completed, completed ? new Date() : null]
    );
    if (!rows.length) return res.status(404).json({ error: "Hatırlatma kaydı bulunamadı." });
    res.json({ ok: true, record: mapRow(rows[0]) });
  } catch (error) {
    console.error("PATCH reminder completion", error);
    res.status(500).json({ error: "Hatırlatma güncellenemedi." });
  }
});

app.post("/api/contacts/import", requireAuth, async (req,res) => {
  if (!Array.isArray(req.body?.records)) return res.status(400).json({error:"records dizisi gerekli."});
  const records = req.body.records;
  if (records.length > 100000) return res.status(413).json({error:"Tek seferde en fazla 100.000 kayıt aktarılabilir."});
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(71420519)");
    const inserted = [];
    for (let i=0; i<records.length; i+=250) {
      const seenInBatch = new Set();
      const batch = records.slice(i,i+250).filter(r => {
        const email = String(r?.email || "").trim().toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || seenInBatch.has(email)) return false;
        seenInBatch.add(email);
        return true;
      });
      if (!batch.length) continue;
      // Update source attribution for existing contacts without overwriting CRM fields.
      const sourceValues = [];
      const sourceTuples = batch.map((r, rowIndex) => {
        const offset = rowIndex * 2;
        sourceValues.push(String(r.email).trim().toLowerCase(), String(r.sourceList || "").trim());
        return `($${offset + 1}, $${offset + 2})`;
      });
      await client.query(
        `UPDATE crm_contacts AS c
         SET source_list = CASE
           WHEN BTRIM(COALESCE(c.source_list, '')) = '' THEN v.source_list
           WHEN v.source_list = ANY(string_to_array(c.source_list, ' | ')) THEN c.source_list
           ELSE c.source_list || ' | ' || v.source_list
         END, updated_at = NOW()
         FROM (VALUES ${sourceTuples.join(",")}) AS v(email, source_list)
         WHERE LOWER(BTRIM(c.email)) = LOWER(BTRIM(v.email))
           AND BTRIM(COALESCE(v.source_list, '')) <> ''`,
        sourceValues
      );
      const values = [];
      const tuples = batch.map((r,rowIndex) => {
        const vals = [
          String(r.id ?? crypto.randomUUID()), String(r.email).trim().toLowerCase(),
          r.company || "", r.phone || "", r.revenue || "", r.provider || "",
          r.commission || "", r.website || "", r.partner || "", r.status || "",
          !!String(r.status || "").trim(), r.reason || "", r.notes || "", r.reminder || "",
          r.reminderType || "Ara", !!r.reminderCompleted, r.reminderCompletedAt || null, r.sourceList || "", r.mailSentAt || null, r.nkolayMemberNo || "", r.payoutRate || ""
        ];
        const offset = rowIndex * columns.length;
        values.push(...vals);
        return `(${vals.map((_,n)=>"$"+(offset+n+1)).join(",")})`;
      });
      const result = await client.query(
        `INSERT INTO crm_contacts (${columns.join(",")},updated_at)
         SELECT v.id, v.email, v.company, v.phone, v.revenue, v.provider, v.commission, v.website, v.partner, v.status,
                v.is_in_sales_process::boolean, v.reason, v.notes, v.reminder, v.reminder_type, v.reminder_completed::boolean,
                NULLIF(v.reminder_completed_at, '')::timestamptz, v.source_list, NULLIF(v.mail_sent_at, '')::timestamptz, v.nkolay_member_no, v.payout_rate, NOW()
         FROM (VALUES ${tuples.join(",")}) AS v(${columns.join(",")})
         WHERE NOT EXISTS (SELECT 1 FROM crm_contacts c WHERE LOWER(BTRIM(c.email))=LOWER(BTRIM(v.email)))
         RETURNING *`,
        values
      );
      inserted.push(...result.rows);
    }
    await client.query("COMMIT");
    res.json({ok:true,created:inserted.length,records:inserted.map(mapRow)});
  } catch(error) {
    await client.query("ROLLBACK");
    console.error("POST /api/contacts/import",error);
    res.status(500).json({error:"Firma listesi içe aktarılamadı."});
  } finally { client.release(); }
});

app.put("/api/contacts", requireAuth, (_req, res) => {
  res.status(405).json({error:"Toplu tablo değiştirme devre dışı. Firma kayıtlarını tekil işlemlerle yönetin."});
});

app.use(express.static(path.join(__dirname, "dist")));
app.get("*", (_req, res) => res.sendFile(path.join(__dirname, "dist", "index.html")));

initializeDatabase().then(() => {
  app.listen(port, "0.0.0.0", () => console.log(`Sales CRM listening on ${port}`));
}).catch(error => {
  console.error("Database initialization failed", error);
  process.exit(1);
});

process.on("SIGTERM", async () => { await pool.end(); process.exit(0); });
