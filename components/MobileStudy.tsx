import React, { useEffect, useRef, useState } from 'react';
import Speaking from './Speaking';
import { Backup } from './Backup';
import { serialize, refreshCards } from '../services/studyStorage';
import { Account } from './Account';
import { loadStudy, useCloudSync } from '../hooks/useCloudSync';
import type { User } from '@supabase/supabase-js';
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  BookOpen,
  Check,
  ChevronRight,
  CircleCheck,
  Cloud,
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
  rate,
  sizes,
  storageKey,
  switchBook,
  active,
  updateBatch,
  resume,
  remaining,
  mixedRemaining,
  restToday,
  labels,
  intervals,
  isFresh,
  isWeak,
  modes,
  restoreKnown,
  normalize,
  type Batch,
  type Mode,
  type Kind,
  type Rating,
  type Plan,
} from '../services/pocketStudy';
import './mobile-study.css';

type Page = 'home' | 'study' | 'book' | 'done' | 'speak' | 'backup' | 'account';
const dateText = (d: Date) =>
  d.toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', weekday: 'short' });
function Brand() {
  return (
    <span className="brand">
      <BookOpen size={24} strokeWidth={1.7} />
      Wayword
    </span>
  );
}

function Week({ plan, date }: { plan: Plan; date: Date }) {
  const start = (date.getDay() + 6) % 7;
  const [day, setDay] = useState('');
  const totals = plan.days[day];
  const attempts = Object.values(totals?.first || {});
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
          {dateText(new Date(day))} · 新学 {totals?.learned ?? 0} 词 · 复习 {totals?.reviewed ?? 0} 次{' '}
          {attempts.length > 0 && (
            <span>
              {' '}
              · 首次就认识 {attempts.filter(Boolean).length}/{attempts.length} 词
            </span>
          )}
          {totals?.speaking ? ' · 已跟读' : ''}
        </p>
      )}
    </>
  );
}

