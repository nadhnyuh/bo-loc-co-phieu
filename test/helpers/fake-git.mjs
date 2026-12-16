// Temporary bare repo acting as `origin` for offline gitdata tests, plus a working clone of it.
//
//   const g = await makeFakeGit();
//   g.repoDir        working repo whose `origin` is the bare repo (use as repoDir)
//   g.commitCount()  number of commits reachable from origin's data branch (0 when absent)
//   g.show(path)     content of a file on origin's data branch
//   g.failNextPushes(n)  the bare repo rejects the next n pushes (pre-receive hook)
//   g.tmp(name)      a fresh empty directory inside the temp area
//   g.cleanup()      removes everything
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export async function makeFakeGit() {
  const root = mkdtempSync(join(tmpdir(), 'fake-git-'));
  const bare = join(root, 'origin.git');
  const repoDir = join(root, 'work');
  const run = (args, cwd) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  run(['init', '--bare', '--quiet', bare]);
  mkdirSync(repoDir);
  run(['init', '--quiet'], repoDir);
  run(['remote', 'add', 'origin', bare], repoDir);
  let n = 0;
  return {
    repoDir, bare,
    tmp: (name = 'd') => { const d = join(root, `${name}-${n++}`); mkdirSync(d, { recursive: true }); return d; },
    commitCount: () => { try { return Number(run(['rev-list', '--count', 'data'], bare)); } catch { return 0; } },
    show: (path) => run(['show', `data:${path}`], bare),
    author: () => run(['log', '-1', '--format=%an <%ae>', 'data'], bare),
    failNextPushes(count) {
      const counter = join(root, 'fail-count');
      writeFileSync(counter, String(count));
      const hook = join(bare, 'hooks', 'pre-receive');
      writeFileSync(hook, `#!/bin/sh\nc=$(cat "${counter}")\nif [ "$c" -gt 0 ]; then echo $((c-1)) > "${counter}"; echo rejected >&2; exit 1; fi\n`);
      chmodSync(hook, 0o755);
    },
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}
