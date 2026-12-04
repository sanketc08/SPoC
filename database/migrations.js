import { SLA_MATRIX } from '../backend/utils/rules.js';

export function runVersionedMigrations(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version     INTEGER PRIMARY KEY,
      name        TEXT NOT NULL,
      applied_at  TEXT NOT NULL
    );
  `);

  const applied = new Set(
    db.prepare('SELECT version FROM schema_migrations').all().map((r) => r.version)
  );

  const record = (version, name) => {
    db.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)').run(
      version,
      name,
      new Date().toISOString()
    );
  };

  // v1: Portal settings theme/currency, user SGN resource columns & token_version
  if (!applied.has(1)) {
    const settingsTableRow = db
      .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'portal_settings'")
      .get();
    if (settingsTableRow && settingsTableRow.sql && (!settingsTableRow.sql.includes("'sgn-royal'") || !settingsTableRow.sql.includes('currency'))) {
      const hasCurrency = db.prepare('PRAGMA table_info(portal_settings)').all().some((c) => c.name === 'currency');
      db.exec(`
        CREATE TABLE portal_settings_new (
          id                  INTEGER PRIMARY KEY CHECK (id = 1),
          theme_id            TEXT NOT NULL DEFAULT 'sgn-royal'
                              CHECK (theme_id IN ('sgn-royal', 'blue-ash', 'fiori-horizon', 'classic-indigo', 'ash-emerald')),
          currency            TEXT NOT NULL DEFAULT 'INR'
                              CHECK (currency IN ('INR', 'USD', 'EUR')),
          overhead_multiplier REAL NOT NULL DEFAULT 1.7 CHECK (overhead_multiplier >= 1.0),
          revision            INTEGER NOT NULL DEFAULT 1,
          updated_at          TEXT NOT NULL
        );
        INSERT INTO portal_settings_new (id, theme_id, currency, overhead_multiplier, revision, updated_at)
        SELECT id,
               CASE WHEN theme_id = 'blue-ash' THEN 'sgn-royal' ELSE theme_id END,
               ${hasCurrency ? 'currency' : "'INR'"},
               overhead_multiplier,
               revision,
               updated_at
        FROM portal_settings;
        DROP TABLE portal_settings;
        ALTER TABLE portal_settings_new RENAME TO portal_settings;
      `);
    }

    const userCols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
    const addUserCols = [
      ['employee_code', "TEXT NOT NULL DEFAULT ''"],
      ['designation', "TEXT NOT NULL DEFAULT ''"],
      ['primary_module', "TEXT NOT NULL DEFAULT 'ABAP'"],
      ['cloud_type', "TEXT NOT NULL DEFAULT 'N/A'"],
      ['sap_experience', "TEXT NOT NULL DEFAULT 'L3'"],
      ['primary_skillset', "TEXT NOT NULL DEFAULT ''"],
      ['secondary_skillset', "TEXT NOT NULL DEFAULT ''"],
      ['location', "TEXT NOT NULL DEFAULT 'Delhi'"],
      ['delivery_mode', "TEXT NOT NULL DEFAULT 'Offshore'"],
      ['reporting_to_id', 'TEXT'],
      ['date_of_joining', "TEXT NOT NULL DEFAULT ''"],
      ['token_version', 'INTEGER NOT NULL DEFAULT 1'],
      ['must_change_password', 'INTEGER NOT NULL DEFAULT 0'],
    ];
    for (const [col, def] of addUserCols) {
      if (userCols.length > 0 && !userCols.includes(col)) {
        db.exec(`ALTER TABLE users ADD COLUMN ${col} ${def}`);
      }
    }

    const clientCols = db.prepare('PRAGMA table_info(clients)').all().map((c) => c.name);
    if (clientCols.length > 0 && !clientCols.includes('token_version')) {
      db.exec('ALTER TABLE clients ADD COLUMN token_version INTEGER NOT NULL DEFAULT 1');
    }
    if (clientCols.length > 0 && !clientCols.includes('must_change_password')) {
      db.exec('ALTER TABLE clients ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0');
    }

    // Populate missing employee codes/DOJ without creating any new users or accounts
    const existingMgr = db
      .prepare("SELECT id FROM users WHERE role = 'Manager' AND active = 1 ORDER BY rowid ASC LIMIT 1")
      .get();
    const rows = db.prepare('SELECT id, role, employee_code, designation, date_of_joining, reporting_to_id, created_at FROM users ORDER BY rowid ASC').all();
    rows.forEach((u, idx) => {
      if (!u.employee_code) {
        const code = `#SGN_${401 + idx * 17}`;
        const designation =
          u.designation ||
          (u.role === 'Director'
            ? 'Executive Director — SAP Practice'
            : u.role === 'Manager'
              ? 'Senior Project Manager'
              : u.role === 'Admin'
                ? 'System Governance Admin'
                : 'SAP Functional & ABAP Consultant');
        const doj = u.date_of_joining || String(u.created_at || new Date().toISOString()).slice(0, 10);
        const repTo = u.role === 'Employee' && !u.reporting_to_id && existingMgr ? existingMgr.id : u.reporting_to_id || null;
        const modGuess = idx % 4 === 0 ? 'ABAP' : idx % 4 === 1 ? 'FI' : idx % 4 === 2 ? 'MM' : 'SD';
        db.prepare(
          `UPDATE users SET employee_code = ?, designation = ?, primary_module = ?, date_of_joining = ?, reporting_to_id = ? WHERE id = ?`
        ).run(code, designation, modGuess, doj, repTo, u.id);
      }
    });

    db.prepare("INSERT OR IGNORE INTO sequences (name, next_val) VALUES ('travel', 1)").run();
    db.prepare("INSERT OR IGNORE INTO sequences (name, next_val) VALUES ('sos', 1)").run();
    record(1, 'portal_settings_currency_and_user_resource_fields');
  }

  // v2: project_members.allocated_hours backed by approved allocation_requests
  if (!applied.has(2)) {
    const pmCols = db.prepare('PRAGMA table_info(project_members)').all().map((c) => c.name);
    if (pmCols.length > 0 && !pmCols.includes('allocated_hours')) {
      db.exec('ALTER TABLE project_members ADD COLUMN allocated_hours REAL NOT NULL DEFAULT 8');
    }
    const approvedAllocs = db
      .prepare("SELECT project_id, consultant_id, SUM(hours) AS hrs FROM allocation_requests WHERE status = 'Approved' GROUP BY project_id, consultant_id")
      .all();
    for (const al of approvedAllocs) {
      db.prepare('UPDATE project_members SET allocated_hours = ? WHERE project_id = ? AND user_id = ?').run(
        al.hrs,
        al.project_id,
        al.consultant_id
      );
    }
    record(2, 'project_members_allocated_hours');
  }

  // v3: Running SLA clocks, attachment binary metadata, attribution actor IDs
  if (!applied.has(3)) {
    const ticketCols = db.prepare('PRAGMA table_info(tickets)').all().map((c) => c.name);
    const addTicketCols = [
      ['consultant_rating', 'INTEGER'],
      ['rating_comment', "TEXT NOT NULL DEFAULT ''"],
      ['rated_by', "TEXT NOT NULL DEFAULT ''"],
      ['rated_at', "TEXT NOT NULL DEFAULT ''"],
      ['sla_due_at', "TEXT NOT NULL DEFAULT ''"],
      ['sla_paused_at', "TEXT NOT NULL DEFAULT ''"],
      ['sla_remaining_secs', 'INTEGER NOT NULL DEFAULT 259200'],
      ['raised_by_id', "TEXT NOT NULL DEFAULT ''"],
      ['closed_by_id', "TEXT NOT NULL DEFAULT ''"],
      ['uat_confirmed_by_id', "TEXT NOT NULL DEFAULT ''"],
    ];
    for (const [col, def] of addTicketCols) {
      if (ticketCols.length > 0 && !ticketCols.includes(col)) {
        db.exec(`ALTER TABLE tickets ADD COLUMN ${col} ${def}`);
      }
    }

    // Backfill SLA due timestamps from created_at + SLA priority window
    const existingTickets = db
      .prepare('SELECT id, status, priority, sla_hrs_left, sla_due_at, created_at, updated_at FROM tickets')
      .all();
    const pausedSet = new Set(['Parked', 'Resolved', 'Awaiting Confirmation', 'Closed']);
    for (const t of existingTickets) {
      if (!t.sla_due_at) {
        const winHrs = SLA_MATRIX[t.priority] || 72;
        const createdMs = Date.parse(t.created_at) || Date.now();
        const dueMs = createdMs + winHrs * 3600 * 1000;
        const remSecs = Math.round((dueMs - (pausedSet.has(t.status) ? (Date.parse(t.updated_at) || Date.now()) : Date.now())) / 1000);
        db.prepare('UPDATE tickets SET sla_due_at = ?, sla_paused_at = ?, sla_remaining_secs = ? WHERE id = ?').run(
          new Date(dueMs).toISOString(),
          pausedSet.has(t.status) ? (t.updated_at || new Date().toISOString()) : '',
          remSecs,
          t.id
        );
      }
    }

    const cmCols = db.prepare('PRAGMA table_info(ticket_comments)').all().map((c) => c.name);
    if (cmCols.length > 0 && !cmCols.includes('author_id')) {
      db.exec("ALTER TABLE ticket_comments ADD COLUMN author_id TEXT NOT NULL DEFAULT ''");
    }

    const rmCols = db.prepare('PRAGMA table_info(ticket_update_remarks)').all().map((c) => c.name);
    if (rmCols.length > 0 && !rmCols.includes('author_id')) {
      db.exec("ALTER TABLE ticket_update_remarks ADD COLUMN author_id TEXT NOT NULL DEFAULT ''");
    }

    const attCols = db.prepare('PRAGMA table_info(ticket_attachments)').all().map((c) => c.name);
    const addAttCols = [
      ['storage_path', "TEXT NOT NULL DEFAULT ''"],
      ['mime_type', "TEXT NOT NULL DEFAULT ''"],
      ['size_bytes', 'INTEGER NOT NULL DEFAULT 0'],
      ['uploaded_by_id', "TEXT NOT NULL DEFAULT ''"],
    ];
    for (const [col, def] of addAttCols) {
      if (attCols.length > 0 && !attCols.includes(col)) {
        db.exec(`ALTER TABLE ticket_attachments ADD COLUMN ${col} ${def}`);
      }
    }

    const audCols = db.prepare('PRAGMA table_info(audit_log)').all().map((c) => c.name);
    if (audCols.length > 0 && !audCols.includes('actor_id')) {
      db.exec("ALTER TABLE audit_log ADD COLUMN actor_id TEXT NOT NULL DEFAULT ''");
    }
    record(3, 'running_sla_clocks_attachments_and_actor_ids');
  }

  // v4: Enforce single primary contact per client
  if (!applied.has(4)) {
    db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_client_primary_contact ON client_contacts(client_id) WHERE is_primary = 1');
    record(4, 'unique_primary_client_contact_index');
  }

  // v5: Repair live client records missing primary contact (DB-F)
  if (!applied.has(5)) {
    const zeroContactClients = db
      .prepare(
        `SELECT c.id, c.name, c.email FROM clients c
         LEFT JOIN client_contacts cc ON cc.client_id = c.id
         GROUP BY c.id HAVING COUNT(cc.id) = 0`
      )
      .all();
    const insContact = db.prepare(
      'INSERT INTO client_contacts (id, client_id, name, email, role, is_primary) VALUES (?, ?, ?, ?, ?, 1)'
    );
    zeroContactClients.forEach((c, idx) => {
      insContact.run(`CC-MIG-${c.id}-${idx}`, c.id, c.name || 'Process Owner', c.email, 'Process Owner');
    });
    record(5, 'backfill_missing_primary_client_contacts');
  }

  // v6: Fix legacy "Today HH:mm" audit timestamps -> real ISO-formatted timestamps & add SBX scope (DB-D, N-16)
  if (!applied.has(6)) {
    const legacyAudit = db.prepare("SELECT id, created_at FROM audit_log WHERE at_label LIKE 'Today%'").all();
    const updAudit = db.prepare('UPDATE audit_log SET at_label = ? WHERE id = ?');
    const fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: process.env.SPOC_TZ || 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    for (const row of legacyAudit) {
      const d = new Date(row.created_at);
      const label = Number.isNaN(d.getTime())
        ? String(row.created_at).slice(0, 16).replace('T', ' ')
        : fmt.format(d).replace(',', '');
      updAudit.run(label, row.id);
    }

    const svcInc1 = db.prepare("SELECT id FROM service_items WHERE id = 'SVC-INC-1'").get();
    if (svcInc1) {
      db.prepare("INSERT OR IGNORE INTO service_scopes (item_id, scope_label) VALUES ('SVC-INC-1', 'SBX')").run();
    }
    record(6, 'fix_legacy_audit_labels_and_sbx_scope');
  }

  // v7: Enforce strict CHECK & FK constraints on existing SQLite tables (DB-B)
  if (!applied.has(7)) {
    const tkSql = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'tickets'").get()?.sql || '';
    if (tkSql && !tkSql.includes('module_name IN')) {
      db.exec('PRAGMA foreign_keys = OFF;');
      db.exec(`
        CREATE TABLE tickets_strict (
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
        INSERT INTO tickets_strict SELECT
          id, issue_date, status, status_code, tcode, nature_of_ticket, ref_issue_no,
          server, priority, title, description, project_id, assignee_id, module_name,
          raised_by, raised_by_id, department, closed_by, closed_by_id, closure_date,
          target_fs_dt, target_dev_dt, target_prd_move, fut_date, uat_date,
          uat_confirmed_by, uat_confirmed_by_id, tr_client, issue_type, request_task,
          functional, developer, dev_status, list_of_tr, general_notes, closure_remarks,
          impact, affected_users, hrs, sla_hrs_left, sla_due_at, sla_paused_at,
          sla_remaining_secs, consultant_rating, rating_comment, rated_by, rated_at,
          version, created_at, updated_at
        FROM tickets;
        DROP TABLE tickets;
        ALTER TABLE tickets_strict RENAME TO tickets;
        CREATE INDEX IF NOT EXISTS idx_tickets_project ON tickets(project_id);
        CREATE INDEX IF NOT EXISTS idx_tickets_assignee ON tickets(assignee_id);
        CREATE INDEX IF NOT EXISTS idx_tickets_status ON tickets(status);
      `);
      db.exec('PRAGMA foreign_keys = ON;');
    }
    record(7, 'strict_ticket_check_constraints');
  }

  // v8: Custom role definitions, per-role permission matrix, and users.role_id
  if (!applied.has(8)) {
    db.exec(`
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
    `);

    const userCols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
    if (!userCols.includes('role_id')) {
      db.exec("ALTER TABLE users ADD COLUMN role_id TEXT NOT NULL DEFAULT ''");
    }

    const now = new Date().toISOString();
    const systemRoles = [
      ['ROLE-ADMIN', 'Admin', 'Admin'],
      ['ROLE-DIRECTOR', 'Director', 'Director'],
      ['ROLE-MANAGER', 'Manager', 'Manager'],
      ['ROLE-EMPLOYEE', 'Employee', 'Employee'],
    ];
    const insRole = db.prepare(
      'INSERT OR IGNORE INTO role_definitions (id, name, base_role, is_system, created_at) VALUES (?, ?, ?, 1, ?)'
    );
    for (const [id, name, baseRole] of systemRoles) {
      insRole.run(id, name, baseRole, now);
    }

    const svcItems = db.prepare('SELECT id, settings_enabled, operate_enabled FROM service_items').all();
    const svcScopes = db.prepare('SELECT item_id, scope_label FROM service_scopes').all();
    const scopeMap = new Map();
    for (const sc of svcScopes) {
      const list = scopeMap.get(sc.item_id) || [];
      list.push(sc.scope_label);
      scopeMap.set(sc.item_id, list);
    }
    const insPerm = db.prepare(
      'INSERT OR IGNORE INTO role_permissions (role_id, service_id, settings_enabled, operate_enabled, scopes_json) VALUES (?, ?, ?, ?, ?)'
    );
    for (const [roleId] of systemRoles) {
      for (const item of svcItems) {
        insPerm.run(
          roleId,
          item.id,
          item.settings_enabled,
          item.operate_enabled,
          JSON.stringify(scopeMap.get(item.id) || [])
        );
      }
    }

    db.exec(`
      UPDATE users
      SET role_id = CASE role
        WHEN 'Admin' THEN 'ROLE-ADMIN'
        WHEN 'Director' THEN 'ROLE-DIRECTOR'
        WHEN 'Manager' THEN 'ROLE-MANAGER'
        ELSE 'ROLE-EMPLOYEE'
      END
      WHERE role_id = '';
    `);

    db.prepare('INSERT OR IGNORE INTO sequences (name, next_val) VALUES (?, ?)').run('role', 1);
    record(8, 'role_definitions_and_permissions');
  }
}
