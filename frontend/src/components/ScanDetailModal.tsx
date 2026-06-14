import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { assignPatient, downloadReport, fileUrl, getExplanation, getPatients, getScan, updateScanNotes } from '../api';
import type { Patient, ScanDetail, ExplanationData } from '../types';
import { parseExplanation } from '../types';
import { StatusBadge, TumorBadge, TypeBadge, confColor } from './Badge';
import { useToast } from '../context/ToastContext';

const NiiVueViewer = lazy(() => import('./NiiVueViewer').then((m) => ({ default: m.NiiVueViewer })));

function fmt(iso: string | null) {
  if (!iso) return '—';
  const d = /[Z+]/.test(iso) ? new Date(iso) : new Date(iso + 'Z');
  return d.toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Almaty' });
}

type Tab = 'overview' | 'classification' | 'explanation' | '3d';

interface Props {
  scanId: number;
  onClose: () => void;
}

export function ScanDetailModal({ scanId, onClose }: Props) {
  const { notify } = useToast();
  const [scan, setScan] = useState<ScanDetail | null>(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<Tab>('overview');
  const [explLoading, setExplLoading] = useState(false);
  const [explanation, setExplanation] = useState<string | null>(null);
  const [explCached, setExplCached] = useState(false);
  const [notes, setNotes] = useState('');
  const [editingNotes, setEditingNotes] = useState(false);
  const [notesSaving, setNotesSaving] = useState(false);
  const [notesSaved, setNotesSaved] = useState(false);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [patients, setPatients] = useState<Patient[]>([]);
  const [patientAssigning, setPatientAssigning] = useState(false);
  const [showPatientPicker, setShowPatientPicker] = useState(false);
  const patientPickerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    getScan(scanId)
      .then((s) => {
        setScan(s);
        if (s.prediction?.explanation) {
          setExplanation(s.prediction.explanation);
          setExplCached(true);
        }
        setNotes(s.prediction?.notes ?? '');
      })
      .catch((e) => setError(e.message));
    getPatients().then(setPatients).catch(() => {});
  }, [scanId]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [onClose]);

  useEffect(() => {
    if (!showPatientPicker) return;
    function handleOutside(e: MouseEvent) {
      if (patientPickerRef.current && !patientPickerRef.current.contains(e.target as Node)) {
        setShowPatientPicker(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [showPatientPicker]);

  async function generateExplanation(regenerate = false) {
    setExplLoading(true);
    try {
      const r = await getExplanation(scanId, regenerate);
      setExplanation(r.explanation);
      setExplCached(r.cached);
    } catch (e: unknown) {
      notify((e as Error).message, 'error');
    } finally {
      setExplLoading(false);
    }
  }

  async function saveNotes() {
    setNotesSaving(true);
    try {
      await updateScanNotes(scanId, notes);
      setNotesSaved(true);
      setEditingNotes(false);
      setTimeout(() => setNotesSaved(false), 2500);
    } catch (e: unknown) {
      notify((e as Error).message, 'error');
    } finally {
      setNotesSaving(false);
    }
  }

  async function handleExportPdf() {
    setPdfLoading(true);
    try {
      await downloadReport(scanId);
    } catch (e: unknown) {
      notify((e as Error).message, 'error');
    } finally {
      setPdfLoading(false);
    }
  }

  async function handleAssignPatient(patientId: number | null) {
    setPatientAssigning(true);
    try {
      await assignPatient(scanId, patientId);
      setScan((prev) => prev ? { ...prev, patient_id: patientId } : prev);
      setShowPatientPicker(false);
      notify(patientId ? 'Patient assigned' : 'Patient unlinked', 'success');
    } catch (e: unknown) {
      notify((e as Error).message, 'error');
    } finally {
      setPatientAssigning(false);
    }
  }

  const hasTumor = scan?.result?.includes('Tumor detected');
  const probs = scan?.tumor_type_probs ?? {};
  const linkedPatient = scan ? patients.find((p) => p.id === scan.patient_id) : undefined;

  return (
    <div className="modal-overlay" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <div className="modal-title">Scan #{scanId}</div>
            {scan && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 3 }}>
                <span style={{ fontSize: 12, color: 'var(--muted)' }}>{fmt(scan.uploaded_at)}</span>
                {linkedPatient ? (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11, color: 'var(--primary)', background: 'rgba(20,184,166,0.1)', border: '1px solid rgba(20,184,166,0.3)', borderRadius: 12, padding: '1px 8px' }}>
                    <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
                    {linkedPatient.full_name}
                    <button style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--muted)', padding: 0, lineHeight: 1, marginLeft: 2 }} onClick={() => handleAssignPatient(null)} title="Unlink patient">×</button>
                  </span>
                ) : (
                  <div style={{ position: 'relative' }} ref={patientPickerRef}>
                    <button className="btn btn-ghost btn-sm" style={{ fontSize: 10, padding: '2px 7px' }} onClick={() => setShowPatientPicker((v) => !v)}>
                      + Patient
                    </button>
                    {showPatientPicker && (
                      <div style={{ position: 'absolute', top: '100%', left: 0, marginTop: 4, background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8, minWidth: 180, boxShadow: '0 4px 16px rgba(0,0,0,0.18)', zIndex: 10 }}>
                        {patients.length === 0 ? (
                          <div style={{ padding: '10px 12px', fontSize: 12, color: 'var(--muted)' }}>No patients yet</div>
                        ) : patients.map((p) => (
                          <button key={p.id} onClick={() => handleAssignPatient(p.id)} disabled={patientAssigning}
                            style={{ display: 'block', width: '100%', textAlign: 'left', padding: '8px 12px', background: 'none', border: 'none', cursor: 'pointer', fontSize: 12, color: 'var(--text)' }}
                            onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--surface2)')}
                            onMouseLeave={(e) => (e.currentTarget.style.background = 'none')}>
                            {p.full_name}{p.patient_id ? ` (${p.patient_id})` : ''}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {scan && <StatusBadge status={scan.status} />}
            <button className="close-btn" onClick={onClose}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round">
                <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
              </svg>
            </button>
          </div>
        </div>

        {error && <p style={{ color: 'var(--danger)', fontSize: 14, marginBottom: 16 }}>{error}</p>}

        {!scan && !error && (
          <div className="loading-overlay">
            <div className="spinner" />
            <span>Loading scan…</span>
          </div>
        )}

        {scan && (
          <>
            <div className="modal-tabs">
              <button className={`modal-tab${tab === 'overview' ? ' active' : ''}`} onClick={() => setTab('overview')}>
                Overview
              </button>
              <button className={`modal-tab${tab === 'classification' ? ' active' : ''}`} onClick={() => setTab('classification')}>
                Classification
              </button>
              <button className={`modal-tab${tab === 'explanation' ? ' active' : ''}`} onClick={() => setTab('explanation')}>
                AI Explanation
              </button>
              {scan.prediction?.gradcam_nii && hasTumor && (
                <button className={`modal-tab${tab === '3d' ? ' active' : ''}`} onClick={() => setTab('3d')}>
                  3D Viewer
                </button>
              )}
            </div>

            {tab === 'overview' && (
              <div className="modal-tab-panel">
                <div className="result-panel mb-24">
                  <div className="result-header">
                    <div className={`result-status-icon ${hasTumor ? 'tumor' : 'clear'}`}>
                      {hasTumor ? (
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
                          <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
                        </svg>
                      ) : (
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
                          <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/>
                        </svg>
                      )}
                    </div>
                    <div>
                      <div className="result-title">{scan.result ?? 'Pending'}</div>
                      <div style={{ fontSize: 13, color: 'var(--muted)', marginTop: 3 }}>
                        {scan.tumor_type ? <TypeBadge type={scan.tumor_type} /> : <span style={{ color: 'var(--muted)' }}>—</span>}
                      </div>
                    </div>
                  </div>

                  <div className="result-body">
                    <div className="result-metrics">
                      <div className="metric-box">
                        <div className="metric-val">{scan.tumor_percentage != null ? `${scan.tumor_percentage.toFixed(2)}%` : '—'}</div>
                        <div className="metric-label">Tumor Volume</div>
                      </div>
                      <div className="metric-box">
                        <div className="metric-val" style={{ color: scan.confidence != null ? confColor(scan.confidence) : 'var(--muted)' }}>
                          {scan.confidence != null ? `${(scan.confidence * 100).toFixed(1)}%` : '—'}
                        </div>
                        <div className="metric-label">Confidence</div>
                      </div>
                      <div className="metric-box">
                        <div className="metric-val" style={{ textTransform: 'capitalize', fontSize: 16 }}>
                          {scan.tumor_type ?? '—'}
                        </div>
                        <div className="metric-label">Tumor Type</div>
                      </div>
                    </div>

                    {scan.location_map ? (
                      <div className="scan-image">
                        <img
                          src={fileUrl(scan.location_map)}
                          alt="Location map"
                          onError={(e) => {
                            (e.target as HTMLImageElement).parentElement!.innerHTML =
                              '<div style="padding:20px;text-align:center;color:var(--muted)">Image not available</div>';
                          }}
                        />
                      </div>
                    ) : (
                      <div style={{ padding: 20, textAlign: 'center', color: 'var(--muted)', background: 'var(--bg)', borderRadius: 9, fontSize: 13 }}>
                        No scan image available
                      </div>
                    )}
                  </div>
                </div>

                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {scan.status === 'done' && (
                    <button className="btn btn-ghost btn-sm" onClick={handleExportPdf} disabled={pdfLoading}>
                      {pdfLoading ? <><span className="spinner" /> Generating…</> : (
                        <>
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
                            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
                            <polyline points="14 2 14 8 20 8"/>
                            <line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/>
                          </svg>
                          Export PDF
                        </>
                      )}
                    </button>
                  )}
                  {scan.prediction?.prediction_nii && (
                    <a className="btn btn-ghost btn-sm" href={fileUrl(scan.prediction.prediction_nii)} download>
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
                        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                        <polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>
                      </svg>
                      Prediction NIfTI
                    </a>
                  )}
                  {scan.prediction?.gradcam_nii && (
                    <a className="btn btn-ghost btn-sm" href={fileUrl(scan.prediction.gradcam_nii)} download>
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
                        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                        <polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>
                      </svg>
                      Grad-CAM NIfTI
                    </a>
                  )}
                </div>

                {scan.prediction && (
                  <div style={{ marginTop: 16, padding: '14px 16px', background: 'var(--surface2)', borderRadius: 10, border: '1px solid var(--border)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: editingNotes ? 10 : 6 }}>
                      <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Clinical Notes</div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        {notesSaved && <span style={{ fontSize: 11, color: 'var(--primary)' }}>✓ Saved</span>}
                        {!editingNotes ? (
                          <button className="btn btn-ghost btn-sm" style={{ fontSize: 11 }} onClick={() => setEditingNotes(true)}>Edit</button>
                        ) : (
                          <>
                            <button className="btn btn-ghost btn-sm" style={{ fontSize: 11 }} onClick={() => { setEditingNotes(false); setNotes(scan.prediction?.notes ?? ''); }}>Cancel</button>
                            <button className="btn btn-primary btn-sm" style={{ fontSize: 11 }} onClick={saveNotes} disabled={notesSaving}>
                              {notesSaving ? 'Saving…' : 'Save'}
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                    {editingNotes ? (
                      <textarea
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        placeholder="Add clinical observations, follow-up notes, treatment decisions…"
                        style={{ width: '100%', minHeight: 90, resize: 'vertical', background: 'var(--surface)', border: '1px solid var(--border2)', borderRadius: 6, padding: '8px 10px', fontSize: 13, color: 'var(--text)', fontFamily: 'inherit', boxSizing: 'border-box' }}
                      />
                    ) : (
                      <p style={{ fontSize: 13, color: notes ? 'var(--text)' : 'var(--muted)', margin: 0, lineHeight: 1.6, fontStyle: notes ? 'normal' : 'italic' }}>
                        {notes || 'No clinical notes added yet.'}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            {tab === 'classification' && (
              <div className="modal-tab-panel">
                {Object.keys(probs).length > 0 ? (
                  <>
                    <div style={{ marginBottom: 20, padding: '14px 18px', background: 'var(--surface2)', borderRadius: 10, border: '1px solid var(--border)' }}>
                      <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 4 }}>Predicted class</div>
                      <div style={{ fontFamily: 'var(--display)', fontSize: 20, fontWeight: 700, textTransform: 'capitalize', color: 'var(--primary)' }}>
                        {scan.tumor_type ?? '—'}
                      </div>
                    </div>
                    <div className="card" style={{ marginBottom: 0 }}>
                      <div className="card-title">Probability Distribution</div>
                      <div className="proba-list">
                        {Object.entries(probs)
                          .sort(([, a], [, b]) => b - a)
                          .map(([k, v]) => (
                            <div key={k} className="proba-item">
                              <div className="proba-row">
                                <span className="proba-name" style={{ fontWeight: k === scan.tumor_type ? 600 : 400 }}>
                                  {k}
                                  {k === scan.tumor_type && (
                                    <span style={{ marginLeft: 8, fontSize: 10, color: 'var(--primary)', fontFamily: 'var(--mono)' }}>▲ predicted</span>
                                  )}
                                </span>
                                <span className="proba-pct">{(v * 100).toFixed(1)}%</span>
                              </div>
                              <div className="proba-bar">
                                <div
                                  className="proba-fill"
                                  style={{
                                    width: `${(v * 100).toFixed(1)}%`,
                                    background: k === scan.tumor_type ? 'var(--primary)' : 'var(--accent)',
                                    opacity: k === scan.tumor_type ? 1 : 0.5,
                                  }}
                                />
                              </div>
                            </div>
                          ))}
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="empty-state">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round">
                      <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
                    </svg>
                    <h3>No classification data</h3>
                    <p>Probabilities are available after scan analysis completes.</p>
                  </div>
                )}
              </div>
            )}

            {tab === '3d' && scan.prediction?.gradcam_nii && (
              <div className="modal-tab-panel">
                <div style={{ marginBottom: 14 }}>
                  <div style={{ fontFamily: 'var(--display)', fontSize: 15, fontWeight: 600, color: 'var(--text)', marginBottom: 2 }}>
                    Grad-CAM 3D Viewer
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                    Interactive 3D visualization of the Grad-CAM activation map. Switch between slice views and 3D render mode.
                  </div>
                </div>
                <Suspense fallback={<div className="loading-overlay" style={{ padding: '40px 20px' }}><div className="spinner" /><span style={{ fontSize: 13 }}>Loading 3D viewer…</span></div>}>
                  <NiiVueViewer
                    gradcamUrl={fileUrl(scan.prediction.gradcam_nii)}
                    mriUrl={scan.filepath ? fileUrl(scan.filepath.replace(/\\/g, '/') + '/t1_viewer.nii.gz') : undefined}
                    viewerHtmlUrl={scan.filepath ? fileUrl(scan.filepath.replace(/\\/g, '/') + '/viewer_3d.html') : undefined}
                  />
                </Suspense>
              </div>
            )}

            {tab === 'explanation' && (
              <div className="modal-tab-panel">
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 18 }}>
                  <div>
                    <div style={{ fontFamily: 'var(--display)', fontSize: 15, fontWeight: 600, color: 'var(--text)' }}>
                      AI Medical Explanation
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>Structured clinical report</div>
                  </div>
                  {scan.status === 'done' && (
                    <div style={{ display: 'flex', gap: 6 }}>
                      {explanation && (
                        <button className="btn btn-ghost btn-sm" onClick={() => generateExplanation(true)} disabled={explLoading} title="Generate fresh analysis">
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}><path d="M1 4v6h6"/><path d="M3.51 15a9 9 0 1 0 .49-3.01"/></svg>
                          Regenerate
                        </button>
                      )}
                      {!explanation && (
                        <button className="btn btn-primary btn-sm" onClick={() => generateExplanation(false)} disabled={explLoading}>
                          {explLoading ? <><span className="spinner" /> Generating…</> : 'Generate'}
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {explLoading && (
                  <div className="loading-overlay" style={{ padding: '48px 20px' }}>
                    <div className="spinner" />
                    <span style={{ fontSize: 13 }}>Analysing scan data with NeuraScan AI…</span>
                  </div>
                )}

                {!explLoading && explanation && (() => {
                  const parsed = parseExplanation(explanation);

                  if (typeof parsed !== 'string') {
                    const d = parsed as ExplanationData;
                    const riskColor: Record<string, string> = {
                      High:     'var(--danger)',
                      Moderate: 'var(--warn)',
                      Low:      'var(--primary)',
                      None:     'var(--muted)',
                    };
                    const riskBg: Record<string, string> = {
                      High:     'rgba(239,68,68,0.1)',
                      Moderate: 'rgba(245,158,11,0.1)',
                      Low:      'rgba(20,184,166,0.1)',
                      None:     'rgba(107,114,128,0.1)',
                    };
                    return (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          <div style={{
                            display: 'inline-flex', alignItems: 'center', gap: 6,
                            padding: '5px 12px', borderRadius: 20,
                            background: riskBg[d.risk_level] || riskBg.None,
                            border: `1px solid ${riskColor[d.risk_level] || riskColor.None}44`,
                          }}>
                            <div style={{ width: 8, height: 8, borderRadius: '50%', background: riskColor[d.risk_level] || riskColor.None }} />
                            <span style={{ fontSize: 12, fontWeight: 600, color: riskColor[d.risk_level] || riskColor.None }}>
                              {d.risk_level} Risk
                            </span>
                          </div>
                          {explCached && (
                            <span style={{ fontSize: 11, color: 'var(--muted)', display: 'flex', alignItems: 'center', gap: 4 }}>
                              <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}><path d="M1 4v6h6"/><path d="M3.51 15a9 9 0 1 0 .49-3.01"/></svg>
                              Cached
                            </span>
                          )}
                        </div>

                        <div style={{ padding: '14px 16px', background: 'var(--surface2)', borderRadius: 10, border: '1px solid var(--border)' }}>
                          <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--primary)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 6 }}>Clinical Summary</div>
                          <p style={{ fontSize: 13, color: 'var(--text)', lineHeight: 1.7, margin: 0 }}>{d.summary}</p>
                        </div>

                        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                          <div style={{ flex: 1, minWidth: 220, padding: '14px 16px', background: 'var(--surface2)', borderRadius: 10, border: '1px solid var(--border)' }}>
                            <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--accent)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 10 }}>
                              Key Findings
                            </div>
                            <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 7 }}>
                              {d.key_findings.map((f, i) => (
                                <li key={i} style={{ display: 'flex', gap: 8, fontSize: 12, color: 'var(--text)', lineHeight: 1.5 }}>
                                  <span style={{ color: 'var(--accent)', fontWeight: 700, flexShrink: 0, marginTop: 1 }}>→</span>
                                  {f}
                                </li>
                              ))}
                            </ul>
                          </div>
                          <div style={{ flex: 1, minWidth: 220, padding: '14px 16px', background: 'var(--surface2)', borderRadius: 10, border: '1px solid var(--border)' }}>
                            <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--primary)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 10 }}>
                              Recommended Next Steps
                            </div>
                            <ol style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 7 }}>
                              {d.next_steps.map((s, i) => (
                                <li key={i} style={{ display: 'flex', gap: 8, fontSize: 12, color: 'var(--text)', lineHeight: 1.5 }}>
                                  <span style={{ color: 'var(--primary)', fontWeight: 700, flexShrink: 0, minWidth: 16 }}>{i + 1}.</span>
                                  {s}
                                </li>
                              ))}
                            </ol>
                          </div>
                        </div>

                        <div style={{ padding: '14px 16px', background: 'var(--surface2)', borderRadius: 10, border: '1px solid var(--border)' }}>
                          <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--warn)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 6 }}>Tumor Profile</div>
                          <p style={{ fontSize: 13, color: 'var(--text)', lineHeight: 1.7, margin: 0 }}>{d.tumor_profile}</p>
                        </div>

                        <div style={{ padding: '12px 16px', background: 'var(--surface2)', borderRadius: 10, border: '1px solid var(--border)' }}>
                          <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 6 }}>Model Confidence Interpretation</div>
                          <p style={{ fontSize: 12, color: 'var(--muted)', lineHeight: 1.65, margin: 0 }}>{d.confidence_note}</p>
                        </div>

                        <div style={{ padding: '10px 14px', borderRadius: 8, background: 'var(--bg)', border: '1px solid var(--border)' }}>
                          <p style={{ fontSize: 11, color: 'var(--muted)', lineHeight: 1.6, margin: 0, fontStyle: 'italic' }}>{d.disclaimer}</p>
                        </div>
                      </div>
                    );
                  }

                  return (
                    <>
                      <div className="explanation-box">{parsed}</div>
                      {explCached && (
                        <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 8, display: 'flex', alignItems: 'center', gap: 4 }}>
                          <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}><path d="M1 4v6h6"/><path d="M3.51 15a9 9 0 1 0 .49-3.01"/></svg>
                          Cached · <button className="btn btn-ghost btn-sm" style={{ padding: '0 4px', fontSize: 11 }} onClick={() => generateExplanation(true)}>Upgrade to structured report</button>
                        </div>
                      )}
                    </>
                  );
                })()}

                {!explLoading && !explanation && scan.status === 'done' && (
                  <div style={{ padding: '40px 0', textAlign: 'center' }}>
                    <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.2} strokeLinecap="round"
                      style={{ margin: '0 auto 14px', display: 'block', color: 'var(--primary)', opacity: 0.5 }}>
                      <path d="M9 3H5a2 2 0 0 0-2 2v4m6-6h10a2 2 0 0 1 2 2v4M9 3v18m0 0h10a2 2 0 0 0 2-2v-4M9 21H5a2 2 0 0 1-2-2v-4m0 0h18"/>
                    </svg>
                    <div style={{ color: 'var(--text)', fontSize: 14, fontWeight: 600, marginBottom: 6 }}>Generate Clinical Report</div>
                    <div style={{ color: 'var(--muted)', fontSize: 12, marginBottom: 20, maxWidth: 320, margin: '0 auto 20px' }}>
                      GPT-4o will analyse the scan results and produce a structured clinical report with risk assessment, key findings, and recommended next steps.
                    </div>
                    <button className="btn btn-primary" onClick={() => generateExplanation(false)} disabled={explLoading}>
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
                        <path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z"/><path d="M12 8v4m0 4h.01"/>
                      </svg>
                      Generate Clinical Report
                    </button>
                  </div>
                )}

                {!explLoading && scan.status !== 'done' && (
                  <div style={{ color: 'var(--muted)', fontSize: 13, padding: '20px 0' }}>
                    Explanation available after scan analysis completes.
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
