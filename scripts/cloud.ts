// Looks after the copy of the app that runs on Cloudflare. Run "npm run cloud" to see what it can do.
import { randomBytes } from 'node:crypto';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { openDb } from '../server/db.ts';
import { sqliteFile } from '../server/sqlite.ts';
import { backups, backUp, data, envFile, fail, home, siteName, sleep } from './common.ts';
import { installRelease, run } from './release.ts';

const { env } = process, [command, arg] = process.argv.slice(2);
/** Settings live in .env (or .env.NAME for an extra site), which git ignores. */
function setting(name: string, make: () => string): string {
  if (env[name]) return env[name];
  const v = env[name] = make();
  appendFileSync(envFile, `\n${name}=${v}\n`, { mode: 0o600 });
  return v;
}
const site = () => (env.CLOUD_URL ?? fail('Put the app online first with "npm run cloud -- deploy".')).replace(/\/$/, '');

async function admin(method: string, path: string, body?: unknown): Promise<any> {
  const r = await fetch(`${site()}/api/admin${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body),
    headers: { 'x-admin-key': env.ADMIN_KEY ?? '', 'content-type': 'application/json' } });
  const v = await r.json().catch(() => null) as any;
  if (!r.ok) throw new Error(v?.error ?? `The site answered ${r.status}.`);
  return v;
}
const ask = async (q: string) => { const i = createInterface({ input: process.stdin, output: process.stdout }); try { return await i.question(q); } finally { i.close(); } };

/** Copy everything online into an ordinary database file, which the version for your own computer can also use. */
async function backup(): Promise<string> {
  const { schema, counts } = await admin('GET', '/summary');
  mkdirSync(backups, { recursive: true });
  const path = join(backups, `cloud-${siteName && siteName + '-'}${new Date().toISOString().replace(/[:.]/g, '-')}.db`);
  const db = openDb(sqliteFile(path));
  if (db.raw.version() !== schema) { db.raw.close(); rmSync(path); throw new Error('The site runs a different version. Use the matching version of this folder.'); }
  db.raw.exec('PRAGMA journal_mode = DELETE');
  for (const table of Object.keys(counts)) for (let after = 0, rows: any[]; ; ) {
    rows = await admin('GET', `/rows/${table}?after=${after}`);
    if (!rows.length) break;
    for (const { _row, ...r } of rows) {
      after = _row;
      db.raw.prepare(`INSERT INTO ${table} (${Object.keys(r)}) VALUES (${Object.keys(r).map(() => '?')})`).run(...Object.values(r));
    }
  }
  db.raw.close();
  return path;
}

/** Replace everything online with the contents of a database file. */
async function restore(file: string) {
  const { schema, counts } = await admin('GET', '/summary');
  if (counts.users) {
    if (await ask(`This replaces everything online (${counts.users} accounts, ${counts.songs} songs). Type "replace" to go ahead: `) !== 'replace') fail('Nothing was changed.');
    console.log(`First saved what was there to:\n${await backup()}`);
  }
  const temp = mkdtempSync(join(tmpdir(), 'fireslides-')), copy = join(temp, 'copy.db');
  try {
    copyFileSync(file, copy); // opening an older database updates it, so leave the original alone
    const db = openDb(sqliteFile(copy));
    if (db.raw.version() !== schema) fail('That backup does not fit the version online. Update the site first.');
    if (counts.users) await admin('POST', '/clear');
    for (const table of Object.keys(counts)) {
      const rows = db.raw.prepare(`SELECT * FROM ${table}`).all() as any[];
      let batch: any[] = [], size = 0;
      const flush = async () => { if (batch.length) await admin('POST', `/rows/${table}`, { schema, rows: batch }); batch = []; size = 0; };
      for (const r of rows) {
        const n = Buffer.byteLength(JSON.stringify(r));
        if (size + n > 1_000_000) await flush();
        batch.push(r); size += n;
      }
      await flush();
    }
    const want = Object.fromEntries(Object.keys(counts).map((t) => [t, (db.raw.prepare(`SELECT count(*) AS n FROM ${t}`).get() as any).n]));
    db.raw.close();
    const got = (await admin('GET', '/summary')).counts;
    if (JSON.stringify(got) !== JSON.stringify(want)) fail(`Not everything arrived. Expected ${JSON.stringify(want)}, found ${JSON.stringify(got)}.`);
    console.log(`Copied ${got.users} account${got.users === 1 ? '' : 's'}, ${got.songs} songs and ${got.setlists} setlists to ${site()}`);
  } finally { rmSync(temp, { recursive: true, force: true }); }
}

const live = async () => { try { return (await (await fetch(site() + '/api/status', { signal: AbortSignal.timeout(5000) })).json() as any).version as string; } catch { return null; } };

async function deploy(folder: string, version: string) {
  const { CLOUD_DOMAIN: domain, CLOUD_PROFILE } = env, profile = CLOUD_PROFILE ? ['--profile', CLOUD_PROFILE] : [];
  setting('INVITE_CODE', () => randomBytes(4).toString('hex'));
  setting('ADMIN_KEY', () => randomBytes(32).toString('hex'));
  const first = !env.CLOUD_URL;
  if (!first && await live()) console.log(`Saved a backup to:\n${await backup()}`);
  const secrets = join(data, 'secrets.json'), config = join(folder, 'wrangler.domain.jsonc'), tidy = () => { for (const f of [secrets, config]) rmSync(f, { force: true }); };
  process.once('exit', tidy); // a failed command ends the program at once
  writeFileSync(secrets, JSON.stringify({ INVITE_CODE: env.INVITE_CODE, ADMIN_KEY: env.ADMIN_KEY }), { mode: 0o600 });
  // With its own domain, a site needs no workers.dev address, which the account may not have set up.
  if (domain) writeFileSync(config, readFileSync(join(folder, 'wrangler.jsonc'), 'utf8').replace('"workers_dev": true', '"workers_dev": false'));
  const out = run('npx', ['wrangler', 'deploy', '--var', `APP_VERSION:${version}`, '--secrets-file', secrets, ...(domain ? ['--config', config, '--domain', domain] : []), ...profile], folder);
  tidy();
  setting('CLOUD_URL', () => domain ? `https://${domain}` : /https:\/\/\S+\.workers\.dev/.exec(out)?.[0] ?? fail(`It was sent, but no address came back:\n${out}`));
  for (const until = Date.now() + (first ? 120_000 : 45_000); Date.now() < until; await sleep(1500)) {
    if (await live() === version) { console.log(`Version ${version} is online at ${site()}`); return; }
  }
  if (first) fail(`It was sent to ${site()} but is not answering yet. New addresses can take a few minutes.`);
  run('npx', ['wrangler', 'rollback', '--yes', '--message', `${version} did not start`, ...profile], folder);
  fail(`${version} did not start, so the version before it was put back. If anything is missing, use "npm run cloud -- restore" with the backup above.`);
}

const file = () => { const f = resolve(arg ?? fail('Say which backup to use.')); return existsSync(f) ? f : fail(`There is no file at ${f}.`); };
const commands: Record<string, () => Promise<unknown>> = {
  async deploy() { run('npm', ['run', 'build']); await deploy(home, run('git', ['describe', '--tags', '--always', '--dirty']).trim()); },
  async update() { const v = installRelease(arg); await deploy(join(home, 'releases', v), v); },
  async backup() { console.log(`Saved a copy of everything to:\n${await backup()}`); },
  async restore() { await restore(file()); },
  async move() { await restore(backUp('manual') ?? fail('There is no database on this computer.')); },
  async 'reset-password'() {
    if (!arg) fail('Say whose password to change.');
    await admin('POST', '/password', { email: arg, password: await ask('New password: ') });
    console.log('Password changed. They have been signed out everywhere.');
  },
};
if (!command || !Object.hasOwn(commands, command)) fail(`npm run cloud -- deploy                  put this folder's version online
npm run cloud -- update [v1.2.0]         put a tagged release online (the newest if you name none)
npm run cloud -- backup                  save a copy of everything online to data/backups
npm run cloud -- restore FILE            replace everything online with a backup
npm run cloud -- move                    copy this computer's accounts and songs online
npm run cloud -- reset-password EMAIL    set a new password for someone`);
try { await commands[command!](); } catch (e) { fail((e as Error).message); }
