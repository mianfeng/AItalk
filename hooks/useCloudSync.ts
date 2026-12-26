import { useEffect, useRef, useState } from 'react';
import { type Plan, storageKey } from '../services/pocketStudy';
import { activate, readPlan, serialize, validate, type Snapshot } from '../services/studyStorage';
import { accountKey, cached, fresh, merge, withDevice, type Cache, type Remote } from '../services/syncModel';
import { conflict, explain, fetchCloud, head, publish } from '../services/cloud';

export function loadStudy(uid?: string) {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(uid ? accountKey(uid) : storageKey);
    const plan = uid ? activate(cached(raw).snapshot) : readPlan();
    return { plan, raw, locked: false };
  } catch {
    return {
      plan: activate(fresh()),
      raw,
      locked: true,
    };
  }
}
export type SyncProps = {
  uid?: string;
  initial: ReturnType<typeof loadStudy>;
  safe: boolean;
  apply: (plan: Plan) => void;
};
export function useCloudSync({ uid, initial, safe, apply }: SyncProps) {
  const key = uid ? accountKey(uid) : storageKey;
  const persisted = useRef(initial.raw);
  const latest = useRef({ safe, apply });
  latest.current = { safe, apply };
  const live = useRef(false);
  const busy = useRef(false);
  const timer = useRef<number>(undefined);
  const [stale, setStale] = useState(false);
  const [failed, setFailed] = useState(initial.locked);
  const blocked = useRef(initial.locked);
  const locked = useRef(initial.locked);
  const [state, setState] = useState(uid ? (initial.locked ? '本机缓存损坏' : '正在同步') : '仅本机');
  const [detail, setDetail] = useState('');
  const [last, setLast] = useState(() =>
    uid && initial.raw && !initial.locked ? cached(initial.raw).checkedAt : 0,
  );
  const [working, setWorking] = useState(false);
  const [resetElsewhere, setResetElsewhere] = useState(false);
  function available() {
    if (!live.current) return false;
    if (localStorage.getItem(key) !== persisted.current) {
      setStale(true);
      return false;
    }
    return true;
  }
  function write(raw: string) {
    localStorage.setItem(key, raw);
    persisted.current = raw;
    locked.current = false;
    blocked.current = false;
    setFailed(false);
  }
  function schedule(delay = 650) {
    if (!uid || !live.current) return;
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void sync(), delay);
  }
  function save(plan: Plan) {
    if (locked.current) return;
    try {
      if (!available()) return;
      const raw = serialize(plan);
      if (!uid) {
        write(raw);
        return;
      }
      const s = cached(persisted.current);
      // The local snapshot and pending ancestor are one atomic storage write.
      write(JSON.stringify({ ...s, base: s.base ?? s.snapshot.plan, snapshot: JSON.parse(raw) }));
      setState('待同步');
      if (document.hidden) void sync();
      else schedule();
    } catch {
      blocked.current = true;
      setFailed(true);
    }
  }
  function accept(row: Remote, device: Plan, applyChanges: boolean) {
    const snapshot = withDevice(row.snapshot, device);
    const checkedAt = Date.now();
    write(JSON.stringify({ ...row, snapshot, checkedAt } satisfies Cache));
    if (applyChanges) latest.current.apply(activate(snapshot));
    setLast(checkedAt);
    setState('已同步');
    setResetElsewhere(false);
    setDetail('');
  }
  async function sync(forcePull = false) {
    if (!uid || (blocked.current && !(locked.current && forcePull)) || !live.current) return;
    if (busy.current) {
      schedule(900);
      return;
    }
    const start = persisted.current;
    const unchanged = () => available() && persisted.current === start && !blocked.current;
    busy.current = true;
    setWorking(true);
    try {
      if (locked.current) {
        const remote = await fetchCloud(uid);
        if (!remote) throw Error(conflict);
        if (available() && persisted.current === start && latest.current.safe)
          accept(remote, initial.plan, true);
        return;
      }
      if (!unchanged()) return;
      const local = cached(start);
      const meta = await head(uid);
      if (!unchanged()) return;
      if (meta.revision === local.revision && !local.base) {
        setState('已同步');
        setDetail('');
        setLast(Date.now());
        return;
      }
      if (meta.revision === local.revision) {
        const next = await publish(uid, local.snapshot, local);
        if (unchanged()) accept(next, local.snapshot.plan, false);
        else if (available() && !blocked.current) {
          // We edited again during this upload. The accepted version is now the
          // common ancestor, so undo and un-star actions still take effect.
          const pending = cached(persisted.current);
          write(JSON.stringify({ ...pending, revision: next.revision, base: next.snapshot.plan }));
          schedule();
        }
        return;
      }
      if (!latest.current.safe) {
        setState('回首页同步');
        return;
      }
      const remote = await fetchCloud(uid);
      if (!remote) throw Error(conflict);
      if (!unchanged()) return;
      if (!latest.current.safe) {
        setState('回首页同步');
        return;
      }
      if (local.base && !forcePull) {
        if (local.generation !== remote.generation) {
          setResetElsewhere(true);
          setState('等待确认');
          setDetail('另一台设备已重置或恢复备份。已暂停上传，避免旧进度回流。请先备份本机未同步内容。');
          return;
        }
        const next = merge(local.base, local.snapshot, remote.snapshot);
        const saved = await publish(uid, next, remote);
        if (unchanged() && latest.current.safe) accept(saved, local.snapshot.plan, true);
        else schedule();
      } else accept(remote, local.snapshot.plan, true);
    } catch (e) {
      if (live.current) {
        setDetail(explain(e));
        setState('稍后重试');
        if (e.message === conflict) schedule(1200);
      }
    } finally {
      busy.current = false;
      if (live.current) setWorking(false);
    }
  }
  async function replace(s: Snapshot) {
    validate(s);
    if (!available() || busy.current) throw Error('请等待同步完成或刷新后再试。');
    if (!uid) {
      write(JSON.stringify(s));
      latest.current.apply(activate(s));
      return;
    }
    const start = persisted.current;
    busy.current = true;
    setWorking(true);
    try {
      const local = cached(start);
      const copy = await publish(uid, s, local, true);
      if (!available() || persisted.current !== start) throw Error(conflict);
      accept(copy, s.plan, true);
    } catch (e) {
      throw Error(explain(e));
    } finally {
      busy.current = false;
      setWorking(false);
    }
  }
  useEffect(() => {
    live.current = true;
    const changed = (e: StorageEvent) => {
      if (e.key === key || e.key === null) available();
    };
    window.addEventListener('storage', changed);
    const refresh = () => {
      if (!document.hidden) schedule(80);
    };
    const interval = uid ? window.setInterval(refresh, 30000) : undefined;
    window.addEventListener('online', refresh);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    refresh();
    return () => {
      live.current = false;
      clearTimeout(timer.current);
      clearInterval(interval);
      window.removeEventListener('storage', changed);
      window.removeEventListener('online', refresh);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [key]);
  useEffect(() => {
    if (safe) schedule(200);
  }, [safe]);
  return {
    save,
    replace,
    sync,
    state,
    detail,
    working,
    resetElsewhere,
    last,
    stale,
    failed,
    locked: locked.current,
  };
}
