// Runs the installed release, restarts it if it stops, changes to another release when asked, and backs up daily.
import { spawn, type ChildProcess } from 'node:child_process';
import { copyFileSync, existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { backUp, backups, data, dbPath, fail, installed, readJson, releases, sleep, writeJson, type Outcome, type Want } from './common.ts';

const DAY = 24 * 60 * 60 * 1000;
const port = process.env.PORT || '3000';
const currentFile = join(data, 'current-version');
const log = (s: string) => console.log(`[${new Date().toLocaleString()}] ${s}`);
const read = (f: string) => { try { return readFileSync(f, 'utf8').trim(); } catch { return ''; } };

const newestDaily = () => existsSync(backups) ? Math.max(0, ...readdirSync(backups).filter((f) => f.startsWith('daily-')).map((f) => statSync(join(backups, f)).mtimeMs)) : 0;

let child: ChildProcess | null = null, stopping = false, crashes = 0;
let current = read(currentFile);

function start(version: string) {
  const dir = join(releases, version);
  const c = child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.ts'],
    { cwd: dir, stdio: ['ignore', 'inherit', 'inherit', 'ipc'], env: { ...process.env, NODE_ENV: 'production', DB_PATH: dbPath, APP_VERSION: version, PORT: port } });
  const began = Date.now();
  c.on('exit', (code) => {
    if (child !== c) return; // stopped on purpose
    child = null;
    if (stopping || changing) return;
    crashes = Date.now() - began > 60_000 ? 1 : crashes + 1;
    const wait = Math.min(30, 2 ** (crashes - 1));
    log(`The app stopped (code ${code}). Starting it again in ${wait}s.`);
    setTimeout(() => { if (!child && !stopping && !changing) start(current); }, wait * 1000);
  });
}
async function stop() {
  const c = child;
  child = null;
  if (!c || c.exitCode !== null || c.signalCode !== null) return;
  const gone = new Promise((r) => c.once('exit', r));
  c.kill();
  const force = setTimeout(() => c.kill('SIGKILL'), 10_000);
  await gone;
  clearTimeout(force);
}
async function healthy(version: string): Promise<boolean> {
  for (const until = Date.now() + 30_000; Date.now() < until && child; await sleep(250)) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/api/status`, { signal: AbortSignal.timeout(3000) });
      if (r.ok && (await r.json()).version === version) return true;
    } catch { /* not up yet */ }
  }
  return false;
}

let changing = false;
async function change(version: string): Promise<string | null> {
  if (!installed(version)) return `${version} is not installed.`;
  changing = true;
  const before = current;
  let copy: string | null = null;
  try {
    await stop();
    copy = backUp('update', 20); // while nothing is running, so nothing can be missed
    start(version);
    if (await healthy(version)) {
      current = version;
      writeFileSync(currentFile, version);
      // Keep this release and the two before it.
      const old = readdirSync(releases).filter((v) => v !== version && v !== before)
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).slice(0, -1);
      for (const v of old) rmSync(join(releases, v), { recursive: true, force: true });
      return null;
    }
    throw new Error('it did not start');
  } catch (e) {
    await stop();
    if (copy) { for (const end of ['-wal', '-shm']) rmSync(dbPath + end, { force: true }); copyFileSync(copy, dbPath); }
    const failed = `${version} could not be used (${(e as Error).message}).`;
    if (!before) return failed;
    start(before);
    return await healthy(before) ? `${failed} Went back to ${before}; nothing was lost.` : `${failed} Going back to ${before} did not work either. Check the log. Your data is safe in ${copy}.`;
  } finally { changing = false; }
}

const alive = readJson<{ at: number }>('serving.json');
if (alive && Date.now() - alive.at < 5000) fail('Fireslides is already running here.');
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, async () => { stopping = true; await stop(); rmSync(join(data, 'serving.json'), { force: true }); process.exit(0); });
const first = readJson<Want>('wanted.json');
if (!current && !first) fail('Nothing is installed yet. Run "npm run update" first.');
if (current) { if (!installed(current)) fail(`${current} is missing from the releases folder. Run "npm run update -- ${current}" and try again.`); start(current); }

let done = readJson<Outcome>('outcome.json')?.id, lastBackup = newestDaily();
for (;;) {
  writeJson('serving.json', { at: Date.now() });
  const want = readJson<Want>('wanted.json');
  if (want && want.id !== done) {
    log(`Changing to ${want.version}…`);
    const beat = setInterval(() => writeJson('serving.json', { at: Date.now() }), 1000);
    const problem = await change(want.version);
    clearInterval(beat);
    done = want.id;
    log(problem ?? `Now running ${want.version}.`);
    writeJson('outcome.json', { id: want.id, ok: !problem, message: problem ?? `Now running ${want.version}.` } satisfies Outcome);
    if (problem && !child && !current) fail(problem);
  }
  if (child && Date.now() - lastBackup > DAY) {
    try { backUp('daily', 14); } catch (e) { log(`The daily backup failed: ${(e as Error).message}`); }
    lastBackup = Date.now();
  }
  await sleep(1000);
}
