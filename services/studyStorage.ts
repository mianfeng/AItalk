import {
  cards,
  dayKey,
  decks,
  modes,
  labels,
  emptyPlan,
  storageKey,
  validCard,
  type Card,
  type Plan,
  type Batch,
} from './pocketStudy';
import type { DailyStats, VocabularyItem } from '../types';
export type Snapshot = { version: 3; plan: Plan; items: [string, Card][] };
function requireValid(condition: unknown): asserts condition {
  if (!condition) throw Error('无法识别的学习记录');
}
const count = (n: number) => Number.isInteger(n) && n >= 0;
const dictionary = (o: unknown) => o && typeof o === 'object' && !Array.isArray(o);

export function validate(snapshot: Snapshot) {
  const { plan, items } = snapshot;
  requireValid(
    snapshot.version === 3 &&
      Array.isArray(items) &&
      plan &&
      Object.hasOwn(modes, plan.deck) &&
      [3, 5, 10].includes(plan.size) &&
      [5, 6, 10, 15, 20].includes(plan.goal) &&
      count(plan.cursor) &&
      Array.isArray(plan.stars) &&
      dictionary(plan.days) &&
      dictionary(plan.records) &&
      Array.isArray(plan.sessions) &&
      (plan.voice === undefined || typeof plan.voice === 'string') &&
      (plan.auto === undefined || typeof plan.auto === 'boolean') &&
      (plan.rest === undefined || typeof plan.rest === 'string') &&
      (!plan.completedPages ||
        (Array.isArray(plan.completedPages) && plan.completedPages.every((s) => typeof s === 'string'))),
  );
  const keys = new Set<string>();
  for (const [key, c] of items) {
    requireValid(
      typeof c?.deck === 'string' &&
        validCard(c) &&
        typeof key === 'string' &&
        key.startsWith(c.deck + '/') &&
        !keys.has(key),
    );
    keys.add(key);
  }
  for (const [key, r] of Object.entries(plan.records))
    requireValid(
      keys.has(key) &&
        count(r.level) &&
        r.level <= 5 &&
        Number.isFinite(r.seen) &&
        Number.isFinite(r.due) &&
        (r.last === undefined || ['again', 'hard', 'good', 'known'].includes(r.last)),
    );
  for (const d of Object.values(plan.days))
    requireValid(
      count(d.learned) &&
        count(d.reviewed) &&
        [d.newKeys, d.reviews].every(
          (a) => a === undefined || (Array.isArray(a) && a.every((k) => typeof k === 'string')),
        ) &&
        (!d.first || (dictionary(d.first) && Object.values(d.first).every((x) => typeof x === 'boolean'))),
    );
  requireValid(typeof plan.deck === 'string' && plan.stars.every((k) => keys.has(k)));
  const fresh = new Set<string>();
  for (const b of plan.sessions) {
    requireValid(
      typeof b.kind === 'string' &&
        (Object.hasOwn(modes, b.kind) || ['practice', 'review'].includes(b.kind)) &&
        typeof b.revealed === 'boolean' &&
        Number.isFinite(b.at) &&
        Array.isArray(b.keys) &&
        count(b.index) &&
        b.index < b.keys.length &&
        new Set(b.keys).size === b.keys.length &&
        b.keys.every((k) => keys.has(k)) &&
        dictionary(b.answers) &&
        Object.entries(b.answers).every(
          ([k, v]) => b.keys.slice(0, b.index).includes(k) && Object.hasOwn(labels, v),
        ),
    );
    if (b.kind === 'review') requireValid(b.keys.every((k) => !!plan.records[k]));
    if (Object.hasOwn(modes, b.kind))
      for (const k of b.keys.slice(b.index)) {
        requireValid(!fresh.has(k) && !plan.records[k]);
        fresh.add(k);
      }
  }
  return snapshot;
}
function legacy(vocab: VocabularyItem[], history: Record<string, DailyStats>, voice = ''): Snapshot {
  requireValid(Array.isArray(vocab) && dictionary(history));
  const plan: Plan = { ...emptyPlan, records: {}, stars: [], days: {}, voice };
  const items: Snapshot['items'] = [];
  for (const v of vocab) {
    const deck = v.extra_info?.includes('俚语') || v.id?.startsWith('local-slang-') ? 'slang' : 'academic';
    const base = deck + '/' + v.text.trim().toLowerCase();
    const key = plan.records[base] ? base + '/legacy-' + items.length : base;
    items.push([
      key,
      {
        text: v.text,
        manual: v.id?.startsWith('manual-') || undefined,
        legacyPublic: v.id?.startsWith('local-') || undefined,
        tip: v.id?.startsWith('manual-') ? v.extra_info : undefined,
        translation: v.example_zh || undefined,
        deck,
        ipa: v.pronunciation || '',
        meaning: v.translation || v.definition || '',
        example: v.example === 'No example provided.' ? undefined : v.example,
      },
    ]);
    plan.records[key] = {
      seen: v.lastReviewed ?? v.addedAt ?? 0,
      due: v.nextReviewAt ?? 0,
      level: Math.min(5, Math.max(0, v.masteryLevel ?? 0)),
    };
    if (v.saved !== false) plan.stars.push(key);
  }
  for (const [key, stats] of Object.entries(history)) {
    plan.days[key] = {
      learned: stats.itemsLearned ?? 0,
      reviewed: stats.itemsReviewed ?? 0,
      speaking: stats.completedSpeaking,
    };
  }
  return validate({ version: 3, plan, items });
}

