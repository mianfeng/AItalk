import { emptyPlan, isFresh, type Batch, type Plan } from './pocketStudy';
import { validate, type Snapshot } from './studyStorage';

export type Remote = { revision: string; generation: string; snapshot: Snapshot };
export type Cache = Remote & { base?: Plan; checkedAt: number };
export const accountKey = (uid: string) => 'wayword.account.' + uid;
export function cleanCopy(s: Snapshot): Snapshot {
  const { voice, auto, completedPages, ...plan } = s.plan;
  return validate({ version: 3, plan, items: s.items });
}
export function withDevice(s: Snapshot, device: Plan): Snapshot {
  const clean = cleanCopy(s);
  return { ...clean, plan: { ...clean.plan, voice: device.voice, auto: device.auto } };
}
export function fresh(): Snapshot {
  return { version: 3, plan: { ...emptyPlan }, items: [] };
}
export function cached(raw: string): Cache {
  const c: Cache = JSON.parse(raw);
  if (!c?.revision || !c.generation || !Number.isFinite(c.checkedAt)) throw Error('Invalid cache');
  validate(c.snapshot);
  return c;
}
function union(a: string[] = [], b: string[] = []) {
  return [...new Set([...a, ...b])];
}
function mergeDays(a: Plan, b: Plan) {
  const days = { ...b.days };
  for (const [date, d] of Object.entries(a.days)) {
    const r = b.days[date];
    if (!r) {
      days[date] = d;
      continue;
    }
    const newKeys = union(d.newKeys, r.newKeys),
      reviews = union(d.reviews, r.reviews);
    // Older backups only have counters. Keep the shared historical total once.
    days[date] = {
      newKeys,
      reviews,
      learned:
        newKeys.length +
        Math.max(0, d.learned - (d.newKeys?.length ?? 0), r.learned - (r.newKeys?.length ?? 0)),
      reviewed:
        reviews.length +
        Math.max(0, d.reviewed - (d.reviews?.length ?? 0), r.reviewed - (r.reviews?.length ?? 0)),
      first: { ...d.first, ...r.first },
      speaking: d.speaking || r.speaking,
    };
  }
  return days;
}
function sameBatch(a?: Batch, b?: Batch) {
  return (
    a === b ||
    (!!a &&
      !!b &&
      a.index === b.index &&
      a.at === b.at &&
      a.revealed === b.revealed &&
      a.keys.join('\n') === b.keys.join('\n'))
  );
}
function mergeSessions(base: Plan, a: Plan, b: Plan, records: Plan['records']) {
  const chosen: Batch[] = [];
  for (const kind of new Set([...a.sessions, ...b.sessions].map((s) => s.kind))) {
    const find = (p: Plan) => p.sessions.find((s) => s.kind === kind);
    const prior = find(base),
      local = find(a),
      remote = find(b);
    const x = sameBatch(local, prior)
      ? remote
      : sameBatch(remote, prior)
        ? local
        : !local || !remote
          ? local || remote
          : local.at > remote.at
            ? local
            : remote;
    if (!x) continue;
    if (prior && (!local || !remote) && x.keys.join('\n') === prior.keys.join('\n') && x.index <= prior.index)
      continue;
    chosen.push(x);
  }
  chosen.sort((x, y) => y.at - x.at);
  const reserved = new Set<string>();
  const batches: Batch[] = [];
  for (const x of chosen) {
    const left = x.keys.slice(x.index).filter((k) => {
      if (isFresh(x.kind)) {
        if (records[k] || reserved.has(k)) return false;
        reserved.add(k);
      }
      if (x.kind === 'review' && (!records[k] || records[k].last === 'known' || records[k].due > x.at))
        return false;
      return true;
    });
    if (left.length)
      batches.push({
        ...x,
        keys: [...x.keys.slice(0, x.index), ...left],
        revealed: x.revealed && left[0] === x.keys[x.index],
      });
  }
  return batches;
}

// A common ancestor distinguishes un-starring a word from never seeing it.
// Conflicting answers use the most recent formal rating. Never merge across resets.
export function merge(base: Plan, local: Snapshot, remote: Snapshot): Snapshot {
  const a = local.plan,
    b = remote.plan;
  const records = { ...b.records };
  const items = new Map(remote.items);
  const localItems = new Map(local.items);
  for (const [key, c] of local.items) if (!items.has(key)) items.set(key, c);
  for (const k of union(Object.keys(a.records), Object.keys(base.records))) {
    const current = a.records[k],
      old = base.records[k],
      other = b.records[k];
    if (!current && old && other?.seen === old.seen) {
      delete records[k];
      continue;
    }
    if (!current || current.seen === old?.seen) continue;
    if (!other || other.seen === old?.seen || current.seen > other.seen) {
      records[k] = current;
      items.set(k, localItems.get(k)!);
    }
  }
  const before = new Set(base.stars),
    here = new Set(a.stars),
    there = new Set(b.stars);
  const stars = union(a.stars, b.stars).filter((k) => !before.has(k) || (here.has(k) && there.has(k)));
  const sessions = mergeSessions(base, a, b, records);
  const keys = new Set([...Object.keys(records), ...stars, ...sessions.flatMap((s) => s.keys)]);
  const plan: Plan = {
    deck: a.deck === base.deck ? b.deck : a.deck,
    goal: a.goal === base.goal ? b.goal : a.goal,
    size: a.size === base.size ? b.size : a.size,
    rest: a.rest === base.rest ? b.rest : a.rest,
    cursor: Math.max(a.cursor, b.cursor),
    days: mergeDays(a, b),
    sessions,
    records,
    stars,
  };
  return validate({ version: 3, plan, items: Array.from(keys, (k) => [k, items.get(k)!]) });
}
