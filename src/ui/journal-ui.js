// "Nhật ký tín hiệu", a fold of the "Lọc" tab: which tickers matched each filter in past sessions and how they did afterwards.
// load() may answer from a download the "Lọc" tab already made for its "Mới lọt" labels (main.js). Nothing in here may break the page:
// every failure ends as a short message inside the fold. Text from data reaches the DOM only through h() children.
import { h } from './view.js';
import { tone } from './dash-ticker.js';
import { HORIZONS, enoughSessions, sessionList, sessionView, journalStats } from '../dash/journal.js';
import { fin } from '../dash/stats.js';
import { fmtNum, fmtPct, fmtDate } from '../shared/format.js';
import { scroller } from './scroller.js';

const MESSAGES = {
  loading: 'Đang tải nhật ký…',
  locked: 'Chưa có dữ liệu trên máy này. Mở khoá dữ liệu rồi xem lại.',
  none: 'Nhật ký bắt đầu ghi từ lượt quét tới.',
  empty: 'Nhật ký chưa có phiên nào. Phiên đầu tiên được ghi sau lượt quét khi thị trường đã đóng cửa.',
  offline: 'Không tải được nhật ký. Kiểm tra mạng rồi thử lại.',
  broken: 'Không đọc được nhật ký: file bị hỏng. Các phần khác của trang không bị ảnh hưởng.',
};
const NOT_FRESH = 'Chưa tải được bản nhật ký mới nhất, đang hiện bản tải trước đó.';
const RETRY = ['offline', 'broken'];

const fill = (el, ...kids) => el.replaceChildren(...kids.flat().filter(Boolean));
const p = (cls, ...kids) => h('p', { class: cls }, ...kids);
const pct = (x) => h('span', { class: tone(x) }, fmtPct(x));
// A lead over a group or the index is a difference of two percentages.
const points = (x) => (fin(x) ? fmtPct(x).replace('%', '') : '—');
const nameOf = (set) => (set.old ? `${set.name} (bản cũ)` : set.name);