export default function MobileStudy({
  user,
  onAccount,
  authFailed,
}: {
  user?: User;
  onAccount: () => void;
  authFailed: boolean;
}) {
  const [initial] = useState(() => loadStudy(user?.id));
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
  const [finished, setFinished] = useState<Batch>();
  const [filter, setFilter] = useState('已学');
  const [saveStar, setSaveStar] = useState(true);
  const [undo, setUndo] = useState<Plan>();

  const [, redraw] = useState(0);
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(40);
  const [expanded, setExpanded] = useState('');
  const settings = useRef<HTMLDialogElement>(null);
  const main = useRef<HTMLElement>(null);
  const batch = active(plan);
  const current = batch?.keys[batch.index];
  const card = cards.get(current);
  const stats = plan.days[dayKey(date)] ?? { learned: 0, reviewed: 0, speaking: false };
  const due = dueKeys(plan, date.getTime());
  const fresh = plan.sessions.find((b) => b.kind === plan.deck);
  const rest = restToday(plan, date.getTime());
  const left = remaining(plan, date.getTime());
  const available = plan.deck === 'mixed' ? mixedRemaining(plan) : Infinity;
  const nextNew = Math.min(left || plan.size, plan.size, available);
  const suggested = rest && fresh === batch ? plan.sessions.find((b) => !isFresh(b.kind)) : batch;
  const review = plan.sessions.find((b) => b.kind === 'review');
  const offerNew = !available
    ? '切换词书'
    : fresh
      ? '继续背词 · 还剩 ' + (fresh.keys.length - fresh.index) + ' 个'
      : left
        ? '学 ' + nextNew + ' 个新词'
        : '额外加练';
  const offerReview =
    '复习 ' + (review ? review.keys.length - review.index : Math.min(due.length, plan.size)) + ' 个';
  const weak = Object.entries(finished?.answers || {})
    .filter(([, v]) => v === 'hard' || v === 'again')
    .map(([k]) => k);
  const sessionName = (k: Kind) => (k === 'review' ? '到期复习' : k === 'practice' ? '自由重练' : modes[k]);

  const learned = Object.keys(plan.records).filter((key) => cards.has(key));

  const goal = plan.goal;
  const recent = learned.sort((a, b) => plan.records[b].seen - plan.records[a].seen);
  const groups: Record<string, string[]> = {
    已学: recent,
    待巩固: recent.filter((k) => isWeak(plan.records[k])),
    收藏: plan.stars,
    手录: recent.filter((k) => cards.get(k).manual),
    熟词: recent.filter((k) => plan.records[k].last === 'known'),
  };
  const autoRef = useRef('');
  const last = useRef(plan);
  last.current = plan;
  const sync = useCloudSync({
    uid: user?.id,
    initial,
    safe: !loading && (page === 'home' || page === 'account'),
    apply(next) {
      last.current = next;
      setPlan(next);
      setFinished(undefined);
      setUndo(undefined);
      setDate(new Date());
      if (page === 'backup') go('home');
    },
  });
  const { stale, failed } = sync;
  const backup = () => go('backup');
  function account() {
    onAccount();
    settings.current.close();
    go('account');
  }
  useEffect(() => {
    if (initial.locked) return;
    let canceled = false;
    refreshCards()
      .then((changed) => {
        if (!canceled) {
          if (changed) redraw((i) => i + 1);
          if (changed || (!user && !localStorage.getItem(storageKey))) commit(last.current);
        }
      })
      .catch(() => {
        if (!canceled) setMessage('词卡更新暂不可用，已保留本机内容');
      });
    return () => {
      canceled = true;
    };
  }, [initial]);
  useEffect(() => {
    if (page !== 'study' || !batch) return;
    const visibility = () => {
      const p = last.current,
        b = active(p);
      if (!b) return;
      const time = Date.now();
      if (document.hidden) commit(updateBatch(p, b, { at: time }));
      else if (b.revealed && time - b.at >= 300000) commit(updateBatch(p, b, { revealed: false, at: time }));
    };
    const hide = () => {
      const p = last.current,
        b = active(p);
      if (b) commit(updateBatch(p, b, { at: Date.now() }));
    };
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('pagehide', hide);
    return () => {
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pagehide', hide);
    };
  }, [page, current]);
  useEffect(() => {
    if (page === 'study' && plan.auto && card && canSpeak && autoRef.current !== current) {
      const id = window.setTimeout(() => {
        autoRef.current = current;
        say(card.text);
      }, 120);
      return () => clearTimeout(id);
    }
    if (page !== 'study') autoRef.current = '';
  }, [page, current, plan.auto]);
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
    last.current = next;
    setPlan(next);
    setDate(new Date());
    sync.save(next);
  }
  function go(next: Page) {
    if (page === 'study' && batch && next !== 'done' && next !== 'study')
      commit(updateBatch(plan, batch, { at: Date.now() }));
    setUndo(undefined);
    setDate(new Date());
    setMessage('');
    setPage(next);
  }
  async function start(kind: Kind, practice?: string[], target?: Batch) {
    if (loading) return;
    if (kind === 'mixed' && !available) {
      settings.current.showModal();
      return;
    }
    setLoading(true);
    try {
      const time = Date.now();
      const next = target ? resume(plan, target, time) : await begin(plan, kind, time, practice);
      if (next === plan) {
        setMessage(
          kind === 'review'
            ? '还没有到期的词'
            : kind === 'practice'
              ? '暂无可练词卡'
              : kind === 'mixed'
                ? '当前搭配已学完，可切换单本词书'
                : '这本词书学完了，可以切换词书',
        );
        return;
      }
      commit(next);
      go('study');
    } catch {
      setMessage('词书暂时无法加载，请检查网络后重试');
    } finally {
      setLoading(false);
    }
  }
  function answer(rating: Rating) {
    const result = rate(plan, rating, Date.now());
    commit(result.plan);
    if (result.finished) {
      setFinished(result.finished);
      go('done');
    }
    setUndo(rating === 'known' ? plan : undefined);
  }
  function reveal() {
    commit(updateBatch(plan, batch, { revealed: true, at: Date.now() }));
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
  function say(text: string) {
    window.speechSynthesis.cancel();
    const speech = new SpeechSynthesisUtterance(text);
    speech.lang = 'en-US';
    speech.voice = voices.find((v) => v.voiceURI === plan.voice) || null;
    speech.onerror = (e) => {
      if (!['canceled', 'interrupted'].includes(e.error)) setMessage('这台设备暂时无法朗读');
    };
    window.speechSynthesis.speak(speech);
  }
  function audio(text: string) {
    if (!canSpeak) return null;
    return (
      <button className="icon sound" aria-label="朗读" onClick={() => say(text)}>
        <Volume2 size={20} />
      </button>
    );
  }
  function book(section = '已学') {
    setLimit(40);
    setFilter(section);
    setExpanded('');
    setSearch('');
    go('book');
  }
  const results =
    page === 'book'
      ? groups[filter].filter((k) => {
          const c = cards.get(k);
          return c && normalize(c.text + ' ' + c.meaning).includes(normalize(search));
        })
      : [];
  function detail(key: string) {
    const item = cards.get(key);
    const [first, ...more] = item.meaning
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    return (
      <>
        {item.pending && <p className="notes">内容待校对 · 暂停复习</p>}
        <p>{first || '尚未添加释义'}</p>
        {item.context && <small className="usage">{item.context}</small>}
        {item.example && (
          <div className="example">
            <b>例句</b>
            {audio(item.example)}
            <p lang="en">{item.example}</p>
            {item.translation && (
              <details>
                <summary>中文对照</summary>
                <span>{item.translation}</span>
              </details>
            )}
            <button
              className="practice"
              onClick={() => {
                setSample(item.example);
                go('speak');
              }}
            >
              用这句跟读 →
            </button>
          </div>
        )}
        {(item.tip || more.length > 0) && (
          <details>
            <summary>用法与其他释义</summary>
            {[item.tip, ...more].filter(Boolean).join('\n')}
          </details>
        )}
      </>
    );
  }
  const reflect = page === 'done' && finished && (
    <div className="answer-list">
      {finished.keys.map((k) => (
        <div key={k}>
          <span>
            <b lang="en">{cards.get(k).text}</b>
            <small>{cards.get(k).meaning.split('\n')[0]}</small>
          </span>
          <em data-rating={finished.answers[k]}>{labels[finished.answers[k]] || '已作答'}</em>
        </div>
      ))}
    </div>
  );
  const undoButton = undo && (
    <button
      className="undo"
      onClick={() => {
        commit({ ...undo, stars: plan.stars });
        setUndo(undefined);
        setPage('study');
      }}
    >
      已移入熟词 · 撤销
    </button>
  );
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
  const nextDue = Math.min(
    ...learned
      .filter((k) => plan.records[k].last !== 'known' && !cards.get(k).pending)
      .map((key) => plan.records[key].due),
  );
  const reviewHint = due.length
    ? '现在复习'
    : !Number.isFinite(nextDue)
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
      {authFailed && (
        <div className="warning" role="alert">
          暂时无法加载云同步，当前为访客模式。请联网后重新打开。
        </div>
      )}
      {stale && (
        <div className="warning" role="alert">
          其他页面已更改记录，当前页暂停保存。
          <button style={{ textDecoration: 'underline' }} onClick={() => location.reload()}>
            加载最新进度
          </button>
        </div>
      )}
      {failed && (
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
          <b>{sessionName(batch.kind)}</b>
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
      {(page === 'backup' || page === 'account') && (
        <header>
          {back}
          <b>{page === 'backup' ? '备份与恢复' : '账号与云同步'}</b>
          <span style={{ width: 44 }} />
        </header>
      )}
      <main ref={main} inert={loading}>
        {page === 'account' && (
          <Account user={user} sync={sync} snapshot={() => JSON.parse(serialize(plan))} backup={backup} />
        )}
        {page === 'backup' && (
          <Backup
            plan={plan}
            connected={!!user}
            onRestore={async (next) => {
              await sync.replace(next);
              setMessage('已恢复学习记录');
            }}
          />
        )}
        {page === 'speak' && (
          <Speaking
            voice={plan.voice}
            example={sample || cards.get(learned[0])?.example}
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
            {user && sync.detail && (
              <button className="sync-alert" onClick={account}>
                <Cloud size={17} />
                {sync.state} · 查看云同步
              </button>
            )}
            <article className="ticket">
              <div className="scenery">
                <span>
                  {rest
                    ? '今天只复习'
                    : left
                      ? '今日新词'
                      : stats.learned > goal
                        ? '已加练 ' + (stats.learned - goal) + ' 个'
                        : '今日目标已完成'}
                </span>
                <div>
                  <strong>{stats.learned}</strong> / {goal} 词
                </div>
                <progress aria-label="今日新词进度" max={goal} value={Math.min(goal, stats.learned)} />
              </div>
              <div className="plan">
                <button className="deck" onClick={() => settings.current.showModal()}>
                  <Layers size={18} />
                  <b>{modes[plan.deck]}</b>
                  <ChevronRight size={16} />
                </button>
                <span>
                  {available <= 20
                    ? '混合剩余 ' + available + ' 张'
                    : plan.deck === 'mixed'
                      ? '实用词 4 ∶ 表达 1'
                      : '每组 ' + plan.size + ' 个'}
                </span>
              </div>
              {suggested ? (
                <button className="primary" onClick={() => start(suggested.kind, undefined, suggested)}>
                  继续{suggested.kind === 'practice' ? '重练' : suggested.kind === 'review' ? '复习' : '背词'}{' '}
                  · 剩 {suggested.keys.length - suggested.index} 个 <ArrowRight size={18} />
                </button>
              ) : due.length ? (
                <button className="primary" onClick={() => start('review')}>
                  {offerReview} <ArrowRight size={18} />
                </button>
              ) : !rest ? (
                <button className="primary" onClick={() => start(plan.deck)}>
                  {offerNew} <ArrowRight size={18} />
                </button>
              ) : (
                <p className="summary">到期词已清空</p>
              )}
              {!rest && (suggested ? !isFresh(suggested.kind) : !!due.length) && (
                <button className="under" onClick={() => start(plan.deck)}>
                  {offerNew}
                </button>
              )}
              {(rest || due.length >= plan.size * 2) && (
                <button
                  className="under"
                  onClick={() => commit({ ...plan, rest: rest ? undefined : dayKey(new Date()) })}
                >
                  {rest ? '恢复今日新词' : '今天只复习'}
                </button>
              )}
              {plan.sessions
                .filter((b) => b.kind === 'practice' && b !== suggested)
                .map((b, i) => (
                  <button key={i} className="under" onClick={() => start(b.kind, undefined, b)}>
                    继续重练 · 剩 {b.keys.length - b.index} 个
                  </button>
                ))}
            </article>
            <div className="shortcuts">
              <button onClick={() => start('review')}>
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
              <button onClick={() => book('待巩固')}>
                <i>
                  <Layers size={20} />
                </i>
                <span>
                  <b>待巩固</b>
                  <small>不认识和模糊的词</small>
                </span>
                <strong>{groups['待巩固'].length}</strong>
                <ChevronRight size={17} />
              </button>
              <button onClick={() => book('收藏')}>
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
              已记录 {learned.length} 词 <span>·</span> 今天复习 {stats.reviewed} 次
              {stats.speaking ? ' · 已跟读' : ''}
            </p>
          </section>
        )}
        {page === 'study' && (
          <section className="study" key={current}>
            <div className="meter">
              <span>
                {batch.kind === 'review'
                  ? '复习'
                  : batch.kind === 'practice'
                    ? '重练'
                    : batch.kind === 'mixed'
                      ? card.expression
                        ? '口语表达'
                        : '实用词'
                      : '新词'}
              </span>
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
                  {detail(current)}
                </div>
              ) : (
                <button className="flip" onClick={reveal}>
                  <span>先回想词义，再轻触翻面</span>
                </button>
              )}
            </article>
          </section>
        )}
        {page === 'done' && (
          <section className="done">
            <CircleCheck size={40} />
            <h1>{finished.kind === 'practice' ? '重练完成' : '这组完成了'}</h1>
            {undoButton}
            <p>
              {finished.kind === 'practice'
                ? '重练不改变复习时间'
                : '认识 ' +
                  Object.values(finished.answers).filter((v) => v === 'good').length +
                  ' 个 · 待巩固 ' +
                  weak.length +
                  ' 个'}
            </p>
            <small>
              {left ? '今日还差 ' + left + ' 个新词' : '已完成今日新词目标'} · 已复习 {stats.reviewed} 次
            </small>
            {weak.length > 0 && (
              <button className="primary" onClick={() => start('practice', weak)}>
                只练这 {weak.length} 个
              </button>
            )}
            {reflect}
            {finished.kind === 'practice' && (
              <button className="plain" onClick={() => start('practice', finished.keys)}>
                再练一遍
              </button>
            )}
            {(suggested || due.length > 0 || !rest) && (
              <button
                className={weak.length ? 'plain' : 'primary'}
                onClick={() =>
                  suggested
                    ? start(suggested.kind, undefined, suggested)
                    : start(due.length ? 'review' : plan.deck)
                }
              >
                {suggested ? '继续' + sessionName(suggested.kind) : due.length ? offerReview : offerNew}
                <ArrowRight size={18} />
              </button>
            )}
            <button className="under" onClick={() => go('home')}>
              结束本组，返回首页
            </button>
          </section>
        )}
        {page === 'book' && (
          <section className="book">
            <div className="tabs filters">
              {Object.entries(groups).map(([name, list]) => (
                <button key={name} aria-pressed={name === filter} onClick={() => book(name)}>
                  {name}
                  <small>{list.length}</small>
                </button>
              ))}
            </div>
            <div className="tools">
              {results.length > 0 && (
                <button className="practice" onClick={() => start('practice', results.slice(0, plan.size))}>
                  练这 {Math.min(results.length, plan.size)} 个
                </button>
              )}
              <button
                className="add-word"
                onClick={() => {
                  setDuplicate(false);
                  addDialog.current.showModal();
                }}
              >
                ＋ 手动添加生词
              </button>
            </div>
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
                    : filter === '收藏'
                      ? '点背词页右上角的书签，就能在这里回看'
                      : {
                          已学: '完成一次自评后，单词会出现在这里',
                          待巩固: '暂时没有需要巩固的词',
                          手录: '手动添加的词会出现在这里',
                          熟词: '选择「早就会了」的词会放在这里',
                        }[filter]}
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
                      {detail(key)}
                      {plan.records[key]?.last === 'known' && (
                        <button
                          className="practice"
                          onClick={() => {
                            commit(restoreKnown(plan, key, Date.now()));
                            setMessage('已恢复到期复习');
                          }}
                        >
                          恢复复习
                        </button>
                      )}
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
          {undoButton}
          {batch.revealed ? (
            batch.kind === 'practice' ? (
              <button className="primary" onClick={() => answer('next')}>
                {batch.index + 1 === batch.keys.length ? '完成重练' : '下一张'}
              </button>
            ) : (
              <div className="ratings">
                <button onClick={() => answer('again')}>
                  不认识<small>10 分钟后</small>
                </button>
                <button onClick={() => answer('hard')}>
                  模糊<small>4 小时后</small>
                </button>
                <button onClick={() => answer('good')}>
                  认识<small>{intervals[Math.min((plan.records[current]?.level || 0) + 1, 5)]} 天后</small>
                </button>
              </div>
            )
          ) : (
            <>
              {isFresh(batch.kind) && (
                <button className="under" onClick={() => answer('known')}>
                  早就会了，跳过
                </button>
              )}
              <button className="primary" onClick={reveal}>
                查看释义
              </button>
            </>
          )}
        </footer>
      )}
      {(page === 'home' || page === 'book' || page === 'speak') && (
        <nav inert={loading} aria-label="主导航">
          <button aria-current={page === 'home' ? 'page' : undefined} onClick={() => go('home')}>
            <House />
            学习
          </button>
          <button aria-current={page === 'book' ? 'page' : undefined} onClick={() => book()}>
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
            const id = normalize(word);
            const deck = plan.deck === 'slang' ? 'slang' : 'academic';
            const key = deck + '/manual/' + (crypto.randomUUID?.() ?? Date.now().toString());
            if (
              [...plan.sessions.flatMap((s) => s.keys), ...learned, ...plan.stars].some(
                (k) => normalize(cards.get(k).text) === id,
              )
            ) {
              setDuplicate(true);
              return;
            }
            const now = Date.now();
            cards.set(key, { deck, manual: true, text: word.trim(), ipa: '', meaning: meaning.trim() });
            commit({
              ...plan,
              stars: saveStar ? [key, ...plan.stars] : plan.stars,
              records: { ...plan.records, [key]: { seen: now, due: now, level: 0 } },
            });
            setWord('');
            setMeaning('');
            addDialog.current.close();
            book('手录');
            setMessage('已加入待复习列表');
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
          <label className="check">
            <input type="checkbox" checked={saveStar} onChange={(e) => setSaveStar(e.target.checked)} />
            同时加入收藏
          </label>
          {duplicate && <p>已在词本或当前学习组中</p>}
          <button type="submit" className="primary" disabled={!word.trim() || !meaning.trim()}>
            添加并安排复习
          </button>
        </form>
      </dialog>
      <dialog ref={settings} aria-label="学习设置">
        <header>
          <h2>
            学习设置 <small>· v3.1</small>
          </h2>
          <button className="icon" aria-label="关闭" onClick={() => settings.current.close()}>
            <X />
          </button>
        </header>
        <button className="option account-link" onClick={account}>
          <Cloud size={20} />
          云同步<small>{user ? sync.state : '未登录'}</small>
          <ChevronRight size={18} />
        </button>
        <h3>学习模式</h3>
        {(Object.keys(modes) as Mode[]).map((deck) => (
          <button
            key={deck}
            className="option"
            aria-pressed={plan.deck === deck}
            onClick={() => commit(switchBook(plan, deck))}
          >
            {modes[deck]}
            <small>{deck === 'mixed' ? '4 个实用词 + 1 个表达' : sizes[deck].toLocaleString() + ' 词'}</small>
            {plan.deck === deck && <Check size={18} />}
          </button>
        ))}
        <p>混合模式还可学 {mixedRemaining(plan)} 张，每五张含一个表达。切换模式会保留进度。</p>
        <h3>每日新词目标</h3>
        <div className="tabs">
          {[5, ...(goal === 6 ? [6] : []), 10, 15, 20].map((n) => (
            <button key={n} aria-pressed={goal === n} onClick={() => commit({ ...plan, goal: n })}>
              {n} 词
            </button>
          ))}
        </div>
        <h3>每组词数</h3>
        <div className="tabs">
          {[3, 5, 10].map((size) => (
            <button key={size} aria-pressed={plan.size === size} onClick={() => commit({ ...plan, size })}>
              {size} 词
            </button>
          ))}
        </div>
        <p>新组按剩余目标取词，调整组大小不影响已开始的组。</p>
        <p>
          <Headphones size={16} /> 背词默认静音，随时可点喇叭朗读。
        </p>
        {canSpeak && (
          <label className="check">
            <input
              type="checkbox"
              checked={!!plan.auto}
              onChange={(e) => commit({ ...plan, auto: e.target.checked })}
            />
            翻到新卡时自动朗读
          </label>
        )}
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
          备份与恢复<small>{user ? '当前账号' : '仅存本机'}</small>
          <ChevronRight size={18} />
        </button>
        <p>
          今天复习 {stats.reviewed} 次 · 累计记录 {learned.length} 词{stats.speaking ? ' · 已跟读' : ''}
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
