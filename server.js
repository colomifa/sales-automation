import express from "express";
import pg from "pg";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const { Pool } = pg;
const app = express();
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
  connectionTimeoutMillis: 10000
});

app.use(express.json({ limit: "50mb" }));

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
      status TEXT NOT NULL DEFAULT 'Teklif iletilecek',
      reason TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      reminder TEXT NOT NULL DEFAULT '',
      reminder_type TEXT NOT NULL DEFAULT 'Ara',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await pool.query("CREATE INDEX IF NOT EXISTS crm_contacts_email_idx ON crm_contacts (LOWER(email))");
  await pool.query("CREATE INDEX IF NOT EXISTS crm_contacts_status_idx ON crm_contacts (status)");
}

const columns = ["id","email","company","phone","revenue","provider","commission","website","partner","status","reason","notes","reminder","reminder_type"];
function mapRow(row) {
  return {
    id: row.id, email: row.email, company: row.company, phone: row.phone,
    revenue: row.revenue, provider: row.provider, commission: row.commission,
    website: row.website, partner: row.partner, status: row.status,
    reason: row.reason, notes: row.notes, reminder: row.reminder,
    reminderType: row.reminder_type
  };
}

app.get("/api/health", async (_req, res) => {
  try { await pool.query("SELECT 1"); res.json({ ok: true, database: "connected" }); }
  catch (error) { res.status(503).json({ ok: false, error: "Database unavailable" }); }
});

app.get("/api/contacts", requireAuth, async (_req, res) => {
  try {
    const { rows } = await pool.query("SELECT * FROM crm_contacts ORDER BY updated_at DESC, company ASC");
    res.json(rows.map(mapRow));
  } catch (error) {
    console.error("GET /api/contacts", error);
    res.status(500).json({ error: "Kayıtlar alınamadı." });
  }
});

app.put("/api/contacts", requireAuth, async (req, res) => {
  if (!Array.isArray(req.body?.records)) return res.status(400).json({ error: "records dizisi gerekli." });
  const records = req.body.records;
  if (records.length > 20000) return res.status(413).json({ error: "Tek seferde en fazla 20.000 kayıt gönderilebilir." });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("DELETE FROM crm_contacts");
    for (let i = 0; i < records.length; i += 250) {
      const batch = records.slice(i, i + 250).filter(r => r.email && String(r.email).includes("@"));
      if (!batch.length) continue;
      const values = [];
      const tuples = batch.map((r, rowIndex) => {
        const vals = [
          String(r.id ?? crypto.randomUUID()), String(r.email).trim().toLowerCase(),
          r.company || "", r.phone || "", r.revenue || "", r.provider || "",
          r.commission || "", r.website || "", r.partner || "N Kolay",
          r.status || "Teklif iletilecek", r.reason || "", r.notes || "",
          r.reminder || "", r.reminderType || "Ara"
        ];
        const offset = rowIndex * columns.length;
        values.push(...vals);
        return `(${vals.map((_, n) => "$" + (offset + n + 1)).join(",")}, NOW())`;
      });
      await client.query(
        `INSERT INTO crm_contacts (${columns.join(",")}, updated_at) VALUES ${tuples.join(",")}`,
        values
      );
    }
    await client.query("COMMIT");
    const { rows } = await pool.query("SELECT * FROM crm_contacts ORDER BY updated_at DESC, company ASC");
    res.json({ ok: true, count: rows.length, records: rows.map(mapRow) });
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("PUT /api/contacts", error);
    res.status(500).json({ error: "Kayıtlar kaydedilemedi." });
  } finally { client.release(); }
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
