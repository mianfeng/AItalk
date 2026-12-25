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
const opening = [
  'breeze',
  'clarify',
  'agenda',
  'brief',
  'priority',
  'horizon',
  'feedback',
  'wander',
  'balance',
  'review',
];
const order = [...new Set([...opening.map((word) => 'academic/' + word), ...cards.keys()])];

// Only the short page manifest enters the app. Dev and production use identical JSON.
export function catalog(): Plugin {
  const files = new Map<string, string>();
  const manifest = { academic: [] as string[], slang: [] as string[] };
  for (const deck of ['academic', 'slang'] as const) {
    const entries = order.filter((key) => cards.get(key)?.deck === deck).map((key) => [key, cards.get(key)]);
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
        __WORD_PAGES__: JSON.stringify(manifest),
        __DECK_SIZES__: JSON.stringify({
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
