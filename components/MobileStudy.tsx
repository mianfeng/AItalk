import React, { useEffect, useRef, useState } from 'react';
import Speaking from './Speaking';
import { Backup } from './Backup';
import { readPlan, serialize } from '../services/studyStorage';
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  BookOpen,
  Check,
  ChevronRight,
  CircleCheck,
  Headphones,
  House,
  Layers,
  Mic,
  Moon,
  Sun,
  RotateCcw,
  Search,
  Settings2,
  Volume2,
  X,
} from 'lucide-react';
import {
  begin,
  cards,
  dayKey,
  decks,
  dueKeys,
  emptyPlan,
  rate,
  sizes,
  storageKey,
  switchBook,
  type Deck,
  type Plan,
} from '../services/pocketStudy';
import './mobile-study.css';

type Page = 'home' | 'study' | 'book' | 'done' | 'speak' | 'backup';
const dateText = (d: Date) =>
  d.toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', weekday: 'short' });
function Brand() {
  return (
    <span className="brand">
      <BookOpen size={24} strokeWidth={1.7} />
      LinguaFlow
    </span>
  );
}

function Week({ plan, date }: { plan: Plan; date: Date }) {
  const start = (date.getDay() + 6) % 7;
  const [day, setDay] = useState('');
  const totals = plan.days[day];
  return (
    <>
      <div className="week" aria-label="本周学习记录">
        {Array.from('一二三四五六日', (name, i) => {
          const d = new Date(date);
          d.setDate(d.getDate() - start + i);
          const studied = plan.days[dayKey(d)];
          return (
            <button
              key={name}
              onClick={() => setDay(day === dayKey(d) ? '' : dayKey(d))}
              aria-pressed={day === dayKey(d)}
              className={start === i ? 'today' : studied ? 'past' : ''}
              aria-label={dateText(d) + (studied ? ' 已学习' : '')}
              aria-current={start === i ? 'date' : undefined}
            >
              <span>{name}</span>
              <strong>{d.getDate()}</strong>
              {studied && (studied.learned || studied.reviewed || studied.speaking) ? <i /> : null}
            </button>
          );
        })}
      </div>
      {day && (
        <p className="day-info">
          {dateText(new Date(day))} · 新学 {totals?.learned ?? 0} 词 · 复习 {totals?.reviewed ?? 0} 词
          {totals?.speaking ? ' · 已跟读' : ''}
        </p>
      )}
    </>
  );
}

function load() {
  try {
    return { plan: readPlan(), locked: false };
  } catch {
    return { plan: emptyPlan, locked: true };
  }
}

