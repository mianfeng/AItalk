import React, { useState, useEffect } from 'react';
import type { User } from '@supabase/supabase-js';
import { Cloud, CloudCheck, RefreshCw } from 'lucide-react';
import { cloud, enabled, loadCloud, explain, site, fetchCloud, publish } from '../services/cloud';
import { accountKey, fresh, merge, withDevice, type Remote } from '../services/syncModel';
import { readPlan, serialize, type Snapshot } from '../services/studyStorage';
import { emptyPlan, storageKey } from '../services/pocketStudy';
import type { useCloudSync } from '../hooks/useCloudSync';

function Summary({ s, label }: { s: Snapshot; label: string }) {
  return (
    <div className="account-count">
      <b>{label}</b>
      <span>
        {Object.keys(s.plan.records).length} 词 · 收藏 {s.plan.stars.length} ·{' '}
        {Object.keys(s.plan.days).length} 天
      </span>
    </div>
  );
}
function SignOut() {
  const [error, setError] = useState('');
  return (
    <>
      <button
        className="under"
        onClick={async () => {
          const { error } = await cloud.auth.signOut({ scope: 'local' });
          if (error) setError('退出失败，请联网后重试。');
        }}
      >
        退出此设备的账号
      </button>
      {error && <p role="alert">{error}</p>}
    </>
  );
}
function Password({
  value,
  setValue,
  isNew = true,
}: {
  value: string;
  setValue: (s: string) => void;
  isNew?: boolean;
}) {
  return (
    <label>
      {isNew ? '设置密码' : '密码'}
      <input
        className="field"
        type="password"
        required
        autoComplete={isNew ? 'new-password' : 'current-password'}
        minLength={isNew ? 8 : 1}
        placeholder={isNew ? '至少 8 位，使用独立密码' : '输入 Wayword 密码'}
        value={value}
        onChange={(e) => setValue(e.target.value)}
      />
    </label>
  );
}
function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState<'登录' | '注册' | '找回密码'>('登录');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  if (!enabled) return <p className="notes">当前环境仅支持本机学习。</p>;
  function change(next: typeof mode) {
    setMode(next);
    setPassword('');
    setNote('');
  }
  return (
    <section className="panel">
      <h2>换台设备，接着学</h2>
      <p className="notes">
        手机和电脑使用同一个 Wayword 账号。首次连接时，你可以选择从零开始或带上本机进度。
      </p>
      <div className="tabs">
        {(['登录', '注册'] as const).map((m) => (
          <button key={m} disabled={busy} aria-pressed={mode === m} onClick={() => change(m)}>
            {m}
          </button>
        ))}
      </div>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          setBusy(true);
          setNote('');
          try {
            const client = await loadCloud();
            const credentials = { email: email.trim(), password };
            const { error } =
              mode === '找回密码'
                ? await client.auth.resetPasswordForEmail(credentials.email, { redirectTo: site })
                : mode === '注册'
                  ? await client.auth.signUp({ ...credentials, options: { emailRedirectTo: site } })
                  : await client.auth.signInWithPassword(credentials);
            if (error) throw error;
            setPassword('');
            if (mode !== '登录') {
              setNote(
                mode === '注册'
                  ? '请查收验证邮件，点邮件中的确认链接。已注册可直接登录。'
                  : '请查收重设密码邮件，在原浏览器打开链接。',
              );
              setMode('登录');
            }
          } catch (e) {
            setNote(explain(e));
          } finally {
            setBusy(false);
          }
        }}
      >
        <label>
          邮箱
          <input
            type="email"
            required
            autoComplete="email"
            className="field"
            placeholder="name@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        {mode !== '找回密码' && <Password isNew={mode === '注册'} value={password} setValue={setPassword} />}
        <button className="primary" disabled={busy}>
          {busy
            ? '请稍候…'
            : mode === '注册'
              ? '注册并发送验证邮件'
              : mode === '登录'
                ? '登录 Wayword'
                : '发送重设邮件'}
        </button>
      </form>
      {note && (
        <p className="notes account-message" role="status">
          {note}
        </p>
      )}
      {mode === '登录' && (
        <button className="under" disabled={busy} onClick={() => change('找回密码')}>
          忘记密码
        </button>
      )}
      <p className="notes">
        个人版仅向 Supabase 项目团队邮箱发送验证邮件。首次使用请注册独立的 Wayword 密码。
      </p>
    </section>
  );
}
function localStudy() {
  try {
    const plan = readPlan();
    return { snapshot: JSON.parse(serialize(plan)) as Snapshot, raw: localStorage.getItem(storageKey) };
  } catch {
    return null;
  }
}
export function Connect({ user, done, recover }: { user: User; done: () => void; recover: boolean }) {
  const [local] = useState(localStudy);
  const [remote, setRemote] = useState<Remote | null>();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [password, setPassword] = useState('');
  async function check() {
    setBusy(true);
    setRemote(undefined);
    setNote('');
    try {
      setRemote(await fetchCloud(user.id));
    } catch (e) {
      setNote(explain(e));
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    if (!recover) void check();
  }, [recover]);
  async function connect(choice: 'cloud' | 'local' | 'new' | 'merge') {
    if (busy || remote === undefined) return;
    setBusy(true);
    try {
      const key = accountKey(user.id);
      if (localStorage.getItem(key)) {
        done();
        return;
      }
      if ((choice === 'local' || choice === 'merge') && local.raw !== localStorage.getItem(storageKey)) {
        setNote('本机进度有变化，请刷新再选择。');
        return;
      }
      const row =
        choice === 'cloud'
          ? remote
          : choice === 'merge'
            ? await publish(user.id, merge(emptyPlan, local.snapshot, remote.snapshot), remote)
            : await publish(user.id, choice === 'new' ? fresh() : local.snapshot);
      if (!row) throw Error();
      if (!localStorage.getItem(key)) {
        const snapshot = withDevice(row.snapshot, local?.snapshot.plan ?? emptyPlan);
        localStorage.setItem(key, JSON.stringify({ ...row, snapshot, checkedAt: Date.now() }));
      }
      done();
    } catch (e) {
      setNote(explain(e));
      setRemote(undefined);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="pocket">
      <header>
        <b>Wayword · 云同步</b>
        <Cloud />
      </header>
      <main>
        <div className="account panel">
          <h2>{recover ? '重设密码' : '从哪里开始？'}</h2>
          <p className="notes">{user.email}</p>
          {recover ? (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setBusy(true);
                const { error } = await cloud.auth.updateUser({ password });
                setBusy(false);
                if (error) setNote(explain(error));
                else done();
              }}
            >
              <Password value={password} setValue={setPassword} />
              <button className="primary" disabled={busy}>
                保存新密码
              </button>
            </form>
          ) : (
            <>
              {local ? (
                <Summary label="本机访客" s={local.snapshot} />
              ) : (
                <p className="notes">无法读取本机记录，原内容会保留。</p>
              )}
              {remote && <Summary label="云端" s={remote.snapshot} />}
              {remote === null && (
                <p className="notes">云端还没有学习记录。选「从零开始」会保留本机访客记录，旧词不会上传。</p>
              )}
              {remote && (
                <p className="notes">
                  选「使用云端进度」就能接着学，本机访客记录会单独保留。只有选择合并才会上传本机词本和历史。旧版统计有重叠时取较大值。
                </p>
              )}
              {remote !== undefined && (
                <>
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={() => connect(remote ? 'cloud' : 'new')}
                  >
                    {remote ? '使用云端进度' : '从零开始'}
                  </button>
                  {local && (
                    <button
                      className="plain"
                      disabled={busy}
                      onClick={() => connect(remote ? 'merge' : 'local')}
                    >
                      {remote ? '合并本机与云端记录' : '上传本机进度'}
                    </button>
                  )}
                </>
              )}
              {remote === undefined && !busy && (
                <button className="plain" onClick={check}>
                  重新连接
                </button>
              )}
              {busy && (
                <p className="notes" role="status">
                  正在连接云端…
                </p>
              )}
            </>
          )}
          {note && (
            <p className="notes" role="alert">
              {note}
            </p>
          )}
          {!busy && <SignOut />}
        </div>
      </main>
    </div>
  );
}

