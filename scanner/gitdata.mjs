// Reads/writes the orphan `data` branch that holds the encrypted scan output and the encrypted TCBS token.
// The branch is rebuilt as a single parentless commit on every push (force), so history never grows.
// Auth is whatever the checkout already configured in repoDir; no credentials are handled here.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtempSync, mkdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const execFileP = promisify(execFile);
const GIT_TIMEOUT_MS = 120000; // git treo thi bi giet de vong thu lai con chay
const BOT = ['-c', 'user.name=github-actions[bot]', '-c', 'user.email=41898282+github-actions[bot]@users.noreply.github.com'];
const defaultSleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Strips URLs (which may embed credentials) from text that ends up in thrown errors / public logs.
const redact = (t) => String(t || '')
  .replace(/[a-z][a-z0-9+.-]*:\/\/\S+/gi, '<url>')
  .replace(/\S+@\S+/g, '<redacted>')
  .replace(/(^|[\s'"(])\/[^\s'")]*/g, '$1<path>')
  .trim();

// Errors carry only the subcommand, exit code and redacted stderr; never the command line or the original error.
async function git(args, { cwd, env } = {}) {
  try {
    const { stdout } = await execFileP('git', args, { cwd, env: { ...process.env, LC_ALL: 'C', ...env }, maxBuffer: 64 * 1024 * 1024, timeout: GIT_TIMEOUT_MS });
    return stdout.trim();
  } catch (e) {
    const sub = args.filter((a) => !a.startsWith('-') && !a.startsWith('user.'))[0];
    const err = new Error(`git ${sub} failed (exit ${e.code ?? 'unknown'})${e.stderr ? `: ${redact(e.stderr)}` : ''}`);
    err.missingRef = /couldn't find remote ref/i.test(String(e.stderr || ''));
    throw err;
  }
}

// Fetches origin/data and copies its files into dest. Returns false when the branch does not exist yet.
export async function readDataBranch({ repoDir, dest }) {
  dest = resolve(dest);
  try {
    await git(['fetch', '--quiet', 'origin', 'data'], { cwd: repoDir });
  } catch (e) {
    if (e.missingRef) return false;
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
  srcDir = resolve(srcDir);
  let tokenSize = 0;
  try { const st = statSync(join(srcDir, 'state/tcbs-token.enc')); if (st.isFile()) tokenSize = st.size; } catch { /* missing */ }
  if (!tokenSize) throw new Error('refusing to push: state/tcbs-token.enc missing or empty');
  const tmp = mkdtempSync(join(tmpdir(), 'gitdata-idx-'));
  try {
    const env = { GIT_INDEX_FILE: join(tmp, 'index'), GIT_WORK_TREE: srcDir };
    await git(['add', '-A', '--force', '--', '.', ':(exclude)*.tmp'], { cwd: srcDir, env: { ...env, GIT_DIR: await gitDir(repoDir) } });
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
