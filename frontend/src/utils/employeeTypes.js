import { EMPLOYEE_TYPE_LABELS, EMPLOYEE_TYPE_OPTIONS } from '../data/constants';

export const RESERVED_TYPE_KEYS = new Set(['all', 'all_types', 'all_type']);

/**
 * Normalizes a type label or key into a canonical lowercase slug.
 */
export function normalizeEmployeeTypeKey(raw) {
  const text = String(raw === undefined || raw === null ? '' : raw).trim();
  if (!text) return '';
  const lower = text.toLowerCase();
  if (lower === 'sales_team' || lower === 'sales team') return 'sales_team';
  if (lower === 'project_coordinator' || lower === 'project coordinator') return 'project_coordinator';
  const slug = lower.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  return slug || lower;
}

/**
 * Formats an employeeType key or label for display.
 */
export function formatEmployeeTypeLabel(raw) {
  const key = normalizeEmployeeTypeKey(raw);
  if (!key) return 'Sales Team';
  if (EMPLOYEE_TYPE_LABELS[key]) return EMPLOYEE_TYPE_LABELS[key];
  const clean = String(raw || '').trim();
  if (clean && clean.toLowerCase() !== key && /[\sA-Z]/.test(clean)) return clean;
  return key
    .split(/[_\s-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

/**
 * Merges built-in defaults, server-saved types, and any custom types found on users.
 * When `authoritative` is true (server list loaded), deleted defaults are not re-added.
 */
export function mergeEmployeeTypeOptions(savedTypes = [], users = [], authoritative = false) {
  const base = authoritative ? [EMPLOYEE_TYPE_OPTIONS[0]] : EMPLOYEE_TYPE_OPTIONS;
  const map = new Map(base.map((t) => [t.value, t]));

  for (const item of savedTypes || []) {
    if (!item) continue;
    const rawVal = typeof item === 'string' ? item : item.value;
    const rawLbl = typeof item === 'string' ? item : item.label;
    const key = normalizeEmployeeTypeKey(rawVal || rawLbl);
    if (!key || RESERVED_TYPE_KEYS.has(key) || map.has(key)) continue;
    const label = String(rawLbl || '').trim() || formatEmployeeTypeLabel(key);
    map.set(key, { value: key, label });
  }

  if (!authoritative) {
    for (const u of users || []) {
      const raw = u && u.employeeType;
      const key = normalizeEmployeeTypeKey(raw);
      if (!key || key === 'others' || RESERVED_TYPE_KEYS.has(key) || map.has(key)) continue;
      map.set(key, { value: key, label: formatEmployeeTypeLabel(raw) });
    }
  }

  return Array.from(map.values());
}
