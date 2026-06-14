import { useEffect, useState } from 'react';
import { changePassword, updateMe } from '../api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

function fmtShort(iso: string | null) {
  if (!iso) return '—';
  const d = /[Z+]/.test(iso) ? new Date(iso) : new Date(iso + 'Z');
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Almaty' });
}

export function ProfilePage() {
  const { user, refreshUser } = useAuth();
  const { notify } = useToast();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(user?.full_name ?? '');
  const [specialty, setSpecialty] = useState(user?.specialty ?? '');
  const [phone, setPhone] = useState(user?.phone ?? '');
  const [loading, setLoading] = useState(false);
  const [saved, setSaved] = useState(false);
  const [changingPw, setChangingPw] = useState(false);
  const [currentPw, setCurrentPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [pwLoading, setPwLoading] = useState(false);

  const initials = user?.full_name.split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase() ?? '?';

  useEffect(() => { document.title = 'Profile — NeuraScan'; return () => { document.title = 'NeuraScan'; }; }, []);

  async function save() {
    setLoading(true);
    try {
      await updateMe({ full_name: name, specialty, phone });
      await refreshUser();
      notify('Profile updated', 'success');
      setSaved(true);
      setEditing(false);
      setTimeout(() => setSaved(false), 2500);
    } catch (e: unknown) {
      notify((e as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }

  function cancelEdit() {
    setName(user?.full_name ?? '');
    setSpecialty(user?.specialty ?? '');
    setPhone(user?.phone ?? '');
    setEditing(false);
  }

  async function handleChangePassword() {
    if (newPw !== confirmPw) { notify('Passwords do not match', 'error'); return; }
    if (newPw.length < 6) { notify('New password must be at least 6 characters', 'error'); return; }
    setPwLoading(true);
    try {
      await changePassword(currentPw, newPw);
      notify('Password updated successfully', 'success');
      setChangingPw(false);
      setCurrentPw(''); setNewPw(''); setConfirmPw('');
    } catch (e: unknown) {
      notify((e as Error).message, 'error');
    } finally {
      setPwLoading(false);
    }
  }

  return (
    <div className="page">
      <div className="page-header">
        <h1>Profile</h1>
        <p>Manage your account information</p>
      </div>

      <div className="grid-2">
        <div className="card">
          <div className="profile-avatar-wrap">
            <div className="profile-avatar">{initials}</div>
            <div className="profile-avatar-info">
              <div className="profile-avatar-name">{user?.full_name}</div>
              <div className="profile-avatar-sub">{user?.specialty || 'No specialty set'}</div>
            </div>
          </div>

          <div className="card-header" style={{ marginBottom: 20 }}>
            <div className="card-title" style={{ marginBottom: 0 }}>Personal Information</div>
            {!editing ? (
              <button className="btn btn-ghost btn-sm" onClick={() => setEditing(true)}>
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
                  <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>
                  <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>
                </svg>
                Edit
              </button>
            ) : (
              <div style={{ display: 'flex', gap: 8 }}>
                <button className="btn btn-ghost btn-sm" onClick={cancelEdit}>Cancel</button>
                <button className="btn btn-primary btn-sm" onClick={save} disabled={loading}>
                  {loading ? <><span className="spinner" /> Saving…</> : 'Save'}
                </button>
              </div>
            )}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            {editing ? (
              <>
                <div className="field">
                  <label>Full Name</label>
                  <input type="text" value={name} onChange={(e) => setName(e.target.value)} />
                </div>
                <div className="field">
                  <label>Specialty</label>
                  <input type="text" placeholder="e.g. Neuroradiology" value={specialty} onChange={(e) => setSpecialty(e.target.value)} />
                </div>
                <div className="field">
                  <label>Phone</label>
                  <input type="text" placeholder="+1 (555) 000-0000" value={phone} onChange={(e) => setPhone(e.target.value)} />
                </div>
              </>
            ) : (
              <>
                <div className="profile-field">
                  <label>Full Name</label>
                  <span style={{ fontSize: 14, color: 'var(--text)' }}>{user?.full_name || '—'}</span>
                </div>
                <div className="profile-field">
                  <label>Specialty</label>
                  <span style={{ fontSize: 14, color: user?.specialty ? 'var(--text)' : 'var(--muted)' }}>
                    {user?.specialty || 'Not set'}
                  </span>
                </div>
                <div className="profile-field">
                  <label>Phone</label>
                  <span style={{ fontSize: 14, color: user?.phone ? 'var(--text)' : 'var(--muted)' }}>
                    {user?.phone || 'Not set'}
                  </span>
                </div>
              </>
            )}
          </div>

          {saved && (
            <div style={{ marginTop: 16, display: 'flex', alignItems: 'center', gap: 6, color: 'var(--primary)', fontSize: 13 }}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round">
                <polyline points="20 6 9 17 4 12"/>
              </svg>
              Changes saved
            </div>
          )}
        </div>

        <div className="card">
          <div className="card-title">Account Details</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
            <div className="profile-field">
              <label>Email</label>
              <span style={{ fontFamily: 'var(--mono)', fontSize: 13, color: 'var(--text)' }}>{user?.email}</span>
            </div>
            <div className="profile-field">
              <label>Role</label>
              <span>
                <span className={`badge ${user?.role === 'admin' ? 'badge-warn' : 'badge-blue'}`}>{user?.role}</span>
              </span>
            </div>
            <div className="profile-field">
              <label>Member Since</label>
              <span style={{ fontSize: 13, color: 'var(--text)' }}>{fmtShort(user?.created_at ?? null)}</span>
            </div>
            <div className="sep" style={{ margin: '4px 0' }} />
            <div style={{ padding: '14px', background: 'var(--surface2)', borderRadius: 8, border: '1px solid var(--border)' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: changingPw ? 12 : 0 }}>
                <div style={{ fontSize: 11, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Security</div>
                {!changingPw ? (
                  <button className="btn btn-ghost btn-sm" onClick={() => setChangingPw(true)}>Change Password</button>
                ) : (
                  <button className="btn btn-ghost btn-sm" onClick={() => { setChangingPw(false); setCurrentPw(''); setNewPw(''); setConfirmPw(''); }}>Cancel</button>
                )}
              </div>
              {changingPw && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div className="field">
                    <label>Current Password</label>
                    <input type="password" value={currentPw} onChange={(e) => setCurrentPw(e.target.value)} placeholder="Enter current password" onKeyDown={(e) => e.key === 'Enter' && handleChangePassword()} />
                  </div>
                  <div className="field">
                    <label>New Password</label>
                    <input type="password" value={newPw} onChange={(e) => setNewPw(e.target.value)} placeholder="Min. 6 characters" onKeyDown={(e) => e.key === 'Enter' && handleChangePassword()} />
                  </div>
                  <div className="field">
                    <label>Confirm New Password</label>
                    <input type="password" value={confirmPw} onChange={(e) => setConfirmPw(e.target.value)} placeholder="Repeat new password" onKeyDown={(e) => e.key === 'Enter' && handleChangePassword()} />
                  </div>
                  <button className="btn btn-primary btn-sm" onClick={handleChangePassword} disabled={pwLoading} style={{ alignSelf: 'flex-start' }}>
                    {pwLoading ? <><span className="spinner" /> Updating…</> : 'Update Password'}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
