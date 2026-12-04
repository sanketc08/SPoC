-- ============================================================================
-- SPoC (Single Point of Contact) — PostgreSQL Production Schema (End-to-End)
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS citext;

CREATE TABLE schema_migrations (
  version     INTEGER PRIMARY KEY,
  name        VARCHAR(120) NOT NULL,
  applied_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE portal_settings (
  id                  SMALLINT PRIMARY KEY CHECK (id = 1),
  theme_id            VARCHAR(32) NOT NULL DEFAULT 'sgn-royal'
                      CHECK (theme_id IN ('sgn-royal', 'blue-ash', 'fiori-horizon', 'classic-indigo', 'ash-emerald')),
  currency            VARCHAR(8) NOT NULL DEFAULT 'INR'
                      CHECK (currency IN ('INR', 'USD', 'EUR')),
  overhead_multiplier NUMERIC(4,2) NOT NULL DEFAULT 1.70 CHECK (overhead_multiplier >= 1.0),
  revision            INTEGER NOT NULL DEFAULT 1,
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE sequences (
  name        VARCHAR(64) PRIMARY KEY,
  next_val    INTEGER NOT NULL
);

CREATE TABLE users (
  id                  VARCHAR(32) PRIMARY KEY,
  name                VARCHAR(120) NOT NULL,
  email               CITEXT NOT NULL UNIQUE,
  password_hash       TEXT NOT NULL,
  department          VARCHAR(80) NOT NULL DEFAULT 'SAP Delivery',
  role                VARCHAR(20) NOT NULL CHECK (role IN ('Admin', 'Director', 'Manager', 'Employee')),
  role_id             VARCHAR(48) NOT NULL DEFAULT '',
  color               VARCHAR(24) NOT NULL DEFAULT '#2563EB',
  cap                 INTEGER NOT NULL DEFAULT 40 CHECK (cap BETWEEN 5 AND 80),
  hourly_cost         NUMERIC(8,2) NOT NULL DEFAULT 65 CHECK (hourly_cost >= 0),
  employee_code       VARCHAR(32) NOT NULL DEFAULT '',
  designation         VARCHAR(120) NOT NULL DEFAULT '',
  primary_module      VARCHAR(40) NOT NULL DEFAULT 'ABAP',
  cloud_type          VARCHAR(24) NOT NULL DEFAULT 'N/A',
  sap_experience      VARCHAR(16) NOT NULL DEFAULT 'L3',
  primary_skillset    TEXT NOT NULL DEFAULT '',
  secondary_skillset  TEXT NOT NULL DEFAULT '',
  location            VARCHAR(80) NOT NULL DEFAULT 'Delhi',
  delivery_mode       VARCHAR(16) NOT NULL DEFAULT 'Offshore' CHECK (delivery_mode IN ('Onshore', 'Offshore')),
  reporting_to_id      VARCHAR(32) REFERENCES users(id) ON DELETE SET NULL,
  date_of_joining      VARCHAR(20) NOT NULL DEFAULT '',
  token_version        INTEGER NOT NULL DEFAULT 1,
  must_change_password BOOLEAN NOT NULL DEFAULT FALSE,
  active               BOOLEAN NOT NULL DEFAULT TRUE,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_users_role_active ON users(role, active);

CREATE TABLE clients (
  id                   VARCHAR(32) PRIMARY KEY,
  name                 VARCHAR(120) NOT NULL,
  company              VARCHAR(160) NOT NULL,
  code                 CITEXT NOT NULL UNIQUE,
  email                CITEXT NOT NULL,
  password_hash        TEXT NOT NULL,
  token_version        INTEGER NOT NULL DEFAULT 1,
  must_change_password BOOLEAN NOT NULL DEFAULT FALSE,
  active               BOOLEAN NOT NULL DEFAULT TRUE,
  password_last_reset  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_clients_active ON clients(active);

CREATE TABLE client_contacts (
  id          VARCHAR(64) PRIMARY KEY,
  client_id   VARCHAR(32) NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  name        VARCHAR(120) NOT NULL,
  email       CITEXT NOT NULL,
  role        VARCHAR(80) NOT NULL DEFAULT 'Contact User',
  is_primary  BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE INDEX idx_client_contacts_client ON client_contacts(client_id);
CREATE UNIQUE INDEX idx_client_primary_contact ON client_contacts(client_id) WHERE is_primary = TRUE;

CREATE TABLE projects (
  id            VARCHAR(32) PRIMARY KEY,
  name          VARCHAR(160) NOT NULL,
  code          CITEXT NOT NULL UNIQUE,
  client_id     VARCHAR(32) NOT NULL REFERENCES clients(id),
  manager_id    VARCHAR(32) NOT NULL REFERENCES users(id),
  status        VARCHAR(24) NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'On Hold', 'Completed')),
  type          VARCHAR(32) NOT NULL DEFAULT 'Implementation' CHECK (type IN ('Implementation', 'CR', 'AMC', 'Demo', 'Rollout')),
  budget        NUMERIC(12,2) NOT NULL DEFAULT 25000 CHECK (budget >= 0),
  hourly_rate   NUMERIC(8,2) NOT NULL DEFAULT 110 CHECK (hourly_rate >= 0),
  overhead_mult NUMERIC(4,2) NOT NULL DEFAULT 1.70 CHECK (overhead_mult >= 1.0),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_projects_client ON projects(client_id);
CREATE INDEX idx_projects_manager ON projects(manager_id);

CREATE TABLE project_members (
  project_id      VARCHAR(32) NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id         VARCHAR(32) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  allocated_hours NUMERIC(5,1) NOT NULL DEFAULT 8 CHECK (allocated_hours >= 0),
  assigned_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (project_id, user_id)
);

CREATE INDEX idx_project_members_user ON project_members(user_id);

CREATE TABLE tickets (
  id                  VARCHAR(32) PRIMARY KEY,
  issue_date          DATE NOT NULL DEFAULT CURRENT_DATE,
  status              VARCHAR(32) NOT NULL CHECK (status IN (
                        'Parked', 'Open', 'In Progress', 'Escalated',
                        'Resolved', 'Awaiting Confirmation', 'Closed', 'Reopened'
                      )),
  status_code         VARCHAR(8) NOT NULL,
  tcode               VARCHAR(40) NOT NULL DEFAULT '',
  nature_of_ticket    VARCHAR(40) NOT NULL DEFAULT 'Config' CHECK (nature_of_ticket IN ('Config', 'Enhancement', 'Bug Fix', 'DUMP', 'Report', 'Form', 'Workflow', 'Interface', 'Authorization', 'Data')),
  ref_issue_no        VARCHAR(60) NOT NULL DEFAULT '',
  server              VARCHAR(16) NOT NULL DEFAULT 'PRD' CHECK (server IN ('PRD', 'QAS', 'DEV', 'SBX')),
  priority            VARCHAR(16) NOT NULL CHECK (priority IN ('Critical', 'High', 'Medium', 'Low')),
  title               VARCHAR(240) NOT NULL CHECK (length(trim(title)) > 0),
  description         TEXT NOT NULL DEFAULT '',
  project_id          VARCHAR(32) NOT NULL REFERENCES projects(id),
  assignee_id         VARCHAR(32) REFERENCES users(id) ON DELETE SET NULL,
  module_name         VARCHAR(24) NOT NULL DEFAULT 'SD' CHECK (module_name IN ('SD', 'MM', 'FI', 'CO', 'ABAP', 'BASIS', 'Basis', 'PP', 'PP/QM', 'PM', 'Ariba', 'EWM', 'BTP', 'TRM', 'HCM', 'Workflow', 'S/4HANA')),
  raised_by           VARCHAR(120) NOT NULL,
  raised_by_id        VARCHAR(32) NOT NULL DEFAULT '',
  department          VARCHAR(80) NOT NULL DEFAULT 'IT',
  closed_by           VARCHAR(120) NOT NULL DEFAULT '',
  closed_by_id        VARCHAR(32) NOT NULL DEFAULT '',
  closure_date        VARCHAR(20) NOT NULL DEFAULT '',
  target_fs_dt        VARCHAR(20) NOT NULL DEFAULT '',
  target_dev_dt       VARCHAR(20) NOT NULL DEFAULT '',
  target_prd_move     VARCHAR(20) NOT NULL DEFAULT '',
  fut_date            VARCHAR(20) NOT NULL DEFAULT '',
  uat_date            VARCHAR(20) NOT NULL DEFAULT '',
  uat_confirmed_by    VARCHAR(120) NOT NULL DEFAULT '',
  uat_confirmed_by_id VARCHAR(32) NOT NULL DEFAULT '',
  tr_client           VARCHAR(16) NOT NULL DEFAULT '200',
  issue_type          VARCHAR(40) NOT NULL DEFAULT 'Standard',
  request_task        VARCHAR(40) NOT NULL DEFAULT '',
  functional          VARCHAR(120) NOT NULL DEFAULT '',
  developer           VARCHAR(120) NOT NULL DEFAULT '',
  dev_status          VARCHAR(40) NOT NULL DEFAULT 'Not Started' CHECK (dev_status IN ('Not Started', 'FS In Progress', 'TS / Dev In Progress', 'In Development', 'Code Review', 'Unit Tested', 'FUT Ready', 'UAT Ready', 'Moved to QAS', 'Moved to PRD')),
  list_of_tr          TEXT NOT NULL DEFAULT '',
  general_notes       TEXT NOT NULL DEFAULT '',
  closure_remarks     TEXT NOT NULL DEFAULT '',
  impact              VARCHAR(16) NOT NULL DEFAULT 'Medium' CHECK (impact IN ('High', 'Medium', 'Low')),
  affected_users      INTEGER NOT NULL DEFAULT 0 CHECK (affected_users >= 0),
  hrs                 NUMERIC(6,1) NOT NULL DEFAULT 0 CHECK (hrs >= 0),
  sla_hrs_left        NUMERIC(6,1) NOT NULL DEFAULT 72,
  sla_due_at          TIMESTAMPTZ,
  sla_paused_at       TIMESTAMPTZ,
  sla_remaining_secs  INTEGER NOT NULL DEFAULT 259200,
  consultant_rating   SMALLINT CHECK (consultant_rating BETWEEN 1 AND 5),
  rating_comment      TEXT NOT NULL DEFAULT '',
  rated_by            VARCHAR(120) NOT NULL DEFAULT '',
  rated_at            VARCHAR(20) NOT NULL DEFAULT '',
  version             INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_tickets_project ON tickets(project_id);
CREATE INDEX idx_tickets_assignee ON tickets(assignee_id);
CREATE INDEX idx_tickets_status ON tickets(status);

CREATE TABLE ticket_comments (
  id          VARCHAR(64) PRIMARY KEY,
  ticket_id   VARCHAR(32) NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  role        VARCHAR(16) NOT NULL CHECK (role IN ('client', 'mgr', 'emp', 'internal')),
  who         VARCHAR(120) NOT NULL,
  author_id   VARCHAR(32) NOT NULL DEFAULT '',
  text        TEXT NOT NULL,
  at_label    VARCHAR(40) NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_ticket_comments_ticket ON ticket_comments(ticket_id);

CREATE TABLE ticket_update_remarks (
  id          BIGSERIAL PRIMARY KEY,
  ticket_id   VARCHAR(32) NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  serial_no   INTEGER NOT NULL,
  remark_date DATE NOT NULL DEFAULT CURRENT_DATE,
  user_id     VARCHAR(80) NOT NULL,
  author_id   VARCHAR(32) NOT NULL DEFAULT '',
  remark      TEXT NOT NULL,
  UNIQUE (ticket_id, serial_no)
);

CREATE INDEX idx_ticket_remarks_ticket ON ticket_update_remarks(ticket_id);

CREATE TABLE ticket_attachments (
  id             VARCHAR(64) PRIMARY KEY,
  ticket_id      VARCHAR(32) NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  category       VARCHAR(24) NOT NULL DEFAULT 'General',
  file_name      VARCHAR(255) NOT NULL,
  size           VARCHAR(32) NOT NULL,
  storage_path   TEXT NOT NULL DEFAULT '',
  mime_type      VARCHAR(120) NOT NULL DEFAULT '',
  size_bytes     INTEGER NOT NULL DEFAULT 0,
  uploaded_by    VARCHAR(120) NOT NULL,
  uploaded_by_id VARCHAR(32) NOT NULL DEFAULT '',
  uploaded_at    DATE NOT NULL DEFAULT CURRENT_DATE
);

CREATE INDEX idx_ticket_attachments_ticket ON ticket_attachments(ticket_id);

CREATE TABLE ticket_time_logs (
  id          BIGSERIAL PRIMARY KEY,
  ticket_id   VARCHAR(32) NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  user_id     VARCHAR(32) REFERENCES users(id) ON DELETE SET NULL,
  hours       NUMERIC(5,1) NOT NULL CHECK (hours >= 0.1 AND hours <= 24),
  logged_by   VARCHAR(120) NOT NULL,
  logged_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_ticket_time_logs_ticket ON ticket_time_logs(ticket_id);

CREATE TABLE allocation_requests (
  id                  VARCHAR(32) PRIMARY KEY,
  project_id          VARCHAR(32) NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  consultant_id       VARCHAR(32) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  requested_by_id     VARCHAR(32) NOT NULL,
  requested_by_name   VARCHAR(120) NOT NULL,
  hours               INTEGER NOT NULL CHECK (hours BETWEEN 2 AND 40),
  reason              TEXT NOT NULL,
  status              VARCHAR(16) NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Approved', 'Declined')),
  created_at_label    VARCHAR(40) NOT NULL,
  resolved_by         VARCHAR(120),
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_alloc_status ON allocation_requests(status);

CREATE TABLE service_groups (
  id          VARCHAR(32) PRIMARY KEY,
  name        VARCHAR(120) NOT NULL,
  icon_key    VARCHAR(32) NOT NULL,
  tint_bg     VARCHAR(24) NOT NULL,
  tint_color  VARCHAR(24) NOT NULL,
  sort_order  INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE service_items (
  id                VARCHAR(32) PRIMARY KEY,
  group_id          VARCHAR(32) NOT NULL REFERENCES service_groups(id) ON DELETE CASCADE,
  name              VARCHAR(120) NOT NULL,
  settings_enabled  BOOLEAN NOT NULL DEFAULT TRUE,
  operate_enabled   BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order        INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE service_scopes (
  item_id     VARCHAR(32) NOT NULL REFERENCES service_items(id) ON DELETE CASCADE,
  scope_label VARCHAR(120) NOT NULL,
  PRIMARY KEY (item_id, scope_label)
);

CREATE TABLE role_definitions (
  id          VARCHAR(48) PRIMARY KEY,
  name        CITEXT NOT NULL UNIQUE,
  base_role   VARCHAR(20) NOT NULL CHECK (base_role IN ('Admin', 'Director', 'Manager', 'Employee')),
  is_system   BOOLEAN NOT NULL DEFAULT FALSE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE role_permissions (
  role_id           VARCHAR(48) NOT NULL REFERENCES role_definitions(id) ON DELETE CASCADE,
  service_id        VARCHAR(32) NOT NULL REFERENCES service_items(id) ON DELETE CASCADE,
  settings_enabled  BOOLEAN NOT NULL DEFAULT TRUE,
  operate_enabled   BOOLEAN NOT NULL DEFAULT TRUE,
  scopes_json       TEXT NOT NULL DEFAULT '[]',
  PRIMARY KEY (role_id, service_id)
);

CREATE TABLE audit_log (
  id          VARCHAR(32) PRIMARY KEY,
  at_label    VARCHAR(40) NOT NULL,
  actor       VARCHAR(120) NOT NULL,
  actor_id    VARCHAR(32) NOT NULL DEFAULT '',
  actor_role  VARCHAR(32) NOT NULL,
  category    VARCHAR(32) NOT NULL,
  target_id   VARCHAR(64) NOT NULL DEFAULT '',
  action      TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_audit_created ON audit_log(created_at DESC);

CREATE TABLE travel_requests (
  id                   VARCHAR(32) PRIMARY KEY,
  employee_id          VARCHAR(32) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  employee_name        VARCHAR(120) NOT NULL,
  project_id           VARCHAR(32) REFERENCES projects(id) ON DELETE SET NULL,
  from_location        VARCHAR(120) NOT NULL,
  to_location          VARCHAR(120) NOT NULL,
  departure_date       DATE NOT NULL,
  return_date          DATE NOT NULL,
  travel_mode          VARCHAR(24) NOT NULL DEFAULT 'Flight' CHECK (travel_mode IN ('Flight', 'Train', 'Cab', 'Car')),
  estimated_cost       NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (estimated_cost >= 0),
  accommodation_needed BOOLEAN NOT NULL DEFAULT FALSE,
  purpose              TEXT NOT NULL,
  status               VARCHAR(24) NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Approved', 'Declined')),
  reviewed_by          VARCHAR(120),
  created_at_label     VARCHAR(40) NOT NULL,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_travel_emp ON travel_requests(employee_id);
CREATE INDEX idx_travel_status ON travel_requests(status);

CREATE TABLE sos_requests (
  id               VARCHAR(32) PRIMARY KEY,
  employee_id      VARCHAR(32) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  employee_name    VARCHAR(120) NOT NULL,
  project_id       VARCHAR(32) REFERENCES projects(id) ON DELETE SET NULL,
  category         VARCHAR(40) NOT NULL CHECK (category IN ('Accommodation', 'Hardware', 'IT Access / VPN', 'Medical / Safety', 'Travel Emergency', 'Other')),
  urgency          VARCHAR(24) NOT NULL DEFAULT 'High' CHECK (urgency IN ('Critical', 'High', 'Medium')),
  location         VARCHAR(160) NOT NULL DEFAULT '',
  subject          VARCHAR(200) NOT NULL,
  details          TEXT NOT NULL DEFAULT '',
  status           VARCHAR(24) NOT NULL DEFAULT 'Open' CHECK (status IN ('Open', 'Acknowledged', 'Resolved')),
  handled_by       VARCHAR(120),
  resolution_note  TEXT NOT NULL DEFAULT '',
  created_at_label VARCHAR(40) NOT NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_sos_emp ON sos_requests(employee_id);
CREATE INDEX idx_sos_status ON sos_requests(status);
