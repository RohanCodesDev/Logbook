const DEFAULT_PROD_API = 'https://logbook-1-dyvu.onrender.com';
const rawBase = import.meta.env.VITE_API_URL?.trim() || (import.meta.env.PROD ? DEFAULT_PROD_API : '');
const BASE = rawBase
  ? `${rawBase.replace(/\/+$/, '').replace(/\/api$/, '')}/api`
  : '/api';

async function request(url, options = {}) {
  const res = await fetch(`${BASE}${url}`, {
    headers: { 'Content-Type': 'application/json', ...options.headers },
    ...options,
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(body.message || `Request failed (${res.status})`);
  }
  return body;
}

// ─── Dashboard & Reports & Health ────────────────────────────────────────────

export const getDashboard = () => request('/dashboard');
export const getReports   = (params = {}) => {
  const qs = new URLSearchParams();
  if (params.range) qs.set('range', params.range);
  if (params.from)  qs.set('from', params.from);
  if (params.to)    qs.set('to', params.to);
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return request(`/reports${suffix}`);
};
export const getHealth    = () => request('/health');

// ─── Projects ────────────────────────────────────────────────────────────────

export const getProjects   = ()            => request('/projects');
export const getProject    = (id)          => request(`/projects/${id}`);
export const createProject = (payload)     => request('/projects', { method: 'POST', body: JSON.stringify(payload) });
export const updateProject = (id, payload) => request(`/projects/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
export const deleteProject = (id)          => request(`/projects/${id}`, { method: 'DELETE' });

// ─── Sections (Registers inside a Project) ───────────────────────────────────

export const getSections   = (projectId)          => request(`/projects/${projectId}/sections`);
export const createSection = (projectId, payload) => request(`/projects/${projectId}/sections`, { method: 'POST', body: JSON.stringify(payload) });
export const updateSection = (sectionId, payload) => request(`/sections/${sectionId}`, { method: 'PUT', body: JSON.stringify(payload) });
export const deleteSection = (sectionId)          => request(`/sections/${sectionId}`, { method: 'DELETE' });

// ─── Custom Fields (Columns inside a Section) ────────────────────────────────

export const createField   = (sectionId, payload)  => request(`/sections/${sectionId}/fields`, { method: 'POST', body: JSON.stringify(payload) });
export const reorderFields = (sectionId, fieldIds) => request(`/sections/${sectionId}/fields/reorder`, { method: 'PUT', body: JSON.stringify({ fieldIds }) });
export const updateField   = (fieldId, payload)    => request(`/fields/${fieldId}`, { method: 'PUT', body: JSON.stringify(payload) });
export const deleteField   = (fieldId)             => request(`/fields/${fieldId}`, { method: 'DELETE' });

// ─── Records (Rows inside a Section) ─────────────────────────────────────────

export const getRecords   = (sectionId)                  => request(`/sections/${sectionId}/records`);
export const createRecord = (sectionId, data, entryDate) => request(`/sections/${sectionId}/records`, { method: 'POST', body: JSON.stringify({ data, entryDate }) });
export const updateRecord = (recordId, data, entryDate)  => request(`/records/${recordId}`, { method: 'PUT', body: JSON.stringify({ data, entryDate }) });
export const deleteRecord = (recordId)                   => request(`/records/${recordId}`, { method: 'DELETE' });

// ─── Drivers, Operators & Helpers ────────────────────────────────────────────

export const getCrewMembers   = ()            => request('/crew');
export const createCrewMember = (payload)     => request('/crew', { method: 'POST', body: JSON.stringify(payload) });
export const updateCrewMember = (id, payload) => request(`/crew/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
export const deleteCrewMember = (id)          => request(`/crew/${id}`, { method: 'DELETE' });
export const logCrewWages     = (payload)     => request('/crew/log-wages', { method: 'POST', body: JSON.stringify(payload) });
export const createCrewField  = (payload)     => request('/crew/fields', { method: 'POST', body: JSON.stringify(payload) });
export const updateCrewField  = (fieldId, payload) => request(`/crew/fields/${fieldId}`, { method: 'PUT', body: JSON.stringify(payload) });
export const deleteCrewField  = (fieldId)     => request(`/crew/fields/${fieldId}`, { method: 'DELETE' });
export const reorderCrewFields = (fieldIds)   => request('/crew/fields/reorder', { method: 'PUT', body: JSON.stringify({ fieldIds }) });

// ─── Agreements ──────────────────────────────────────────────────────────────

export const getAgreements   = ()            => request('/agreements');
export const getAgreement    = (id)          => request(`/agreements/${id}`);
export const createAgreement = (payload)     => request('/agreements', { method: 'POST', body: JSON.stringify(payload) });
export const updateAgreement = (id, payload) => request(`/agreements/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
export const deleteAgreement = (id)          => request(`/agreements/${id}`, { method: 'DELETE' });

export const addAgreementAttachments = (agreementId, attachments) =>
  request(`/agreements/${agreementId}/attachments`, {
    method: 'POST',
    body: JSON.stringify({ attachments }),
  });

export const updateAgreementAttachment = (agreementId, attachmentId, payload) =>
  request(`/agreements/${agreementId}/attachments/${attachmentId}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });

export const deleteAgreementAttachment = (agreementId, attachmentId) =>
  request(`/agreements/${agreementId}/attachments/${attachmentId}`, {
    method: 'DELETE',
  });
