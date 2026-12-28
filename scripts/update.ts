// npm run update            installs the newest tagged release
// npm run update -- v1.2.0  installs that one
import { randomUUID } from 'node:crypto';
import { fail, readJson, sleep, writeJson, type Outcome, type Want } from './common.ts';
import { installRelease } from './release.ts';

const version = installRelease(process.argv[2]);
const id = randomUUID();
writeJson('wanted.json', { id, version } satisfies Want);
const serving = () => Date.now() - (readJson<{ at: number }>('serving.json')?.at ?? 0) < 5000;
if (!serving()) {
  console.log(`${version} is ready. Start it with "npm run serve".`);
} else {
  console.log('Backing up and changing over…');
  for (const until = Date.now() + 90_000; Date.now() < until; await sleep(300)) {
    const o = readJson<Outcome>('outcome.json');
    if (o?.id === id) { if (o.ok) { console.log(o.message); process.exit(0); } fail(o.message); }
  }
  fail('No answer from the running app. Check its log.');
}
