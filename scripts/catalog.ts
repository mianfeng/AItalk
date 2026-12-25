import expressions from '../services/data/expressions.json';
import { core, enrich } from '../services/data/academicEdits';
import { RAW_ACADEMIC_DATA } from '../services/data/academicData';
import { RAW_SLANG_DATA } from '../services/data/slangData';

import { createHash } from 'node:crypto';
import type { Plugin } from 'vite';
import type { Card } from '../services/pocketStudy';

const cards = new Map<string, Card>();
function add(card: Card) {
  const key = card.deck + '/' + card.text.trim().toLowerCase();
  const existing = cards.get(key);
  if (!existing) cards.set(key, card);
  else if (existing.meaning !== card.meaning) existing.meaning += '\n' + card.meaning;
}

for (const { text, definition, example } of RAW_ACADEMIC_DATA) {
  const sound = definition.match(/\[(.*?)\]/)?.[1];
  const meaning = definition
    .replace(/__.*?__|\[.*?\]/g, '')
    .replace(/[ \t]+/g, ' ')
    .trim();
  add({ text, ipa: sound ? '/' + sound + '/' : '', meaning, example, deck: 'academic' });
}
// These source rows have the gloss embedded in the headword instead of translation.
const glosses = new Map([
  ['YMMV', 'Your Mileage May Vary 的缩写，表示因人而异。'],
  ['the grass seems to be greener on the other side', '总觉得别人过得更好。'],
  ['SO', 'significant other 的缩写，指伴侣、另一半。'],
  ['be OCD about…', '口语中指对某事格外挑剔或讲究。'],
  ['IIRC', 'If I Recall Correctly 的缩写，表示如果我没记错的话。'],
  ['LLM', 'Large Language Model 的缩写，大语言模型。'],
  ['life on-the-go', '忙碌奔波的生活。'],
  ['be big on', '非常喜欢或热衷于。'],
  ['fit into', '融入某个群体或环境。'],
  ['go with the flow', '顺其自然，随遇而安。'],
  ['out of line', '言行越界，不合规矩。'],
]);
for (const raw of RAW_SLANG_DATA) {
  // Strip source index markers without treating English articles as metadata.
  const text = raw.text
    .replace(/\s+(?:[A-HJ-Z]|I(?= -))(?:\s+.*)?$/s, '')
    .replace(/\s+k$/, '')
    .trim();
  add({ text, ipa: raw.pronunciation || '', meaning: raw.translation || glosses.get(text), deck: 'slang' });
}
// Keep the v2 IDs for corrected words. These are also the lookup keys for legacy snapshots.
const baseline = new Map([...cards].map(([key, c]) => [key, { ...c }]));
// Reproduce v1 display fields for matching old cards locally. A truncated
// headword alone is not evidence that a learner meant a particular phrase.
const legacy = new Map<string, Card[]>();
function oldForm(id: string, c: Card) {
  const items = legacy.get(id) ?? [];
  items.push(c);
  legacy.set(id, items);
}
for (const c of baseline.values()) {
  if (c.deck === 'academic')
    oldForm('academic/' + c.text.toLowerCase(), { ...c, meaning: c.meaning.replace(/^[a-z]+\.\s*/, '') });
}
for (const raw of RAW_SLANG_DATA) {
  const text = raw.text
    .replace(/[…\.]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\s+[A-Z]\s+.*$/i, '')
    .replace(/\s+[a-z]$/, '')
    .trim();
  const original = raw.text
    .replace(/\s+(?:[A-HJ-Z]|I(?= -))(?:\s+.*)?$/s, '')
    .replace(/\s+k$/, '')
    .trim();
  oldForm('slang/' + original.toLowerCase(), {
    deck: 'slang',
    text,
    ipa: raw.pronunciation || '',
    meaning: raw.translation || raw.definition || '',
  });
}
const preferred = [
  'good call',
  'circle back',
  'at nine sharp',
  'read between the lines',
  'take a cue from',
  'on a roll',
  'touch base',
  'hit the nail on the head',
  'get up to speed',
  'keep me in the loop',
  'chime in',
  'rule out',
  'bear with me',
  'in one go',
  'out of the blue',
  'up in the air',
  'get back on track',
  'in the same vein',
  'pick up the slack',
  'go the extra mile',
  'reinvent the wheel',
  'a narrow window',
  'low-hanging fruit',
  'read the room',
  'stay the course',
  'spot on',
  'sweet spot',
  'hone your skills',
  'social cues',
  'let it slide',
  'such a steal',
  'life is throwing curveballs',
  'adulting is hard',
  'bite the bullet',
  'coin flip',
  'not my crowd',
  'travel on a shoestring',
  'off the beaten path',
  'slack off',
  'good egg',
  'a leg of',
  'big cheese',
  'rummage about',
  'egg on one’s face',
  'pig out',
  'take the cake',
  'worth your salt',
  'wallow in self-pity',
  'cry over spilled milk',
  'sour note',
  'staples of',
  'get jumbled up',
  'sliding doors moment',
  'dust bunnies',
  'friend zone',
  'see each other',
  'low on spoons',
  'rig up',
  'no shade',
  'cook up',
  'salt of the Earth',
  'chew the fat',
  'teenage sweetheart',
  'no half-measures',
  'trauma dump on',
];

