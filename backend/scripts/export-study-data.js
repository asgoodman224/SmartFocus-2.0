/**
 * Exports the study data as CSV files, one per table or view, identifying
 * participants by study ID only (no emails or account ids).
 *
 *   npm run export                 → ./exports/<timestamp>/
 *   npm run export -- some/folder  → some/folder/
 *
 * Reads DATABASE_URL (or the DB_* settings) like the server. To export from
 * Railway, set EXPORT_DATABASE_URL to the database's public URL (the Postgres
 * service's DATABASE_PUBLIC_URL), since the internal one only works on Railway.
 */
const fs = require('node:fs');
const path = require('node:path');

const config = require('../src/config');
const { EXPORTS } = require('../src/store/rows');
const { connectStore } = require('../src/store/connect');

function csvValue(value) {
  if (value === null || value === undefined) return '';
  const text = value instanceof Date ? value.toISOString() : String(value);
  return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function toCsv(rows) {
  if (!rows.length) return '';
  const columns = Object.keys(rows[0]).filter((column) => column !== 'account_id');
  const lines = [columns.join(',')];
  for (const row of rows) lines.push(columns.map((column) => csvValue(row[column])).join(','));
  return `${lines.join('\n')}\n`;
}

async function main() {
  const databaseUrl = process.env.EXPORT_DATABASE_URL || config.databaseUrl;
  const { store, kind } = connectStore({ databaseUrl, mysql: config.mysql, ssl: config.databaseSsl });
  if (kind === 'memory') throw new Error('No database configured: set DATABASE_URL or EXPORT_DATABASE_URL.');

  const stamp = new Date().toISOString().slice(0, 19).replaceAll(':', '-');
  const outDir = path.resolve(process.argv[2] ?? path.join('exports', stamp));
  fs.mkdirSync(outDir, { recursive: true });

  for (const name of Object.keys(EXPORTS)) {
    const rows = await store.exportRows(name);
    fs.writeFileSync(path.join(outDir, `${name}.csv`), toCsv(rows));
    console.log(`${name}.csv`.padEnd(26), `${rows.length} rows`);
  }
  await store.close();
  console.log(`\nSaved to ${outDir}`);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
