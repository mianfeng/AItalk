import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { createServer } from 'vite';

const server = await createServer({
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true, include: [] },
});
const originalFetch = globalThis.fetch;
try {
  const {
    active,
    begin,
    cards,
    dayKey,
    dueKeys,
    emptyPlan,
    rate,
    sizes,
    switchBook,
    remaining,
    mixedRemaining,
    resume,
    restoreKnown,
    restToday,
    updateBatch,
  } = await server.ssrLoadModule('/services/pocketStudy.ts');
  const { activate, serialize, parseBackup, refreshCards } =
    await server.ssrLoadModule('/services/studyStorage.ts');
  const files = await readdir('dist/decks');
  const all = new Map();
  for (const file of files) {
    const entries = JSON.parse(await readFile('dist/decks/' + file, 'utf8'));
    assert.ok(entries.length && entries.length <= 50);
    for (const [key, c] of entries) {
      assert.ok(!all.has(key) && key.startsWith(c.deck + '/'), key);
      assert.ok(c.ipa && c.example.trim() && c.text.trim() && /[\u4e00-\u9fff]/.test(c.meaning), key);
      if (c.deck === 'slang')
        assert.ok(
          c.context &&
            c.translation &&
            /[\u4e00-\u9fff]/.test(c.translation) &&
            !/[\u4e00-\u9fff]/.test(c.example),
          key,
        );
      assert.ok(/^\/[^/]+\/$/.test(c.ipa) && !/[\u4e00-\u9fff]/.test(c.text), key);
      assert.ok(!/(这里的|指的是|[，,:：/（【+])$/.test(c.meaning.trim()), key);
      if (c.deck === 'slang') {
        assert.equal(
          (c.meaning.match(/[（【]/g) || []).length,
          (c.meaning.match(/[）】]/g) || []).length,
          key,
        );
        if (c.expression) assert.ok(['工作沟通', '日常交流', '熟人聊天'].includes(c.context));
      }
      all.set(key, c);
    }
  }
  assert.equal(all.size, 4600);
  const inventory = [...all].map(([key, c]) => ({
    key,
    text: c.text,
    stage: c.pending
      ? '暂缓'
      : c.checked
        ? '混合已复核'
        : c.translation
          ? '已配双语例句'
          : '已自动筛查 · 待逐义复核',
    mixed: c.checked && (c.deck === 'academic' || c.expression),
    context: c.context,
    meaning: c.meaning,
    example: c.example,
  }));
  assert.ok(inventory.filter((c) => c.key.startsWith('academic/') && c.stage === '混合已复核').length >= 260);
  if (process.argv.includes('--audit')) {
    const { writeFile } = await import('node:fs/promises');
    await writeFile('deck-audit.local', JSON.stringify(inventory, null, 2));
    console.log(
      'Inventory: deck-audit.local',
      Object.fromEntries(
        [...new Set(inventory.map((c) => c.stage))].map((stage) => [
          stage,
          inventory.filter((c) => c.stage === stage).length,
        ]),
      ),
    );
  }
  assert.equal(all.size, sizes.academic + sizes.slang);
  for (const text of ['such a steal', 'on a roll', 'take a cue from']) assert.ok(all.has('slang/' + text));
  assert.equal(all.get('academic/coorperative').text, 'cooperative');
  assert.equal(all.get('slang/时刻+sharp').text, 'at nine sharp');
  assert.ok(all.get('slang/elevator pitch').example);
  const t = +new Date(2026, 11, 26, 23, 57),
    day = dayKey(new Date(t));
  let offline = true;
  globalThis.fetch = async (url) => {
    assert.match(url, /^(decks\/(slang|academic)-|updates\/)[0-9a-f]{12}\.json$/);
    if (offline && url.includes('slang')) throw Error('offline');
    return new Response(await readFile('dist/' + url, 'utf8'));
  };
  const reveal = (p, time = t) => updateBatch(p, active(p), { revealed: true, at: time });
  const answer = (p, r, time = t) => rate(reveal(p, time), r, time).plan;
  const round = (p) => activate(parseBackup(serialize(p)));
  await assert.rejects(() => begin(emptyPlan, 'mixed', t), /offline/);
  assert.equal(cards.size, 0);
  offline = false;
  let full = { ...emptyPlan, size: 10 };
  const pool = inventory.filter((c) => c.mixed);
  assert.equal(pool.length, sizes.mixed);
  assert.equal(mixedRemaining(full), 325);
  assert.equal(new Set(pool.map((c) => c.text.toLowerCase())).size, pool.length);
  while (full.cursor < pool.length) {
    const prev = full.cursor;
    full = await begin(full, 'mixed', t);
    assert.ok(active(full));
    assert.equal(mixedRemaining(full), pool.length - prev);
    while (active(full)) {
      const b = active(full);
      const c = cards.get(b.keys[b.index]);
      assert.ok(c.checked && c.translation && !c.pending);
      assert.equal(!!c.expression, full.cursor % 5 === 2);
      full = answer(full, 'good');
    }
    full = round(full);
  }
  assert.equal(mixedRemaining(full), 0);
  assert.equal(await begin(full, 'mixed', t), full);
  assert.equal(full.days[day].learned, 325);
  cards.clear();
  for (const size of [3, 5, 10]) {
    let p = { ...emptyPlan, size };
    const words = [];
    while (p.cursor < 10) {
      p = await begin(p, 'mixed', t);
      assert.equal(active(p).keys.length, Math.min(10 - p.cursor, size));
      words.push(...active(p).keys.map((k) => cards.get(k).text));
      while (active(p)) p = round(answer(p, 'good'));
    }
    assert.deepEqual(words, [
      'clarify',
      'proposal',
      'good call',
      'efficient',
      'priority',
      'confirm',
      'feedback',
      'circle back',
      'alternative',
      'approach',
    ]);
    assert.equal(p.days[day].learned, 10);
    assert.equal(dueKeys(p, t + 86400000 - 1).length, 0);
    assert.equal(dueKeys(p, t + 86400000).length, 10);
  }
  let p = await begin({ ...emptyPlan, size: 3 }, 'mixed', t);
  const [a, b, c] = active(p).keys;
  const skip = rate(p, 'known', t).plan;
  assert.equal(skip.days[day].learned, 0);
  assert.equal(dueKeys(round(skip), t + 864000000).length, 0);
  assert.deepEqual(dueKeys(restoreKnown(skip, a, t), t), [a]);
  assert.equal(rate(p, 'good', t).plan, p);
  const shown = round(reveal(p));
  assert.ok(active(resume(shown, active(shown), t + 30000)).revealed);
  assert.ok(!active(resume(shown, active(shown), t + 300000)).revealed);
  p = answer(answer(answer(p, 'again'), 'hard'), 'again');
  assert.equal(p.days[day].learned, 3);
  const snap = serialize(p);
  let q = await begin(p, 'practice', t, [a, b, c]);
  q = round(answer(q, 'next'));
  assert.equal(active(q).index, 1);
  q = answer(answer(q, 'next'), 'next');
  assert.equal(serialize(q), snap);
  assert.deepEqual(dueKeys(p, t + 599999), []);
  assert.deepEqual(dueKeys(p, t + 600000), [a, c]);
  assert.deepEqual(dueKeys(p, t + 14400000), [a, c, b]);
  q = await begin(p, 'mixed', t);
  const open = active(q);
  q = await begin(switchBook(q, 'slang'), 'slang', t);
  assert.ok(active(q).keys.every((k) => k.startsWith('slang/') && k !== c));
  q = await begin(switchBook(q, 'academic'), 'academic', t);
  assert.ok(active(q).keys.every((k) => !open.keys.includes(k)));
  q = round(switchBook(q, 'mixed'));
  assert.deepEqual(active(q), open);
  const later = t + 600000;
  q = await begin(q, 'review', later);
  q = answer(answer(q, 'again', later), 'good', later);
  assert.deepEqual(active(q), open);
  q = answer(await begin(q, 'review', later + 600000), 'good', later + 600000);
  const { reviews, ...daily } = q.days[dayKey(new Date(later))];
  assert.equal(new Set(reviews).size, 3);
  assert.deepEqual(daily, {
    learned: 0,
    reviewed: 3,
    first: { [a]: false, [c]: true },
  });
  assert.equal(remaining({ ...q, size: 10 }, t), 7);
  assert.equal(restToday({ ...q, rest: day }, later), false);
  const { cached, cleanCopy, fresh, merge, withDevice } =
    await server.ssrLoadModule('/services/syncModel.ts');
  const snapshot = (plan) => parseBackup(serialize(plan));
  const local = snapshot({ ...p, stars: [a, b], voice: 'device', auto: true, completedPages: ['page'] });
  const remote = snapshot({ ...q, stars: [c], goal: 15 });
  const clean = cleanCopy(local);
  assert.ok(['auto', 'voice', 'completedPages'].every((key) => !(key in clean.plan)));
  assert.equal(withDevice(remote, local.plan).plan.voice, 'device');
  assert.equal(withDevice(remote, emptyPlan).plan.auto, undefined);
  assert.deepEqual(fresh().items, []);
  assert.throws(() => cached('{}'));
  const base = { ...p, stars: [a] };
  const combined = merge(base, local, remote);
  assert.deepEqual(combined.plan.stars.sort(), [b, c].sort());
  assert.equal(combined.plan.goal, 15);
  assert.deepEqual(combined.plan.records, remote.plan.records);
  assert.equal(combined.plan.days[day].learned, 3);
  assert.equal(combined.plan.days[dayKey(new Date(later))].reviewed, 3);
  assert.equal(merge(base, combined, remote).plan.days[dayKey(new Date(later))].reviewed, 3);
  const phone = snapshot(answer(shown, 'again', t + 10));
  const desktop = snapshot(answer(answer(shown, 'hard', t + 1), 'good', t + 2));
  const together = merge(shown, phone, desktop);
  assert.equal(together.plan.days[day].learned, 2);
  assert.equal(together.plan.records[a].last, 'again');
  assert.equal(together.plan.records[b].last, 'good');
  const pending = active(together.plan);
  assert.deepEqual(pending.keys.slice(pending.index), [c]);
  const historic = activate(
    parseBackup(
      JSON.stringify({
        version: 1,
        vocabList: [
          {
            id: 'local-slang-17',
            text: 'such',
            pronunciation: '/sʌtʃ ə stiːl/',
            translation: '（口语）超级划算；捡漏；超便宜的好价格 “太便宜了，简直跟‘偷’一样”',
            example: 'No example provided.',
            saved: true,
            nextReviewAt: 333,
          },
        ],
        dailyStats: { date: day },
      }),
    ),
  );
  assert.ok(await refreshCards());
  assert.equal(cards.get('slang/such').text, 'such a steal');
  assert.equal(historic.records['slang/such'].due, 333);
  const old = parseBackup(
    JSON.stringify({
      version: 1,
      vocabList: [
        { text: 'Legacy', translation: '遗产', saved: true, addedAt: 1, nextReviewAt: 2, id: 'manual-1' },
      ],
      dailyStats: { date: day, itemsLearned: 2, itemsReviewed: 1 },
    }),
  );
  assert.equal(old.items[0][1].manual, true);
  assert.equal(old.plan.days[day].learned, 2);
  const mixedHistory = merge(emptyPlan, old, local);
  assert.deepEqual(new Set(mixedHistory.plan.stars), new Set([...old.plan.stars, a, b]));
  assert.equal(mixedHistory.plan.days[day].learned, 5);
  assert.equal(merge(emptyPlan, mixedHistory, old).plan.days[day].learned, 5);
  const k = 'slang/friendzone';
  const before = { text: 'friendzone', ipa: '/ˈfrɛnd.zoʊn/', meaning: 'n. /', deck: 'slang' };
  const data = {
    version: 2,
    items: [
      [k, before],
      [a, all.get(a)],
    ],
    plan: {
      deck: 'academic',
      size: 3,
      stars: [k],
      records: { [k]: { level: 2, due: 123, seen: 8 } },
      days: {},
      batch: { index: 0, revealed: false, keys: [a], review: false },
    },
  };
  q = activate(parseBackup(JSON.stringify(data)));
  assert.equal(q.goal, 6);
  assert.equal(active(q).keys[0], a);
  assert.ok(await refreshCards());
  assert.equal(cards.get(k).text, 'friend zone');
  assert.deepEqual(round(q).records[k], data.plan.records[k]);
  assert.ok(q.stars.includes(k));
  before.meaning = '个人笔记';
  activate(parseBackup(JSON.stringify(data)));
  await refreshCards();
  assert.equal(cards.get(k).meaning, '个人笔记');
  assert.throws(() => parseBackup(JSON.stringify({ ...data, items: [] })));
  assert.throws(() => parseBackup(JSON.stringify({ version: 3, plan: {} })));
  console.log(
    'Study checks passed:',
    all.size,
    'cards in',
    files.length,
    'pages,',
    sizes.mixed,
    'mix candidates. Daily targets, resumption, reviews, practice, migration, backups and cloud merges OK.',
  );
} finally {
  globalThis.fetch = originalFetch;
  await server.close();
}
