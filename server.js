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

app.use(express.json({ limit: "150mb" }));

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
  await pool.query("CREATE TABLE IF NOT EXISTS crm_email_activities (id TEXT PRIMARY KEY, contact_id TEXT, email TEXT NOT NULL, type TEXT NOT NULL, subject TEXT NOT NULL DEFAULT '', details TEXT NOT NULL DEFAULT '', source_uid TEXT UNIQUE, occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW())");
  await pool.query("CREATE INDEX IF NOT EXISTS crm_email_activities_email_idx ON crm_email_activities (LOWER(email))");
  await pool.query("CREATE INDEX IF NOT EXISTS crm_email_activities_type_idx ON crm_email_activities (type)");
  await pool.query("CREATE TABLE IF NOT EXISTS crm_uploaded_lists (id TEXT PRIMARY KEY, name TEXT NOT NULL, person_count INTEGER NOT NULL DEFAULT 0, list_type TEXT NOT NULL DEFAULT 'Firma listesi', uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW())");
  await pool.query("CREATE TABLE IF NOT EXISTS crm_sent_emails (email TEXT PRIMARY KEY, source TEXT NOT NULL DEFAULT '', first_marked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), last_marked_at TIMESTAMPTZ NOT NULL DEFAULT NOW())");
  await pool.query("CREATE INDEX IF NOT EXISTS crm_sent_emails_email_idx ON crm_sent_emails (LOWER(email))");
  await pool.query("ALTER TABLE crm_contacts ADD COLUMN IF NOT EXISTS is_in_sales_process BOOLEAN NOT NULL DEFAULT FALSE");
  await pool.query("ALTER TABLE crm_contacts ADD COLUMN IF NOT EXISTS reminder_completed BOOLEAN NOT NULL DEFAULT FALSE");
  await pool.query("ALTER TABLE crm_contacts ADD COLUMN IF NOT EXISTS reminder_completed_at TIMESTAMPTZ");
  await pool.query("ALTER TABLE crm_contacts ADD COLUMN IF NOT EXISTS source_list TEXT NOT NULL DEFAULT ''");
  await pool.query("UPDATE crm_contacts SET status = '' WHERE status = 'Teklif iletilecek'");
  await pool.query("UPDATE crm_contacts SET is_in_sales_process = TRUE WHERE COALESCE(status,'') <> '' AND is_in_sales_process = FALSE");
  await pool.query("CREATE INDEX IF NOT EXISTS crm_contacts_email_idx ON crm_contacts (LOWER(email))");
  await pool.query("CREATE INDEX IF NOT EXISTS crm_contacts_status_idx ON crm_contacts (status)");
}