export default function MobileStudy() {
  const [initial, setInitial] = useState(load);
  const [dark, setDark] = useState(() => document.documentElement.dataset.theme === 'dark');
  function toggleTheme() {
    const theme = dark ? 'light' : 'dark';
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#f6f1e7' : '#1a1713');
    setDark(!dark);
    try {
      localStorage.setItem('aitalk.theme', theme);
    } catch {
      setMessage('外观仅在本次打开时生效');
    }
  }
  const [loading, setLoading] = useState(false);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [sample, setSample] = useState('');
  const addDialog = useRef<HTMLDialogElement>(null);
  const [word, setWord] = useState('');
  const [meaning, setMeaning] = useState('');
  const [duplicate, setDuplicate] = useState(false);
  useEffect(() => {
    const synth = window.speechSynthesis;
    if (!synth) return;
    const update = () => setVoices(synth.getVoices().filter((v) => v.lang.startsWith('en')));
    update();
    synth.addEventListener('voiceschanged', update);
    return () => synth.removeEventListener('voiceschanged', update);
  }, []);
  const [plan, setPlan] = useState(initial.plan);
  const [page, setPage] = useState<Page>('home');
  const [date, setDate] = useState(() => new Date());
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);
  const [finished, setFinished] = useState({ size: 0, review: false });
  const [onlyStars, setOnlyStars] = useState(false);
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(40);
  const [expanded, setExpanded] = useState('');
  const settings = useRef<HTMLDialogElement>(null);
  const main = useRef<HTMLElement>(null);
  const batch = plan.batch;
  const current = batch?.keys[batch.index];
  const card = cards.get(current);
  const stats = plan.days[dayKey(date)] ?? { learned: 0, reviewed: 0, speaking: false };
  const due = dueKeys(plan, date.getTime());
  const fresh = batch?.review ? plan.paused : batch;

  const learned = Object.keys(plan.records).filter((key) => cards.has(key));

  const goal = plan.size * 2;
  const canSpeak = 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;

  useEffect(() => {
    const tick = () => setDate(new Date());
    const id = window.setInterval(tick, 15000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);
  useEffect(() => {
    main.current?.scrollTo(0, 0);
    return () => window.speechSynthesis?.cancel();
  }, [page, current]);
  useEffect(() => {
    if (!message) return;
    const id = window.setTimeout(() => setMessage(''), 2700);
    return () => clearTimeout(id);
  }, [message]);

  function commit(next: Plan) {
    setPlan(next);
    setDate(new Date());
    if (initial.locked) return;
    try {
      localStorage.setItem(storageKey, serialize(next));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }
  function go(next: Page) {
    setDate(new Date());
    setMessage('');
    setPage(next);
  }
  async function start(isReview: boolean) {
    if (loading) return;
    setLoading(true);
    let next: Plan;
    try {
      next = await begin(plan, isReview, Date.now());
    } catch {
      setMessage('词书暂时无法加载，请检查网络后重试');
      return;
    } finally {
      setLoading(false);
    }
    if (next.batch?.review !== isReview) {
      setMessage(isReview ? '还没有到期的词' : '这本词书学完了，可以切换词书');
      return;
    }
    commit(next);
    go('study');
  }
  function answer(remembered: boolean) {
    commit(rate(plan, remembered, Date.now()));
    if (batch.index === batch.keys.length - 1) {
      setFinished({ size: batch.keys.length, review: batch.review });
      go('done');
    }
  }
  function favorite(key: string) {
    const saved = plan.stars.includes(key);
    return (
      <button
        type="button"
        className={'icon star' + (saved ? ' saved' : '')}
        aria-label={saved ? '取消收藏' : '收藏单词'}
        aria-pressed={saved}
        onClick={() =>
          commit({ ...plan, stars: saved ? plan.stars.filter((id) => id !== key) : [...plan.stars, key] })
        }
      >
        <Bookmark size={22} fill={saved ? 'currentColor' : 'none'} />
      </button>
    );
  }
  function audio(text: string) {
    if (!canSpeak) return null;
    return (
      <button
        className="icon sound"
        aria-label="朗读"
        onClick={() => {
          window.speechSynthesis.cancel();
          const speech = new SpeechSynthesisUtterance(text);
          speech.lang = 'en-US';
          speech.voice = voices.find((v) => v.voiceURI === plan.voice) || null;
          speech.onerror = (e) => {
            if (!['canceled', 'interrupted'].includes(e.error)) setMessage('这台设备暂时无法朗读');
          };
          window.speechSynthesis.speak(speech);
        }}
      >
        <Volume2 size={20} />
      </button>
    );
  }
  function book(starred: boolean) {
    setLimit(40);
    setOnlyStars(starred);
    setExpanded('');
    setSearch('');
    go('book');
  }
  const results =
    page === 'book'
      ? (onlyStars
          ? plan.stars.filter((key) => cards.has(key))
          : learned.sort((a, b) => plan.records[b].seen - plan.records[a].seen)
        ).filter((key) =>
          (cards.get(key).text + ' ' + cards.get(key).meaning)
            .toLowerCase()
            .includes(search.trim().toLowerCase()),
        )
      : [];
  const back = (
    <button disabled={loading} className="icon" aria-label="返回首页" onClick={() => go('home')}>
      <ArrowLeft />
    </button>
  );
  const openSettings = (
    <button
      disabled={loading}
      className="icon"
      aria-label="学习设置"
      onClick={() => settings.current.showModal()}
    >
      <Settings2 size={23} />
    </button>
  );
  const nextDue = Math.min(...learned.map((key) => plan.records[key].due));
  const reviewHint = due.length
    ? '现在复习'
    : !learned.length
      ? '暂无到期词'
      : '下次 ' +
        new Date(nextDue).toLocaleString('zh-CN', {
          month: 'numeric',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        });

  return (
    <div className="pocket" aria-busy={loading}>
      {loading && (
        <div className="loading" role="status">
          正在取词…
        </div>
      )}
      {(failed || initial.locked) && (
        <div className="warning" role="alert">
          无法读写本地记录，本次学习仅在当前页面保留
        </div>
      )}
      {page === 'home' && (
        <header>
          <Brand />
          <button className="icon" aria-label={dark ? '切换到浅色' : '切换到深色'} onClick={toggleTheme}>
            {dark ? <Sun size={21} /> : <Moon size={21} />}
          </button>
          {openSettings}
        </header>
      )}
      {page === 'book' && (
        <header>
          {back}
          <b>我的词本</b>
          {openSettings}
        </header>
      )}
      {page === 'study' && (
        <header>
          {back}
          <b>{batch.review ? '到期复习' : decks[card.deck]}</b>
          {favorite(current)}
        </header>
      )}
      {page === 'speak' && (
        <header>
          {back}
          <b>口语</b>
          {openSettings}
        </header>
      )}
      {page === 'backup' && (
        <header>
          {back}
          <b>备份与恢复</b>
          <span style={{ width: 44 }} />
        </header>
      )}
      <main ref={main} inert={loading}>
        {page === 'backup' && (
          <Backup
            plan={plan}
            onRestore={(next) => {
              setPlan(next);
              setInitial({ plan: next, locked: false });
              setFailed(false);
              go('home');
              setMessage('已恢复学习记录');
            }}
          />
        )}
        {page === 'speak' && (
          <Speaking
            voice={plan.voice}
            example={sample || cards.get(learned.at(-1))?.example}
            onPractice={() => {
              const key = dayKey(new Date());
              const today = plan.days[key] || { learned: 0, reviewed: 0 };
              commit({ ...plan, days: { ...plan.days, [key]: { ...today, speaking: true } } });
            }}
          />
        )}
        {page === 'home' && (
          <section className="home">
            <div className="section-title">
              <h1>今日学习</h1>
              <span>{dateText(date)}</span>
            </div>
            <Week plan={plan} date={date} />
            <article className="ticket">
              <div className="scenery">
                <span>今日新词</span>
                <div>
                  <strong>{stats.learned}</strong> / {goal} 词
                </div>
                <progress aria-label="今日新词进度" max={goal} value={Math.min(goal, stats.learned)} />
              </div>
              <div className="plan">
                <button className="deck" onClick={() => settings.current.showModal()}>
                  <Layers size={18} />
                  <b>{decks[plan.deck]}</b>
                  <ChevronRight size={16} />
                </button>
                <span>
                  {fresh ? '还剩 ' + (fresh.keys.length - fresh.index) + ' 词' : '每组 ' + plan.size + ' 词'}
                </span>
              </div>
              <button className="primary" onClick={() => start(false)}>
                {fresh ? '继续背词' : '开始背词'}
                <ArrowRight size={21} />
              </button>
            </article>
            <div className="shortcuts">
              <button onClick={() => start(true)}>
                <i>
                  <RotateCcw size={20} />
                </i>
                <span>
                  <b>到期复习</b>
                  <small>{reviewHint}</small>
                </span>
                <strong>{due.length}</strong>
                <ChevronRight size={17} />
              </button>
              <button onClick={() => book(true)}>
                <i>
                  <Bookmark size={20} />
                </i>
                <span>
                  <b>我的收藏</b>
                  <small>随时回看</small>
                </span>
                <strong>{plan.stars.length}</strong>
                <ChevronRight size={17} />
              </button>
            </div>
            <p className="summary">
              已记录 {learned.length} 词 <span>·</span> 今天复习 {stats.reviewed} 词
              {stats.speaking ? ' · 已跟读' : ''}
            </p>
          </section>
        )}
        {page === 'study' && (
          <section className="study" key={current}>
            <div className="meter">
              <span>{batch.review ? '复习' : '新词'}</span>
              <progress aria-label="本组进度" value={batch.index + 1} max={batch.keys.length} />
              <b>
                {batch.index + 1} / {batch.keys.length}
              </b>
            </div>
            <article className={'flash' + (batch.revealed ? ' revealed' : '')}>
              <div className="prompt">
                <h1 lang="en" className={card.text.length > 14 ? 'long' : ''}>
                  {card.text}
                </h1>
                <div className="phonetic">
                  {card.ipa}
                  {audio(card.text)}
                </div>
              </div>
              {batch.revealed ? (
                <div className="detail" aria-live="polite">
                  <p>{card.meaning}</p>
                  {card.example && (
                    <div className="example">
                      <b>例句</b>
                      <p lang="en">{card.example}</p>
                      {audio(card.example)}
                      <button
                        className="practice"
                        onClick={() => {
                          setSample(card.example);
                          go('speak');
                        }}
                      >
                        用这句跟读 →
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <button
                  className="flip"
                  onClick={() => commit({ ...plan, batch: { ...batch, revealed: true } })}
                >
                  <span>先回想词义，再轻触翻面</span>
                </button>
              )}
            </article>
          </section>
        )}
        {page === 'done' && (
          <section className="done">
            <CircleCheck size={56} />
            <h1>这组完成了</h1>
            <p>
              本组{finished.review ? '复习' : '新学'} {finished.size} 词
            </p>
            <p>
              今天已学 {stats.learned} 词，复习 {stats.reviewed} 词
            </p>
            <button className="primary" onClick={() => start(!!due.length)}>
              {due.length ? '复习到期词' : '再学一组'}
              <ArrowRight size={20} />
            </button>
            <button className="plain" onClick={() => go('home')}>
              返回首页
            </button>
          </section>
        )}
        {page === 'book' && (
          <section className="book">
            <div className="tabs">
              {['已学 ' + learned.length, '收藏 ' + plan.stars.length].map((text, i) => (
                <button key={i} aria-pressed={onlyStars === !!i} onClick={() => book(!!i)}>
                  {text}
                </button>
              ))}
            </div>
            <button
              className="add-word"
              onClick={() => {
                setDuplicate(false);
                addDialog.current.showModal();
              }}
            >
              ＋ 手动添加生词
            </button>
            <label className="search">
              <Search size={18} />
              <input
                type="search"
                aria-label="搜索单词或释义"
                placeholder="搜索单词或释义"
                value={search}
                onChange={(e) => {
                  setLimit(40);
                  setSearch(e.target.value);
                }}
              />
            </label>
            {!results.length && (
              <div className="empty">
                <BookOpen size={38} />
                <p>
                  {search
                    ? '没有匹配的词'
                    : onlyStars
                      ? '点背词页右上角的书签，就能在这里回看'
                      : '学完第一个词，它就会出现在这里'}
                </p>
              </div>
            )}
            {results.slice(0, limit).map((key) => {
              const item = cards.get(key);
              return (
                <article key={key}>
                  <button
                    className="word"
                    aria-expanded={expanded === key}
                    onClick={() => setExpanded(expanded === key ? '' : key)}
                  >
                    <b>{item.text}</b>
                    <small>{item.ipa}</small>
                  </button>
                  {audio(item.text)}
                  {favorite(key)}
                  {expanded === key && (
                    <div className="entry">
                      <p>{item.meaning}</p>
                      {item.example && <p lang="en">{item.example}</p>}
                    </div>
                  )}
                </article>
              );
            })}
            {results.length > limit && (
              <button className="plain" onClick={() => setLimit(limit + 40)}>
                显示更多
              </button>
            )}
          </section>
        )}
      </main>
      {page === 'study' && (
        <footer>
          {batch.revealed ? (
            <div className="ratings">
              <button onClick={() => answer(false)}>
                没记住<small>10 分钟后</small>
              </button>
              <button onClick={() => answer(true)}>
                记住了<small>{(plan.records[current]?.level ?? 0) > 0 ? '延长间隔' : '明天复习'}</small>
              </button>
            </div>
          ) : (
            <button
              className="primary"
              onClick={() => commit({ ...plan, batch: { ...batch, revealed: true } })}
            >
              查看释义
            </button>
          )}
        </footer>
      )}
      {(page === 'home' || page === 'book' || page === 'speak') && (
        <nav inert={loading} aria-label="主导航">
          <button aria-current={page === 'home' ? 'page' : undefined} onClick={() => go('home')}>
            <House />
            学习
          </button>
          <button aria-current={page === 'book' ? 'page' : undefined} onClick={() => book(false)}>
            <BookOpen />
            词本
          </button>
          <button
            aria-current={page === 'speak' ? 'page' : undefined}
            onClick={() => {
              setSample('');
              go('speak');
            }}
          >
            <Mic />
            口语
          </button>
        </nav>
      )}
      <dialog ref={addDialog} aria-label="手动添加生词">
        <header>
          <h2>手动添加生词</h2>
          <button className="icon" aria-label="关闭" onClick={() => addDialog.current.close()}>
            <X />
          </button>
        </header>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const id = word.trim().toLowerCase();
            const key = plan.deck + '/' + id;
            if (
              [
                ...(plan.batch?.keys ?? []),
                ...(plan.paused?.keys ?? []),
                ...(plan.otherBook?.keys ?? []),
                ...learned,
              ].some((k) => cards.get(k).text.toLowerCase() === id)
            ) {
              setDuplicate(true);
              return;
            }
            const now = Date.now();
            cards.set(key, { deck: plan.deck, text: word.trim(), ipa: '', meaning: meaning.trim() });
            commit({
              ...plan,
              stars: [...new Set([key, ...plan.stars])],
              records: { ...plan.records, [key]: { seen: now, due: now, level: 0 } },
            });
            setWord('');
            setMeaning('');
            addDialog.current.close();
            book(true);
            setMessage('已加入收藏和待复习列表');
          }}
        >
          <label>
            单词或短语
            <input
              className="field"
              maxLength={120}
              required
              value={word}
              onChange={(e) => {
                setWord(e.target.value);
                setDuplicate(false);
              }}
            />
          </label>
          <label>
            中文释义
            <textarea
              rows={3}
              maxLength={1000}
              required
              value={meaning}
              onChange={(e) => setMeaning(e.target.value)}
            />
          </label>
          {duplicate && <p>已在词本或当前学习组中</p>}
          <button type="submit" className="primary" disabled={!word.trim() || !meaning.trim()}>
            添加并安排复习
          </button>
        </form>
      </dialog>
      <dialog ref={settings} aria-label="学习设置">
        <header>
          <h2>学习设置</h2>
          <button className="icon" aria-label="关闭" onClick={() => settings.current.close()}>
            <X />
          </button>
        </header>
        <h3>选择词书</h3>
        {(Object.keys(decks) as Deck[]).map((deck) => (
          <button
            key={deck}
            className="option"
            aria-pressed={plan.deck === deck}
            onClick={() => commit(switchBook(plan, deck))}
          >
            {decks[deck]}
            <small>{sizes[deck].toLocaleString()} 词</small>
            {plan.deck === deck && <Check size={18} />}
          </button>
        ))}
        {(fresh || plan.otherBook) && <p>切换词书会保留各自的学习位置。</p>}
        <h3>每组词数</h3>
        <div className="tabs">
          {[3, 5, 10].map((size) => (
            <button key={size} aria-pressed={plan.size === size} onClick={() => commit({ ...plan, size })}>
              {size} 词
            </button>
          ))}
        </div>
        <p>每天以两组新词为目标。调整词数从下一组生效。</p>
        <p>
          <Headphones size={16} /> 背词默认静音，点击喇叭才朗读。
        </p>
        {voices.length > 0 && (
          <label>
            英语发音
            <select value={plan.voice || ''} onChange={(e) => commit({ ...plan, voice: e.target.value })}>
              <option value="">系统默认</option>
              {voices.map((v) => (
                <option key={v.voiceURI} value={v.voiceURI}>
                  {v.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <button className="option" onClick={toggleTheme}>
          阅读外观<small>{dark ? '深色' : '浅色'}</small>
          {dark ? <Sun size={18} /> : <Moon size={18} />}
        </button>
        <button
          className="option"
          onClick={() => {
            settings.current.close();
            go('backup');
          }}
        >
          备份与恢复<small>仅存本机</small>
          <ChevronRight size={18} />
        </button>
        <p>
          今天复习 {stats.reviewed} 词 · 累计记录 {learned.length} 词{stats.speaking ? ' · 已跟读' : ''}
        </p>
        <button className="primary" onClick={() => settings.current.close()}>
          完成
        </button>
      </dialog>
      {message && (
        <div className="toast" role="status">
          {message}
        </div>
      )}
    </div>
  );
}
