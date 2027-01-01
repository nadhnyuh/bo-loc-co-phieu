import test from 'node:test';
import assert from 'node:assert/strict';
import { mount } from '../../src/ui/dash-portfolio.js';

function fakeDom() {
  class N {
    constructor(tag) {
      Object.assign(this, { tag, children: [], attrs: {}, className: '', on: {}, parentNode: null, value: '', hidden: false, open: false });
      this.classList = { add: (c) => { this.className += ` ${c}`; }, toggle() {} };
    }
    setAttribute(k, v) { this.attrs[k] = v; }
    getAttribute(k) { return this.attrs[k] ?? null; }
    removeAttribute(k) { delete this.attrs[k]; }
    addEventListener(k, f) { (this.on[k] ??= []).push(f); }
    append(...k) { for (const c of k) { c.parentNode = this; this.children.push(c); } }
    replaceChildren(...k) { this.children = []; this.append(...k); }
    contains(n) { return all(this).includes(n); }
    querySelectorAll() { return all(this).filter((n) => 'data-key' in n.attrs); }
    scrollIntoView() {}
    focus() { document.activeElement = this; for (let n = this; n; n = n.parentNode) n.fire('focusin'); }
    fire(k, e = { preventDefault() {}, target: this }) { for (const f of this.on[k] ?? []) f(e); }
    get isConnected() { return true; }
  }
  class T extends N { constructor(t) { super(); this.text = t; } }
  globalThis.Node = N;
  globalThis.document = {
    activeElement: null,
    createElement: (t) => new N(t),
    createTextNode: (t) => new T(t),
    body: new N('body'),
  };
  globalThis.window = { confirm: () => true };
  globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  const origText = Object.getOwnPropertyDescriptor(N.prototype, 'textContent');
  if (!origText) {
    Object.defineProperty(N.prototype, 'textContent', {
      get() { return this.children.map((c) => ('text' in c ? c.text : c.textContent)).join(''); },
      set(v) { this.children = v === '' ? [] : [new T(String(v))]; },
    });
  }
}

const all = (n) => [n, ...(n.children?.flatMap(all) ?? [])];
const byKey = (root, key) => all(root).find((n) => n.attrs?.['data-key'] === key);
const textOf = (n) => ('text' in n ? n.text : n.children.map(textOf).join(''));

function setup(cash = 0, positions = [{ id: 'p1', t: 'AAA', qty: 1000, cost: 50000, date: '2026-01-02', stop: 45000, target: null, note: '' }]) {
  fakeDom();
  const el = document.createElement('div');
  const state = { data: { v: 1, watch: [], positions, trades: [], settings: { feePct: 0, sellPct: 0, cash } } };
  const ds = { session: { date: '2026-12-24' }, stocks: [{ t: 'AAA' }], market: { vnindex: { date: [] } } };
  const q = new Map([['AAA', { t: 'AAA', price: 50000, chg: 0, chgPct: 0, ind: 'Ngân hàng', stale: false }]]);
  const messages = [];
  const ctx = {
    dataset: () => ds,
    quotes: () => q,
    personal: () => state.data,
    savePersonal: (d) => { state.data = d; return true; },
    message: (m) => messages.push(m),
    storageNote: () => document.createElement('p'),
    syncOn: () => false,
    openTicker() {},
  };
  const tab = mount(el, ctx);
  tab.render();
  return { el, state, messages, tab };
}

test('C4: khi cash > 0, thu gon thanh 1 dong gon + nut Sua (btn ghost), an o nhap', () => {
  const { el } = setup(50000000);
  const summary = byKey(el, 'cash-summary');
  assert.ok(summary, 'phai co dong tom tat data-key="cash-summary"');
  assert.match(textOf(summary), /Tiền mặt chờ mua:\s*50\.000\.000 đ/);

  const editBtn = byKey(el, 'cash-edit');
  assert.ok(editBtn, 'phai co nut Sua data-key="cash-edit"');
  assert.equal(textOf(editBtn), 'Sửa');
  assert.match(editBtn.className, /\bbtn\b/);
  assert.match(editBtn.className, /\bghost\b/);

  assert.equal(byKey(el, 'cash'), undefined, 'khong hien o nhap khi chua bam Sua');
});