type OldBatch = Pick<Batch, 'keys' | 'index' | 'revealed'> & { review: boolean };
function upgrade(data: {
  items: Snapshot['items'];
  plan: Plan & { batch?: OldBatch; paused?: OldBatch; otherBook?: OldBatch };
}) {
  const { batch, paused, otherBook, completedPages, ...old } = data.plan;
  requireValid(Object.hasOwn(decks, old.deck));
  const map = new Map(data.items);
  const sessions: Batch[] = [];
  for (const b of [batch, paused, otherBook]) {
    if (!b) continue;
    requireValid(typeof b.review === 'boolean');
    const kind = b.review ? 'review' : map.get(b.keys[b.index])?.deck;
    sessions.push({ ...b, kind, at: 0, answers: {} });
  }
  return validate({
    version: 3,
    plan: { ...old, sessions, goal: old.size * 2, cursor: 0 },
    items: data.items,
  });
}
export function serialize(plan: Plan) {
  const keys = new Set([
    ...Object.keys(plan.records),
    ...plan.stars,
    ...plan.sessions.flatMap((b) => b.keys),
  ]);
  const items: Snapshot['items'] = Array.from(keys, (k) => [k, cards.get(k)]);
  return JSON.stringify(validate({ version: 3, plan, items }));
}
export function parseBackup(text: string): Snapshot {
  const data = JSON.parse(text);
  if (data.version === 3) return validate(data);
  if (data.version === 2) return upgrade(data);
  requireValid((data.version === 1 || data.version === undefined) && data.dailyStats);
  return legacy(data.vocabList, { [data.dailyStats.date || dayKey(new Date())]: data.dailyStats });
}
export function activate(data: Snapshot) {
  cards.clear();
  for (const [key, c] of data.items) cards.set(key, c);
  return data.plan;
}
export function readPlan() {
  const raw = localStorage.getItem(storageKey) ?? localStorage.getItem('aitalk.study.v2');
  if (raw !== null) return activate(parseBackup(raw));
  const words = localStorage.getItem('lingua_vocab');
  const history = localStorage.getItem('lingua_stats_history');
  if (!words && !history)
    return activate({
      version: 3,
      items: [],
      plan: { ...emptyPlan, voice: localStorage.getItem('lingua_voice_uri') || '' },
    });
  return activate(
    legacy(
      JSON.parse(words || '[]'),
      JSON.parse(history || '{}'),
      localStorage.getItem('lingua_voice_uri') || '',
    ),
  );
}

// Static update packs are partitioned locally. Never send words or learning records.
declare const __UPDATES__: Record<string, string>;
export async function refreshCards() {
  const old = [...cards].filter(([, c]) => !c.source && !c.manual);
  const urls = new Set(
    old.map(([k]) => __UPDATES__[k.slice(0, k.indexOf('/') + 2).toLowerCase()]).filter(Boolean),
  );
  const same = (a: Card, b: Card) =>
    ['text', 'meaning', 'ipa', 'example', 'deck'].every((k) => (a[k] ?? '') === (b[k] ?? ''));
  const patches = new Map<string, Card>();
  for (const url of urls) {
    const res = await fetch(url, { signal: AbortSignal.timeout(12000) });
    if (!res.ok) throw Error('Update unavailable');
    const updates: [string, Card, Card, Card[]][] = await res.json();
    for (const [key, base, c, aliases] of updates) {
      if (!validCard(c)) throw Error('Invalid update');
      const saved = cards.get(key);
      if (saved && !saved.source && !saved.manual && same(saved, base)) patches.set(key, c);
      for (const alias of aliases) {
        const oldKey = alias.deck + '/' + alias.text.toLowerCase();
        const entry = cards.get(oldKey);
        if (entry?.legacyPublic && same(entry, alias)) patches.set(oldKey, c);
      }
    }
  }
  let changed = false;
  for (const [key, previous] of old) {
    if (cards.get(key) !== previous) continue;
    const next = patches.get(key);
    // Preserve anything with different personal content, including homonyms.
    cards.set(key, next || { ...previous, source: 3 });
    changed = true;
  }
  return changed;
}