// box: the <details>, body: its content. load(opts) -> { status, journal } (loader.js), ctx: the shell's context.
export function mountJournal({ box, body, load, ctx }) {
  let journal = null;
  let status = null; // of the last finished download; null = download when the fold is opened
  let turn = 0; // only the newest download may draw
  let session = null; // chosen session; null = the newest
  let horizon = HORIZONS[0];
  let fresh = false; // count only the first session of each streak
  const opened = new Set(); // filters unfolded by the user

  // ---- one session ----
  function setRow(set) {
    const news = set.picks.filter((x) => x.fresh === true).length;
    const el = h('details', { class: 'fold', open: opened.has(set.key) },
      h('summary', null, h('span', { class: 'jr-name' }, nameOf(set)), h('span', { class: 'sub' }, `${set.picks.length} mã${news > 0 ? `, ${news} mới` : ''}`), pct(set.mean)),
      h('div', { class: 'sec-tickers' }, set.picks.map((x) => (x.gone
        ? (fin(x.change)
          ? h('span', { class: 'chip', title: 'Không còn trong gói dữ liệu' }, h('span', { class: 'tkr' }, x.t), x.fresh === true && h('span', { class: 'jr-new' }, 'mới'), pct(x.change))
          : h('span', { class: 'chip', title: 'Không còn trong gói dữ liệu' }, `${x.t}: không còn dữ liệu`))
        : h('button', { type: 'button', class: 'btn sec-tkr', onclick: () => ctx.openTicker(x.t, { name: nameOf(set), list: set.picks.filter((y) => !y.gone).map((y) => y.t) }) }, h('span', { class: 'tkr' }, x.t), x.fresh === true && h('span', { class: 'jr-new' }, 'mới'), pct(x.change))))),
      set.mean !== null && p('foot', 'Trung bình ', pct(set.mean), ', nhóm chung ', pct(set.group), '.'),
      set.missing > 0 && p('foot', `${set.missing} mã thiếu dữ liệu nên chưa xét được.`));
    el.addEventListener('toggle', () => { if (el.open) opened.add(set.key); else opened.delete(set.key); });
    return el;
  }

  function sessionPart(days) {
    const v = sessionView(journal, ctx.dataset(), session);
    const hit = v.sets.filter((s) => s.picks.length > 0);
    const none = v.sets.filter((s) => s.picks.length === 0);
    return [
      p('jr-facts', `VN-Index ${fmtNum(v.vni, 0)}`, v.index !== null && [v.after ? `, sau ${v.after} phiên ` : ', đến nay ', pct(v.index)],
        v.pe && ` · P/E thị trường ${fmtNum(v.pe.v, 1)}${v.pe.n === null ? '' : ` (tính từ ${fmtNum(v.pe.n)} mã)`}`,
        v.loaded !== null && v.universe !== null && ` · quét được ${fmtNum(v.loaded)}/${fmtNum(v.universe)} mã`),
      p('hint', v.after ? `% là thay đổi giá sau ${v.after} phiên, lấy từ kết quả đã lưu vì phiên này cũ hơn dữ liệu giá đang có.`
        : session === days[0] && v.index === null ? 'Phiên mới nhất nên chưa có giá về sau để so.'
          : '% là thay đổi giá từ phiên này đến giá mới nhất.'),
      v.sets.some((s) => s.picks.some((x) => x.fresh === true)) && p('hint', '“mới” là mã chưa lọt bộ lọc đó ở phiên ghi liền trước.'),
      hit.length > 0 ? h('div', { class: 'jr-sets' }, hit.map(setRow)) : p('hint', 'Không bộ lọc nào có mã lọt.'),
      hit.length > 0 && none.length > 0 && p('hint', `Không có mã nào lọt: ${none.map(nameOf).join(', ')}.`),
    ];
  }

  function sessionCard(days) {
    const out = h('div', { class: 'jr-part' });
    const draw = () => fill(out, sessionPart(days));
    const pick = h('select', { 'data-key': 'session', onchange: guard(() => { session = pick.value; draw(); }) },
      days.map((s) => h('option', { value: s, selected: s === session }, fmtDate(s))));
    draw();
    return h('section', { class: 'jr-sec jr-session' }, h('label', { class: 'jr-pick' }, 'Phiên', pick), out);
  }

  // ---- all sessions ----
  function table(rows) {
    const head = ['Bộ lọc', 'Mã lọt', 'So nhóm chung', 'So VN-Index'].map((t) => h('th', { scope: 'col' }, t));
    return h('div', { class: 'scroll' }, h('table', { class: 'peers' }, h('thead', null, h('tr', null, head)), h('tbody', null, rows.map((r) => h('tr', null,
      h('th', { scope: 'row' }, nameOf(r), h('div', { class: 'sub' }, `${fmtNum(r.picks)} lượt, ${fmtNum(r.tickers)} mã, ${fmtNum(r.sessions)} phiên`),
        fin(r.median) && h('div', { class: 'sub' }, 'Trung vị: ', pct(r.median)),
        fin(r.beat) && h('div', { class: 'sub' }, `Hơn nhóm chung: ${fmtNum(r.beat * 100)}% lượt, ${fmtNum(r.won)}/${fmtNum(r.judged)} phiên`)),
      h('td', { class: tone(r.mean) }, fmtPct(r.mean)), h('td', { class: tone(r.vsGroup) }, points(r.vsGroup)), h('td', { class: tone(r.vsIndex) }, points(r.vsIndex)))))));
  }

  function statsPart(st) {
    if (st.sessions === 0) return [p('hint', `Chưa phiên nào có đủ ${st.n} phiên về sau để đo.`)];
    const rows = st.rows.filter((r) => r.picks > 0);
    const none = st.rows.filter((r) => r.picks === 0 && !r.old);
    const lost = [st.gone > 0 && `${st.gone} mã từng lọt`, st.goneGroup > 0 && `${st.goneGroup} mã nhóm chung`].filter(Boolean).join(' và ');
    const unknown = rows.reduce((n, r) => n + r.unknown, 0);
    return [
      p('hint jr-few', st.sessions < enoughSessions(st.n)
        ? `Mới đo được ${st.sessions} phiên: còn quá ít để kết luận (mốc ${st.n} phiên cần khoảng ${enoughSessions(st.n)} phiên trở lên).`
        : `Đo được ${st.sessions} phiên. Kết quả đã qua không bảo đảm lặp lại.`),
      rows.length > 0 && table(rows),
      none.length > 0 && p('hint', `Chưa có lượt nào đo được: ${none.map((r) => r.name).join(', ')}.`),
      p('hint', fresh ? 'Mỗi đợt lọt liên tục chỉ tính một lượt, ở phiên đầu tiên. Bỏ qua phiên đầu nhật ký và phiên vừa đổi điều kiện vì không biết mã có mới hay không.'
        : 'Một mã lọt nhiều phiên liền nhau được tính nhiều lượt. Các lượt đó chồng lên nhau nên không phải bằng chứng độc lập.'),
      lost && p('hint', `Không tính ${lost} vì không còn trong gói dữ liệu.`),
      unknown > 0 && p('hint', `Bỏ qua ${unknown} lượt vì mã không giao dịch trong khoảng đo.`),
      st.tooOld > 0 && p('hint', `${st.tooOld} phiên cũ hơn dữ liệu giá đang có và chưa kịp lưu kết quả nên không đo được.`),
      h('details', { class: 'fold' }, h('summary', null, 'Cách tính'),
        p('foot', '“Mã lọt” là thay đổi giá trung bình của các mã lọt bộ lọc, tính từ giá đóng cửa phiên lọt. “Trung vị” là mức ở chính giữa, tránh bị vài mã tăng hoặc giảm đột biến kéo lệch. Hai cột “so” là phần hơn kém, tính bằng điểm %.'),
        p('foot', 'Nhóm chung là mọi mã cùng sàn và đủ thanh khoản như bộ lọc, trong cùng phiên. Hơn VN-Index mà không hơn nhóm chung thì điều kiện lọc chưa thêm được gì.'),
        p('foot', '“% lượt” cho biết kết quả đến từ nhiều mã hay chỉ nhờ vài mã tăng mạnh. Chọn ngẫu nhiên thường ra dưới 50% một chút, vì vài mã tăng mạnh kéo trung bình của nhóm lên.'),
        p('foot', '“Phiên” đếm số phiên mà các mã lọt, tính trung bình, hơn nhóm chung. Bộ lọc chỉ thắng ở vài phiên thì có thể nhờ gặp đúng lúc.'),
        p('foot', 'Mốc càng dài càng cần nhiều phiên, vì các khoảng đo chồng lên nhau: 40 phiên ở mốc 20 phiên thực ra chỉ là 2 đợt riêng.'),
        p('foot', 'Kết quả của mỗi phiên được lưu vào nhật ký khi đủ số phiên, nên vẫn xem được sau khi dữ liệu giá cũ bị cắt bớt.'),
        p('foot', 'Giá đã điều chỉnh cổ tức và chia tách; chưa trừ phí, thuế.')),
    ];
  }

  function statsCard() {
    const data = ctx.dataset();
    const cache = new Map();
    const out = h('div', { class: 'jr-part' });
    const seg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Đo sau bao nhiêu phiên' }, HORIZONS.map((n) => h('button', {
      type: 'button', 'data-key': `n${n}`, onclick: guard(() => { horizon = n; draw(); }),
    }, `${n} phiên`)));
    const kinds = h('div', { class: 'seg', role: 'group', 'aria-label': 'Tính những lượt nào' }, [false, true].map((only) => h('button', {
      type: 'button', 'data-key': `fresh${Number(only)}`, onclick: guard(() => { fresh = only; draw(); }),
    }, only ? 'Chỉ mới lọt' : 'Mọi lượt')));
    const draw = () => {
      [...seg.children].forEach((b, i) => b.setAttribute('aria-pressed', String(HORIZONS[i] === horizon)));
      [...kinds.children].forEach((b, i) => b.setAttribute('aria-pressed', String(Boolean(i) === fresh)));
      const key = `${horizon} ${fresh}`;
      if (!cache.has(key)) cache.set(key, journalStats(journal, data, horizon, { fresh }));
      fill(out, statsPart(cache.get(key)));
    };
    draw();
    return h('section', { class: 'jr-sec jr-stats' }, h('h3', { class: 'sec-title' }, 'Trung bình sau khi lọt'), h('div', { class: 'jr-segs' }, seg, kinds), out);
  }

  // ---- messages ----
  function message(kind) {
    return [p('hint', MESSAGES[kind]), RETRY.includes(kind) && h('button', { type: 'button', class: 'btn', onclick: () => refetch() }, 'Thử lại')];
  }
  function passForm(wrong) {
    const input = h('input', { type: 'password', autocomplete: 'off', 'aria-label': 'Mật khẩu lúc ghi nhật ký', placeholder: 'Mật khẩu cũ', 'aria-invalid': wrong && 'true' });
    const submit = (ev) => { ev.preventDefault(); if (input.value.trim()) refetch({ pass: input.value }); };
    return [
      p('hint', 'Nhật ký này được ghi bằng mật khẩu khác với mật khẩu đang dùng. Nhập mật khẩu cũ để xem; trang không lưu lại mật khẩu này.'),
      h('form', { class: 'row', onsubmit: submit }, input, h('button', { type: 'submit', class: 'btn primary' }, 'Mở nhật ký')),
      wrong && h('p', { class: 'field-err', role: 'alert' }, 'Sai mật khẩu.'),
    ];
  }

  // ---- drawing ----
  function guard(fn) {
    return () => { try { fn(); } catch { fill(body, message('broken')); } };
  }
  const draw = guard(() => {
    const s = typeof getComputedStyle === 'function' ? scroller() : null;
    const y = s?.scrollTop;
    const at = body.contains(document.activeElement) ? document.activeElement.dataset.key : null;
    if (!journal) {
      const wrong = status === 'wrong_pass';
      fill(body, wrong || status === 'other_pass' ? passForm(wrong) : message(status));
      if (wrong) body.querySelector('input').focus();
      return;
    }
    const days = sessionList(journal);
    if (days.length === 0) { fill(body, message('empty')); return; }
    if (!days.includes(session)) [session] = days;
    fill(body, status !== 'ok' && p('hint', NOT_FRESH), sessionCard(days), statsCard());
    if (s && y !== undefined) s.scrollTop = y;
    if (at) body.querySelector(`[data-key="${at}"]`)?.focus?.({ preventScroll: true });
  });

  async function refetch(opts) {
    const my = ++turn;
    if (!ctx.dataset()) { journal = null; status = 'locked'; draw(); return; }
    if (!journal) fill(body, message('loading')); // else the previous journal stays on screen meanwhile
    let r;
    try { r = await load(opts); } catch { r = { status: 'offline', journal: null }; }
    if (my !== turn) return;
    status = r.status;
    if (r.journal || status !== 'offline') journal = r.journal; // offline: keep what was downloaded before
    draw();
  }

  // New data on screen, or the passphrase was forgotten. A closed fold downloads nothing until it is opened again.
  function refresh() {
    if (!ctx.dataset()) { journal = null; session = null; opened.clear(); body.replaceChildren(); }
    if (box.open) { if (journal) draw(); refetch(); } else { turn += 1; status = null; }
  }
  box.addEventListener('toggle', () => { if (box.open && status !== 'ok') refetch(); });
  return { refresh };
}