test('C4: bam Sua mo o nhap + Luu/Huy; bam Huy thu gon lai va khong doi gia tri', () => {
  const { el, state } = setup(50000000);
  byKey(el, 'cash-edit').fire('click');

  const cashInput = byKey(el, 'cash');
  assert.ok(cashInput, 'bam Sua phai mo o nhap data-key="cash"');
  assert.equal(cashInput.value, '50.000.000');
  assert.ok(byKey(el, 'cash-save'), 'phai co nut Luu');

  const cancelBtn = byKey(el, 'cash-cancel');
  assert.ok(cancelBtn && !cancelBtn.hidden, 'phai co nut Huy dang hien khi cash > 0');
  assert.equal(textOf(cancelBtn), 'Huỷ');

  // Go gia tri sai roi bam Huy -> thu gon lai, giu nguyen 50tr
  cashInput.value = 'abc';
  cancelBtn.fire('click');
  assert.equal(state.data.settings.cash, 50000000);
  assert.equal(byKey(el, 'cash'), undefined, 'sau khi bam Huy phai thu gon lai');
  assert.match(textOf(byKey(el, 'cash-summary')), /50\.000\.000 đ/);
});

test('C4: luu gia tri > 0 tu dong thu gon lai; luu gia tri loi giu nguyen form', () => {
  const { el, state } = setup(50000000);
  byKey(el, 'cash-edit').fire('click');

  const cashInput = byKey(el, 'cash');
  const form = all(el).find((n) => n.tag === 'form' && n.className.includes('pf-cash-row'));

  // Nhap loi -> giu form de sua
  cashInput.value = '-500';
  form.fire('submit');
  assert.equal(state.data.settings.cash, 50000000);
  assert.ok(byKey(el, 'cash'), 'nhap loi khong duoc thu gon');

  // Nhap dung > 0 -> luu va thu gon lai voi so moi
  cashInput.value = '25.000.000';
  form.fire('submit');
  assert.equal(state.data.settings.cash, 25000000);
  assert.equal(byKey(el, 'cash'), undefined, 'sau khi luu > 0 phai tu dong thu gon');
  assert.match(textOf(byKey(el, 'cash-summary')), /Tiền mặt chờ mua:\s*25\.000\.000 đ/);
});

test('C4: khi cash === 0, hien o nhap truc tiep (an nut Huy); luu > 0 thi thu gon; xoa ve 0 thi mo lai o nhap', () => {
  const { el, state } = setup(0);
  const cashInput = byKey(el, 'cash');
  assert.ok(cashInput, 'khi cash === 0 phai hien san o nhap');
  assert.equal(byKey(el, 'cash-summary'), undefined);
  const cancelBtn = byKey(el, 'cash-cancel');
  assert.ok(!cancelBtn || cancelBtn.hidden, 'khi cash === 0 khong hien nut Huy');

  // Nhap 30tr va luu -> tu dong thu gon
  const form = all(el).find((n) => n.tag === 'form' && n.className.includes('pf-cash-row'));
  cashInput.value = '30.000.000';
  form.fire('submit');
  assert.equal(state.data.settings.cash, 30000000);
  assert.equal(byKey(el, 'cash'), undefined);
  assert.match(textOf(byKey(el, 'cash-summary')), /Tiền mặt chờ mua:\s*30\.000\.000 đ/);

  // Bam Sua -> xoa trang -> Luu -> ve cash = 0, hien lai o nhap truc tiep
  byKey(el, 'cash-edit').fire('click');
  const input2 = byKey(el, 'cash');
  input2.value = '';
  const form2 = all(el).find((n) => n.tag === 'form' && n.className.includes('pf-cash-row'));
  form2.fire('submit');
  assert.equal(state.data.settings.cash, 0);
  assert.ok(byKey(el, 'cash'), 'khi xoa ve 0 phai hien lai o nhap truc tiep');
  assert.equal(byKey(el, 'cash-summary'), undefined);
});
