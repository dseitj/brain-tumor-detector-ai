import { useEffect, useMemo, useState } from 'react';
import { createPatient, deletePatient, getPatient, getPatients, updatePatient } from '../api';
import type { Patient, PatientDetail } from '../types';
import { TumorBadge, TypeBadge, confColor } from '../components/Badge';
import { ScanDetailModal } from '../components/ScanDetailModal';
import { useToast } from '../context/ToastContext';

function fmtShort(iso: string | null) {
  if (!iso) return '—';
  const d = /[Z+]/.test(iso) ? new Date(iso) : new Date(iso + 'Z');
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Almaty' });
}

interface PatientFormProps {
  initial?: Patient;
  onSave: (data: { full_name: string; patient_id: string; date_of_birth: string; gender: string; notes: string }) => void;
  onCancel: () => void;
  loading: boolean;
}

function PatientForm({ initial, onSave, onCancel, loading }: PatientFormProps) {
  const [fullName, setFullName] = useState(initial?.full_name ?? '');
  const [patientId, setPatientId] = useState(initial?.patient_id ?? '');
  const [dob, setDob] = useState(initial?.date_of_birth ?? '');
  const [gender, setGender] = useState(initial?.gender ?? '');
  const [notes, setNotes] = useState(initial?.notes ?? '');

  return (
    <div style={{ background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 10, padding: '18px 20px', marginBottom: 16 }}>
      <div style={{ fontFamily: 'var(--display)', fontSize: 14, fontWeight: 600, color: 'var(--text)', marginBottom: 14 }}>
        {initial ? 'Edit Patient' : 'New Patient'}
      </div>
      <div className="grid-2" style={{ marginBottom: 12 }}>
        <div className="field">
          <label>Full Name <span style={{ color: 'var(--danger)' }}>*</span></label>
          <input type="text" value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="e.g. John Doe" />
        </div>
        <div className="field">
          <label>Patient Record ID</label>
          <input type="text" value={patientId} onChange={(e) => setPatientId(e.target.value)} placeholder="e.g. PAT-001" />
        </div>
        <div className="field">
          <label>Date of Birth</label>
          <input type="date" value={dob} onChange={(e) => setDob(e.target.value)} />
        </div>
        <div className="field">
          <label>Gender</label>
          <select value={gender} onChange={(e) => setGender(e.target.value)}>
            <option value="">— Select —</option>
            <option value="Male">Male</option>
            <option value="Female">Female</option>
            <option value="Other">Other</option>
          </select>
        </div>
      </div>
      <div className="field" style={{ marginBottom: 14 }}>
        <label>Notes</label>
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)}
          placeholder="Any relevant medical history or notes…"
          style={{ width: '100%', minHeight: 70, resize: 'vertical', background: 'var(--surface)', border: '1px solid var(--border2)', borderRadius: 6, padding: '8px 10px', fontSize: 13, color: 'var(--text)', fontFamily: 'inherit', boxSizing: 'border-box' }} />
      </div>
      <div style={{ display: 'flex', gap: 8 }}>
        <button className="btn btn-primary btn-sm" onClick={() => onSave({ full_name: fullName, patient_id: patientId, date_of_birth: dob, gender, notes })} disabled={loading || !fullName.trim()}>
          {loading ? <><span className="spinner" /> Saving…</> : (initial ? 'Update' : 'Create Patient')}
        </button>
        <button className="btn btn-ghost btn-sm" onClick={onCancel} disabled={loading}>Cancel</button>
      </div>
    </div>
  );
}

interface PatientRowProps {
  patient: Patient;
  onEdit: () => void;
  onDelete: () => void;
  onExpand: () => void;
  expanded: boolean;
  detail: PatientDetail | null;
  detailLoading: boolean;
  onViewScan: (id: number) => void;
}

