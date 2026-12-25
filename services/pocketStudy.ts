export type Deck = 'academic' | 'slang';
export const decks = { academic: '学术词汇', slang: '生活俚语' };
export type Card = { text: string; ipa: string; meaning: string; example?: string; deck: Deck };
type RecordEntry = { level: number; due: number; seen: number };
type Batch = { keys: string[]; index: number; review: boolean; revealed: boolean };
export type Plan = {
  completedPages?: string[];
  voice?: string;
  deck: Deck;
  size: number;
  stars: string[];
  records: Record<string, RecordEntry>;
  days: Record<string, { learned: number; reviewed: number; speaking?: boolean }>;
  batch?: Batch;
  paused?: Batch;
  otherBook?: Batch;
};

export const storageKey = 'aitalk.study.v2';
export const emptyPlan: Plan = { deck: 'academic', size: 5, stars: [], records: {}, days: {} };
export const cards = new Map<string, Card>();
declare const __WORD_PAGES__: Record<Deck, string[]>;
declare const __DECK_SIZES__: Record<Deck, number>;
export const sizes = __DECK_SIZES__;
const pages = new Map<string, [string, Card][]>();

async function newKeys(plan: Plan) {
  const keys: string[] = [];
  for (const url of __WORD_PAGES__[plan.deck]) {
    if (plan.completedPages?.includes(url)) continue;
    let page = pages.get(url);
    if (!page) {
      const response = await fetch(url, { signal: AbortSignal.timeout(12000) });
      if (!response.ok) throw Error('Word page unavailable');
      page = await response.json();
      if (!Array.isArray(page) || !page.every(([k, c]) => k.startsWith(plan.deck + '/') && validCard(c))) {
        throw Error('Invalid word page');
      }
      pages.set(url, page);
    }
    for (const [key, item] of page) {
      if (plan.records[key]) continue;
      cards.set(key, item);
      keys.push(key);
      if (keys.length >= plan.size) return keys;
    }
  }
  return keys;
}
export const dayKey = (date: Date) => date.toDateString();

export function dueKeys(plan: Plan, now: number) {
  return Object.keys(plan.records)
    .filter((key) => cards.has(key) && plan.records[key].due <= now)
    .sort((a, b) => plan.records[a].due - plan.records[b].due);
}

// Two books, one shared review queue. Switching books keeps both bookmarks.
export function switchBook(plan: Plan, deck: Deck): Plan {
  if (plan.deck === deck) return plan;
  if (plan.batch?.review) {
    return { ...plan, deck, paused: plan.otherBook, otherBook: plan.paused };
  }
  return {
    ...plan,
    deck,
    otherBook: plan.batch,
    batch: plan.otherBook || plan.paused,
    paused: plan.otherBook ? plan.paused : undefined,
  };
}

export async function begin(plan: Plan, review: boolean, now: number): Promise<Plan> {
  if (plan.batch?.review === review) return plan;
  if (plan.paused?.review === review) return { ...plan, batch: plan.paused, paused: plan.batch };
  const available = review ? dueKeys(plan, now) : await newKeys(plan);
  const keys = available.slice(0, plan.size);
  if (!keys.length) return plan;
  const completedPages = new Set(plan.completedPages);
  for (const [url, page] of pages) {
    if (page.every(([key]) => plan.records[key])) completedPages.add(url);
  }
  return {
    ...plan,
    completedPages: [...completedPages],
    paused: plan.batch,
    batch: { keys, index: 0, review, revealed: false },
  };
}

export function validCard(value: Card) {
  return (
    value &&
    typeof value.text === 'string' &&
    !!value.text.trim() &&
    typeof value.ipa === 'string' &&
    typeof value.meaning === 'string' &&
    (value.example === undefined || typeof value.example === 'string') &&
    Object.hasOwn(decks, value.deck)
  );
}

export function rate(plan: Plan, remembered: boolean, now: number): Plan {
  const batch = plan.batch;
  if (!batch?.revealed) return plan;
  const key = batch.keys[batch.index];
  const day = dayKey(new Date(now));
  const totals = plan.days[day] ?? { learned: 0, reviewed: 0 };
  const field = batch.review ? 'reviewed' : 'learned';
  const level = remembered ? Math.min((plan.records[key]?.level ?? 0) + 1, 5) : 0;
  const dueDate = new Date(now);
  if (level === 0) dueDate.setMinutes(dueDate.getMinutes() + 10);
  else {
    dueDate.setDate(dueDate.getDate() + [0, 1, 3, 7, 14, 30][level]);
    dueDate.setHours(0, 0, 0, 0);
  }
  const index = batch.index + 1;
  return {
    ...plan,
    batch: index < batch.keys.length ? { ...batch, index, revealed: false } : plan.paused,
    paused: index < batch.keys.length ? plan.paused : undefined,
    records: { ...plan.records, [key]: { level, due: dueDate.getTime(), seen: now } },
    days: { ...plan.days, [day]: { ...totals, [field]: totals[field] + 1 } },
  };
}