for (const [key, c] of baseline) {
  if (c.deck === 'academic') {
    cards.set(key, enrich(c));
  } else {
    const entry = expressions[c.text];
    if (!entry) throw Error('Missing usage: ' + c.text);
    cards.set(key, { ...entry, checked: preferred.includes(entry.text), source: 3, deck: 'slang' });
  }
}
const order = [
  ...new Set([
    ...Object.keys(core).map((w) => 'academic/' + w.toLowerCase()),
    ...preferred.map((t) => [...cards].find(([, c]) => c.deck === 'slang' && c.text === t)?.[0]),
    ...cards.keys(),
  ]),
];
for (const key of order) {
  const c = cards.get(key);
  if (
    !c ||
    !c.ipa ||
    !c.example ||
    !/[\u4e00-\u9fff]/.test(c.meaning) ||
    (c.deck === 'slang' && (!c.translation || !c.context))
  )
    throw Error('Incomplete study card ' + key);
}

// Only the short page manifest enters the app. Dev and production use identical JSON.
export function catalog(): Plugin {
  const files = new Map<string, string>();
  const updates: Record<string, string> = {};
  const buckets = new Map<string, unknown[]>();
  for (const [key, c] of baseline) {
    const prefix = key.slice(0, key.indexOf('/') + 2);
    const bucket = buckets.get(prefix) ?? [];
    const variants = (legacy.get(key) ?? []).filter(
      (v) => v.meaning !== c.meaning || v.text !== c.text || v.ipa !== c.ipa,
    );
    bucket.push([key, c, cards.get(key), variants]);
    buckets.set(prefix, bucket);
  }
  for (const [prefix, rows] of buckets) {
    const body = JSON.stringify(rows);
    const path = 'updates/' + createHash('sha256').update(body).digest('hex').slice(0, 12) + '.json';
    files.set(path, body);
    updates[prefix] = path;
  }
  // Only reviewed cards are ordered first. The compact index lets us count
  // remaining slots without downloading definitions or scanning empty pages.
  const mixed = { academic: [] as string[][], slang: [] as string[][] };
  const manifest = { academic: [] as string[], slang: [] as string[] };
  for (const deck of ['academic', 'slang'] as const) {
    const entries = order.filter((key) => cards.get(key)?.deck === deck).map((key) => [key, cards.get(key)]);
    for (const [key, c] of entries as [string, Card][]) {
      if (!c.checked) continue;
      if (!c.translation || (deck === 'slang' && !c.expression)) throw Error('Unreviewed: ' + key);
      const id = key.slice(deck.length + 1);
      mixed[deck].push(id === c.text.toLowerCase() ? [id] : [id, c.text]);
    }
    for (let offset = 0; offset < entries.length; offset += 50) {
      const body = JSON.stringify(entries.slice(offset, offset + 50));
      const hash = createHash('sha256').update(body).digest('hex').slice(0, 12);
      const path = 'decks/' + deck + '-' + hash + '.json';
      manifest[deck].push(path);
      files.set(path, body);
    }
  }
  return {
    name: 'aitalk-word-pages',
    config: () => ({
      define: {
        __MIXED__: JSON.stringify(mixed),
        __UPDATES__: JSON.stringify(updates),
        __WORD_PAGES__: JSON.stringify(manifest),
        __DECK_SIZES__: JSON.stringify({
          mixed: order.filter(
            (k) => cards.get(k)?.checked && (cards.get(k).deck === 'academic' || cards.get(k).expression),
          ).length,
          academic: order.filter((k) => cards.get(k)?.deck === 'academic').length,
          slang: order.filter((k) => cards.get(k)?.deck === 'slang').length,
        }),
      },
    }),
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const page = files.get(req.url?.split('?')[0].slice(1) ?? '');
        if (!page) return next();
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(page);
      });
    },
    generateBundle() {
      for (const [fileName, source] of files) this.emitFile({ type: 'asset', fileName, source });
    },
  };
}
