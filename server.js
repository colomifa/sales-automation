import express from 'express';
import pg from 'pg';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const { Pool } = pg;
const app = express();
const port = process.env.PORT || 3000;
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

async function initializeDatabase() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS companies (
      id BIGSERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      segment TEXT NOT NULL CHECK (segment IN ('B2B', 'E-ticaret')),
      sector TEXT NOT NULL DEFAULT '',
      payment_evidence TEXT NOT NULL DEFAULT 'Araştırılacak',
      score TEXT NOT NULL DEFAULT 'C' CHECK (score IN ('A', 'B', 'C')),
      status TEXT NOT NULL DEFAULT 'Araştırılıyor',
      contact_name TEXT,
      source_url TEXT,
      is_demo BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS companies_created_at_idx ON companies (created_at DESC);
    CREATE INDEX IF NOT EXISTS companies_name_idx ON companies (name);
  `);

  await pool.query(`CREATE TABLE IF NOT EXISTS discovery_jobs (id BIGSERIAL PRIMARY KEY, title TEXT NOT NULL, target_segment TEXT NOT NULL CHECK (target_segment IN ('both','B2B','E-ticaret')), daily_target INTEGER NOT NULL DEFAULT 100 CHECK (daily_target BETWEEN 1 AND 1000), status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','queued','running','paused','completed')), created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
CREATE TABLE IF NOT EXISTS discovery_candidates (id BIGSERIAL PRIMARY KEY, company_name TEXT NOT NULL, segment TEXT NOT NULL CHECK (segment IN ('B2B','E-ticaret')), website TEXT, sector TEXT NOT NULL DEFAULT '', payment_evidence TEXT NOT NULL DEFAULT '', source_url TEXT, evidence_note TEXT NOT NULL DEFAULT '', fit_score TEXT NOT NULL DEFAULT 'C' CHECK (fit_score IN ('A','B','C')), review_status TEXT NOT NULL DEFAULT 'pending' CHECK (review_status IN ('pending','approved','rejected','duplicate')), created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
CREATE INDEX IF NOT EXISTS discovery_candidates_created_idx ON discovery_candidates (created_at DESC);
CREATE INDEX IF NOT EXISTS discovery_candidates_status_idx ON discovery_candidates (review_status);`);

  const { rows } = await pool.query('SELECT COUNT(*)::int AS count FROM companies');
  if (rows[0].count === 0) {
    await pool.query(`
      INSERT INTO companies (name, segment, sector, payment_evidence, score, status, contact_name, is_demo)
      VALUES
        ('Demo Endüstri A.Ş.', 'B2B', 'Endüstriyel ürünler', 'Kartla tahsilat — demo veri', 'A', 'İnceleme bekliyor', 'Örnek Finans Müdürü', TRUE),
        ('Örnek Ev & Yaşam', 'E-ticaret', 'Ev / yaşam', 'Sanal POS — demo veri', 'B', 'Taslak hazır', 'Örnek E-ticaret Yöneticisi', TRUE),
        ('Test Toptan Market', 'B2B', 'Toptan ticaret', 'Araştırılacak', 'C', 'Araştırılıyor', NULL, TRUE)
    `);
  }
}

app.get('/api/health', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ ok: true, database: 'connected' });
  } catch (error) {
    console.error('DB health check failed:', error.message);
    res.status(503).json({ ok: false, database: 'disconnected' });
  }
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
  } catch (error) { console.error(error); res.status(500).json({ error: 'Keşif çalışması oluşturulamadı.' }); }
});

app.use(express.static(path.join(__dirname, 'dist')));
app.get('*', (_req, res) => res.sendFile(path.join(__dirname, 'dist', 'index.html')));

initializeDatabase()
  .then(() => app.listen(port, '0.0.0.0', () => console.log(`Posfix Sales Automation listening on ${port}`)))
  .catch((error) => {
    console.error('Database initialization failed:', error);
    process.exit(1);
  });

process.on('SIGTERM', async () => {
  await pool.end();
  process.exit(0);
});
