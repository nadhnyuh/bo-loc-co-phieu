// Pure merge of two lists of saved filters (this device and the Gist). No storage, no network.
// A list is { presets: [{ id, name, base, conditions, updatedAt? }], deleted: [{ id, deletedAt }] }.
import { PRESETS, validPreset, stripRemoved } from '../screener/model.js';
import { cleanPreset, newId, isBuiltinId, builtinName, labelOf, MAX_NAME, TOMBSTONE_MS, RESERVED_NAMES } from './presets.js';

export { TOMBSTONE_MS };

const isObj = (x) => Boolean(x) && typeof x === 'object' && !Array.isArray(x);
const stamp = (p) => p.updatedAt ?? 0;

function stable(x) {
  if (Array.isArray(x)) return `[${x.map(stable).join(',')}]`;
  if (isObj(x)) return `{${Object.keys(x).sort().map((k) => `${JSON.stringify(k)}:${stable(x[k])}`).join(',')}}`;
  return JSON.stringify(x);
}
const content = (p) => stable({ name: p.name, base: p.base, conditions: p.conditions, ...(p.label ? { label: p.label } : {}) });

// Order-independent text of a list; two lists with the same filters and tombstones give the same text.
export function canonical({ presets, deleted }) {
  const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  return stable({ presets: [...presets].sort(byId), deleted: [...deleted].sort(byId) });
}

// Valid sets only (same rules as an import), tombstones inside the retention window. -> { presets, deleted, dropped }
function normalize(data, now) {
  let dropped = 0;
  const presets = [];
  for (const raw of Array.isArray(data?.presets) ? data.presets : []) {
    if (!isObj(raw) || typeof raw.id !== 'string' || !raw.id || !Array.isArray(raw.conditions) || !isObj(raw.base) || !Array.isArray(raw.base.exchanges) || typeof raw.name !== 'string') { dropped++; continue; }
    const p = { ...raw, conditions: stripRemoved(raw.conditions).conditions };
    if (!validPreset(p)) { dropped++; continue; }
    const out = { id: raw.id, ...cleanPreset(p) };
    if (isBuiltinId(raw.id)) { // an edited built-in set keeps the built-in's name; the user's name for it is the label
      out.name = builtinName(raw.id);
      const label = labelOf(raw);
      if (label) out.label = label;
    }
    if (Number.isFinite(raw.updatedAt)) out.updatedAt = raw.updatedAt;
    presets.push(out);
  }
  const deleted = [];
  for (const t of Array.isArray(data?.deleted) ? data.deleted : []) {
    if (isObj(t) && typeof t.id === 'string' && Number.isFinite(t.deletedAt) && now - t.deletedAt <= TOMBSTONE_MS) deleted.push({ id: t.id, deletedAt: t.deletedAt });
  }
  return { presets, deleted, dropped };
}

// Same id on both sides: the newer updatedAt wins (none counts as 0); on a tie the same side wins on every device.
function pick(l, r) {
  if (content(l) === content(r)) return stamp(l) >= stamp(r) ? l : r;
  if (stamp(l) !== stamp(r)) return stamp(l) > stamp(r) ? l : r;
  if (Boolean(l.label) !== Boolean(r.label)) return l.label ? l : r; // an older page synced it and lost the label
  return content(l) > content(r) ? l : r;
}

const nameFor = (taken, name) => {
  if (!taken.has(name)) return name;
  for (let n = 2; ; n++) {
    const suffix = ` (${n})`;
    const cand = name.slice(0, MAX_NAME - suffix.length) + suffix;
    if (!taken.has(cand)) return cand;
  }
};

export function mergeData(local, remote, { now = Date.now() } = {}) {
  const L = normalize(local, now);
  const R = normalize(remote, now);
  const tombs = new Map();
  for (const t of [...L.deleted, ...R.deleted]) if (!tombs.has(t.id) || tombs.get(t.id) < t.deletedAt) tombs.set(t.id, t.deletedAt);
  // A tombstone beats a set unless the set was edited after the deletion.
  const alive = (p) => {
    const t = tombs.get(p.id);
    if (t === undefined) return true;
    if (stamp(p) > t) { tombs.delete(p.id); return true; }
    return false;
  };
  const lById = new Map(L.presets.filter(alive).map((p) => [p.id, p]));
  const rById = new Map(R.presets.filter(alive).map((p) => [p.id, p]));

  const out = [];
  const used = new Set([...lById.keys(), ...rById.keys()]);
  for (const id of [...lById.keys(), ...[...rById.keys()].filter((k) => !lById.has(k))]) {
    const l = lById.get(id);
    const r = rById.get(id);
    if (l && r && content(l) !== content(r) && (l.updatedAt === undefined || r.updatedAt === undefined)) {
      // Old ids (u1, u2…) can collide across devices with unrelated content. If either copy is unstamped, a stamp must not
      // beat it: keep both, the gist's copy keeps the id, this device's copy gets a new one.
      out.push(r);
      const fresh = newId([...used]);
      used.add(fresh);
      out.push({ ...l, id: fresh });
    } else out.push(l && r ? pick(l, r) : (l ?? r));
  }

  // Same name twice: the one that won later (newer, then by id) gets " (2)", " (3)"…
  const taken = new Set(RESERVED_NAMES);
  const rename = new Map();
  const order = [...out].sort((a, b) => stamp(a) - stamp(b) || (a.id < b.id ? -1 : 1));
  // A built-in set's own name is meant to equal the built-in's; the label the user gave it counts, and goes first.
  for (const p of [...order.filter((x) => isBuiltinId(x.id) && x.label), ...order.filter((x) => !isBuiltinId(x.id))]) {
    const cur = p.label ?? p.name;
    const name = nameFor(taken, cur);
    taken.add(name);
    if (name !== cur) rename.set(p.id, name);
  }
  // An unstamped set is an old one that has now been synced: stamp it 1 so both sides carry a stamp from here on,
  // later edits follow "newer wins" and the same id never produces a duplicate again.
  const presets = out.map((p) => {
    const q = rename.has(p.id) ? { ...p, [p.label ? 'label' : 'name']: rename.get(p.id) } : p;
    return q.updatedAt === undefined ? { ...q, updatedAt: 1 } : q;
  });
  const deleted = [...tombs].map(([id, deletedAt]) => ({ id, deletedAt })).sort((a, b) => (a.id < b.id ? -1 : 1));
  return { presets, deleted, dropped: L.dropped + R.dropped };
}

// What a sync round should do. `remote` null means the pull failed or has not happened: nothing is pushed.
// -> { merged, changedLocal, push }
export function planSync(local, remote, { now = Date.now() } = {}) {
  if (remote == null) return { push: false, merged: null, changedLocal: false };
  const merged = mergeData(local, remote, { now });
  const L = normalize(local, now);
  const R = normalize(remote, now);
  const text = canonical(merged);
  const changedLocal = L.dropped > 0 || text !== canonical(L);
  const wipes = merged.presets.length === 0 && merged.deleted.length === 0 && R.presets.length > 0;
  const push = !wipes && (R.dropped > 0 || text !== canonical(R));
  return { merged: { presets: merged.presets, deleted: merged.deleted }, changedLocal, push };
}
