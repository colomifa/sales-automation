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
