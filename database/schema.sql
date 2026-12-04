-- ============================================================================
-- SPoC (Single Point of Contact) — End-to-End Relational Database Schema
-- Compatible with SQLite (node:sqlite runtime) & ANSI SQL databases
-- ============================================================================

PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;

CREATE TABLE IF NOT EXISTS schema_migrations (
  version     INTEGER PRIMARY KEY,
  name        TEXT NOT NULL,
  applied_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS portal_settings (
  id                  INTEGER PRIMARY KEY CHECK (id = 1),
  theme_id            TEXT NOT NULL DEFAULT 'sgn-royal'
                      CHECK (theme_id IN ('sgn-royal', 'blue-ash', 'fiori-horizon', 'classic-indigo', 'ash-emerald')),
  currency            TEXT NOT NULL DEFAULT 'INR'
                      CHECK (currency IN ('INR', 'USD', 'EUR')),
  overhead_multiplier REAL NOT NULL DEFAULT 1.7 CHECK (overhead_multiplier >= 1.0),
  revision            INTEGER NOT NULL DEFAULT 1,
  updated_at          TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sequences (
  name        TEXT PRIMARY KEY,
  next_val    INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id                  TEXT PRIMARY KEY,
  name                TEXT NOT NULL,
  email               TEXT NOT NULL UNIQUE COLLATE NOCASE CHECK (email LIKE '%_@__%.__%'),
  password_hash       TEXT NOT NULL,
  department          TEXT NOT NULL DEFAULT 'SAP Delivery',
  role                TEXT NOT NULL CHECK (role IN ('Admin', 'Director', 'Manager', 'Employee')),
  role_id             TEXT NOT NULL DEFAULT '',
  color               TEXT NOT NULL DEFAULT '#2563EB',
  cap                 INTEGER NOT NULL DEFAULT 40 CHECK (cap BETWEEN 5 AND 80),
  hourly_cost         REAL NOT NULL DEFAULT 65 CHECK (hourly_cost >= 0),
  employee_code       TEXT NOT NULL DEFAULT '',
  designation         TEXT NOT NULL DEFAULT '',
  primary_module      TEXT NOT NULL DEFAULT 'ABAP',
  cloud_type          TEXT NOT NULL DEFAULT 'N/A',
  sap_experience      TEXT NOT NULL DEFAULT 'L3',
  primary_skillset    TEXT NOT NULL DEFAULT '',
  secondary_skillset  TEXT NOT NULL DEFAULT '',
  location            TEXT NOT NULL DEFAULT 'Delhi',
  delivery_mode       TEXT NOT NULL DEFAULT 'Offshore' CHECK (delivery_mode IN ('Onshore', 'Offshore')),
  reporting_to_id     TEXT REFERENCES users(id) ON DELETE SET NULL,
  date_of_joining     TEXT NOT NULL DEFAULT '',
  token_version       INTEGER NOT NULL DEFAULT 1,
  must_change_password INTEGER NOT NULL DEFAULT 0 CHECK (must_change_password IN (0, 1)),
  active              INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  created_at          TEXT NOT NULL,
  updated_at          TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_users_role_active ON users(role, active);

CREATE TABLE IF NOT EXISTS clients (
  id                   TEXT PRIMARY KEY,
  name                 TEXT NOT NULL,
  company              TEXT NOT NULL,
  code                 TEXT NOT NULL UNIQUE COLLATE NOCASE CHECK (length(code) BETWEEN 3 AND 20 AND code NOT GLOB '*[^A-Za-z0-9_-]*'),
  email                TEXT NOT NULL CHECK (email LIKE '%_@__%.__%'),
  password_hash        TEXT NOT NULL,
  token_version        INTEGER NOT NULL DEFAULT 1,
  must_change_password INTEGER NOT NULL DEFAULT 0 CHECK (must_change_password IN (0, 1)),
  active               INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  password_last_reset  TEXT NOT NULL,
  created_at           TEXT NOT NULL,
  updated_at           TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_clients_active ON clients(active);

CREATE TABLE IF NOT EXISTS client_contacts (
  id          TEXT PRIMARY KEY,
  client_id   TEXT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  email       TEXT NOT NULL,
  role        TEXT NOT NULL DEFAULT 'Contact User',
  is_primary  INTEGER NOT NULL DEFAULT 0 CHECK (is_primary IN (0, 1))
);

CREATE INDEX IF NOT EXISTS idx_client_contacts_client ON client_contacts(client_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_client_primary_contact ON client_contacts(client_id) WHERE is_primary = 1;

CREATE TABLE IF NOT EXISTS projects (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  code          TEXT NOT NULL UNIQUE COLLATE NOCASE,
  client_id     TEXT NOT NULL REFERENCES clients(id),
  manager_id    TEXT NOT NULL REFERENCES users(id),
  status        TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'On Hold', 'Completed')),
  type          TEXT NOT NULL DEFAULT 'Implementation' CHECK (type IN ('Implementation', 'CR', 'AMC', 'Demo', 'Rollout')),
  budget        REAL NOT NULL DEFAULT 25000 CHECK (budget >= 0),
  hourly_rate   REAL NOT NULL DEFAULT 110 CHECK (hourly_rate >= 0),
  overhead_mult REAL NOT NULL DEFAULT 1.7 CHECK (overhead_mult >= 1.0),
  created_at    TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_projects_client ON projects(client_id);
CREATE INDEX IF NOT EXISTS idx_projects_manager ON projects(manager_id);

CREATE TABLE IF NOT EXISTS project_members (
  project_id      TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  allocated_hours REAL NOT NULL DEFAULT 8 CHECK (allocated_hours >= 0),
  assigned_at     TEXT NOT NULL,
  PRIMARY KEY (project_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_project_members_user ON project_members(user_id);

CREATE TABLE IF NOT EXISTS tickets (
  id                  TEXT PRIMARY KEY,
  issue_date          TEXT NOT NULL CHECK (issue_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  status              TEXT NOT NULL CHECK (status IN (
                        'Parked', 'Open', 'In Progress', 'Escalated',
                        'Resolved', 'Awaiting Confirmation', 'Closed', 'Reopened'
                      )),
  status_code         TEXT NOT NULL,
  tcode               TEXT NOT NULL DEFAULT '',
  nature_of_ticket    TEXT NOT NULL DEFAULT 'Config' CHECK (nature_of_ticket IN (
                        'Config', 'Enhancement', 'Bug Fix', 'DUMP', 'Report', 'Form', 'Workflow', 'Interface', 'Authorization', 'Data'
                      )),
  ref_issue_no        TEXT NOT NULL DEFAULT '',
  server              TEXT NOT NULL DEFAULT 'PRD' CHECK (server IN ('PRD', 'QAS', 'DEV', 'SBX')),
  priority            TEXT NOT NULL CHECK (priority IN ('Critical', 'High', 'Medium', 'Low')),
  title               TEXT NOT NULL CHECK (length(trim(title)) > 0),
  description         TEXT NOT NULL DEFAULT '',
  project_id          TEXT NOT NULL REFERENCES projects(id),
  assignee_id         TEXT REFERENCES users(id) ON DELETE SET NULL,
  module_name         TEXT NOT NULL DEFAULT 'SD' CHECK (module_name IN (
                        'SD', 'MM', 'FI', 'CO', 'ABAP', 'BASIS', 'Basis', 'PP', 'PP/QM', 'PM', 'Ariba', 'EWM', 'BTP', 'TRM', 'HCM', 'Workflow', 'S/4HANA'
                      )),
  raised_by           TEXT NOT NULL,
  raised_by_id        TEXT NOT NULL DEFAULT '',
  department          TEXT NOT NULL DEFAULT 'IT',
  closed_by           TEXT NOT NULL DEFAULT '',
  closed_by_id        TEXT NOT NULL DEFAULT '',
  closure_date        TEXT NOT NULL DEFAULT '' CHECK (closure_date = '' OR closure_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  target_fs_dt        TEXT NOT NULL DEFAULT '' CHECK (target_fs_dt = '' OR target_fs_dt GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  target_dev_dt       TEXT NOT NULL DEFAULT '' CHECK (target_dev_dt = '' OR target_dev_dt GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  target_prd_move     TEXT NOT NULL DEFAULT '' CHECK (target_prd_move = '' OR target_prd_move GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  fut_date            TEXT NOT NULL DEFAULT '' CHECK (fut_date = '' OR fut_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  uat_date            TEXT NOT NULL DEFAULT '' CHECK (uat_date = '' OR uat_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  uat_confirmed_by    TEXT NOT NULL DEFAULT '',
  uat_confirmed_by_id TEXT NOT NULL DEFAULT '',
  tr_client           TEXT NOT NULL DEFAULT '200',
  issue_type          TEXT NOT NULL DEFAULT 'Standard',
  request_task        TEXT NOT NULL DEFAULT '',
  functional          TEXT NOT NULL DEFAULT '',
  developer           TEXT NOT NULL DEFAULT '',
  dev_status          TEXT NOT NULL DEFAULT 'Not Started' CHECK (dev_status IN (
                        'Not Started', 'FS In Progress', 'TS / Dev In Progress', 'In Development', 'Code Review', 'Unit Tested', 'FUT Ready', 'UAT Ready', 'Moved to QAS', 'Moved to PRD'
                      )),
  list_of_tr          TEXT NOT NULL DEFAULT '',
  general_notes       TEXT NOT NULL DEFAULT '',
  closure_remarks     TEXT NOT NULL DEFAULT '',
  impact              TEXT NOT NULL DEFAULT 'Medium' CHECK (impact IN ('High', 'Medium', 'Low')),
  affected_users      INTEGER NOT NULL DEFAULT 0 CHECK (affected_users >= 0),
  hrs                 REAL NOT NULL DEFAULT 0 CHECK (hrs >= 0),
  sla_hrs_left        REAL NOT NULL DEFAULT 72,
  sla_due_at          TEXT NOT NULL DEFAULT '',
  sla_paused_at       TEXT NOT NULL DEFAULT '',
  sla_remaining_secs  INTEGER NOT NULL DEFAULT 259200,
  consultant_rating   INTEGER CHECK (consultant_rating BETWEEN 1 AND 5),
  rating_comment      TEXT NOT NULL DEFAULT '',
  rated_by            TEXT NOT NULL DEFAULT '',
  rated_at            TEXT NOT NULL DEFAULT '',
  version             INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at          TEXT NOT NULL,
  updated_at          TEXT NOT NULL,
  CHECK (
    (status = 'Parked' AND status_code = 'PARK') OR
    (status = 'Open' AND status_code = 'NEW') OR
    (status = 'In Progress' AND status_code = 'INPR') OR
    (status = 'Escalated' AND status_code = 'ESCL') OR
    (status = 'Resolved' AND status_code = 'RSLV') OR
    (status = 'Awaiting Confirmation' AND status_code = 'UATW') OR
    (status = 'Closed' AND status_code = 'CLSD') OR
    (status = 'Reopened' AND status_code = 'REOP')
  )
);

CREATE INDEX IF NOT EXISTS idx_tickets_project ON tickets(project_id);
CREATE INDEX IF NOT EXISTS idx_tickets_assignee ON tickets(assignee_id);
CREATE INDEX IF NOT EXISTS idx_tickets_status ON tickets(status);

CREATE TABLE IF NOT EXISTS ticket_comments (
  id          TEXT PRIMARY KEY,
  ticket_id   TEXT NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  role        TEXT NOT NULL CHECK (role IN ('client', 'mgr', 'emp', 'internal')),
  who         TEXT NOT NULL,
  author_id   TEXT NOT NULL DEFAULT '',
  text        TEXT NOT NULL,
  at_label    TEXT NOT NULL,
  created_at  TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ticket_comments_ticket ON ticket_comments(ticket_id);

CREATE TABLE IF NOT EXISTS ticket_update_remarks (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  ticket_id   TEXT NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  serial_no   INTEGER NOT NULL,
  remark_date TEXT NOT NULL,
  user_id     TEXT NOT NULL,
  author_id   TEXT NOT NULL DEFAULT '',
  remark      TEXT NOT NULL,
  UNIQUE (ticket_id, serial_no)
);

CREATE INDEX IF NOT EXISTS idx_ticket_remarks_ticket ON ticket_update_remarks(ticket_id);

CREATE TABLE IF NOT EXISTS ticket_attachments (
  id             TEXT PRIMARY KEY,
  ticket_id      TEXT NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  category       TEXT NOT NULL DEFAULT 'General',
  file_name      TEXT NOT NULL,
  size           TEXT NOT NULL,
  storage_path   TEXT NOT NULL DEFAULT '',
  mime_type      TEXT NOT NULL DEFAULT '',
  size_bytes     INTEGER NOT NULL DEFAULT 0,
  uploaded_by    TEXT NOT NULL,
  uploaded_by_id TEXT NOT NULL DEFAULT '',
  uploaded_at    TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ticket_attachments_ticket ON ticket_attachments(ticket_id);

CREATE TABLE IF NOT EXISTS ticket_time_logs (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  ticket_id   TEXT NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  user_id     TEXT REFERENCES users(id) ON DELETE SET NULL,
  hours       REAL NOT NULL CHECK (hours >= 0.1 AND hours <= 24),
  logged_by   TEXT NOT NULL,
  logged_at   TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ticket_time_logs_ticket ON ticket_time_logs(ticket_id);

CREATE TABLE IF NOT EXISTS allocation_requests (
  id                  TEXT PRIMARY KEY,
  project_id          TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  consultant_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  requested_by_id     TEXT NOT NULL REFERENCES users(id),
  requested_by_name   TEXT NOT NULL,
  hours               INTEGER NOT NULL CHECK (hours BETWEEN 2 AND 40),
  reason              TEXT NOT NULL,
  status              TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Approved', 'Declined')),
  created_at_label    TEXT NOT NULL,
  resolved_by         TEXT,
  created_at          TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_alloc_status ON allocation_requests(status);

CREATE TABLE IF NOT EXISTS service_groups (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  icon_key    TEXT NOT NULL,
  tint_bg     TEXT NOT NULL,
  tint_color  TEXT NOT NULL,
  sort_order  INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS service_items (
  id                TEXT PRIMARY KEY,
  group_id          TEXT NOT NULL REFERENCES service_groups(id) ON DELETE CASCADE,
  name              TEXT NOT NULL,
  settings_enabled  INTEGER NOT NULL DEFAULT 1 CHECK (settings_enabled IN (0, 1)),
  operate_enabled   INTEGER NOT NULL DEFAULT 1 CHECK (operate_enabled IN (0, 1)),
  sort_order        INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS service_scopes (
  item_id     TEXT NOT NULL REFERENCES service_items(id) ON DELETE CASCADE,
  scope_label TEXT NOT NULL,
  PRIMARY KEY (item_id, scope_label)
);

CREATE TABLE IF NOT EXISTS role_definitions (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL UNIQUE COLLATE NOCASE,
  base_role   TEXT NOT NULL CHECK (base_role IN ('Admin', 'Director', 'Manager', 'Employee')),
  is_system   INTEGER NOT NULL DEFAULT 0 CHECK (is_system IN (0, 1)),
  created_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS role_permissions (
  role_id           TEXT NOT NULL REFERENCES role_definitions(id) ON DELETE CASCADE,
  service_id        TEXT NOT NULL REFERENCES service_items(id) ON DELETE CASCADE,
  settings_enabled  INTEGER NOT NULL DEFAULT 1 CHECK (settings_enabled IN (0, 1)),
  operate_enabled   INTEGER NOT NULL DEFAULT 1 CHECK (operate_enabled IN (0, 1)),
  scopes_json       TEXT NOT NULL DEFAULT '[]',
  PRIMARY KEY (role_id, service_id)
);

CREATE TABLE IF NOT EXISTS audit_log (
  id          TEXT PRIMARY KEY,
  at_label    TEXT NOT NULL,
  actor       TEXT NOT NULL,
  actor_id    TEXT NOT NULL DEFAULT '',
  actor_role  TEXT NOT NULL,
  category    TEXT NOT NULL,
  target_id   TEXT NOT NULL DEFAULT '',
  action      TEXT NOT NULL,
  created_at  TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log(created_at DESC);

-- 10. Employee Travel Requests & Urgent SOS Alerts
CREATE TABLE IF NOT EXISTS travel_requests (
  id                   TEXT PRIMARY KEY,
  employee_id          TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  employee_name        TEXT NOT NULL,
  project_id           TEXT REFERENCES projects(id) ON DELETE SET NULL,
  from_location        TEXT NOT NULL,
  to_location          TEXT NOT NULL,
  departure_date       TEXT NOT NULL CHECK (departure_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  return_date          TEXT NOT NULL CHECK (return_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND return_date >= departure_date),
  travel_mode          TEXT NOT NULL DEFAULT 'Flight' CHECK (travel_mode IN ('Flight', 'Train', 'Cab', 'Car')),
  estimated_cost       REAL NOT NULL DEFAULT 0 CHECK (estimated_cost >= 0),
  accommodation_needed INTEGER NOT NULL DEFAULT 0 CHECK (accommodation_needed IN (0, 1)),
  purpose              TEXT NOT NULL,
  status               TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Approved', 'Declined')),
  reviewed_by          TEXT,
  created_at_label     TEXT NOT NULL,
  created_at           TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_travel_emp ON travel_requests(employee_id);
CREATE INDEX IF NOT EXISTS idx_travel_status ON travel_requests(status);

CREATE TABLE IF NOT EXISTS sos_requests (
  id               TEXT PRIMARY KEY,
  employee_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  employee_name    TEXT NOT NULL,
  project_id       TEXT REFERENCES projects(id) ON DELETE SET NULL,
  category         TEXT NOT NULL CHECK (category IN ('Accommodation', 'Hardware', 'IT Access / VPN', 'Medical / Safety', 'Travel Emergency', 'Other')),
  urgency          TEXT NOT NULL DEFAULT 'High' CHECK (urgency IN ('Critical', 'High', 'Medium')),
  location         TEXT NOT NULL DEFAULT '',
  subject          TEXT NOT NULL,
  details          TEXT NOT NULL DEFAULT '',
  status           TEXT NOT NULL DEFAULT 'Open' CHECK (status IN ('Open', 'Acknowledged', 'Resolved')),
  handled_by       TEXT,
  resolution_note  TEXT NOT NULL DEFAULT '',
  created_at_label TEXT NOT NULL,
  created_at       TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sos_emp ON sos_requests(employee_id);
CREATE INDEX IF NOT EXISTS idx_sos_status ON sos_requests(status);
