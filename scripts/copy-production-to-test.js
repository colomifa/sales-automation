import pg from "pg";
import { URL } from "node:url";
const { Client } = pg;

const sourceUrl = process.env.SOURCE_DATABASE_URL;
const targetUrl = process.env.DATABASE_URL;
if (!sourceUrl || !targetUrl) throw new Error("SOURCE_DATABASE_URL and DATABASE_URL are required");

function safeHost(label, raw) {
  try { const u = new URL(raw); console.log(label + " host=" + u.hostname + " port=" + (u.port || "default")); }
  catch { console.log(label + " URL format invalid"); }
}
safeHost("SOURCE", sourceUrl);
safeHost("TARGET", targetUrl);

// pg-connection-string interprets sslmode=require as certificate verification in
// this runtime. Remove URL SSL parameters and configure TLS explicitly instead.
const makeClient = (rawUrl, name) => {
  const parsed = new URL(rawUrl);
  const useInternalNetwork = parsed.hostname.endsWith(".railway.internal");
  parsed.searchParams.delete("sslmode");
  parsed.searchParams.delete("uselibpqcompat");
  parsed.searchParams.delete("ssl");
  return new Client({
    connectionString: parsed.toString(),
    ssl: useInternalNetwork ? false : { rejectUnauthorized: false },
    application_name: name,
    connectionTimeoutMillis: 15000,
    statement_timeout: 300000,
  });
};
const source = makeClient(sourceUrl, "crm-test-copy-source-readonly");
const target = makeClient(targetUrl, "crm-test-copy-target");
const tables = ["crm_contacts", "crm_sent_emails", "crm_email_activities", "crm_uploaded_lists"];
const quote = (s) => '"' + String(s).replaceAll('"', '""') + '"';

try {
  console.log("Connecting to SOURCE (read-only)...");
  try { await source.connect(); console.log("SOURCE connection OK"); }
  catch (e) { console.error("SOURCE connection FAILED:", e.code || "", e.message); throw e; }
  console.log("Connecting to TARGET (TEST)...");
  try { await target.connect(); console.log("TARGET connection OK"); }
  catch (e) { console.error("TARGET connection FAILED:", e.code || "", e.message); throw e; }

  await source.query("SET default_transaction_read_only = on");
  const sourceCounts = {};
  for (const table of tables) {
    const r = await source.query(`SELECT count(*)::bigint AS n FROM public.${quote(table)}`);
    sourceCounts[table] = Number(r.rows[0].n);
  }

  await target.query("BEGIN");
  try {
    const targetCols = {};
    for (const table of tables) {
      const r = await target.query(
        "SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 ORDER BY ordinal_position",
        [table]
      );
      targetCols[table] = new Set(r.rows.map(x => x.column_name));
      if (!r.rows.length) throw new Error("Target table missing: " + table);
    }
    // Production contains legitimate duplicate list names under the TEST-only normalized unique index.\n    // Drop that TEST-only index inside this transaction so the snapshot remains faithful.\n    await target.query("DROP INDEX IF EXISTS public.crm_uploaded_lists_name_type_uidx");\n    await target.query("TRUNCATE TABLE " + tables.map(t => "public." + quote(t)).join(", ") + " RESTART IDENTITY CASCADE");

    const imported = {};
    for (const table of tables) {
      const res = await source.query("SELECT * FROM public." + quote(table));
      if (!res.fields.length) throw new Error("Source table has no columns: " + table);
      const cols = res.fields.map(f => f.name).filter(c => targetCols[table].has(c));
      if (!cols.length) throw new Error("No shared columns for " + table);
      const rows = res.rows;
      for (let offset = 0; offset < rows.length; offset += 250) {
        const batch = rows.slice(offset, offset + 250);
        const params = [];
        const tuples = batch.map((row, ri) => {
          const values = cols.map(c => row[c]);
          params.push(...values);
          const start = ri * cols.length;
          return "(" + cols.map((_, ci) => "$" + (start + ci + 1)).join(",") + ")";
        });
        await target.query(
          "INSERT INTO public." + quote(table) + " (" + cols.map(quote).join(",") + ") VALUES " + tuples.join(","),
          params
        );
      }
      imported[table] = rows.length;
      if (rows.length !== sourceCounts[table]) throw new Error("Source count changed during read: " + table);
    }

    const targetCounts = {};
    for (const table of tables) {
      const r = await target.query("SELECT count(*)::bigint AS n FROM public." + quote(table));
      targetCounts[table] = Number(r.rows[0].n);
      if (targetCounts[table] !== sourceCounts[table]) {
        throw new Error("Count mismatch in " + table + ": source=" + sourceCounts[table] + " target=" + targetCounts[table]);
      }
    }
    await target.query("COMMIT");
    console.log(JSON.stringify({ status: "SUCCESS", sourceCounts, imported, targetCounts }));
  } catch (e) {
    await target.query("ROLLBACK");
    throw e;
  }
} finally {
  await Promise.allSettled([source.end(), target.end()]);
}
