import axios from 'axios';
import type { User, Scan, ScanDetail, UploadResult, NewsArticle, AdminUser, AdminStats, ActivityLog, Patient, PatientDetail } from './types';

export const BASE_URL: string = (import.meta.env.VITE_API_URL as string) || '';

const client = axios.create({ baseURL: BASE_URL });

client.interceptors.request.use((config) => {
  const token = localStorage.getItem('ns_token');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

client.interceptors.response.use(
  (r) => r,
  (err) => {
    if (err.response?.status === 401) {
      localStorage.removeItem('ns_token');
      window.location.reload();
    }
    return Promise.reject(new Error(err.response?.data?.detail || err.message || 'Request failed'));
  }
);

export function fileUrl(path: string): string {
  if (!path) return '';
  if (path.startsWith('http')) return path;
  return `${BASE_URL}/${path.replace(/^\//, '')}`;
}

export const login = (email: string, password: string) =>
  client.post<{ access_token: string; token_type: string; role: string }>(
    '/login',
    new URLSearchParams({ username: email, password }),
    { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }
  ).then((r) => r.data);

export const register = (full_name: string, email: string, password: string, role: string) =>
  client.post('/register', { full_name, email, password, role }).then((r) => r.data);

export const getMe = () => client.get<User>('/me').then((r) => r.data);

export const updateMe = (body: { full_name?: string; specialty?: string; phone?: string }) =>
  client.patch<User>('/me', body).then((r) => r.data);

export const getScans = () => client.get<Scan[]>('/my-scans').then((r) => r.data);

export const getScan = (id: number) =>
  client.get<ScanDetail>(`/scans/${id}`).then((r) => r.data);

export const deleteScan = (id: number) =>
  client.delete(`/scans/${id}`).then((r) => r.data);

export const uploadScan = (formData: FormData) =>
  client.post<UploadResult>('/upload-scan', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  }).then((r) => r.data);

export const getExplanation = (scanId: number, regenerate = false) =>
  client.get<{ scan_id: number; explanation: string; cached: boolean }>(
    `/scans/${scanId}/explanation${regenerate ? '?regenerate=true' : ''}`
  ).then((r) => r.data);

export const getNews = () => client.get<NewsArticle[]>('/news').then((r) => r.data);

export const updateScanNotes = (id: number, notes: string) =>
  client.patch<{ notes: string }>(`/scans/${id}/notes`, { notes }).then((r) => r.data);

export const assignPatient = (scanId: number, patientId: number | null) =>
  client.patch<{ patient_id: number | null }>(`/scans/${scanId}/assign-patient`, { patient_id: patientId }).then((r) => r.data);

export const changePassword = (current_password: string, new_password: string) =>
  client.patch<{ message: string }>('/me/password', { current_password, new_password }).then((r) => r.data);

export const getAdminUsers = () => client.get<AdminUser[]>('/admin/users').then((r) => r.data);
export const getAdminLogs = () => client.get<ActivityLog[]>('/admin/logs').then((r) => r.data);
export const getAdminStats = () => client.get<AdminStats>('/admin/stats').then((r) => r.data);
export const adminChangeRole = (id: number, role: string) =>
  client.patch<{ id: number; role: string }>(`/admin/users/${id}/role`, { role }).then((r) => r.data);
export const adminDeleteUser = (id: number) =>
  client.delete(`/admin/users/${id}`).then((r) => r.data);

export const downloadReport = async (scanId: number) => {
  const resp = await client.get(`/scans/${scanId}/report`, { responseType: 'blob' });
  const url = URL.createObjectURL(resp.data as Blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `scan_${scanId}_report.pdf`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
};

export const getPatients = () => client.get<Patient[]>('/patients').then((r) => r.data);
export const getPatient = (id: number) => client.get<PatientDetail>(`/patients/${id}`).then((r) => r.data);
export const createPatient = (body: { full_name: string; patient_id?: string; date_of_birth?: string; gender?: string; notes?: string }) =>
  client.post<Patient>('/patients', body).then((r) => r.data);
export const updatePatient = (id: number, body: Partial<{ full_name: string; patient_id: string; date_of_birth: string; gender: string; notes: string }>) =>
  client.patch<Patient>(`/patients/${id}`, body).then((r) => r.data);
export const deletePatient = (id: number) =>
  client.delete(`/patients/${id}`).then((r) => r.data);
