export const decks = { academic: '实用词汇', slang: '生活俚语' };
export const modes = { mixed: '混合学习', ...decks };
export type Deck = keyof typeof decks;
export type Mode = keyof typeof modes;
export type Kind = Mode | 'review' | 'practice';
export type Rating = 'again' | 'hard' | 'good' | 'known' | 'next';
export const labels = { again: '不认识', hard: '模糊', good: '认识', known: '早就会了', next: '已回想' };
export const intervals = [0, 1, 3, 7, 14, 30];
export type Card = {
  text: string;
  ipa: string;
  meaning: string;
  example?: string;
  deck: Deck;
  translation?: string;
  context?: string;
  tip?: string;
  manual?: boolean;
  checked?: boolean;
  expression?: boolean;
  pending?: boolean;
  source?: number;
  legacyPublic?: boolean;
};
export type Entry = { level: number; due: number; seen: number; last?: Rating };
type Day = {
  learned: number;
  reviewed: number;
  speaking?: boolean;
  first?: Record<string, boolean>;
  newKeys?: string[];
  reviews?: string[];
};
export type Batch = {
  kind: Kind;
  keys: string[];
  index: number;
  revealed: boolean;
  at: number;
  answers: Record<string, Rating>;
};
export type Plan = {
  voice?: string;
  auto?: boolean;
  deck: Mode;
  size: number;
  goal: number;
  cursor: number;
  rest?: string;
  stars: string[];
  records: Record<string, Entry>;
  days: Record<string, Day>;
  sessions: Batch[];
  completedPages?: string[];
};
export const storageKey = 'aitalk.study.v3';
export const emptyPlan: Plan = {
  deck: 'mixed',
  size: 5,
  goal: 10,
  cursor: 0,
  stars: [],
  records: {},
  days: {},
  sessions: [],
};
export const cards = new Map<string, Card>();
declare const __MIXED__: Record<Deck, string[][]>;
const mixed = __MIXED__;
declare const __WORD_PAGES__: Record<Deck, string[]>;
declare const __DECK_SIZES__: Record<Mode, number>;
export const sizes = __DECK_SIZES__;
export const dayKey = (date: Date) => date.toDateString();
export const isWeak = (entry?: Entry) => entry?.last === 'again' || entry?.last === 'hard';
export const isFresh = (kind: Kind) => Object.hasOwn(modes, kind);
export const normalize = (s: string) => s.trim().toLowerCase().replaceAll('’', "'").replace(/\s+/g, ' ');
export const active = (plan: Plan) => plan.sessions.find((b) => b.kind === plan.deck || !isFresh(b.kind));
export const restToday = (p: Plan, now: number) => p.rest === dayKey(new Date(now));
export const remaining = (p: Plan, now: number) =>
  Math.max(0, p.goal - (p.days[dayKey(new Date(now))]?.learned || 0));
