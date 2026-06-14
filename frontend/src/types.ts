export interface User {
  id: number;
  full_name: string;
  email: string;
  role: 'doctor' | 'admin';
  specialty?: string | null;
  phone?: string | null;
  created_at: string;
}

export interface Scan {
  scan_id: number;
  status: 'pending' | 'done' | 'failed';
  result: string | null;
  tumor_type: string | null;
  tumor_type_probs: Record<string, number> | null;
  tumor_percentage: number | null;
  confidence: number | null;
  location_map: string | null;
  prediction_nii: string | null;
  uploaded_at: string;
}

export interface ScanDetail extends Scan {
  filepath: string;
  gradcam_nii: string | null;
  patient_id: number | null;
  prediction: {
    result: string;
    tumor_type: string | null;
    tumor_type_probs: Record<string, number> | null;
    tumor_voxels: number | null;
    tumor_percentage: number | null;
    confidence: number | null;
    location_map: string | null;
    prediction_nii: string | null;
    gradcam_nii: string | null;
    explanation: string | null;
    notes: string | null;
    created_at: string;
  } | null;
}

export interface UploadResult {
  message: string;
  scan_id: number;
  result: string;
  tumor_type: string;
  tumor_type_probs: Record<string, number>;
  tumor_percentage: number;
  confidence: number;
  location_map: string;
  prediction_nii: string;
}

export interface ExplanationData {
  risk_level:      'High' | 'Moderate' | 'Low' | 'None';
  summary:         string;
  tumor_profile:   string;
  confidence_note: string;
  key_findings:    string[];
  next_steps:      string[];
  disclaimer:      string;
}

export function parseExplanation(raw: string): ExplanationData | string {
  try {
    const d = JSON.parse(raw);
    if (d.summary && d.key_findings) return d as ExplanationData;
  } catch {}
  return raw;
}

export interface NewsArticle {
  pmid: string;
  title: string;
  authors: string[];
  journal: string;
  published: string;
  url: string;
}

export interface AdminUser {
  id: number;
  full_name: string;
  email: string;
  role: string;
  specialty: string | null;
  phone: string | null;
  scan_count: number;
  created_at: string;
}

export interface AdminStats {
  total_users: number;
  total_scans: number;
  scans_today: number;
  done_scans: number;
  failed_scans: number;
  pending_scans: number;
  tumor_detection_rate: number;
}

export interface ActivityLog {
  id: number;
  action: string;
  details: string | null;
  timestamp: string;
  user_id: number;
}

export interface Patient {
  id: number;
  full_name: string;
  patient_id: string | null;
  date_of_birth: string | null;
  gender: string | null;
  notes: string | null;
  scan_count: number;
  created_at: string;
}

export interface PatientDetail extends Patient {
  scans: Scan[];
}
