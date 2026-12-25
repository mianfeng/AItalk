import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { createServer } from 'vite';

const server = await createServer({
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true, include: [] },
});
const originalFetch = globalThis.fetch;
try {
  const { begin, cards, dayKey, dueKeys, emptyPlan, rate, sizes, switchBook } =
    await server.ssrLoadModule('/services/pocketStudy.ts');
  const { activate, serialize, parseBackup } = await server.ssrLoadModule('/services/studyStorage.ts');
  const files = await readdir('dist/decks');
  const keys = new Set();
  const readPage = async (url) => {
    assert.match(url, /^decks\/(slang|academic)-[0-9a-f]{12}\.json$/);
    return readFile('dist/' + url, 'utf8');
  };
  for (const file of files) {
    const page = JSON.parse(await readPage('decks/' + file));
    assert.ok(page.length && page.length <= 50);
    for (const [key, item] of page) {
      assert.ok(item.text.trim() && item.meaning.trim(), key);
      assert.ok(!keys.has(key), key);
      keys.add(key);
    }
  }
  assert.equal(keys.size, sizes.academic + sizes.slang);
  for (const text of ['such a steal', 'on a roll', 'take a cue from']) assert.ok(keys.has('slang/' + text));

  let requests = 0;
  globalThis.fetch = async (url) => {
    requests++;
    return new Response(await readPage(url));
  };
  const t = new Date(2026, 11, 25, 23, 57).getTime();
  const later = t + 600000;
  const first = await begin(emptyPlan, false, t);
  assert.equal(requests, 1);
  assert.equal(first.batch.keys.length, 5);
  const reveal = (p) => ({ ...p, batch: { ...p.batch, revealed: true } });
  const [word, next] = first.batch.keys;
  const after = rate({ ...reveal(first), stars: [word] }, false, t);
  assert.equal(rate(after, true, t), after);
  assert.equal(after.days[dayKey(new Date(t))].learned, 1);
  const saved = serialize(after);
  const restored = activate(parseBackup(saved));
  assert.deepEqual(JSON.parse(serialize(restored)), JSON.parse(saved));
  assert.equal(restored.batch.keys[restored.batch.index], next);
  assert.equal(cards.size, 5);
  assert.equal(dueKeys(restored, later - 1).length, 0);
  const review = await begin(restored, true, later);
  assert.deepEqual(review.batch.keys, [word]);
  const done = rate(reveal(review), true, later);
  assert.equal(done.days[dayKey(new Date(later))].reviewed, 1);
  assert.deepEqual(done.batch, after.batch);
  assert.equal(requests, 1);
  assert.equal(dueKeys(done, later).length, 0);
  const old = parseBackup(
    JSON.stringify({
      version: 1,
      vocabList: [{ text: 'Legacy', translation: '遗产', saved: true, addedAt: 1, nextReviewAt: 2 }],
      dailyStats: { date: 'Fri Dec 25 2026', itemsLearned: 2, itemsReviewed: 1 },
    }),
  );
  assert.equal(old.items[0][1].text, 'Legacy');
  assert.equal(old.plan.days['Fri Dec 25 2026'].learned, 2);
  assert.throws(() => parseBackup('{"version":2,"plan":{}}'));
  assert.throws(() => parseBackup(JSON.stringify({ ...JSON.parse(saved), items: [] })));
  assert.equal(serialize(restored), saved);
  const slang = await begin(switchBook(restored, 'slang'), false, later);
  assert.equal(requests, 2);
  const back = switchBook(activate(parseBackup(serialize(slang))), 'academic');
  assert.deepEqual(back.batch, restored.batch);
  assert.deepEqual(back.otherBook, slang.batch);
  console.log('Study checks passed:', keys.size, 'unique cards in', files.length, 'pages.');
} finally {
  globalThis.fetch = originalFetch;
  await server.close();
}
