import { useState, useEffect } from 'react';
import { supabase } from './supabaseClient';

const AVATAR_OPTIONS = ['🧑🏽‍💻', '👩🏽', '🧑🏻', '🧑🏽', '👩🏼', '🧔🏻', '👩🏾', '🧢', '🕶️', '🦊', '🐻'];

function NudgeLogo() {
  return (
    <svg
      className="nudge-logo-svg"
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <rect x="2" y="2" width="32" height="32" rx="10" fill="#141622" stroke="#ff4fd8" strokeWidth="2" />
      <path d="M21 10.5C24.2 12 26 14.8 26 18C26 21.2 24.2 24 21 25.5" stroke="#00e5ff" strokeWidth="2.2" strokeLinecap="round" />
      <circle cx="13.5" cy="18" r="4.5" fill="#ff4fd8" />
      <circle cx="20.5" cy="18" r="2" fill="#00e5ff" />
    </svg>
  );
}

export function cleanHandle(value) {
  return value.replace(/^@+/, '').toLowerCase().replace(/[^a-z0-9_]/g, '');
}

export default function Auth({ onAuthSuccess }) {
  const [mode, setMode] = useState('signup'); // 'signup' | 'login'
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [avatar, setAvatar] = useState('🧑🏽‍💻');

  const [usernameStatus, setUsernameStatus] = useState('idle'); // 'idle' | 'checking' | 'available' | 'taken' | 'short'
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');

  // Live debounced unique username check
  useEffect(() => {
    if (mode !== 'signup') {
      setUsernameStatus('idle');
      return;
    }
    const handle = cleanHandle(username);
    if (!handle) {
      setUsernameStatus('idle');
      return;
    }
    if (handle.length < 3) {
      setUsernameStatus('short');
      return;
    }

    let cancelled = false;
    setUsernameStatus('checking');

    const timer = setTimeout(async () => {
      const { data, error } = await supabase.rpc('is_username_available', { u: handle });
      if (cancelled) return;
      if (error) {
        setUsernameStatus('idle');
        return;
      }
      setUsernameStatus(data ? 'available' : 'taken');
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [username, mode]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    setInfoMsg('');

    const cleanEmail = email.trim();
    if (!cleanEmail || !password) {
      setErrorMsg('Enter your email and password.');
      return;
    }

    if (mode === 'signup') {
      const handle = cleanHandle(username);
      if (handle.length < 3) {
        setErrorMsg('Username must be at least 3 characters (letters, numbers, or _).');
        return;
      }
      if (usernameStatus === 'taken') {
        setErrorMsg(`@${handle} is already taken. Pick another username.`);
        return;
      }

      setSubmitting(true);
      const { data, error } = await supabase.auth.signUp({
        email: cleanEmail,
        password,
      });

      if (error) {
        setSubmitting(false);
        setErrorMsg(error.message);
        return;
      }

      if (!data.session || !data.user) {
        setSubmitting(false);
        setInfoMsg('Account created! Check your email to confirm, or disable "Confirm email" in Supabase Auth settings for testing.');
        return;
      }

      const { error: profileError } = await supabase.from('profiles').insert({
        id: data.user.id,
        username: handle,
        display_name: displayName.trim() || handle,
        avatar,
      });

      setSubmitting(false);
      if (profileError) {
        if (profileError.code === '23505') {
          setErrorMsg(`@${handle} was just claimed. Try a different username.`);
        } else {
          setErrorMsg(profileError.message);
        }
        return;
      }

      onAuthSuccess?.(data.session);
    } else {
      setSubmitting(true);
      const { data, error } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });
      setSubmitting(false);

      if (error) {
        setErrorMsg(error.message);
        return;
      }
      onAuthSuccess?.(data.session);
    }
  };

  return (
    <div className="app-shell auth-shell">
      <div className="brand-lockup" style={{ marginBottom: 8 }}>
        <NudgeLogo />
        <h1>Nudge</h1>
      </div>
      <p className="auth-tagline">Small favors, zero awkward scorekeeping.</p>

      <form className="composer-card auth-card" onSubmit={handleSubmit}>
        <div className="quest-tabs" style={{ marginBottom: 16 }}>
          <button
            type="button"
            className={`quest-tab-btn ${mode === 'signup' ? 'active' : ''}`}
            onClick={() => {
              setMode('signup');
              setErrorMsg('');
              setInfoMsg('');
            }}
          >
            Sign Up
          </button>
          <button
            type="button"
            className={`quest-tab-btn ${mode === 'login' ? 'active' : ''}`}
            onClick={() => {
              setMode('login');
              setErrorMsg('');
              setInfoMsg('');
            }}
          >
            Log In
          </button>
        </div>

        {mode === 'signup' && (
          <>
            <label className="field-label" style={{ marginTop: 0 }}>Pick your avatar</label>
            <div className="emoji-picker-grid">
              {AVATAR_OPTIONS.map((em) => (
                <button
                  key={em}
                  type="button"
                  className={`emoji-opt ${avatar === em ? 'selected' : ''}`}
                  onClick={() => setAvatar(em)}
                >
                  {em}
                </button>
              ))}
            </div>

            <label className="field-label">Unique Username</label>
            <div className="location-input-wrap">
              <span className="loc-icon handle-at">@</span>
              <input
                type="text"
                className="favor-input loc-field"
                placeholder="nathan_p"
                value={username}
                onChange={(e) => setUsername(cleanHandle(e.target.value))}
                autoCapitalize="none"
                autoCorrect="off"
                required
              />
            </div>
            {usernameStatus === 'short' && (
              <p className="username-hint hint-warn">At least 3 characters required</p>
            )}
            {usernameStatus === 'checking' && (
              <p className="username-hint">Checking availability...</p>
            )}
            {usernameStatus === 'available' && (
              <p className="username-hint hint-ok">@{cleanHandle(username)} is available</p>
            )}
            {usernameStatus === 'taken' && (
              <p className="username-hint hint-err">@{cleanHandle(username)} is already taken</p>
            )}

            <label className="field-label">Display Name</label>
            <input
              type="text"
              className="favor-input"
              placeholder="Nathan"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              required
            />
          </>
        )}

        <label className="field-label" style={mode === 'login' ? { marginTop: 0 } : undefined}>
          Email
        </label>
        <input
          type="email"
          className="favor-input"
          placeholder="you@example.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          autoComplete="email"
          required
        />

        <label className="field-label">Password</label>
        <input
          type="password"
          className="favor-input"
          placeholder="At least 6 characters"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
          minLength={6}
          required
        />

        {errorMsg && <div className="auth-error">{errorMsg}</div>}
        {infoMsg && <div className="auth-info">{infoMsg}</div>}

        <button
          type="submit"
          className="send-btn"
          style={{ marginTop: 16 }}
          disabled={submitting || (mode === 'signup' && usernameStatus === 'taken')}
        >
          {submitting
            ? 'Working...'
            : mode === 'signup'
            ? 'Create Account'
            : 'Log In'}
        </button>
      </form>
    </div>
  );
}