function PatientRow({ patient, onEdit, onDelete, onExpand, expanded, detail, detailLoading, onViewScan }: PatientRowProps) {
  return (
    <>
      <tr>
        <td style={{ fontWeight: 500 }}>{patient.full_name}</td>
        <td style={{ fontFamily: 'var(--mono)', fontSize: 12, color: 'var(--muted)' }}>{patient.patient_id ?? '—'}</td>
        <td style={{ color: 'var(--muted)', fontSize: 13 }}>{patient.date_of_birth ?? '—'}</td>
        <td style={{ color: 'var(--muted)', fontSize: 13 }}>{patient.gender ?? '—'}</td>
        <td><span className="badge badge-gray">{patient.scan_count}</span></td>
        <td style={{ color: 'var(--muted)', fontSize: 13 }}>{fmtShort(patient.created_at)}</td>
        <td>
          <div style={{ display: 'flex', gap: 6 }}>
            <button className="btn btn-ghost btn-sm" onClick={onExpand}>
              {expanded ? 'Hide' : 'Scans'}
            </button>
            <button className="btn btn-ghost btn-sm" onClick={onEdit}>Edit</button>
            <button className="btn btn-danger btn-sm" onClick={onDelete}>Delete</button>
          </div>
        </td>
      </tr>
      {expanded && (
        <tr>
          <td colSpan={7} style={{ padding: 0 }}>
            <div style={{ background: 'var(--surface2)', borderTop: '1px solid var(--border)', padding: '12px 16px' }}>
              {detailLoading ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 0', color: 'var(--muted)', fontSize: 13 }}>
                  <div className="spinner" /> Loading scans…
                </div>
              ) : !detail || detail.scans.length === 0 ? (
                <div style={{ color: 'var(--muted)', fontSize: 13, padding: '4px 0' }}>No scans linked to this patient yet.</div>
              ) : (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr><th>ID</th><th>Date</th><th>Result</th><th>Type</th><th>Volume</th><th>Confidence</th><th></th></tr>
                    </thead>
                    <tbody>
                      {detail.scans.map((s) => (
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
                                  <div className="gauge-fill" style={{ width: `${(s.confidence * 100).toFixed(0)}%`, background: confColor(s.confidence) }} />
                                </div>
                                <span style={{ fontSize: 12, fontFamily: 'var(--mono)', color: 'var(--muted)' }}>{(s.confidence * 100).toFixed(0)}%</span>
                              </div>
                            ) : '—'}
                          </td>
                          <td>
                            <button className="btn btn-ghost btn-sm" onClick={() => onViewScan(s.scan_id)}>View</button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

export function PatientsPage() {
  const { notify } = useToast();
  const [patients, setPatients] = useState<Patient[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [formLoading, setFormLoading] = useState(false);
  const [editingPatient, setEditingPatient] = useState<Patient | null>(null);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [detailMap, setDetailMap] = useState<Record<number, PatientDetail>>({});
  const [detailLoading, setDetailLoading] = useState<number | null>(null);
  const [filterText, setFilterText] = useState('');
  const [selectedScanId, setSelectedScanId] = useState<number | null>(null);

  async function load() {
    setLoading(true);
    try { setPatients(await getPatients()); }
    catch (e: unknown) { notify((e as Error).message, 'error'); }
    finally { setLoading(false); }
  }

  useEffect(() => { document.title = 'Patients — NeuraScan'; return () => { document.title = 'NeuraScan'; }; }, []);
  useEffect(() => { load(); }, []);

  async function handleCreate(data: { full_name: string; patient_id: string; date_of_birth: string; gender: string; notes: string }) {
    setFormLoading(true);
    try {
      await createPatient(data);
      notify('Patient created', 'success');
      setShowCreate(false);
      load();
    } catch (e: unknown) { notify((e as Error).message, 'error'); }
    finally { setFormLoading(false); }
  }

  async function handleUpdate(data: { full_name: string; patient_id: string; date_of_birth: string; gender: string; notes: string }) {
    if (!editingPatient) return;
    setFormLoading(true);
    try {
      await updatePatient(editingPatient.id, data);
      notify('Patient updated', 'success');
      setEditingPatient(null);
      load();
    } catch (e: unknown) { notify((e as Error).message, 'error'); }
    finally { setFormLoading(false); }
  }

  async function handleDelete(p: Patient) {
    if (!confirm(`Delete patient "${p.full_name}"? Their scans will not be deleted but will be unlinked.`)) return;
    try {
      await deletePatient(p.id);
      notify('Patient deleted', 'success');
      load();
    } catch (e: unknown) { notify((e as Error).message, 'error'); }
  }

  async function handleExpand(id: number) {
    if (expandedId === id) { setExpandedId(null); return; }
    setExpandedId(id);
    if (!detailMap[id]) {
      setDetailLoading(id);
      try {
        const d = await getPatient(id);
        setDetailMap((prev) => ({ ...prev, [id]: d }));
      } catch (e: unknown) { notify((e as Error).message, 'error'); }
      finally { setDetailLoading(null); }
    }
  }

  const filtered = useMemo(() =>
    patients.filter((p) => {
      if (!filterText) return true;
      const q = filterText.toLowerCase();
      return p.full_name.toLowerCase().includes(q) || (p.patient_id ?? '').toLowerCase().includes(q);
    }),
  [patients, filterText]);

  return (
    <div className="page">
      <div className="page-header">
        <h1>Patients</h1>
        <p>Manage patient records and link them to MRI scans</p>
      </div>

      {showCreate && (
        <PatientForm onSave={handleCreate} onCancel={() => setShowCreate(false)} loading={formLoading} />
      )}

      {editingPatient && (
        <PatientForm initial={editingPatient} onSave={handleUpdate} onCancel={() => setEditingPatient(null)} loading={formLoading} />
      )}

      <div className="card">
        <div className="filter-bar">
          <input
            type="text"
            placeholder="Search by name or patient ID…"
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
          />
          <button className="btn btn-primary btn-sm" onClick={() => { setShowCreate(true); setEditingPatient(null); }}>
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round">
              <line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
            </svg>
            New Patient
          </button>
        </div>

        {loading ? (
          <div className="loading-overlay"><div className="spinner" /></div>
        ) : !patients.length ? (
          <div className="empty-state">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round">
              <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/>
              <path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>
            </svg>
            <h3>No patients yet</h3>
            <p>Create a patient record to start linking scans to specific patients.</p>
          </div>
        ) : !filtered.length ? (
          <div className="empty-state">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round">
              <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
            </svg>
            <h3>No results</h3>
            <p>No patients match your search.</p>
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Name</th><th>Record ID</th><th>DOB</th><th>Gender</th><th>Scans</th><th>Added</th><th>Actions</th></tr>
              </thead>
              <tbody>
                {filtered.map((p) => (
                  <PatientRow
                    key={p.id}
                    patient={p}
                    onEdit={() => { setEditingPatient(p); setShowCreate(false); }}
                    onDelete={() => handleDelete(p)}
                    onExpand={() => handleExpand(p.id)}
                    expanded={expandedId === p.id}
                    detail={detailMap[p.id] ?? null}
                    detailLoading={detailLoading === p.id}
                    onViewScan={setSelectedScanId}
                  />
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
