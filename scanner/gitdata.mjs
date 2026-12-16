// Reads/writes the orphan `data` branch that holds the encrypted scan output and the encrypted TCBS token.
// The branch is rebuilt as a single parentless commit on every push (force), so history never grows.
// Auth is whatever the checkout already configured in repoDir; no credentials are handled here.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const execFileP = promisify(execFile);
const BOT = ['-c', 'user.name=github-actions[bot]', '-c', 'user.email=41898282+github-actions[bot]@users.noreply.github.com'];
const defaultSleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function git(args, { cwd, env } = {}) {
  const { stdout } = await execFileP('git', args, { cwd, env: { ...process.env, ...env }, maxBuffer: 64 * 1024 * 1024 });
  return stdout.trim();
}

// Fetches origin/data and copies its files into dest. Returns false when the branch does not exist yet.
export async function readDataBranch({ repoDir, dest }) {
  try {
    await git(['fetch', '--quiet', 'origin', 'data'], { cwd: repoDir });
  } catch (e) {
    if (/couldn't find remote ref/i.test(String(e.stderr || e.message))) return false;
    throw e;
  }
  const tmp = mkdtempSync(join(tmpdir(), 'gitdata-idx-'));
  try {
    mkdirSync(dest, { recursive: true });
    const env = { GIT_INDEX_FILE: join(tmp, 'index') };
    await git(['read-tree', 'FETCH_HEAD'], { cwd: repoDir, env });
    await git(['checkout-index', '-a', '-f', `--prefix=${dest.replace(/\/?$/, '/')}`], { cwd: repoDir, env });
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  return true;
}

// Commits everything under srcDir as one orphan commit and force-pushes it to origin/data.
export async function pushData({ repoDir, srcDir, message, retries = 4, sleep = defaultSleep }) {
  const tmp = mkdtempSync(join(tmpdir(), 'gitdata-idx-'));
  try {
    const env = { GIT_INDEX_FILE: join(tmp, 'index'), GIT_WORK_TREE: srcDir };
    await git(['add', '-A', '--force', '.'], { cwd: srcDir, env: { ...env, GIT_DIR: await gitDir(repoDir) } });
    const tree = await git(['write-tree'], { cwd: repoDir, env });
    const commit = await git([...BOT, 'commit-tree', tree, '-m', message], { cwd: repoDir });
    let wait = 2000;
    for (let attempt = 0; ; attempt++) {
      try {
        await git(['push', '--quiet', '--force', 'origin', `${commit}:refs/heads/data`], { cwd: repoDir });
        return;
      } catch (e) {
        if (attempt >= retries) throw e;
        await sleep(wait);
        wait *= 2;
      }
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

async function gitDir(repoDir) {
  return git(['rev-parse', '--absolute-git-dir'], { cwd: repoDir });
}
