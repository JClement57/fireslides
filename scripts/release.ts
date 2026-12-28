import { spawnSync } from 'node:child_process';
import { mkdirSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fail, home, installed, releases, TAG } from './common.ts';

export function run(cmd: string, args: string[], cwd = home, quiet = false): string {
  const windows = process.platform === 'win32' && cmd === 'npm';
  const r = spawnSync(cmd, args, { cwd, shell: windows, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, NODE_ENV: '' } });
  if (r.status !== 0 && !quiet) fail(`"${cmd} ${args.join(' ')}" failed, so nothing was changed.\n${r.stderr || r.stdout || r.error}`);
  return r.stdout ?? '';
}

/** Download and build a tagged release, the newest one if none is named. Returns its name. */
export function installRelease(wanted?: string): string {
  run('git', ['fetch', '--quiet', '--tags', 'origin']);
  const tags = run('git', ['tag', '--list', 'v*', '--sort=-v:refname']).split('\n').map((t) => t.trim()).filter((t) => TAG.test(t));
  const version = wanted ?? tags[0] ?? fail('There are no releases yet. Tag one first, such as v1.0.0.');
  if (!tags.includes(version)) fail(`There is no release called ${version}. Newest: ${tags.slice(0, 5).join(', ') || 'none'}.`);

  if (!installed(version)) {
    console.log(`Installing ${version}…`);
    const temp = join(releases, '.new');
    rmSync(temp, { recursive: true, force: true });
    mkdirSync(releases, { recursive: true });
    run('git', ['-c', 'advice.detachedHead=false', 'clone', '--quiet', '--no-hardlinks', '--branch', version, home, temp]);
    run('npm', ['ci', '--no-audit', '--no-fund'], temp);
    run('npm', ['run', 'build'], temp);
    rmSync(join(releases, version), { recursive: true, force: true });
    renameSync(temp, join(releases, version));
  }
  return version;
}
