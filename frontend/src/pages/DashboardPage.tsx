import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { getScans } from '../api';
import type { Scan } from '../types';
import { TumorBadge, TypeBadge, confColor } from '../components/Badge';
import { ScanDetailModal } from '../components/ScanDetailModal';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

function fmtShort(iso: string | null) {
  if (!iso) return '—';
  const d = /[Z+]/.test(iso) ? new Date(iso) : new Date(iso + 'Z');
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Almaty' });
}

const BrainSvgIcon = () => (
  <svg width="48" height="48" viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round">
    <ellipse cx="24" cy="24" rx="17" ry="17" />
    <path d="M24 11 C15 11 12 17 12 24 C12 31 15 37 24 37 C33 37 36 31 36 24 C36 17 33 11 24 11" />
    <line x1="24" y1="14" x2="24" y2="34" />
    <line x1="15" y1="24" x2="33" y2="24" />
  </svg>
);

const DONUT_R    = 38;
const DONUT_CIRC = 2 * Math.PI * DONUT_R;

interface DonutSegment { value: number; color: string; label: string; }

function DonutChart({ segments, total, animated }: {
  segments: DonutSegment[];
  total: number;
  animated: boolean;
}) {
  let angle = -90;

  return (
    <svg viewBox="0 0 100 100" width="130" height="130" style={{ flexShrink: 0 }}>
      <circle cx="50" cy="50" r={DONUT_R} fill="none"
        stroke="rgba(255,255,255,0.05)" strokeWidth="11" />

      {segments.filter(s => s.value > 0).map((seg, i) => {
        const arc      = (seg.value / total) * DONUT_CIRC;
        const startRot = angle;
        angle += (seg.value / total) * 360;

        return (
          <circle key={i}
            cx="50" cy="50" r={DONUT_R}
            fill="none"
            stroke={seg.color}
            strokeWidth="11"
            strokeLinecap="butt"
            strokeDasharray={DONUT_CIRC}
            strokeDashoffset={animated ? DONUT_CIRC - arc : DONUT_CIRC}
            transform={`rotate(${startRot} 50 50)`}
            style={{ transition: `stroke-dashoffset 1.1s cubic-bezier(0.16,1,0.3,1) ${i * 0.18}s` }}
          />
        );
      })}

      <text x="50" y="46" textAnchor="middle" fontSize="17" fontWeight="700"
        fill="var(--text)" fontFamily="var(--display)">{total}</text>
      <text x="50" y="58" textAnchor="middle" fontSize="8.5"
        fill="var(--muted)" fontFamily="var(--sans)">total</text>
    </svg>
  );
}

