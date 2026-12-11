const Employee = require('../models/Employee');
const EmployeeType = require('../models/EmployeeType');

const DEFAULT_EMPLOYEE_TYPES = [
  { value: 'sales_team', label: 'Sales Team' },
  { value: 'project_coordinator', label: 'Project Coordinator' },
];

const DEFAULT_TYPE_LABELS = new Map(
  DEFAULT_EMPLOYEE_TYPES.map((t) => [t.value, t.label]),
);

const RESERVED_TYPE_KEYS = new Set(['all', 'all_types', 'all_type']);

/**
 * Normalizes a user-entered type label or key into a canonical lowercase slug.
 */
function normalizeEmployeeTypeKey(raw) {
  const text = String(raw === undefined || raw === null ? '' : raw).trim();
  if (!text) return '';
  const lower = text.toLowerCase();
  if (lower === 'sales_team' || lower === 'sales team') return 'sales_team';
  if (lower === 'project_coordinator' || lower === 'project coordinator') return 'project_coordinator';
  const slug = lower.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  return slug || lower;
}

/**
 * Formats an employeeType key into a readable display label.
 */
function formatEmployeeTypeLabel(raw) {
  const key = normalizeEmployeeTypeKey(raw);
  if (!key) return 'Sales Team';
  if (DEFAULT_TYPE_LABELS.has(key)) return DEFAULT_TYPE_LABELS.get(key);
  const clean = String(raw || '').trim();
  if (clean && clean.toLowerCase() !== key && /[\sA-Z]/.test(clean)) return clean;
  return key
    .split(/[_\s-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

/**
 * Ensures a custom employee type is stored in MongoDB and returns its canonical key.
 */
async function ensureEmployeeTypeExists(rawValue, explicitLabel) {
  const labelCandidate = String(explicitLabel || rawValue || '').trim();
  const key = normalizeEmployeeTypeKey(rawValue || explicitLabel);
  if (!key || RESERVED_TYPE_KEYS.has(key)) return 'sales_team';
  if (DEFAULT_TYPE_LABELS.has(key)) return key;

  const label = (labelCandidate && labelCandidate.toLowerCase() !== key)
    ? labelCandidate
    : formatEmployeeTypeLabel(labelCandidate || key);

  await EmployeeType.findOneAndUpdate(
    { value: key },
    { $set: { deleted: false }, $setOnInsert: { value: key, label: label.slice(0, 60) } },
    { upsert: true, new: true },
  );
  return key;
}

/**
 * Lists built-in employee types merged with saved custom types and any custom types on Employee records.
 */
async function listAllEmployeeTypes() {
  const saved = await EmployeeType.find({}).sort({ createdAt: 1, label: 1 }).lean();
  const deletedSet = new Set(
    saved
      .filter((doc) => doc && doc.deleted)
      .map((doc) => normalizeEmployeeTypeKey(doc.value))
      .filter((k) => k && k !== 'sales_team'),
  );

  const map = new Map();
  for (const t of DEFAULT_EMPLOYEE_TYPES) {
    if (!deletedSet.has(t.value)) map.set(t.value, t);
  }

  for (const doc of saved) {
    if (doc && doc.deleted) continue;
    const key = normalizeEmployeeTypeKey(doc && doc.value);
    if (!key || RESERVED_TYPE_KEYS.has(key) || map.has(key)) continue;
    map.set(key, { value: key, label: String(doc.label || '').trim() || formatEmployeeTypeLabel(key) });
  }

  const distinct = await Employee.distinct('employeeType');
  for (const raw of distinct) {
    const key = normalizeEmployeeTypeKey(raw);
    // Do not re-introduce deleted defaults or legacy "others" unless explicitly created in EmployeeType
    if (!key || key === 'others' || deletedSet.has(key) || RESERVED_TYPE_KEYS.has(key) || map.has(key)) continue;
    map.set(key, { value: key, label: formatEmployeeTypeLabel(raw) });
  }

  return Array.from(map.values());
}

module.exports = {
  DEFAULT_EMPLOYEE_TYPES,
  RESERVED_TYPE_KEYS,
  normalizeEmployeeTypeKey,
  formatEmployeeTypeLabel,
  ensureEmployeeTypeExists,
  listAllEmployeeTypes,
};
