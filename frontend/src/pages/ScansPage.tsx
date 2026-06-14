import { useEffect, useMemo, useState } from 'react';
import { deleteScan, getScans } from '../api';
import type { Scan } from '../types';
import { StatusBadge, TumorBadge, TypeBadge, confColor } from '../components/Badge';
import { ScanDetailModal } from '../components/ScanDetailModal';
import { useToast } from '../context/ToastContext';

function fmtShort(iso: string | null) {
  if (!iso) return '—';
  const d = /[Z+]/.test(iso) ? new Date(iso) : new Date(iso + 'Z');
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Almaty' });
}

type ResultFilter = 'all' | 'tumor' | 'clear' | 'pending';

export function ScansPage() {
  const { notify } = useToast();
  const [scans, setScans] = useState<Scan[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedScanId, setSelectedScanId] = useState<number | null>(null);
  const [filterText, setFilterText] = useState('');
  const [filterResult, setFilterResult] = useState<ResultFilter>('all');

  async function load() {
    setLoading(true);
    try {
      setScans(await getScans());
    } catch (e: unknown) {
      notify((e as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { document.title = 'My Scans — NeuraScan'; return () => { document.title = 'NeuraScan'; }; }, []);
  useEffect(() => { load(); }, []);

  async function handleDelete(id: number) {
    if (!confirm(`Delete scan #${id}?`)) return;
    try {
      await deleteScan(id);
      notify('Scan deleted', 'success');
      load();
    } catch (e: unknown) {
      notify((e as Error).message, 'error');
    }
  }

  const filtered = useMemo(() => {
    return scans.filter((s) => {
      const textMatch = !filterText ||
        `#${s.scan_id}`.includes(filterText) ||
        fmtShort(s.uploaded_at).toLowerCase().includes(filterText.toLowerCase());
      const resultMatch =
        filterResult === 'all' ? true :
        filterResult === 'tumor' ? s.result?.includes('Tumor detected') :
        filterResult === 'clear' ? s.result?.includes('No tumor') :
        s.status === 'pending';
      return textMatch && resultMatch;
    });
  }, [scans, filterText, filterResult]);

  return (
    <div className="page">
      <div className="page-header">
        <h1>My Scans</h1>
        <p>All your uploaded MRI scans and analysis results</p>
      </div>

      <div className="card">
        <div className="filter-bar">
          <input
            type="text"
            placeholder="Search by ID or date…"
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
          />
          <select value={filterResult} onChange={(e) => setFilterResult(e.target.value as ResultFilter)}>
            <option value="all">All results</option>
            <option value="tumor">Tumor detected</option>
            <option value="clear">No tumor</option>
            <option value="pending">Pending</option>
          </select>
        </div>

        {loading ? (
          <div className="loading-overlay"><div className="spinner" /></div>
        ) : !scans.length ? (
          <div className="empty-state">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round">
              <path d="M4 16l4.586-4.586a2 2 0 0 1 2.828 0L16 16m-2-2l1.586-1.586a2 2 0 0 1 2.828 0L20 14m-6-6h.01M6 20h12a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2z"/>
            </svg>
            <h3>No scans yet</h3>
            <p>Upload your first MRI scan to see results here.</p>
          </div>
        ) : !filtered.length ? (
          <div className="empty-state">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round">
              <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
            </svg>
            <h3>No results</h3>
            <p>No scans match your filter. Try clearing the search.</p>
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>ID</th><th>Date</th><th>Status</th><th>Result</th><th>Type</th><th>Volume</th><th>Confidence</th><th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((s) => (
                  <tr key={s.scan_id}>
                    <td><span style={{ fontFamily: 'var(--mono)', color: 'var(--muted)' }}>#{s.scan_id}</span></td>
                    <td style={{ color: 'var(--muted)', fontSize: 13 }}>{fmtShort(s.uploaded_at)}</td>
                    <td><StatusBadge status={s.status} /></td>
                    <td><TumorBadge result={s.result} /></td>
                    <td><TypeBadge type={s.tumor_type} /></td>
                    <td style={{ fontFamily: 'var(--mono)', fontSize: 13 }}>
                      {s.tumor_percentage != null ? `${s.tumor_percentage.toFixed(2)}%` : '—'}
                    </td>
                    <td>
                      {s.confidence != null ? (
                        <div className="gauge-wrap">
                          <div className="gauge-bar">
                            <div className="gauge-fill" style={{ width: `${(s.confidence * 100).toFixed(0)}%`, background: confColor(s.confidence) }} />
                          </div>
                          <span style={{ fontSize: 12, fontFamily: 'var(--mono)', color: 'var(--muted)' }}>
                            {(s.confidence * 100).toFixed(0)}%
                          </span>
                        </div>
                      ) : '—'}
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button className="btn btn-ghost btn-sm" onClick={() => setSelectedScanId(s.scan_id)}>View</button>
                        <button className="btn btn-danger btn-sm" onClick={() => handleDelete(s.scan_id)}>Delete</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {selectedScanId != null && (
        <ScanDetailModal scanId={selectedScanId} onClose={() => setSelectedScanId(null)} />
      )}
    </div>
  );
}
