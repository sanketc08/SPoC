export const SLA_MATRIX = {
  Critical: 8,
  High: 24,
  Medium: 72,
  Low: 120,
};

export const STATUS_CODES = {
  Parked: 'PARK',
  Open: 'NEW',
  'In Progress': 'INPR',
  Escalated: 'ESCL',
  Resolved: 'RSLV',
  'Awaiting Confirmation': 'UATW',
  Closed: 'CLSD',
  Reopened: 'REOP',
};

export const ALLOWED_TRANSITIONS = {
  Parked: ['Open'],
  Open: ['In Progress', 'Escalated', 'Parked'],
  'In Progress': ['Resolved', 'Escalated', 'Open'],
  Escalated: ['In Progress', 'Resolved'],
  Resolved: ['Awaiting Confirmation', 'In Progress'],
  'Awaiting Confirmation': ['Closed', 'Reopened'],
  Reopened: ['In Progress', 'Escalated'],
  Closed: ['Reopened'],
};

export const BASE_USER_ROLES = ['Admin', 'Director', 'Manager', 'Employee'];
export const ALLOWED_PRIORITIES = ['Critical', 'High', 'Medium', 'Low'];
export const ALLOWED_SERVERS = ['PRD', 'QAS', 'DEV', 'SBX'];
export const ALLOWED_MODULES = ['SD', 'MM', 'FI', 'CO', 'ABAP', 'BASIS', 'Basis', 'PP', 'PP/QM', 'PM', 'Ariba', 'EWM', 'BTP', 'TRM', 'HCM', 'Workflow', 'S/4HANA'];
export const ALLOWED_NATURES = ['Config', 'Enhancement', 'Bug Fix', 'DUMP', 'Report', 'Form', 'Workflow', 'Interface', 'Authorization', 'Data'];
export const ALLOWED_IMPACTS = ['High', 'Medium', 'Low'];
export const ALLOWED_DEV_STATUSES = ['Not Started', 'FS In Progress', 'TS / Dev In Progress', 'In Development', 'Code Review', 'Unit Tested', 'FUT Ready', 'UAT Ready', 'Moved to QAS', 'Moved to PRD'];
export const ALLOWED_PROJECT_STATUSES = ['Active', 'On Hold', 'Completed'];
export const ALLOWED_PROJECT_TYPES = ['Implementation', 'CR', 'AMC', 'Demo', 'Rollout'];
export const ALLOWED_THEMES = ['sgn-royal', 'blue-ash', 'fiori-horizon', 'classic-indigo', 'ash-emerald'];
export const ALLOWED_CURRENCIES = ['INR', 'USD', 'EUR'];
export const ALLOWED_TRAVEL_MODES = ['Flight', 'Train', 'Cab', 'Car'];
export const ALLOWED_SOS_CATEGORIES = ['Accommodation', 'Hardware', 'IT Access / VPN', 'Medical / Safety', 'Travel Emergency', 'Other'];
export const ALLOWED_ISSUE_TYPES = ['Standard', 'Custom Z-Object', 'OSS Note', 'Config', 'Data Fix'];

export const ATTACHMENT_MIME_BY_EXT = {
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.txt': 'text/plain; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.xls': 'application/vnd.ms-excel',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};
export const ALLOWED_ATTACHMENT_EXTS = new Set(Object.keys(ATTACHMENT_MIME_BY_EXT));

export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const CLIENT_CODE_REGEX = /^[A-Z0-9_-]{3,20}$/;
export const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export function isValidIsoDate(val) {
  if (!val || typeof val !== 'string' || !ISO_DATE_REGEX.test(val)) return false;
  const d = new Date(`${val}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === val;
}
