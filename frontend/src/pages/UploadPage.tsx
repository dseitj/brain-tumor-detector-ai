import { useEffect, useRef, useState } from 'react';
import { assignPatient, fileUrl, getPatients, uploadScan } from '../api';
import type { Patient, UploadResult } from '../types';
import { TypeBadge, confColor } from '../components/Badge';
import { ScanDetailModal } from '../components/ScanDetailModal';
import { useToast } from '../context/ToastContext';

interface UploadZoneProps {
  label: string;
  required?: boolean;
  file: File | null;
  onFile: (f: File | null) => void;
}

function UploadZone({ label, required, file, onFile }: UploadZoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);

  function handleDrop(e: React.DragEvent) {
    e.preventDefault();
    setDrag(false);
    const f = e.dataTransfer.files[0];
    if (f) onFile(f);
  }

  return (
    <div>
      <label style={{ display: 'block', fontSize: 12, fontWeight: 500, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--muted)', marginBottom: 8 }}>
        {label} {required && <span style={{ color: 'var(--danger)' }}>*</span>}
      </label>
      <div
        className={`upload-zone${drag ? ' drag' : ''}${file ? ' has-file' : ''}`}
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={handleDrop}
      >
        <input
          ref={inputRef}
          type="file"
          accept=".nii,.nii.gz"
          style={{ display: 'none' }}
          onChange={(e) => onFile(e.target.files?.[0] ?? null)}
        />
        {file ? (
          <div className="upload-file-selected">
            <div className="upload-check">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round">
                <polyline points="20 6 9 17 4 12"/>
              </svg>
            </div>
            <span className="upload-file-name">{file.name}</span>
            <button
              style={{ marginLeft: 'auto', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--muted)', padding: '2px 4px', flexShrink: 0 }}
              onClick={(e) => { e.stopPropagation(); onFile(null); }}
              title="Remove file"
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round">
                <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
              </svg>
            </button>
          </div>
        ) : (
          <>
            <div className="upload-icon">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                <polyline points="17 8 12 3 7 8"/>
                <line x1="12" y1="3" x2="12" y2="15"/>
              </svg>
            </div>
            <div className="upload-title">Drop or click to upload</div>
            <div className="upload-sub">.nii or .nii.gz</div>
          </>
        )}
      </div>
    </div>
  );
}

export function UploadPage() {
  const { notify } = useToast();
  const [t1, setT1] = useState<File | null>(null);
  const [t2, setT2] = useState<File | null>(null);
  const [flair, setFlair] = useState<File | null>(null);
  const [t1ce, setT1ce] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<UploadResult | null>(null);
  const [detailScanId, setDetailScanId] = useState<number | null>(null);

  const [patients, setPatients] = useState<Patient[]>([]);
  const [selectedPatientId, setSelectedPatientId] = useState<number | ''>('');
  const [assignedPatientId, setAssignedPatientId] = useState<number | null>(null);
  const [postAssignId, setPostAssignId] = useState<number | ''>('');
  const [assigning, setAssigning] = useState(false);
  const [assignDone, setAssignDone] = useState(false);

  useEffect(() => { document.title = 'Upload Scan — NeuraScan'; return () => { document.title = 'NeuraScan'; }; }, []);

  useEffect(() => {
    getPatients().then(setPatients).catch(() => {});
  }, []);

  const step = result ? 2 : 1;

  async function doUpload() {
    if (!t1 || !t2) { notify('T1 and T2 modalities are required', 'error'); return; }
    setLoading(true);
    setResult(null);
    setAssignedPatientId(null);
    setPostAssignId('');
    setAssignDone(false);
    const fd = new FormData();
    fd.append('t1', t1);
    fd.append('t2', t2);
    if (flair) fd.append('flair', flair);
    if (t1ce) fd.append('t1ce', t1ce);
    try {
      const r = await uploadScan(fd);
      setResult(r);
      notify('Scan analyzed successfully!', 'success');
      if (selectedPatientId !== '') {
        await assignPatient(r.scan_id, selectedPatientId as number);
        setAssignedPatientId(selectedPatientId as number);
        setAssignDone(true);
      }
    } catch (e: unknown) {
      notify((e as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }

  async function doPostAssign() {
    if (!result || postAssignId === '') return;
    setAssigning(true);
    try {
      await assignPatient(result.scan_id, postAssignId as number);
      setAssignedPatientId(postAssignId as number);
      setAssignDone(true);
      notify('Scan assigned to patient', 'success');
    } catch (e: unknown) {
      notify((e as Error).message, 'error');
    } finally {
      setAssigning(false);
    }
  }

  async function doUnassign() {
    if (!result) return;
    setAssigning(true);
    try {
      await assignPatient(result.scan_id, null);
      setAssignedPatientId(null);
      setAssignDone(false);
      setPostAssignId('');
      notify('Patient unlinked', 'success');
    } catch (e: unknown) {
      notify((e as Error).message, 'error');
    } finally {
      setAssigning(false);
    }
  }

  const hasTumor = result?.result?.includes('Tumor detected');
  const linkedPatient = patients.find(p => p.id === assignedPatientId) ?? null;

  return (
    <div className="page">
      <div className="page-header">
        <h1>Upload MRI Scan</h1>
        <p>Upload multi-modal NIfTI files for AI-powered brain tumor analysis</p>
      </div>

      <div className="steps">
        <div className={`step${step >= 1 ? (step > 1 ? ' done' : ' active') : ''}`}>
          <div className="step-num">
            {step > 1 ? (
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round">
                <polyline points="20 6 9 17 4 12"/>
              </svg>
            ) : '1'}
          </div>
          <span className="step-label">Upload Files</span>
        </div>
        <div className={`step-connector${step > 1 ? ' done' : ''}`} />
        <div className={`step${step >= 2 ? ' active' : ''}`}>
          <div className="step-num">2</div>
          <span className="step-label">Results</span>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 20 }}>
        <div className="card-title">MRI Modalities</div>

        <div style={{ marginBottom: 20, padding: '14px 16px', background: 'rgba(99,102,241,0.07)', border: '1px solid rgba(99,102,241,0.2)', borderRadius: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 12 }}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" strokeWidth={2} strokeLinecap="round" style={{ flexShrink: 0 }}>
              <circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/>
            </svg>
            <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--accent)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Which file goes where?</span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 8 }}>
            {[
              { file: '*-t1n.nii.gz', field: 'T1 Modality', required: true, color: '#60a5fa' },
              { file: '*-t2w.nii.gz', field: 'T2 Modality', required: true, color: '#34d399' },
              { file: '*-t2f.nii.gz', field: 'FLAIR Modality', required: false, color: '#f59e0b' },
              { file: '*-t1c.nii.gz', field: 'T1CE Modality', required: false, color: '#a78bfa' },
            ].map(({ file, field, required, color }) => (
              <div key={file} style={{ display: 'flex', alignItems: 'center', gap: 10, background: 'var(--bg)', borderRadius: 8, padding: '8px 12px', border: '1px solid var(--border)' }}>
                <div style={{ width: 3, height: 32, borderRadius: 2, background: color, flexShrink: 0 }} />
                <div style={{ minWidth: 0 }}>
                  <code style={{ fontSize: 11, color: color, background: 'transparent', display: 'block', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{file}</code>
                  <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text)', marginTop: 2 }}>
                    {field}
                    {required && <span style={{ color: 'var(--danger)', marginLeft: 3 }}>*</span>}
                    {!required && <span style={{ color: 'var(--muted)', fontWeight: 400, marginLeft: 4, fontSize: 11 }}>(optional)</span>}
                  </div>
                </div>
              </div>
            ))}
          </div>
          <div style={{ marginTop: 10, fontSize: 11, color: 'var(--muted)', display: 'flex', alignItems: 'center', gap: 5 }}>
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
              <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
            </svg>
            The <code style={{ background: 'var(--border)', borderRadius: 3, padding: '1px 4px', fontSize: 11 }}>*-seg.nii.gz</code> segmentation mask file is not needed and should not be uploaded.
          </div>
        </div>

        <div className="grid-2" style={{ marginBottom: 20 }}>
          <UploadZone label="T1 Modality" required file={t1} onFile={setT1} />
          <UploadZone label="T2 Modality" required file={t2} onFile={setT2} />
          <UploadZone label="FLAIR Modality" file={flair} onFile={setFlair} />
          <UploadZone label="T1CE Modality" file={t1ce} onFile={setT1ce} />
        </div>

        <div style={{ marginBottom: 20, paddingTop: 16, borderTop: '1px solid var(--border)' }}>
          <div style={{ fontSize: 12, fontWeight: 500, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--muted)', marginBottom: 8 }}>
            Assign to Patient <span style={{ fontWeight: 400, textTransform: 'none', letterSpacing: 0 }}>(optional)</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <select
              value={selectedPatientId}
              onChange={(e) => setSelectedPatientId(e.target.value === '' ? '' : Number(e.target.value))}
              style={{ flex: 1, maxWidth: 320, background: 'var(--surface)', border: '1px solid var(--border2)', borderRadius: 6, padding: '7px 10px', fontSize: 13, color: selectedPatientId === '' ? 'var(--muted)' : 'var(--text)', fontFamily: 'inherit' }}
              disabled={loading}
            >
              <option value="">— No patient (analyze without linking) —</option>
              {patients.map(p => (
                <option key={p.id} value={p.id}>
                  {p.full_name}{p.patient_id ? ` (${p.patient_id})` : ''}
                </option>
              ))}
            </select>
            {selectedPatientId !== '' && (
              <button
                className="btn btn-ghost btn-sm"
                onClick={() => setSelectedPatientId('')}
                disabled={loading}
                title="Clear selection"
              >
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round">
                  <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
                </svg>
              </button>
            )}
            {patients.length === 0 && (
              <span style={{ fontSize: 12, color: 'var(--muted)' }}>
                No patients yet —{' '}
                <a href="/patients" style={{ color: 'var(--accent)', textDecoration: 'none' }}>create one</a>
              </span>
            )}
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <button
            className="btn btn-primary"
            style={{ minWidth: 180 }}
            onClick={doUpload}
            disabled={loading}
          >
            {loading ? (
              <><span className="spinner" /> Analyzing…</>
            ) : (
              <>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
                  <path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
                  <polyline points="13 2 13 9 20 9"/>
                </svg>
                Analyze Scan
              </>
            )}
          </button>
          {loading && (
            <span style={{ fontSize: 13, color: 'var(--muted)' }}>This may take up to a minute…</span>
          )}
        </div>
      </div>

      {result && (
        <div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div style={{ fontFamily: 'var(--display)', fontSize: 16, fontWeight: 600, color: 'var(--text)' }}>Analysis Results</div>
              <span className="badge badge-green" style={{ fontSize: 10 }}>
                <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5}><polyline points="20 6 9 17 4 12"/></svg>
                Saved to history
              </span>
            </div>
            <button className="btn btn-primary btn-sm" onClick={() => setDetailScanId(result.scan_id)}>
              View Full Report →
            </button>
          </div>

          <div className="result-panel">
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
                <div className="result-title">{result.result}</div>
                <div style={{ fontSize: 13, color: 'var(--muted)', marginTop: 3 }}>Scan ID: #{result.scan_id}</div>
              </div>
              <div style={{ marginLeft: 'auto' }}><TypeBadge type={result.tumor_type} /></div>
            </div>

            <div className="result-body">
              <div className="result-metrics">
                <div className="metric-box">
                  <div className="metric-val">{result.tumor_percentage?.toFixed(2)}%</div>
                  <div className="metric-label">Tumor Volume</div>
                </div>
                <div className="metric-box">
                  <div className="metric-val" style={{ color: confColor(result.confidence) }}>
                    {(result.confidence * 100).toFixed(1)}%
                  </div>
                  <div className="metric-label">Confidence</div>
                </div>
                <div className="metric-box">
                  <div className="metric-val" style={{ textTransform: 'capitalize', fontSize: 16 }}>{result.tumor_type}</div>
                  <div className="metric-label">Tumor Type</div>
                </div>
              </div>

              {result.location_map && (
                <div className="scan-image" style={{ marginBottom: 20 }}>
                  <img src={fileUrl(result.location_map)} alt="Tumor location map" />
                </div>
              )}

              {result.tumor_type_probs && Object.keys(result.tumor_type_probs).length > 0 && (
                <div className="proba-list">
                  {Object.entries(result.tumor_type_probs)
                    .sort(([, a], [, b]) => b - a)
                    .map(([k, v]) => (
                      <div key={k} className="proba-item">
                        <div className="proba-row">
                          <span className="proba-name">{k}</span>
                          <span className="proba-pct">{(v * 100).toFixed(1)}%</span>
                        </div>
                        <div className="proba-bar">
                          <div className="proba-fill" style={{ width: `${(v * 100).toFixed(1)}%` }} />
                        </div>
                      </div>
                    ))}
                </div>
              )}

              <div style={{ marginTop: 20, paddingTop: 16, borderTop: '1px solid var(--border)' }}>
                <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text)', marginBottom: 10, display: 'flex', alignItems: 'center', gap: 8 }}>
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
                    <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/>
                    <circle cx="12" cy="7" r="4"/>
                  </svg>
                  Patient Assignment
                </div>

                {linkedPatient ? (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span style={{ background: 'var(--accent-dim, rgba(99,102,241,0.12))', color: 'var(--accent)', borderRadius: 20, padding: '4px 12px', fontSize: 13, fontWeight: 500 }}>
                      {linkedPatient.full_name}
                      {linkedPatient.patient_id ? <span style={{ opacity: 0.7, marginLeft: 6, fontSize: 11 }}>{linkedPatient.patient_id}</span> : null}
                    </span>
                    <button
                      className="btn btn-ghost btn-sm"
                      onClick={doUnassign}
                      disabled={assigning}
                      style={{ fontSize: 12 }}
                    >
                      {assigning ? <span className="spinner" /> : 'Unlink'}
                    </button>
                  </div>
                ) : (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <select
                      value={postAssignId}
                      onChange={(e) => { setPostAssignId(e.target.value === '' ? '' : Number(e.target.value)); setAssignDone(false); }}
                      style={{ background: 'var(--surface)', border: '1px solid var(--border2)', borderRadius: 6, padding: '6px 10px', fontSize: 13, color: postAssignId === '' ? 'var(--muted)' : 'var(--text)', fontFamily: 'inherit', minWidth: 200 }}
                      disabled={assigning}
                    >
                      <option value="">— Select a patient —</option>
                      {patients.map(p => (
                        <option key={p.id} value={p.id}>
                          {p.full_name}{p.patient_id ? ` (${p.patient_id})` : ''}
                        </option>
                      ))}
                    </select>
                    <button
                      className="btn btn-primary btn-sm"
                      onClick={doPostAssign}
                      disabled={assigning || postAssignId === ''}
                    >
                      {assigning ? <><span className="spinner" /> Assigning…</> : 'Assign'}
                    </button>
                    {patients.length === 0 && (
                      <span style={{ fontSize: 12, color: 'var(--muted)' }}>
                        No patients yet —{' '}
                        <a href="/patients" style={{ color: 'var(--accent)', textDecoration: 'none' }}>create one</a>
                      </span>
                    )}
                  </div>
                )}
              </div>

            </div>
          </div>
        </div>
      )}

      {detailScanId != null && (
        <ScanDetailModal scanId={detailScanId} onClose={() => setDetailScanId(null)} />
      )}
    </div>
  );
}
