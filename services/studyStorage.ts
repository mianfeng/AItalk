import { cards, dayKey, decks, emptyPlan, storageKey, validCard, type Card, type Plan } from './pocketStudy';
import type { DailyStats, VocabularyItem } from '../types';

type Snapshot = { version: 2; plan: Plan; items: [string, Card][] };
function requireValid(condition: unknown): asserts condition {
  if (!condition) throw Error('无法识别的学习记录');
}
const count = (n: number) => Number.isInteger(n) && n >= 0;
const dictionary = (o: unknown) => o && typeof o === 'object' && !Array.isArray(o);

function validate(snapshot: Snapshot) {
  const { plan, items } = snapshot;
  requireValid(
    snapshot.version === 2 &&
      Array.isArray(items) &&
      plan &&
      Object.hasOwn(decks, plan.deck) &&
      [3, 5, 10].includes(plan.size) &&
      Array.isArray(plan.stars) &&
      dictionary(plan.days) &&
      dictionary(plan.records) &&
      (!plan.voice || typeof plan.voice === 'string') &&
      (plan.completedPages === undefined ||
        (Array.isArray(plan.completedPages) && plan.completedPages.every((p) => typeof p === 'string'))),
  );
  const keys = new Set<string>();
  for (const [key, item] of items) {
    requireValid(
      validCard(item) && typeof key === 'string' && key.startsWith(item.deck + '/') && !keys.has(key),
    );
    keys.add(key);
  }
  for (const [key, item] of Object.entries(plan.records)) {
    requireValid(
      keys.has(key) &&
        count(item.level) &&
        item.level <= 5 &&
        Number.isFinite(item.seen) &&
        Number.isFinite(item.due),
    );
  }
  for (const totals of Object.values(plan.days))
    requireValid(count(totals.learned) && count(totals.reviewed));
  requireValid(plan.stars.every((key) => keys.has(key)));
  for (const batch of [plan.batch, plan.paused, plan.otherBook]) {
    if (!batch) continue;
    requireValid(
      typeof batch.review === 'boolean' &&
        typeof batch.revealed === 'boolean' &&
        Array.isArray(batch.keys) &&
        count(batch.index) &&
        batch.index < batch.keys.length &&
        batch.keys.every((key) => keys.has(key)),
    );
  }
  return snapshot;
}

// Convert on read. The original keys remain untouched, even after a restore.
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
        deck,
        ipa: v.pronunciation || '',
        meaning: v.translation || v.definition || '',
        example: v.example === 'No example provided.' ? undefined : v.example,
      },
    ]);
    plan.records[key] = {
      seen: v.lastReviewed ?? v.addedAt ?? 0,
      due: v.nextReviewAt ?? 0,
      level: v.masteryLevel ?? 0,
    };
    if (v.saved !== false) plan.stars.push(key);
  }
  for (const [key, stats] of Object.entries(history)) {
    plan.days[key] = {
      learned: stats.itemsLearned,
      reviewed: stats.itemsReviewed,
      speaking: stats.completedSpeaking,
    };
  }
  return validate({ version: 2, plan, items });
}

export function serialize(plan: Plan) {
  const keys = new Set([
    ...Object.keys(plan.records),
    ...plan.stars,
    ...(plan.batch?.keys ?? []),
    ...(plan.paused?.keys ?? []),
    ...(plan.otherBook?.keys ?? []),
  ]);
  const items = Array.from(keys, (key) => [key, cards.get(key)] as [string, Card]);
  return JSON.stringify(validate({ version: 2, plan, items }));
}

export function parseBackup(text: string): Snapshot {
  const data = JSON.parse(text);
  if (data.version === 2) return validate(data);
  requireValid((data.version === 1 || data.version === undefined) && data.dailyStats);
  return legacy(data.vocabList, { [data.dailyStats.date || dayKey(new Date())]: data.dailyStats });
}

export function activate(data: Snapshot) {
  cards.clear();
  for (const [key, item] of data.items) cards.set(key, item);
  return data.plan;
}

export function readPlan() {
  const raw = localStorage.getItem(storageKey);
  if (raw !== null) return activate(parseBackup(raw));
  return activate(
    legacy(
      JSON.parse(localStorage.getItem('lingua_vocab') ?? '[]'),
      JSON.parse(localStorage.getItem('lingua_stats_history') ?? '{}'),
      localStorage.getItem('lingua_voice_uri') || '',
    ),
  );
}
