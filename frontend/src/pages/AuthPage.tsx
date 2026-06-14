import { useEffect, useState } from 'react';
import { login, register } from '../api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

const BrainSvg = () => (
  <svg viewBox="0 0 32 32" fill="none" stroke="var(--primary)" strokeWidth={1.5} strokeLinecap="round">
    <circle cx="16" cy="16" r="12"/>
    <path d="M16 8 C10 8 8 12 8 16 C8 20 10 24 16 24 C22 24 24 20 24 16 C24 12 22 8 16 8"/>
    <line x1="16" y1="10" x2="16" y2="22"/>
    <line x1="10" y1="16" x2="22" y2="16"/>
  </svg>
);

export function AuthPage() {
  const { setToken } = useAuth();
  const { notify } = useToast();
  const [tab, setTab] = useState<'login' | 'register'>('login');

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [loginLoading, setLoginLoading] = useState(false);

  const [rName, setRName] = useState('');
  const [rEmail, setREmail] = useState('');
  const [rPass, setRPass] = useState('');
  const [rRole, setRRole] = useState<'doctor' | 'admin'>('doctor');
  const [showRPw, setShowRPw] = useState(false);
  const [regLoading, setRegLoading] = useState(false);

  useEffect(() => { document.title = 'Sign In — NeuraScan'; return () => { document.title = 'NeuraScan'; }; }, []);

  async function doLogin(e: React.FormEvent) {
    e.preventDefault();
    if (!email || !password) { notify('Please fill all fields', 'error'); return; }
    setLoginLoading(true);
    try {
      const d = await login(email, password);
      setToken(d.access_token);
    } catch (err: unknown) {
      notify((err as Error).message, 'error');
    } finally {
      setLoginLoading(false);
    }
  }

  async function doRegister(e: React.FormEvent) {
    e.preventDefault();
    if (!rName || !rEmail || !rPass) { notify('Please fill all fields', 'error'); return; }
    if (rPass.length < 6) { notify('Password must be at least 6 characters', 'error'); return; }
    setRegLoading(true);
    try {
      await register(rName, rEmail, rPass, rRole);
      notify('Account created! Please sign in.', 'success');
      setEmail(rEmail);
      setTab('login');
    } catch (err: unknown) {
      notify((err as Error).message, 'error');
    } finally {
      setRegLoading(false);
    }
  }

  return (
    <div id="auth-screen">
      <div className="auth-bg" />
      <div className="auth-grid" />
      <div className="auth-blob" />
      <div className="auth-blob" />
      <div className="auth-blob" />
      <div className="auth-card">
        <div className="auth-logo">
          <BrainSvg />
          <span className="auth-logo-text">Neura<span>Scan</span></span>
        </div>
        <h1 className="auth-title">
          {tab === 'login' ? 'Welcome back' : 'Create account'}
        </h1>
        <p className="auth-sub">
          {tab === 'login' ? 'Sign in to your medical dashboard' : 'Register your NeuraScan account'}
        </p>

        <div className="auth-tabs">
          <button className={`auth-tab${tab === 'login' ? ' active' : ''}`} onClick={() => setTab('login')}>Sign In</button>
          <button className={`auth-tab${tab === 'register' ? ' active' : ''}`} onClick={() => setTab('register')}>Register</button>
        </div>

        {tab === 'login' ? (
          <form onSubmit={doLogin}>
            <div className="field">
              <label>Email</label>
              <input type="email" placeholder="doctor@hospital.com" value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <div className="field">
              <label>Password</label>
              <div style={{ position: 'relative' }}>
                <input type={showPw ? 'text' : 'password'} placeholder="••••••••" value={password} onChange={(e) => setPassword(e.target.value)} style={{ paddingRight: 38 }} />
                <button type="button" onClick={() => setShowPw((v) => !v)} style={{ position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--muted)', padding: 0, display: 'flex' }} tabIndex={-1}>
                  {showPw
                    ? <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></svg>
                    : <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                  }
                </button>
              </div>
            </div>
            <button type="submit" className="btn btn-primary btn-full" disabled={loginLoading}>
              {loginLoading ? <><span className="spinner" /> Signing in…</> : 'Sign In'}
            </button>
          </form>
        ) : (
          <form onSubmit={doRegister}>
            <div className="field">
              <label>Full Name</label>
              <input type="text" placeholder="Dr. Jane Smith" value={rName} onChange={(e) => setRName(e.target.value)} />
            </div>
            <div className="field">
              <label>Email</label>
              <input type="email" placeholder="doctor@hospital.com" value={rEmail} onChange={(e) => setREmail(e.target.value)} />
            </div>
            <div className="field">
              <label>Password <span style={{ color: 'var(--muted)', fontWeight: 400, fontSize: 11 }}>(min. 6 characters)</span></label>
              <div style={{ position: 'relative' }}>
                <input type={showRPw ? 'text' : 'password'} placeholder="••••••••" value={rPass} onChange={(e) => setRPass(e.target.value)} style={{ paddingRight: 38 }} />
                <button type="button" onClick={() => setShowRPw((v) => !v)} style={{ position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--muted)', padding: 0, display: 'flex' }} tabIndex={-1}>
                  {showRPw
                    ? <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></svg>
                    : <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                  }
                </button>
              </div>
            </div>
            <div className="field">
              <label>Role</label>
              <select value={rRole} onChange={(e) => setRRole(e.target.value as 'doctor' | 'admin')}>
                <option value="doctor">Doctor</option>
                <option value="admin">Administrator</option>
              </select>
            </div>
            <button type="submit" className="btn btn-primary btn-full" disabled={regLoading}>
              {regLoading ? <><span className="spinner" /> Creating account…</> : 'Create Account'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
