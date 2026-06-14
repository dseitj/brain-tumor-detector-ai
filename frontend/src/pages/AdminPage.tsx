import { useEffect, useState } from 'react';
import { adminChangeRole, adminDeleteUser, getAdminLogs, getAdminStats, getAdminUsers } from '../api';
import type { ActivityLog, AdminStats, AdminUser } from '../types';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

const TZ = 'Asia/Almaty';
const utc = (iso: string) => new Date(/[Z+]/.test(iso) ? iso : iso + 'Z');

function fmtShort(iso: string | null) {
  if (!iso) return '—';
  return utc(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: TZ });
}

function fmt(iso: string | null) {
  if (!iso) return '—';
  return utc(iso).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: TZ });
}

const actionColor: Record<string, string> = {
  login:             'badge-green',
  logout:            'badge-gray',
  register:          'badge-blue',
  upload_scan:       'badge-blue',
  prediction_done:   'badge-green',
  prediction_failed: 'badge-red',
  delete_scan:       'badge-red',
  update_profile:    'badge-gray',
  change_password:   'badge-warn',
  assign_patient:    'badge-blue',
};

function AdminStatsBar() {
  const { notify } = useToast();
  const [stats, setStats] = useState<AdminStats | null>(null);

  useEffect(() => {
    getAdminStats().then(setStats).catch((e) => notify(e.message, 'error'));
  }, [notify]);

  if (!stats) return null;

  return (
    <div className="stats-grid" style={{ marginBottom: 24 }}>
      <div className="stat-card">
        <div className="stat-icon blue">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
            <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/>
            <path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>
          </svg>
        </div>
        <div><div className="stat-val">{stats.total_users}</div><div className="stat-label">Total Users</div></div>
      </div>
      <div className="stat-card">
        <div className="stat-icon blue">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
            <polyline points="14 2 14 8 20 8"/>
          </svg>
        </div>
        <div><div className="stat-val">{stats.total_scans}</div><div className="stat-label">Total Scans</div></div>
      </div>
      <div className="stat-card">
        <div className="stat-icon warn">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
            <circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>
          </svg>
        </div>
        <div><div className="stat-val">{stats.scans_today}</div><div className="stat-label">Scans Today</div></div>
      </div>
      <div className="stat-card">
        <div className="stat-icon red">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
            <circle cx="12" cy="12" r="10"/>
            <line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
          </svg>
        </div>
        <div>
          <div className="stat-val">{(stats.tumor_detection_rate * 100).toFixed(1)}%</div>
          <div className="stat-label">Detection Rate</div>
        </div>
      </div>
    </div>
  );
}

