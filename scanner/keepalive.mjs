// Giu lich chay (spec 11): GitHub tat lich cua repo cong khai sau 60 ngay khong co hoat dong.
// - commit cuoi tren main cu hon 45 ngay -> tao mot commit rong (cach re, chua chac duoc tinh la hoat dong);
// - commit cuoi cua nguoi dung (khong phai bot) cu hon 50 ngay -> nhac qua Telegram (lop bao dam that su).
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileP = promisify(execFile);
const DAY_MS = 86400000;
export const EMPTY_COMMIT_AFTER_MS = 45 * DAY_MS;
export const REMIND_AFTER_MS = 50 * DAY_MS;
export const REMIND_TEXT = '⏰ Để GitHub không tắt lịch chạy: vào repo trên GitHub, sửa một dòng bất kỳ trong README rồi lưu (Commit directly to the main branch).';
const BOT_IDENTITY = ['-c', 'user.name=github-actions[bot]', '-c', 'user.email=41898282+github-actions[bot]@users.noreply.github.com'];
const isBot = (name, email) => /\[bot\]/i.test(`${name} ${email}`);

const git = async (args, cwd) => (await execFileP('git', args, { cwd, env: { ...process.env, LC_ALL: 'C' }, maxBuffer: 16 * 1024 * 1024, timeout: 120000 })).stdout.trim();

// ref: nhanh/commit de xem lich su (mac dinh HEAD cua checkout). pushBranch: neu co thi day commit rong len nhanh do.
// Khong bao gio nem loi: repo chua co commit hoac git loi thi coi nhu khong can lam gi.
export async function keepalive({ repoDir, nowMs, ref = 'HEAD', pushBranch = null }) {
  const out = { emptyCommit: false, remind: false };
  let commits;
  try {
    const log = await git(['log', '--format=%ct%x09%an%x09%ae', ref], repoDir);
    commits = log ? log.split('\n').map((l) => { const [ct, name, email] = l.split('\t'); return { ms: Number(ct) * 1000, bot: isBot(name, email) }; }) : [];
  } catch { return out; }
  if (commits.length === 0) return out;

  // Chi tao commit rong khi co nhanh dich de day; emptyCommit = true chi sau khi day thanh cong.
  if (pushBranch && nowMs - commits[0].ms > EMPTY_COMMIT_AFTER_MS) {
    try {
      await git([...BOT_IDENTITY, 'commit', '--allow-empty', '-q', '-m', 'Giữ lịch chạy (commit rỗng)'], repoDir);
      await git(['push', '--quiet', 'origin', `HEAD:refs/heads/${pushBranch}`], repoDir);
      out.emptyCommit = true;
    } catch { console.log('::warning::Không tạo/đẩy được commit giữ lịch chạy'); }
  }

  const user = commits.find((c) => !c.bot);
  let shallow = false;
  try { shallow = (await git(['rev-parse', '--is-shallow-repository'], repoDir)) === 'true'; } catch { /* old git: assume full */ }
  // Lich su cat ngan thi khong biet commit nguoi dung cuoi: khong nhac nham.
  out.remind = user ? nowMs - user.ms > REMIND_AFTER_MS : !shallow;
  return out;
}
