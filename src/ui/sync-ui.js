// The "Đồng bộ thiết bị" panel and its one status line. All text goes in through h() / textContent.
import { h } from './view.js';

export const HELP = 'Dán token GitHub chỉ có quyền Gist (cách tạo: docs/van-hanh.md, mục 11). Mỗi thiết bị dán một lần.';

const PRIVATE_OFF = 'Đang tắt: hai mục này chỉ nằm trên máy này. Khi bật, dữ liệu được mã hoá ngay trên máy bằng mật khẩu bạn đặt rồi mới gửi lên Gist, nên người có link Gist cũng không đọc được. Các máy phải dùng cùng một mật khẩu, mỗi máy nhập một lần. Mật khẩu càng dài càng an toàn; quên thì không ai mở lại được.';
const PRIVATE_ON = 'Đang bật: Theo dõi, Danh mục, sổ lệnh đã bán và mức phí được mã hoá rồi đồng bộ cùng bộ lọc.';

export function mountSync({ panel, statusEl, button, syncer, personalSync }) {
  let shownKey = null;
  const keyNow = () => `${syncer.isConnected()}|${syncer.status.code === 'gist_missing'}|${personalSync.isOn()}|${personalSync.needsPass()}`;
  const msg = h('p', { class: 'hint', id: 'sync-msg', hidden: true });
  const setMsg = (text) => { msg.textContent = text ?? ''; msg.hidden = !text; };

  const btn = (id, text, onclick) => h('button', { class: 'btn', type: 'button', id, onclick }, text);
  const problem = h('p', { class: 'hint', id: 'psync-error', hidden: true });
  function privatePart() {
    const on = personalSync.isOn();
    const kids = [h('h4', null, 'Theo dõi và Danh mục'), h('p', { class: 'hint' }, on ? PRIVATE_ON : PRIVATE_OFF), problem];
    if (!on || personalSync.needsPass()) {
      const input = h('input', { type: 'password', id: 'psync-pass', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', placeholder: 'Mật khẩu đồng bộ', 'aria-label': 'Mật khẩu đồng bộ, từ 8 ký tự' });
      const go = btn('btn-psync-on', on ? 'Nhập lại' : 'Bật đồng bộ', () => enable());
      const enable = async () => {
        go.disabled = true;
        setMsg('Đang mã hoá và đồng bộ…');
        const r = await personalSync.enable(input.value, () => syncer.syncNow());
        go.disabled = false;
        if (r.ok) { input.value = ''; build(); }
        setMsg(r.message);
      };
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); enable(); } });
      kids.push(h('div', { class: 'row' }, input, go));
    }
    const forget = btn('btn-psync-drop', 'Quên mật khẩu', async () => {
      if (!window.confirm('Xoá bản mã hoá trên Gist để đặt mật khẩu mới? Dữ liệu trên máy này giữ nguyên. Các máy khác tự tắt đồng bộ và cũng giữ dữ liệu của mình. Lịch sử của Gist vẫn còn bản mã hoá cũ, chỉ mở được bằng mật khẩu cũ; muốn xoá hẳn thì xoá cả Gist trên GitHub.')) return;
      await personalSync.disable();
      const r = await syncer.dropPrivate();
      build();
      setMsg(r.ok ? 'Đã xoá bản mã hoá trên Gist. Đặt mật khẩu mới ở ô trên để bật lại.' : `Đã tắt trên máy này nhưng chưa xoá được bản trên Gist: ${r.message}`);
    });
    kids.push(h('div', { class: 'row' },
      on ? btn('btn-psync-off', 'Tắt trên máy này', async () => {
        await personalSync.disable();
        build();
        setMsg('Đã tắt đồng bộ Theo dõi và Danh mục trên máy này. Dữ liệu vẫn giữ.');
      }) : null, forget));
    return kids;
  }

  function build() {
    const connected = syncer.isConnected();
    const missing = connected && syncer.status.code === 'gist_missing';
    shownKey = keyNow();
    const kids = [];
    if (!connected) {
      const input = h('input', { type: 'password', id: 'sync-token', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', placeholder: 'Token GitHub', 'aria-label': 'Token GitHub' });
      const go = h('button', { class: 'btn', type: 'button', id: 'btn-sync-connect' }, 'Kết nối');
      const connect = async () => {
        go.disabled = true;
        setMsg('Đang kết nối…');
        const r = await syncer.connect(input.value);
        input.value = '';
        go.disabled = false;
        if (r.ok) { setMsg(null); build(); } else setMsg(r.message);
      };
      go.addEventListener('click', connect);
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); connect(); } });
      kids.push(h('p', { class: 'hint' }, HELP), h('div', { class: 'row' }, input, go));
    } else {
      kids.push(h('div', { class: 'row' },
        h('button', { class: 'btn', type: 'button', id: 'btn-sync-now', onclick: () => { setMsg(null); syncer.syncNow(); } }, 'Đồng bộ ngay'),
        h('button', { class: 'btn', type: 'button', id: 'btn-sync-off', onclick: () => { syncer.disconnect(); setMsg('Đã ngắt đồng bộ trên máy này (bộ lọc, Theo dõi và Danh mục vẫn giữ).'); build(); } }, 'Ngắt đồng bộ')));
      if (missing) {
        kids.push(h('div', { class: 'row' },
          h('button', { class: 'btn', type: 'button', id: 'btn-sync-find', onclick: () => syncer.findAgain() }, 'Tìm lại'),
          h('button', { class: 'btn', type: 'button', id: 'btn-sync-new', onclick: () => syncer.syncNow({ forceCreate: true }) }, 'Tạo mới')));
      }
      kids.push(...privatePart());
    }
    kids.push(msg);
    panel.replaceChildren(...kids);
  }

  function onStatus(s) {
    refresh();
    statusEl.textContent = s.kind === 'ok' && personalSync.error() ? `${s.text}, trừ Theo dõi và Danh mục` : s.text ?? '';
    statusEl.hidden = !s.text;
    if (s.kind === 'error' || s.kind === 'ok') setMsg(null);
    if (keyNow() !== shownKey) build();
  }
  function refresh() {
    const text = personalSync.error();
    problem.textContent = text ?? '';
    problem.hidden = !text;
  }

  button.addEventListener('click', () => {
    panel.hidden = !panel.hidden;
    if (!panel.hidden) build();
  });
  return { onStatus, refresh, show() { panel.closest('details').open = true; panel.hidden = false; build(); panel.scrollIntoView({ block: 'center' }); } };
}