export function AdminUsersPage() {
  const { user: currentUser } = useAuth();
  const { notify } = useToast();
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => { document.title = 'Users — NeuraScan'; return () => { document.title = 'NeuraScan'; }; }, []);

  async function loadUsers() {
    setLoading(true);
    try { setUsers(await getAdminUsers()); }
    catch (e: unknown) { notify((e as Error).message, 'error'); }
    finally { setLoading(false); }
  }

  useEffect(() => { loadUsers(); }, []);

  async function handleRoleChange(u: AdminUser) {
    const newRole = u.role === 'admin' ? 'doctor' : 'admin';
    if (!confirm(`Change ${u.full_name}'s role to ${newRole}?`)) return;
    try {
      await adminChangeRole(u.id, newRole);
      notify(`Role updated to ${newRole}`, 'success');
      loadUsers();
    } catch (e: unknown) { notify((e as Error).message, 'error'); }
  }

  async function handleDelete(u: AdminUser) {
    if (!confirm(`Permanently delete ${u.full_name}? This will also remove all their scans.`)) return;
    try {
      await adminDeleteUser(u.id);
      notify('User deleted', 'success');
      loadUsers();
    } catch (e: unknown) { notify((e as Error).message, 'error'); }
  }

  return (
    <div className="page">
      <div className="page-header">
        <h1>Users</h1>
        <p>All registered accounts on the platform</p>
      </div>
      <AdminStatsBar />
      <div className="card">
        {loading ? (
          <div className="loading-overlay"><div className="spinner" /></div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>ID</th><th>Name</th><th>Email</th><th>Role</th><th>Specialty</th><th>Scans</th><th>Joined</th><th>Actions</th></tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id}>
                    <td><span style={{ fontFamily: 'var(--mono)', color: 'var(--muted)' }}>{u.id}</span></td>
                    <td style={{ fontWeight: 500 }}>{u.full_name}</td>
                    <td style={{ fontFamily: 'var(--mono)', fontSize: 12, color: 'var(--muted)' }}>{u.email}</td>
                    <td><span className={`badge ${u.role === 'admin' ? 'badge-warn' : 'badge-blue'}`}>{u.role}</span></td>
                    <td style={{ color: 'var(--muted)', fontSize: 13 }}>{u.specialty ?? '—'}</td>
                    <td><span className="badge badge-gray">{u.scan_count}</span></td>
                    <td style={{ color: 'var(--muted)', fontSize: 13 }}>{fmtShort(u.created_at)}</td>
                    <td>
                      {u.id !== currentUser?.id ? (
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button className="btn btn-ghost btn-sm" onClick={() => handleRoleChange(u)}>
                            {u.role === 'admin' ? 'Make Doctor' : 'Make Admin'}
                          </button>
                          <button className="btn btn-danger btn-sm" onClick={() => handleDelete(u)}>Delete</button>
                        </div>
                      ) : (
                        <span style={{ fontSize: 11, color: 'var(--muted)' }}>You</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

export function AdminLogsPage() {
  const { notify } = useToast();
  const [logs, setLogs] = useState<ActivityLog[]>([]);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState('all');

  useEffect(() => { document.title = 'Activity Logs — NeuraScan'; return () => { document.title = 'NeuraScan'; }; }, []);

  useEffect(() => {
    Promise.all([getAdminLogs(), getAdminUsers()])
      .then(([l, u]) => { setLogs(l); setUsers(u); })
      .catch((e) => notify(e.message, 'error'))
      .finally(() => setLoading(false));
  }, [notify]);

  const userMap = Object.fromEntries(users.map((u) => [u.id, u.full_name]));
  const uniqueActions = Array.from(new Set(logs.map((l) => l.action))).sort();

  const filtered = logs.filter((l) => {
    const name = userMap[l.user_id] ?? '';
    const matchSearch = !search ||
      name.toLowerCase().includes(search.toLowerCase()) ||
      String(l.user_id).includes(search) ||
      l.action.includes(search.toLowerCase()) ||
      (l.details ?? '').toLowerCase().includes(search.toLowerCase());
    const matchAction = actionFilter === 'all' || l.action === actionFilter;
    return matchSearch && matchAction;
  });

  return (
    <div className="page">
      <div className="page-header">
        <h1>Activity Logs</h1>
        <p>Full system activity across all users</p>
      </div>
      <div className="card">
        <div className="filter-bar" style={{ marginBottom: 16 }}>
          <input
            type="text"
            placeholder="Search by user, action or details…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <select value={actionFilter} onChange={(e) => setActionFilter(e.target.value)}>
            <option value="all">All actions</option>
            {uniqueActions.map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
        </div>
        {loading ? (
          <div className="loading-overlay"><div className="spinner" /></div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Time</th><th>User</th><th>Action</th><th>Details</th></tr>
              </thead>
              <tbody>
                {filtered.map((l) => (
                  <tr key={l.id}>
                    <td style={{ fontFamily: 'var(--mono)', fontSize: 12, color: 'var(--muted)', whiteSpace: 'nowrap' }}>{fmt(l.timestamp)}</td>
                    <td>
                      <span style={{ fontWeight: 500, fontSize: 13 }}>{userMap[l.user_id] ?? '—'}</span>
                      <span style={{ fontFamily: 'var(--mono)', fontSize: 11, color: 'var(--muted)', marginLeft: 6 }}>#{l.user_id}</span>
                    </td>
                    <td><span className={`badge ${actionColor[l.action] ?? 'badge-gray'}`} style={{ whiteSpace: 'nowrap' }}>{l.action}</span></td>
                    <td style={{ fontSize: 13, color: 'var(--muted)' }}>{l.details ?? '—'}</td>
                  </tr>
                ))}
                {!filtered.length && (
                  <tr><td colSpan={4} style={{ textAlign: 'center', color: 'var(--muted)', fontSize: 13, padding: '20px 0' }}>No logs match your filter.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