export function Account({
  user,
  sync,
  snapshot,
  backup,
}: {
  user?: User;
  sync: ReturnType<typeof useCloudSync>;
  snapshot: () => Snapshot;
  backup: () => void;
}) {
  const [notice, setNotice] = useState('');
  const [confirm, setConfirm] = useState<'reset' | 'pull'>();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const disabled = busy || sync.working || sync.stale;
  async function submit() {
    setBusy(true);
    setNote('');
    try {
      if (confirm === 'pull') await sync.sync(true);
      else {
        const s = fresh(),
          device = snapshot().plan;
        s.plan = { ...s.plan, voice: device.voice, auto: device.auto };
        await sync.replace(s);
        setNotice('已重新开始，学习记录已归零。');
      }
      setConfirm(undefined);
    } catch (e) {
      setNote(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="account">
      {!user ? (
        <Login />
      ) : (
        <section className="panel">
          <h2>
            <CloudCheck size={21} /> {sync.working ? '同步中…' : sync.state}
          </h2>
          <p className="notes">{user.email}</p>
          <Summary label="当前账号" s={snapshot()} />
          {sync.last > 0 && <p className="notes">上次同步 {new Date(sync.last).toLocaleString('zh-CN')}</p>}
          {sync.detail && (
            <p role="status" className="notes account-message">
              {sync.detail}
            </p>
          )}
          <button className="plain" disabled={disabled || sync.locked} onClick={() => sync.sync()}>
            <RefreshCw size={16} /> 立即同步
          </button>
          {(sync.resetElsewhere || sync.locked) && (
            <button disabled={disabled} className="plain" onClick={() => setConfirm('pull')}>
              改用云端进度
            </button>
          )}
          <p className="notes">
            在线时自动同步词本、复习、目标和学习位置。断网时先在本机保存。朗读偏好、录音和外观不上传。
          </p>
          <p className="notes">退出后显示独立的访客记录。本机保留账号缓存，请只在自己的设备上使用。</p>
          {!disabled && <SignOut />}
        </section>
      )}
      <section className="panel">
        <h3>{user ? '账号学习记录' : '本机访客记录'}</h3>
        {notice && (
          <p className="notes" role="status">
            {notice}
          </p>
        )}
        <button className="option" onClick={backup}>
          备份与恢复
        </button>
        {!confirm ? (
          <button
            className="under danger"
            disabled={disabled || (!!user && sync.locked)}
            onClick={() => setConfirm('reset')}
          >
            重新开始学习
          </button>
        ) : (
          <>
            <p role="alert" className="notes">
              {confirm === 'pull'
                ? '将放弃本机尚未同步的改动，加载最新云端记录。'
                : (user
                    ? '会清空此账号在所有设备的词本、收藏、历史和学习进度。'
                    : '只清空此浏览器的访客词本、收藏、历史和学习进度。') + '目标恢复为每天 10 词。'}{' '}
              此操作无法撤销，建议先备份。
            </p>
            <button className="plain" disabled={disabled} onClick={() => setConfirm(undefined)}>
              取消
            </button>
            <button className="under danger" disabled={disabled} onClick={submit}>
              {confirm === 'pull' ? '确认改用云端' : '确认清空并重新开始'}
            </button>
          </>
        )}
        {note && (
          <p className="notes" role="alert">
            {note}
          </p>
        )}
      </section>
    </div>
  );
}
