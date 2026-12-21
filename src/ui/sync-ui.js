// The "Đồng bộ thiết bị" panel and its one status line. All text goes in through h() / textContent.
import { h } from './view.js';

export const HELP = 'Dán token GitHub chỉ có quyền Gist (cách tạo: docs/van-hanh.md, mục 11). Mỗi thiết bị dán một lần.';

export function mountSync({ panel, statusEl, button, syncer }) {
  let shownKey = null;
  const msg = h('p', { class: 'hint', id: 'sync-msg', hidden: true });
  const setMsg = (text) => { msg.textContent = text ?? ''; msg.hidden = !text; };

  function build() {
    const connected = syncer.isConnected();
    const missing = connected && syncer.status.code === 'gist_missing';
    shownKey = `${connected}|${missing}`;
    const kids = [];
    if (!connected) {
      const input = h('input', { type: 'password', id: 'sync-token', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', placeholder: 'Token GitHub (chỉ quyền Gist)', 'aria-label': 'Token GitHub' });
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
        h('button', { class: 'btn', type: 'button', id: 'btn-sync-off', onclick: () => { syncer.disconnect(); setMsg('Đã ngắt đồng bộ trên máy này (bộ lọc vẫn giữ).'); build(); } }, 'Ngắt đồng bộ')));
      if (missing) {
        kids.push(h('div', { class: 'row' },
          h('button', { class: 'btn', type: 'button', id: 'btn-sync-find', onclick: () => syncer.findAgain() }, 'Tìm lại'),
          h('button', { class: 'btn', type: 'button', id: 'btn-sync-new', onclick: () => syncer.syncNow({ forceCreate: true }) }, 'Tạo mới')));
      }
    }
    kids.push(msg);
    panel.replaceChildren(...kids);
  }

  function onStatus(s) {
    statusEl.textContent = s.text ?? '';
    statusEl.hidden = !s.text;
    if (s.kind === 'error' || s.kind === 'ok') setMsg(null);
    if (`${syncer.isConnected()}|${syncer.status.code === 'gist_missing'}` !== shownKey) build();
  }

  button.addEventListener('click', () => {
    panel.hidden = !panel.hidden;
    if (!panel.hidden) build();
  });
  return { onStatus };
}
