// Transport adapter for MLCIS Phase 1A Schedule UI.
// Supports both Electron IPC (backend/schedule.py) and Django HTTP API (/api/schedule/).
const DEFAULT_DJANGO_BASE = (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.VITE_API_BASE) || '/api/schedule/';

export function getBridge() {
  return typeof window !== 'undefined' && window.mlcis ? window.mlcis : null;
}

export async function callScheduleApi(request, options = {}) {
  const mode = options.mode || (getBridge() ? 'electron' : 'django');
  if (mode === 'electron') {
    const bridge = getBridge();
    if (!bridge) {
      return { ok: false, error: 'Electron bridge unavailable. Switch transport to Django API or run via Electron.' };
    }
    return bridge.call(request);
  }

  const endpoint = options.djangoUrl || DEFAULT_DJANGO_BASE;
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request)
    });
    const text = await res.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      return { ok: false, error: `Django API returned non-JSON (${res.status})` };
    }
    if (!res.ok && data.ok !== false) {
      return { ok: false, error: data.error || `HTTP ${res.status}` };
    }
    return data;
  } catch (err) {
    return { ok: false, error: `Cannot reach Django API (${endpoint}): ${err.message}` };
  }
}