export function dueKeys(plan: Plan, now: number) {
  return Object.keys(plan.records)
    .filter(
      (key) =>
        cards.has(key) &&
        !cards.get(key).pending &&
        plan.records[key].last !== 'known' &&
        plan.records[key].due <= now,
    )
    .sort((a, b) => plan.records[a].due - plan.records[b].due);
}
export function validCard(c: Card) {
  return (
    c &&
    typeof c.text === 'string' &&
    !!c.text.trim() &&
    typeof c.ipa === 'string' &&
    typeof c.meaning === 'string' &&
    ['example', 'translation', 'context', 'tip'].every(
      (k) => c[k] === undefined || typeof c[k] === 'string',
    ) &&
    ['manual', 'checked', 'expression', 'pending', 'legacyPublic'].every(
      (k) => c[k] === undefined || typeof c[k] === 'boolean',
    ) &&
    Object.hasOwn(decks, c.deck)
  );
}
type Page = [string, Card][];
const pages = new Map<string, Page>();
async function fetchPage(url: string, deck: Deck) {
  if (pages.has(url)) return pages.get(url)!;
  const response = await fetch(url, { signal: AbortSignal.timeout(12000) });
  if (!response.ok) throw Error('Page unavailable');
  const items: Page = await response.json();
  if (
    !Array.isArray(items) ||
    !items.length ||
    !items.every(([k, c]) => k.startsWith(deck + '/') && validCard(c) && c.deck === deck)
  )
    throw Error('Invalid page');
  pages.set(url, items);
  return items;
}
function occupied(plan: Plan) {
  const used = new Set(Object.keys(plan.records));
  for (const b of plan.sessions) if (isFresh(b.kind)) for (const k of b.keys) used.add(k);
  const words = new Set([...used].map((k) => normalize(cards.get(k).text)));
  return { used, words };
}
export function mixedRemaining(plan: Plan) {
  const { used, words } = occupied(plan);
  function available(deck: Deck) {
    return mixed[deck].filter(([id, text]) => !used.has(deck + '/' + id) && !words.has(normalize(text || id)))
      .length;
  }
  let a = available('academic'),
    s = available('slang');
  const session = plan.sessions.find((b) => b.kind === 'mixed');
  const open = session ? session.keys.length - session.index : 0;
  let n = open;
  while ((plan.cursor + n) % 5 === 2 ? s-- > 0 : a-- > 0) n++;
  return n;
}
async function newKeys(plan: Plan, limit: number) {
  const { used, words } = occupied(plan);
  const complete = new Set(plan.completedPages);
  const reserved = new Set<string>();
  const result: Page = [];
  async function* candidates(deck: Deck) {
    const urls = __WORD_PAGES__[deck];
    const relevant = plan.deck === 'mixed' ? urls.slice(0, Math.ceil(mixed[deck].length / 50)) : urls;
    for (const url of relevant) {
      const bookmark = plan.deck === 'mixed' ? 'mixed:' + url : url;
      if (complete.has(url) || complete.has(bookmark)) continue;
      const page = await fetchPage(url, deck);
      if (
        page.every(
          ([k, c]) =>
            plan.records[k] ||
            c.pending ||
            (plan.deck === 'mixed' && (!c.checked || !!c.expression !== (deck === 'slang'))),
        )
      ) {
        complete.add(bookmark);
        continue;
      }
      for (const pair of page) {
        const [k, c] = pair;
        if (used.has(k) || c.pending || words.has(normalize(c.text))) continue;
        if (plan.deck === 'mixed' && (!c.checked || !!c.expression !== (deck === 'slang'))) continue;
        yield pair;
      }
    }
  }
  const streams = { academic: candidates('academic'), slang: candidates('slang') };
  for (let i = 0; i < limit; i++) {
    const deck = plan.deck === 'mixed' ? ((plan.cursor + i) % 5 === 2 ? 'slang' : 'academic') : plan.deck;
    const next = await streams[deck].next();
    if (next.done) break;
    const pair = next.value as [string, Card];
    words.add(normalize(pair[1].text));
    reserved.add(pair[0]);
    result.push(pair);
  }
  // Don't publish partial batches if either deck failed to load.
  for (const [k, c] of result) cards.set(k, c);
  return { keys: [...reserved], completedPages: [...complete] };
}
export function switchBook(plan: Plan, deck: Mode): Plan {
  const existing = plan.sessions.find((b) => b.kind === deck);
  return {
    ...plan,
    deck,
    sessions: existing ? [existing, ...plan.sessions.filter((b) => b !== existing)] : plan.sessions,
  };
}
export function resume(plan: Plan, batch: Batch, now: number): Plan {
  const b = { ...batch, revealed: batch.revealed && now - batch.at < 300000, at: now };
  return { ...plan, sessions: [b, ...plan.sessions.filter((x) => x !== batch)] };
}
export function updateBatch(plan: Plan, batch: Batch, patch: Partial<Batch>): Plan {
  return { ...plan, sessions: plan.sessions.map((b) => (b === batch ? { ...b, ...patch } : b)) };
}
export async function begin(plan: Plan, kind: Kind, now: number, practice?: string[]): Promise<Plan> {
  const open = plan.sessions.find((b) => b.kind === kind);
  if (open && !practice) return resume(plan, open, now);
  let keys: string[],
    completedPages = plan.completedPages;
  if (kind === 'review') keys = dueKeys(plan, now).slice(0, plan.size);
  else if (kind === 'practice')
    keys = [...new Set(practice || [])].filter((k) => cards.has(k) && !cards.get(k).pending);
  else {
    const n = Math.min(plan.size, remaining(plan, now) || plan.size);
    ({ keys, completedPages } = await newKeys({ ...plan, deck: kind }, n));
  }
  if (!keys.length) return plan;
  const b: Batch = { keys, kind, index: 0, revealed: false, at: now, answers: {} };
  return { ...plan, completedPages, sessions: [b, ...plan.sessions] };
}
export function rate(plan: Plan, rating: Rating, now: number): { plan: Plan; finished?: Batch } {
  const b = active(plan);
  if (
    !b ||
    (!b.revealed && rating !== 'known') ||
    (rating === 'known' && !isFresh(b.kind)) ||
    (rating === 'next') !== (b.kind === 'practice')
  )
    return { plan };
  const key = b.keys[b.index];
  const next: Batch = {
    ...b,
    index: b.index + 1,
    revealed: false,
    at: now,
    answers: { ...b.answers, [key]: rating },
  };
  const finished = next.index === next.keys.length ? next : undefined;
  const sessions = plan.sessions.filter((x) => x !== b);
  if (!finished) sessions.unshift(next);
  if (b.kind === 'practice') return { plan: { ...plan, sessions }, finished };
  const day = dayKey(new Date(now));
  const totals = plan.days[day] ?? { learned: 0, reviewed: 0 };
  const level = plan.records[key]?.level ?? 0;
  const newLevel = rating === 'good' ? Math.min(level + 1, 5) : rating === 'hard' ? level : 0;
  const delay = rating === 'again' ? 600000 : rating === 'hard' ? 14400000 : intervals[newLevel] * 86400000;
  const record: Entry = { last: rating, level: newLevel, due: now + delay, seen: now };
  const stats = { ...totals };
  if (b.kind === 'review') {
    stats.reviewed++;
    stats.reviews = [
      ...(totals.reviews ?? []),
      crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-'),
    ];
    stats.first = { ...totals.first, [key]: totals.first?.[key] ?? rating === 'good' };
  } else if (rating !== 'known') {
    stats.learned++;
    stats.newKeys = [...(totals.newKeys ?? []), key];
  }
  return {
    finished,
    plan: {
      ...plan,
      sessions,
      cursor: plan.cursor + Number(b.kind === 'mixed'),
      records: { ...plan.records, [key]: record },
      days: { ...plan.days, [day]: stats },
    },
  };
}
export function restoreKnown(plan: Plan, key: string, now: number): Plan {
  return { ...plan, records: { ...plan.records, [key]: { seen: now, due: now, level: 0 } } };
}
