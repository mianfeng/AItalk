import React, { useState, useEffect } from 'react';
import type { User } from '@supabase/supabase-js';
import MobileStudy from './components/MobileStudy';
import { Connect } from './components/Account';
import { enabled, loadCloud } from './services/cloud';
import { accountKey } from './services/syncModel';

function linked(uid?: string) {
  try {
    return !!uid && localStorage.getItem(accountKey(uid)) !== null;
  } catch {
    return false;
  }
}
function hasLogin() {
  if (!enabled) return false;
  try {
    return !!localStorage.getItem('wayword.auth') || /access_token=|error_description=/.test(location.hash);
  } catch {
    return false;
  }
}
export default function App() {
  const [watch, setWatch] = useState(hasLogin);
  const [authFailed, setAuthFailed] = useState(false);
  const [user, setUser] = useState<User | null | undefined>(watch ? undefined : null);
  const [profile, setProfile] = useState('');
  const [recover, setRecover] = useState(
    () => new URLSearchParams(location.hash.slice(1)).get('type') === 'recovery',
  );
  useEffect(() => {
    if (!watch || !enabled) return;
    let disposed = false;
    let release: () => void;
    loadCloud()
      .then((client) => {
        if (disposed) return;
        const { data } = client.auth.onAuthStateChange((event, session) => {
          if (event === 'PASSWORD_RECOVERY') setRecover(true);
          if (!session) setRecover(false);
          setUser(session?.user ?? null);
          setProfile(session && linked(session.user.id) ? session.user.id : '');
        });
        release = () => data.subscription.unsubscribe();
      })
      .catch(() => {
        if (!disposed) {
          setAuthFailed(true);
          setUser(null);
          setWatch(false);
        }
      });
    return () => {
      disposed = true;
      release?.();
    };
  }, [watch]);
  if (user === undefined)
    return (
      <div className="pocket">
        <main>
          <p className="notes">正在打开 Wayword…</p>
        </main>
      </div>
    );
  if (user && (!profile || recover))
    return (
      <Connect
        key={user.id}
        user={user}
        recover={recover}
        done={() => {
          setRecover(false);
          setProfile(linked(user.id) ? user.id : '');
        }}
      />
    );
  return (
    <MobileStudy
      key={profile || 'guest'}
      user={user}
      authFailed={authFailed}
      onAccount={() => {
        setAuthFailed(false);
        setWatch(true);
      }}
    />
  );
}