function AnalyticsCard({ scans }: { scans: Scan[] }) {
  const [animated, setAnimated] = useState(false);

  useEffect(() => {
    const id = setTimeout(() => setAnimated(true), 120);
    return () => clearTimeout(id);
  }, []);

  const total    = scans.length;
  const detected = scans.filter(s => s.result?.includes('Tumor detected')).length;
  const clear    = scans.filter(s => s.result?.includes('No tumor')).length;
  const other    = total - detected - clear;

  const avgConf = (() => {
    const vals = scans
      .filter(s => s.result?.includes('Tumor detected'))
      .map(s => s.confidence)
      .filter((v): v is number => v != null);
    return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
  })();

  const avgVol = (() => {
    const vals = scans
      .filter(s => s.result?.includes('Tumor detected'))
      .map(s => s.tumor_percentage)
      .filter((v): v is number => v != null);
    return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
  })();

  const typeMap: Record<string, number> = {};
  scans.forEach(s => { if (s.tumor_type) typeMap[s.tumor_type] = (typeMap[s.tumor_type] || 0) + 1; });
  const typeSorted = Object.entries(typeMap).sort(([, a], [, b]) => b - a);
  const typeMax    = typeSorted[0]?.[1] || 1;

  const TYPE_COLORS = [
    'var(--danger)', 'var(--accent)', 'var(--warn)', 'var(--primary)',
    'rgba(168,85,247,0.9)', 'rgba(236,72,153,0.9)',
  ];

  const now    = new Date();
  const months = Array.from({ length: 6 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - (5 - i), 1);
    return {
      label:   d.toLocaleDateString('en-GB', { month: 'short' }),
      year:    d.getFullYear(),
      month:   d.getMonth(),
      current: i === 5,
    };
  });
  const monthlyCounts = months.map(({ year, month }) =>
    scans.filter(s => {
      const raw = s.uploaded_at;
      const d = new Date(/[Z+]/.test(raw) ? raw : raw + 'Z');
      const local = new Date(d.toLocaleString('en-US', { timeZone: 'Asia/Almaty' }));
      return local.getFullYear() === year && local.getMonth() === month;
    }).length
  );
  const monthlyMax = Math.max(...monthlyCounts, 1);
  const CHART_H    = 84;

  const donutSegments: DonutSegment[] = [
    { value: detected, color: 'var(--danger)',  label: 'Tumor Detected' },
    { value: clear,    color: 'var(--primary)', label: 'No Tumor' },
    { value: other,    color: 'var(--muted)',   label: 'Pending / Other' },
  ];

  return (
    <div className="card" style={{ marginTop: 24 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 }}>
        <div>
          <div className="card-title" style={{ marginBottom: 2 }}>Analytics</div>
          <div style={{ fontSize: 12, color: 'var(--muted)' }}>
            Based on {total} scan{total !== 1 ? 's' : ''} in your account
          </div>
        </div>
        <Link to="/scans" style={{ fontSize: 12, color: 'var(--primary)', textDecoration: 'none', fontWeight: 500 }}>
          View all scans →
        </Link>
      </div>

      <div className="analytics-metrics">
        <div className="analytics-metric">
          <div className="analytics-metric-val" style={{ color: 'var(--primary)' }}>
            {total > 0 ? ((detected / total) * 100).toFixed(0) : '0'}%
          </div>
          <div className="analytics-metric-label">Detection rate</div>
        </div>
        <div className="analytics-metric">
          <div className="analytics-metric-val" style={{ color: avgConf != null ? confColor(avgConf) : 'var(--muted)' }}>
            {avgConf != null ? `${(avgConf * 100).toFixed(1)}%` : '—'}
          </div>
          <div className="analytics-metric-label">Avg confidence</div>
        </div>
        <div className="analytics-metric">
          <div className="analytics-metric-val" style={{ color: 'var(--danger)' }}>
            {detected}
          </div>
          <div className="analytics-metric-label">Tumor Detected</div>
        </div>
        <div className="analytics-metric">
          <div className="analytics-metric-val" style={{ color: 'var(--primary)' }}>
            {avgVol != null ? `${avgVol.toFixed(1)}%` : '—'}
          </div>
          <div className="analytics-metric-label">Avg tumor volume</div>
        </div>
      </div>

      <div className="analytics-sep" />

      <div style={{ marginBottom: 0 }}>
        <div className="analytics-panel-title">Results Overview</div>
        <div className="donut-wrap">
          <DonutChart segments={donutSegments} total={total} animated={animated} />
          <div className="donut-legend">
            {donutSegments.filter(s => s.value > 0).map((seg) => (
              <div className="legend-item" key={seg.label}>
                <span className="legend-dot" style={{ background: seg.color }} />
                <span style={{ flex: 1 }}>{seg.label}</span>
                <span className="legend-count" style={{ color: seg.color }}>{seg.value}</span>
                <span className="legend-pct">({total > 0 ? ((seg.value / total) * 100).toFixed(0) : 0}%)</span>
              </div>
            ))}

            <div style={{ marginTop: 4 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--muted)', marginBottom: 5 }}>
                <span>Detection rate</span>
                <span style={{ fontFamily: 'var(--mono)' }}>
                  {total > 0 ? ((detected / total) * 100).toFixed(0) : 0}%
                </span>
              </div>
              <div style={{ height: 5, background: 'var(--bg)', borderRadius: 99 }}>
                <div style={{
                  height: '100%', borderRadius: 99,
                  background: 'linear-gradient(to right, var(--danger), #ff8c8c)',
                  width: animated && total > 0 ? `${(detected / total) * 100}%` : '0%',
                  transition: 'width 1.2s cubic-bezier(0.16,1,0.3,1) 0.4s',
                }} />
              </div>
            </div>
          </div>
        </div>
      </div>

      {typeSorted.length > 0 && (
        <>
          <div className="analytics-sep" />
          <div>
            <div className="analytics-panel-title">Tumor Type Distribution</div>
            <div className="distrib-bar-wrap">
              {typeSorted.map(([type, count], i) => (
                <div className="distrib-bar-row" key={type}>
                  <div className="distrib-bar-header">
                    <span className="distrib-bar-label">{type}</span>
                    <span className="distrib-bar-count">{count}</span>
                  </div>
                  <div className="distrib-bar-track">
                    <div className="distrib-bar-fill" style={{
                      width: animated ? `${(count / typeMax) * 100}%` : '0%',
                      background: TYPE_COLORS[i % TYPE_COLORS.length],
                      transitionDelay: `${i * 0.08}s`,
                    }} />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </>
      )}

      <div className="analytics-sep" />
      <div>
        <div className="analytics-panel-title">Monthly Scan Activity</div>
        <div className="monthly-chart-wrap">
          <div className="monthly-chart-bars" style={{ position: 'relative' }}>
            {[0.25, 0.5, 0.75].map(frac => (
              <div key={frac} className="monthly-grid-line" style={{
                bottom: `${frac * CHART_H}px`,
                opacity: 0.4,
              }} />
            ))}

            <div className="monthly-bars-row" style={{ height: CHART_H }}>
              {months.map(({ label, current }, i) => {
                const count    = monthlyCounts[i];
                const barH     = count === 0 ? 3 : Math.max(8, (count / monthlyMax) * CHART_H);
                const animH    = animated ? barH : 3;

                return (
                  <div className="monthly-bar-col" key={label}>
                    <div className="monthly-bar-count" style={{ opacity: count > 0 ? 1 : 0 }}>
                      {count > 0 ? count : ''}
                    </div>
                    <div
                      className={`monthly-bar${count === 0 ? ' empty' : ''}`}
                      style={{
                        height: animH,
                        transition: `height 1s cubic-bezier(0.16,1,0.3,1) ${i * 0.07}s`,
                        background: current && count > 0
                          ? 'linear-gradient(to top, var(--primary-d, #00a880), var(--primary))'
                          : count > 0
                            ? 'linear-gradient(to top, rgba(79,142,247,0.7), rgba(79,142,247,0.95))'
                            : 'var(--surface2)',
                        boxShadow: count > 0 && current
                          ? '0 0 12px rgba(0,212,170,0.35)'
                          : count > 0
                            ? '0 0 8px rgba(79,142,247,0.2)'
                            : 'none',
                      }}
                      title={`${label}: ${count} scan${count !== 1 ? 's' : ''}`}
                    />
                  </div>
                );
              })}
            </div>
          </div>

          <div className="monthly-labels-row">
            {months.map(({ label, current }) => (
              <div key={label} className={`monthly-label${current ? ' current' : ''}`}>
                {label}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export function DashboardPage() {
  const { user } = useAuth();
  const { notify } = useToast();
  const [scans, setScans]       = useState<Scan[]>([]);
  const [loading, setLoading]   = useState(true);
  const [selectedScanId, setSelectedScanId] = useState<number | null>(null);

  useEffect(() => {
    document.title = 'Dashboard — NeuraScan';
    return () => { document.title = 'NeuraScan'; };
  }, []);

  useEffect(() => {
    getScans()
      .then(setScans)
      .catch((e) => notify(e.message, 'error'))
      .finally(() => setLoading(false));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const total    = scans.length;
  const detected = scans.filter(s => s.result?.includes('Tumor detected')).length;
  const clear    = scans.filter(s => s.result?.includes('No tumor')).length;
  const pending  = scans.filter(s => s.status === 'pending').length;
  const recent   = scans.slice(0, 5);

  const firstName = user?.full_name.split(' ')[0] ?? '';

  return (
    <div className="page">
      <div className="welcome-banner">
        <div className="welcome-icon">
          <BrainSvgIcon />
        </div>
        <div className="welcome-text">
          <h2>Welcome back, {firstName}</h2>
          <p>Your AI-powered brain tumor detection dashboard. Upload MRI scans to get instant analysis with Grad-CAM explainability.</p>
        </div>
      </div>

      <div className="stats-grid">
        <div className="stat-card">
          <div className="stat-icon blue">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
              <polyline points="14 2 14 8 20 8"/>
            </svg>
          </div>
          <div>
            <div className="stat-val">{total}</div>
            <div className="stat-label">Total Scans</div>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-icon red">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
              <circle cx="12" cy="12" r="10"/>
              <line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
            </svg>
          </div>
          <div>
            <div className="stat-val">{detected}</div>
            <div className="stat-label">Tumor Detected</div>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-icon green">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
              <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/>
              <polyline points="22 4 12 14.01 9 11.01"/>
            </svg>
          </div>
          <div>
            <div className="stat-val">{clear}</div>
            <div className="stat-label">No Tumor</div>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-icon warn">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
              <circle cx="12" cy="12" r="10"/>
              <polyline points="12 6 12 12 16 14"/>
            </svg>
          </div>
          <div>
            <div className="stat-val">{pending}</div>
            <div className="stat-label">Pending</div>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <div className="card-title" style={{ marginBottom: 0 }}>Recent Scans</div>
          <Link to="/scans" style={{ fontSize: 13, color: 'var(--primary)', textDecoration: 'none', fontWeight: 500 }}>
            View all →
          </Link>
        </div>
        {loading ? (
          <div className="loading-overlay"><div className="spinner" /></div>
        ) : !recent.length ? (
          <div className="empty-state">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round">
              <path d="M4 16l4.586-4.586a2 2 0 0 1 2.828 0L16 16m-2-2l1.586-1.586a2 2 0 0 1 2.828 0L20 14m-6-6h.01M6 20h12a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2z"/>
            </svg>
            <h3>No scans yet</h3>
            <p>Upload your first MRI scan to see results here.</p>
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>ID</th><th>Date</th><th>Result</th><th>Type</th><th>Volume</th><th>Confidence</th><th></th>
                </tr>
              </thead>
              <tbody>
                {recent.map((s) => (
                  <tr key={s.scan_id}>
                    <td><span style={{ fontFamily: 'var(--mono)', color: 'var(--muted)' }}>#{s.scan_id}</span></td>
                    <td style={{ color: 'var(--muted)', fontSize: 13 }}>{fmtShort(s.uploaded_at)}</td>
                    <td><TumorBadge result={s.result} /></td>
                    <td><TypeBadge type={s.tumor_type} /></td>
                    <td style={{ fontFamily: 'var(--mono)', fontSize: 13 }}>
                      {s.tumor_percentage != null ? `${s.tumor_percentage.toFixed(2)}%` : '—'}
                    </td>
                    <td>
                      {s.confidence != null ? (
                        <div className="gauge-wrap">
                          <div className="gauge-bar">
                            <div className="gauge-fill" style={{
                              width: `${(s.confidence * 100).toFixed(0)}%`,
                              background: confColor(s.confidence),
                            }} />
                          </div>
                          <span style={{ fontSize: 12, fontFamily: 'var(--mono)', color: 'var(--muted)' }}>
                            {(s.confidence * 100).toFixed(0)}%
                          </span>
                        </div>
                      ) : '—'}
                    </td>
                    <td>
                      <button className="btn btn-ghost btn-sm" onClick={() => setSelectedScanId(s.scan_id)}>View</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {!loading && total > 0 && <AnalyticsCard scans={scans} />}

      {selectedScanId != null && (
        <ScanDetailModal scanId={selectedScanId} onClose={() => setSelectedScanId(null)} />
      )}
    </div>
  );
}