const columns = ["id","email","company","phone","revenue","provider","commission","website","partner","status","is_in_sales_process","reason","notes","reminder","reminder_type","reminder_completed","reminder_completed_at","source_list"];
function mapRow(row) {
  return {
    id: row.id, email: row.email, company: row.company, phone: row.phone,
    revenue: row.revenue, provider: row.provider, commission: row.commission,
    website: row.website, partner: row.partner, status: row.status,
    isInSalesProcess: !!row.is_in_sales_process,
    reason: row.reason, notes: row.notes, reminder: row.reminder,
    reminderType: row.reminder_type, reminderCompleted: !!row.reminder_completed,
    reminderCompletedAt: row.reminder_completed_at, sourceList: row.source_list || ""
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

app.get("/api/email-activities", requireAuth, async (_req,res) => { try { const {rows}=await pool.query("SELECT a.*,c.company FROM crm_email_activities a LEFT JOIN crm_contacts c ON LOWER(c.email)=LOWER(a.email) ORDER BY a.occurred_at DESC LIMIT 2000"); res.json({activities:rows.map(r=>({id:r.id,contactId:r.contact_id,email:r.email,company:r.company,type:r.type,subject:r.subject,details:r.details,occurredAt:r.occurred_at,sourceUid:r.source_uid}))}); } catch(error) { console.error("GET email activities",error); res.status(500).json({error:"E-posta hareketleri alınamadı."}); } });
app.post("/api/email-activities", requireAuth, async (req,res) => { const email=String(req.body?.email||"").trim().toLowerCase(); const type=String(req.body?.type||""); const allowed=["sent","reminder_sent","reply_received","delivery_error"]; if(!email||!email.includes("@")||!allowed.includes(type)) return res.status(400).json({error:"Geçerli e-posta adresi ve kategori gerekli."}); const subject=String(req.body?.subject||"").slice(0,500); const details=String(req.body?.details||"").slice(0,3000); const sourceUid=String(req.body?.sourceUid||"").slice(0,255)||null; try { const id=crypto.randomUUID(); const {rows}=await pool.query("INSERT INTO crm_email_activities(id,contact_id,email,type,subject,details,source_uid) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (source_uid) DO NOTHING RETURNING id,contact_id,email,type,subject,details,occurred_at,source_uid",[id,String(req.body?.contactId||"")||null,email,type,subject,details,sourceUid]); if(!rows.length) return res.json({ok:true,duplicate:true}); const r=rows[0]; res.json({ok:true,activity:{id:r.id,contactId:r.contact_id,email:r.email,type:r.type,subject:r.subject,details:r.details,occurredAt:r.occurred_at,sourceUid:r.source_uid}}); } catch(error) { console.error("POST email activity",error); res.status(500).json({error:"E-posta hareketi kaydedilemedi."}); } });

app.get("/api/sent-emails", requireAuth, async (_req,res) => { try { const {rows}=await pool.query("SELECT email FROM crm_sent_emails ORDER BY email"); res.json({emails:rows.map(r=>r.email)}); } catch(error) { console.error("GET sent emails",error); res.status(500).json({error:"Gönderilmiş e-posta havuzu alınamadı."}); } });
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
    for(let i=0;i<emails.length;i+=500) {
      const batch=emails.slice(i,i+500);
      const updated=await client.query(
        "UPDATE crm_contacts SET status='Mail gönderildi', updated_at=NOW() WHERE LOWER(BTRIM(email))=ANY($1::text[]) AND COALESCE(BTRIM(status),'')=''",
        [batch]
      );
      marked += updated.rowCount || 0;
      const values=[];
      const tuples=batch.map((email,index)=>{
        values.push(crypto.randomUUID(),email,"Mail gönderildi",String(req.body?.source || "").trim().slice(0,255));
        const offset=index*4;
        return `(${offset+1},${offset+2},${offset+3},FALSE,NOW(),${offset+4})`;
      });
      const inserted=await client.query(
        `INSERT INTO crm_contacts (id,email,status,is_in_sales_process,updated_at,source_list)
         SELECT v.id,v.email,v.status,FALSE,NOW(),v.source_list
         FROM (VALUES ${tuples.join(",")}) AS v(id,email,status,source_list)
         WHERE NOT EXISTS (SELECT 1 FROM crm_contacts c WHERE LOWER(BTRIM(c.email))=v.email)
         RETURNING id`,
        values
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
app.post("/api/uploaded-lists", requireAuth, async (req,res) => { const name=String(req.body?.name||"").trim().slice(0,255); const count=Number(req.body?.personCount); const type=String(req.body?.listType||"Firma listesi").slice(0,80); if(!name||!Number.isInteger(count)||count<0) return res.status(400).json({error:"Liste adı ve kişi sayısı gerekli."}); try { const id=crypto.randomUUID(); const {rows}=await pool.query("INSERT INTO crm_uploaded_lists(id,name,person_count,list_type) VALUES($1,$2,$3,$4) RETURNING id,name,person_count,list_type,uploaded_at",[id,name,count,type]); const r=rows[0]; res.json({list:{id:r.id,name:r.name,personCount:r.person_count,listType:r.list_type,uploadedAt:r.uploaded_at}}); } catch(error) { console.error("POST uploaded lists",error); res.status(500).json({error:"Liste geçmişi kaydedilemedi."}); } });
app.delete("/api/uploaded-lists/:id", requireAuth, async (req,res) => { try { const result=await pool.query("DELETE FROM crm_uploaded_lists WHERE id=$1",[String(req.params.id)]); if(!result.rowCount) return res.status(404).json({error:"Liste bulunamadı."}); res.json({ok:true}); } catch(error) { console.error("DELETE uploaded list",error); res.status(500).json({error:"Liste silinemedi."}); } });

app.post("/api/contacts/clear-sent-status", requireAuth, async (_req, res) => {
  try {
    const result = await pool.query(
      "UPDATE crm_contacts SET status='', updated_at=NOW() WHERE BTRIM(COALESCE(status,''))='Mail gönderildi'"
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
    const { rows } = await pool.query(`
      SELECT
        COUNT(*)::int AS total,
        COUNT(*) FILTER (WHERE COALESCE(is_in_sales_process,FALSE)=TRUE)::int AS in_sales_process,
        COUNT(*) FILTER (WHERE COALESCE(is_in_sales_process,FALSE)=FALSE)::int AS firm_pool,
        COUNT(*) FILTER (WHERE COALESCE(BTRIM(status),'')='')::int AS blank_status,
        COUNT(*) FILTER (
          WHERE COALESCE(BTRIM(status),'')=''
            AND LOWER(BTRIM(email)) ~ '^[^[:space:]@]+@[^[:space:]@]+\\.[^[:space:]@]+
  try {
    const { rows } = await pool.query("SELECT * FROM crm_contacts ORDER BY updated_at DESC, company ASC");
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
    r.commission || "", r.website || "", r.partner || "", r.status || "", !!r.isInSalesProcess,
    r.reason || "", r.notes || "", r.reminder || "", r.reminderType || "Ara", !!r.reminderCompleted, r.reminderCompletedAt || null, r.sourceList || ""
  ];
  try {
    const { rows } = await pool.query(
      `INSERT INTO crm_contacts (${columns.join(",")}, updated_at) VALUES (${vals.map((_, i) => "$" + (i + 1)).join(",")}, NOW()) RETURNING *`,
      vals
    );
    res.json({ ok: true, record: mapRow(rows[0]) });
  } catch (error) {
    if (error.code === "23505") return res.status(409).json({ error: "Bu e-posta adresi zaten kayıtlı." });
    console.error("POST /api/contacts/create", error);
    res.status(500).json({ error: "Firma kaydedilemedi." });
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
    const inserted = [];
    for (let i=0; i<records.length; i+=250) {
      const batch = records.slice(i,i+250).filter(r => r.email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(r.email).trim()));
      if (!batch.length) continue;
      const values = [];
      const tuples = batch.map((r,rowIndex) => {
        const vals = [
          String(r.id ?? crypto.randomUUID()), String(r.email).trim().toLowerCase(),
          r.company || "", r.phone || "", r.revenue || "", r.provider || "",
          r.commission || "", r.website || "", r.partner || "", r.status || "",
          !!r.isInSalesProcess, r.reason || "", r.notes || "", r.reminder || "",
          r.reminderType || "Ara", !!r.reminderCompleted, r.reminderCompletedAt || null, r.sourceList || ""
        ];
        const offset = rowIndex * columns.length;
        values.push(...vals);
        return `(${vals.map((_,n)=>"$"+(offset+n+1)).join(",")},NOW())`;
      });
      const result = await client.query(
        `INSERT INTO crm_contacts (${columns.join(",")},updated_at) VALUES ${tuples.join(",")} ON CONFLICT (email) DO NOTHING RETURNING *`,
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

app.put("/api/contacts", requireAuth, async (req, res) => {
  if (!Array.isArray(req.body?.records)) return res.status(400).json({ error: "records dizisi gerekli." });
  const records = req.body.records;
  if (records.length > 100000) return res.status(413).json({ error: "Tek seferde en fazla 100.000 kayıt gönderilebilir." });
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
          r.commission || "", r.website || "", r.partner || "",
          r.status || "", !!r.isInSalesProcess, r.reason || "", r.notes || "",
          r.reminder || "", r.reminderType || "Ara", !!r.reminderCompleted, r.reminderCompletedAt || null, r.sourceList || ""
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

        )::int AS valid_unsent,
        COUNT(*) FILTER (
          WHERE COALESCE(BTRIM(status),'')=''
            AND COALESCE(is_in_sales_process,FALSE)=TRUE
            AND LOWER(BTRIM(email)) ~ '^[^[:space:]@]+@[^[:space:]@]+\\.[^[:space:]@]+
  try {
    const { rows } = await pool.query("SELECT * FROM crm_contacts ORDER BY updated_at DESC, company ASC");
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
    r.commission || "", r.website || "", r.partner || "", r.status || "", !!r.isInSalesProcess,
    r.reason || "", r.notes || "", r.reminder || "", r.reminderType || "Ara", !!r.reminderCompleted, r.reminderCompletedAt || null, r.sourceList || ""
  ];
  try {
    const { rows } = await pool.query(
      `INSERT INTO crm_contacts (${columns.join(",")}, updated_at) VALUES (${vals.map((_, i) => "$" + (i + 1)).join(",")}, NOW()) RETURNING *`,
      vals
    );
    res.json({ ok: true, record: mapRow(rows[0]) });
  } catch (error) {
    if (error.code === "23505") return res.status(409).json({ error: "Bu e-posta adresi zaten kayıtlı." });
    console.error("POST /api/contacts/create", error);
    res.status(500).json({ error: "Firma kaydedilemedi." });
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
    const inserted = [];
    for (let i=0; i<records.length; i+=250) {
      const batch = records.slice(i,i+250).filter(r => r.email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(r.email).trim()));
      if (!batch.length) continue;
      const values = [];
      const tuples = batch.map((r,rowIndex) => {
        const vals = [
          String(r.id ?? crypto.randomUUID()), String(r.email).trim().toLowerCase(),
          r.company || "", r.phone || "", r.revenue || "", r.provider || "",
          r.commission || "", r.website || "", r.partner || "", r.status || "",
          !!r.isInSalesProcess, r.reason || "", r.notes || "", r.reminder || "",
          r.reminderType || "Ara", !!r.reminderCompleted, r.reminderCompletedAt || null, r.sourceList || ""
        ];
        const offset = rowIndex * columns.length;
        values.push(...vals);
        return `(${vals.map((_,n)=>"$"+(offset+n+1)).join(",")},NOW())`;
      });
      const result = await client.query(
        `INSERT INTO crm_contacts (${columns.join(",")},updated_at) VALUES ${tuples.join(",")} ON CONFLICT (email) DO NOTHING RETURNING *`,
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

app.put("/api/contacts", requireAuth, async (req, res) => {
  if (!Array.isArray(req.body?.records)) return res.status(400).json({ error: "records dizisi gerekli." });
  const records = req.body.records;
  if (records.length > 100000) return res.status(413).json({ error: "Tek seferde en fazla 100.000 kayıt gönderilebilir." });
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
          r.commission || "", r.website || "", r.partner || "",
          r.status || "", !!r.isInSalesProcess, r.reason || "", r.notes || "",
          r.reminder || "", r.reminderType || "Ara", !!r.reminderCompleted, r.reminderCompletedAt || null, r.sourceList || ""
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

        )::int AS unsent_inside_sales_process,
        COUNT(*) FILTER (
          WHERE LOWER(BTRIM(email)) !~ '^[^[:space:]@]+@[^[:space:]@]+\\.[^[:space:]@]+
  try {
    const { rows } = await pool.query("SELECT * FROM crm_contacts ORDER BY updated_at DESC, company ASC");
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
    r.commission || "", r.website || "", r.partner || "", r.status || "", !!r.isInSalesProcess,
    r.reason || "", r.notes || "", r.reminder || "", r.reminderType || "Ara", !!r.reminderCompleted, r.reminderCompletedAt || null, r.sourceList || ""
  ];
  try {
    const { rows } = await pool.query(
      `INSERT INTO crm_contacts (${columns.join(",")}, updated_at) VALUES (${vals.map((_, i) => "$" + (i + 1)).join(",")}, NOW()) RETURNING *`,
      vals
    );
    res.json({ ok: true, record: mapRow(rows[0]) });
  } catch (error) {
    if (error.code === "23505") return res.status(409).json({ error: "Bu e-posta adresi zaten kayıtlı." });
    console.error("POST /api/contacts/create", error);
    res.status(500).json({ error: "Firma kaydedilemedi." });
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
    const inserted = [];
    for (let i=0; i<records.length; i+=250) {
      const batch = records.slice(i,i+250).filter(r => r.email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(r.email).trim()));
      if (!batch.length) continue;
      const values = [];
      const tuples = batch.map((r,rowIndex) => {
        const vals = [
          String(r.id ?? crypto.randomUUID()), String(r.email).trim().toLowerCase(),
          r.company || "", r.phone || "", r.revenue || "", r.provider || "",
          r.commission || "", r.website || "", r.partner || "", r.status || "",
          !!r.isInSalesProcess, r.reason || "", r.notes || "", r.reminder || "",
          r.reminderType || "Ara", !!r.reminderCompleted, r.reminderCompletedAt || null, r.sourceList || ""
        ];
        const offset = rowIndex * columns.length;
        values.push(...vals);
        return `(${vals.map((_,n)=>"$"+(offset+n+1)).join(",")},NOW())`;
      });
      const result = await client.query(
        `INSERT INTO crm_contacts (${columns.join(",")},updated_at) VALUES ${tuples.join(",")} ON CONFLICT (email) DO NOTHING RETURNING *`,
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

app.put("/api/contacts", requireAuth, async (req, res) => {
  if (!Array.isArray(req.body?.records)) return res.status(400).json({ error: "records dizisi gerekli." });
  const records = req.body.records;
  if (records.length > 100000) return res.status(413).json({ error: "Tek seferde en fazla 100.000 kayıt gönderilebilir." });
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
          r.commission || "", r.website || "", r.partner || "",
          r.status || "", !!r.isInSalesProcess, r.reason || "", r.notes || "",
          r.reminder || "", r.reminderType || "Ara", !!r.reminderCompleted, r.reminderCompletedAt || null, r.sourceList || ""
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

        )::int AS invalid_email,
        (COUNT(*) - COUNT(DISTINCT LOWER(BTRIM(email))))::int AS duplicate_email_rows
      FROM crm_contacts
    `);
    const r = rows[0] || {};
    res.json({
      total: Number(r.total || 0),
      inSalesProcess: Number(r.in_sales_process || 0),
      firmPool: Number(r.firm_pool || 0),
      blankStatus: Number(r.blank_status || 0),
      validUnsent: Number(r.valid_unsent || 0),
      unsentInsideSalesProcess: Number(r.unsent_inside_sales_process || 0),
      invalidEmail: Number(r.invalid_email || 0),
      duplicateEmailRows: Number(r.duplicate_email_rows || 0),
      checkedAt: new Date().toISOString()
    });
  } catch (error) {
    console.error("GET /api/contacts/diagnostics", error);
    res.status(500).json({ error: "Firma havuzu kontrolü yapılamadı." });
  }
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

app.post("/api/contacts/create", requireAuth, async (req, res) => {
  const r = req.body?.record;
  const email = String(r?.email || "").trim().toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: "Geçerli bir e-posta adresi gerekli." });
  const id = String(r?.id || crypto.randomUUID());
  const vals = [
    id, email, r.company || "", r.phone || "", r.revenue || "", r.provider || "",
    r.commission || "", r.website || "", r.partner || "", r.status || "", !!r.isInSalesProcess,
    r.reason || "", r.notes || "", r.reminder || "", r.reminderType || "Ara", !!r.reminderCompleted, r.reminderCompletedAt || null, r.sourceList || ""
  ];
  try {
    const { rows } = await pool.query(
      `INSERT INTO crm_contacts (${columns.join(",")}, updated_at) VALUES (${vals.map((_, i) => "$" + (i + 1)).join(",")}, NOW()) RETURNING *`,
      vals
    );
    res.json({ ok: true, record: mapRow(rows[0]) });
  } catch (error) {
    if (error.code === "23505") return res.status(409).json({ error: "Bu e-posta adresi zaten kayıtlı." });
    console.error("POST /api/contacts/create", error);
    res.status(500).json({ error: "Firma kaydedilemedi." });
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
    const inserted = [];
    for (let i=0; i<records.length; i+=250) {
      const batch = records.slice(i,i+250).filter(r => r.email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(r.email).trim()));
      if (!batch.length) continue;
      const values = [];
      const tuples = batch.map((r,rowIndex) => {
        const vals = [
          String(r.id ?? crypto.randomUUID()), String(r.email).trim().toLowerCase(),
          r.company || "", r.phone || "", r.revenue || "", r.provider || "",
          r.commission || "", r.website || "", r.partner || "", r.status || "",
          !!r.isInSalesProcess, r.reason || "", r.notes || "", r.reminder || "",
          r.reminderType || "Ara", !!r.reminderCompleted, r.reminderCompletedAt || null, r.sourceList || ""
        ];
        const offset = rowIndex * columns.length;
        values.push(...vals);
        return `(${vals.map((_,n)=>"$"+(offset+n+1)).join(",")},NOW())`;
      });
      const result = await client.query(
        `INSERT INTO crm_contacts (${columns.join(",")},updated_at) VALUES ${tuples.join(",")} ON CONFLICT (email) DO NOTHING RETURNING *`,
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

app.put("/api/contacts", requireAuth, async (req, res) => {
  if (!Array.isArray(req.body?.records)) return res.status(400).json({ error: "records dizisi gerekli." });
  const records = req.body.records;
  if (records.length > 100000) return res.status(413).json({ error: "Tek seferde en fazla 100.000 kayıt gönderilebilir." });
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
          r.commission || "", r.website || "", r.partner || "",
          r.status || "", !!r.isInSalesProcess, r.reason || "", r.notes || "",
          r.reminder || "", r.reminderType || "Ara", !!r.reminderCompleted, r.reminderCompletedAt || null, r.sourceList || ""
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
