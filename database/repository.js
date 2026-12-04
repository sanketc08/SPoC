import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { createSeedData } from './seed.js';
import { runVersionedMigrations } from './migrations.js';
import {
  generateTemporaryPassword,
  hashPassword,
  hashPasswordAsync,
  signToken,
  verifyPasswordAsync,
} from '../backend/utils/crypto.js';
import {
  ALLOWED_ATTACHMENT_EXTS,
  ALLOWED_CURRENCIES,
  ALLOWED_DEV_STATUSES,
  ALLOWED_IMPACTS,
  ALLOWED_MODULES,
  ALLOWED_NATURES,
  ALLOWED_PRIORITIES,
  ALLOWED_PROJECT_STATUSES,
  ALLOWED_PROJECT_TYPES,
  ALLOWED_SERVERS,
  ALLOWED_SOS_CATEGORIES,
  ALLOWED_THEMES,
  ALLOWED_TRANSITIONS,
  ALLOWED_TRAVEL_MODES,
  ATTACHMENT_MIME_BY_EXT,
  CLIENT_CODE_REGEX,
  EMAIL_REGEX,
  isValidIsoDate,
  normalizeDbError,
  SLA_MATRIX,
  STATUS_CODES,
  validateAttachmentBinary,
} from '../backend/utils/rules.js';

export { ALLOWED_TRANSITIONS };

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCHEMA_FILE = path.join(__dirname, 'schema.sql');
const DEFAULT_DB_FILE = path.join(__dirname, 'spoc.db');
export const UPLOADS_DIR = path.resolve(__dirname, '../backend/uploads');
const BACKUPS_DIR = path.join(__dirname, 'backups');
const SPOC_TZ = process.env.SPOC_TZ || 'Asia/Kolkata';

const DUMMY_PASSWORD_HASH = hashPassword('spoc-constant-time-dummy-password');
const PAUSED_SLA_STATUSES = new Set(['Parked', 'Resolved', 'Awaiting Confirmation', 'Closed']);
const LOCKOUT_MAX_ATTEMPTS = 5;
const LOCKOUT_WINDOW_MS = 10 * 60 * 1000;
const LOCKOUT_DURATION_MS = 5 * 60 * 1000;

function formatInSpocTz(isoStr = new Date().toISOString()) {
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return null;
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: SPOC_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  const hh = map.hour === '24' ? '00' : map.hour;
  return {
    date: `${map.year}-${map.month}-${map.day}`,
    label: `${map.year}-${map.month}-${map.day} ${hh}:${map.minute}`,
  };
}

function formatTimestampLabel(isoStr = new Date().toISOString()) {
  const formatted = formatInSpocTz(isoStr);
  if (!formatted) return String(isoStr).slice(0, 16).replace('T', ' ');
  return formatted.label;
}

function todayStr() {
  return formatInSpocTz(new Date().toISOString())?.date || new Date().toISOString().slice(0, 10);
}

function computeLiveSlaHrsLeft(t) {
  if (PAUSED_SLA_STATUSES.has(t.status)) {
    const secs = Number.isFinite(t.sla_remaining_secs)
      ? t.sla_remaining_secs
      : Math.round((Number(t.sla_hrs_left) || 0) * 3600);
    return Math.round((secs / 3600) * 10) / 10;
  }
  if (t.sla_due_at) {
    const dueMs = Date.parse(t.sla_due_at);
    if (!Number.isNaN(dueMs)) {
      return Math.round(((dueMs - Date.now()) / 3600000) * 10) / 10;
    }
  }
  return Number(t.sla_hrs_left) || 0;
}

export class SpocRepository {
  constructor(dbPath = process.env.SPOC_DB_PATH || DEFAULT_DB_FILE) {
    this.dbPath = dbPath;
    this.uploadsDir =
      process.env.SPOC_UPLOADS_DIR ||
      (process.env.SPOC_DB_PATH ? path.join(path.dirname(this.dbPath), 'uploads') : UPLOADS_DIR);
    this.backupsDir =
      process.env.SPOC_DB_PATH ? path.join(path.dirname(this.dbPath), 'backups') : BACKUPS_DIR;
    fs.mkdirSync(path.dirname(this.dbPath), { recursive: true });
    fs.mkdirSync(this.uploadsDir, { recursive: true });
    fs.mkdirSync(this.backupsDir, { recursive: true });
    this.db = new DatabaseSync(this.dbPath);
    const schemaSql = fs.readFileSync(SCHEMA_FILE, 'utf8');
    this.db.exec(schemaSql);
    runVersionedMigrations(this.db);
    this.ensureSeeded();
    this.loginFailures = new Map();
  }

  close() {
    this.db.close();
  }

  tx(fn) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (err) {
      try {
        this.db.exec('ROLLBACK');
      } catch {
        // Ignore rollback error
      }
      if (err && typeof err === 'object' && 'status' in err) throw err;
      const mapped = normalizeDbError(err);
      if (mapped) throw mapped;
      throw err;
    }
  }

  nextSeq(name) {
    const row = this.db.prepare('SELECT next_val FROM sequences WHERE name = ?').get(name);
    const val = row ? row.next_val : 1;
    this.db
      .prepare('INSERT INTO sequences (name, next_val) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET next_val = excluded.next_val')
      .run(name, val + 1);
    return val;
  }

  bumpRevision() {
    this.db
      .prepare('UPDATE portal_settings SET revision = revision + 1, updated_at = ? WHERE id = 1')
      .run(new Date().toISOString());
  }

  addAudit({ actor, actorId = '', actorRole, category, targetId = '', action }) {
    const num = this.nextSeq('audit');
    const id = `AUD-${String(num).padStart(5, '0')}`;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO audit_log (id, at_label, actor, actor_id, actor_role, category, target_id, action, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(id, formatTimestampLabel(now), actor, actorId, actorRole, category, targetId, action, now);
  }

  ensureSeeded() {
    const countRow = this.db.prepare('SELECT COUNT(*) AS cnt FROM users').get();
    if (countRow && countRow.cnt > 0) return;
    this.seedCleanWorkspace(false);
  }

  seedCleanWorkspace(preserveAudit = true) {
    const seed = createSeedData();
    const now = new Date().toISOString();

    this.tx(() => {
      this.db.exec(`
        ${preserveAudit ? '' : 'DELETE FROM audit_log;'}
        DELETE FROM users;
        DELETE FROM role_permissions;
        DELETE FROM role_definitions;
        DELETE FROM service_scopes;
        DELETE FROM service_items;
        DELETE FROM service_groups;
        DELETE FROM travel_requests;
        DELETE FROM sos_requests;
        DELETE FROM allocation_requests;
        DELETE FROM ticket_time_logs;
        DELETE FROM ticket_attachments;
        DELETE FROM ticket_update_remarks;
        DELETE FROM ticket_comments;
        DELETE FROM tickets;
        DELETE FROM project_members;
        DELETE FROM projects;
        DELETE FROM client_contacts;
        DELETE FROM clients;
        DELETE FROM sequences;
        DELETE FROM portal_settings;
      `);

      this.db
        .prepare('INSERT INTO portal_settings (id, theme_id, currency, overhead_multiplier, revision, updated_at) VALUES (1, ?, ?, ?, ?, ?)')
        .run(
          seed.settings.themeId || 'sgn-royal',
          seed.settings.currency || 'INR',
          seed.settings.overheadMultiplier || 1.7,
          seed.meta.revision,
          now
        );

      const maxAudit = preserveAudit
        ? (this.db.prepare('SELECT COUNT(*) AS cnt FROM audit_log').get()?.cnt || 0) + 1
        : seed.meta.auditSeq;

      const seqs = [
        ['ticket', seed.meta.tkSeq],
        ['user', seed.meta.userSeq],
        ['client', seed.meta.clientSeq],
        ['project', seed.meta.projSeq],
        ['audit', Math.max(seed.meta.auditSeq, maxAudit)],
        ['alloc', seed.meta.allocSeq || 1],
        ['travel', seed.meta.travelSeq || 1],
        ['sos', seed.meta.sosSeq || 1],
        ['role', seed.meta.roleSeq || 1],
      ];
      const insertSeq = this.db.prepare('INSERT INTO sequences (name, next_val) VALUES (?, ?)');
      for (const [k, v] of seqs) insertSeq.run(k, v);

      const insertGroup = this.db.prepare(
        'INSERT INTO service_groups (id, name, icon_key, tint_bg, tint_color, sort_order) VALUES (?, ?, ?, ?, ?, ?)'
      );
      const insertItem = this.db.prepare(
        'INSERT INTO service_items (id, group_id, name, settings_enabled, operate_enabled, sort_order) VALUES (?, ?, ?, ?, ?, ?)'
      );
      const insertScope = this.db.prepare(
        'INSERT INTO service_scopes (item_id, scope_label) VALUES (?, ?)'
      );

      seed.serviceMatrix.forEach((g, gi) => {
        insertGroup.run(g.id, g.name, g.iconKey, g.tintBg, g.tintColor, gi);
        g.children.forEach((c, ci) => {
          insertItem.run(c.id, g.id, c.name, c.settingsEnabled ? 1 : 0, c.operateEnabled ? 1 : 0, ci);
          for (const sc of c.scopes) insertScope.run(c.id, sc);
        });
      });

      const insertRoleDef = this.db.prepare(
        'INSERT INTO role_definitions (id, name, base_role, is_system, created_at) VALUES (?, ?, ?, ?, ?)'
      );
      const insertRolePerm = this.db.prepare(
        'INSERT INTO role_permissions (role_id, service_id, settings_enabled, operate_enabled, scopes_json) VALUES (?, ?, ?, ?, ?)'
      );
      for (const rd of seed.roleDefinitions || []) {
        insertRoleDef.run(rd.id, rd.name, rd.baseRole, rd.isSystem ? 1 : 0, now);
        for (const grp of seed.serviceMatrix) {
          for (const child of grp.children) {
            insertRolePerm.run(
              rd.id,
              child.id,
              child.settingsEnabled ? 1 : 0,
              child.operateEnabled ? 1 : 0,
              JSON.stringify(child.scopes || [])
            );
          }
        }
      }

      const insertUser = this.db.prepare(
        `INSERT INTO users (
          id, name, email, password_hash, department, role, role_id, color, cap, hourly_cost,
          employee_code, designation, primary_module, cloud_type, sap_experience,
          primary_skillset, secondary_skillset, location, delivery_mode, reporting_to_id, date_of_joining,
          token_version, must_change_password, active, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`
      );
      const bootstrapCreds = [];
      for (const u of seed.users) {
        const initialPw = u.password || generateTemporaryPassword();
        const forceChange = u.password ? 0 : 1;
        if (!u.password) bootstrapCreds.push(`${u.id} (${u.email}): ${initialPw}`);
        insertUser.run(
          u.id,
          u.name,
          u.email,
          hashPassword(initialPw),
          u.department || 'SAP Delivery',
          u.role,
          u.roleId || `ROLE-${String(u.role || 'Employee').toUpperCase()}`,
          u.color,
          u.cap,
          u.hourlyCost ?? 65,
          u.employeeCode || '',
          u.designation || '',
          u.primaryModule || 'ABAP',
          u.cloudType || 'N/A',
          u.sapExperience || 'L3',
          u.primarySkillset || '',
          u.secondarySkillset || '',
          u.location || 'Delhi',
          u.deliveryMode || 'Offshore',
          u.reportingToId || null,
          u.dateOfJoining || todayStr(),
          forceChange,
          u.active ? 1 : 0,
          now,
          now
        );
      }
      if (bootstrapCreds.length > 0 && !process.env.NODE_TEST_CONTEXT && !process.env.SPOC_SUPPRESS_BOOTSTRAP_LOG) {
        console.log('[SPoC Bootstrap] Generated one-time passwords (forced change on first sign-in):');
        for (const line of bootstrapCreds) console.log(`  - ${line}`);
      }

      if (!preserveAudit) {
        for (const a of seed.auditLog) {
          this.db
            .prepare(
              `INSERT INTO audit_log (id, at_label, actor, actor_id, actor_role, category, target_id, action, created_at)
               VALUES (?, ?, ?, 'SYSTEM', ?, ?, ?, ?, ?)`
            )
            .run(a.id, formatTimestampLabel(now), a.actor, a.actorRole, a.category, a.targetId, a.action, now);
        }
      }
    });
  }

  resetWorkspace(payload, actor) {
    if (String(payload?.confirmText || '').trim().toUpperCase() !== 'RESET SPOC') {
      throw { status: 400, message: 'Confirmation phrase "RESET SPOC" is required before clearing operational data.' };
    }
    const backupFile = path.join(this.backupsDir, `spoc-pre-reset-${Date.now()}.db`);
    try {
      this.db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
      if (this.dbPath !== ':memory:') {
        fs.copyFileSync(this.dbPath, backupFile);
      } else {
        fs.writeFileSync(backupFile, 'SPOC_MEMORY_SNAPSHOT');
      }
      if (!fs.existsSync(backupFile)) {
        throw new Error('Backup file was not created.');
      }
    } catch (err) {
      throw {
        status: 500,
        message: `Pre-reset database backup failed (${err?.message || 'copy error'}); operational clear aborted to protect data.`,
      };
    }

    // Operational-only reset (N-11): preserve users, clients, client_contacts, projects, project_members, service matrix, settings & immutable audit log
    this.tx(() => {
      this.db.exec(`
        DELETE FROM travel_requests;
        DELETE FROM sos_requests;
        DELETE FROM allocation_requests;
        DELETE FROM ticket_time_logs;
        DELETE FROM ticket_attachments;
        DELETE FROM ticket_update_remarks;
        DELETE FROM ticket_comments;
        DELETE FROM tickets;
      `);

      const resetSeq = this.db.prepare(
        'INSERT INTO sequences (name, next_val) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET next_val = excluded.next_val'
      );
      for (const [k, v] of [
        ['ticket', 1001],
        ['alloc', 1],
        ['travel', 1],
        ['sos', 1],
      ]) {
        resetSeq.run(k, v);
      }

      if (fs.existsSync(this.uploadsDir)) {
        for (const entry of fs.readdirSync(this.uploadsDir)) {
          const target = path.join(this.uploadsDir, entry);
          if (fs.statSync(target).isFile()) {
            fs.unlinkSync(target);
          }
        }
      }

      this.addAudit({
        actor: actor?.name || 'Admin',
        actorId: actor?.id || '',
        actorRole: actor?.role || 'Admin',
        category: 'System',
        targetId: 'PORTAL',
        action: `Cleared operational data only (tickets, allocations, travel, SOS, uploads; backup saved: ${path.basename(backupFile)}; users, clients, projects, and audit log preserved)`,
      });
      this.bumpRevision();
    });

    return {
      state: this.getState(actor),
      backupFile: path.basename(backupFile),
    };
  }

  getPublicConfig() {
    const s = this.db.prepare('SELECT theme_id, currency FROM portal_settings WHERE id = 1').get();
    return {
      themeId: s?.theme_id || 'sgn-royal',
      currency: s?.currency || 'INR',
    };
  }

  getActiveActorFromToken(parsed) {
    if (!parsed?.id || !parsed?.role) return null;
    if (parsed.role === 'Client') {
      const c = this.db
        .prepare('SELECT id, name, company, email, active, token_version, must_change_password FROM clients WHERE id = ?')
        .get(parsed.id);
      if (!c || !c.active) return null;
      if ((parsed.tv ?? 1) !== (c.token_version ?? 1)) return null;
      return {
        id: c.id,
        name: c.name,
        role: 'Client',
        color: '#0284c7',
        subtitle: c.company,
        mustChangePassword: Boolean(c.must_change_password),
      };
    }

    const u = this.db
      .prepare('SELECT id, name, email, role, role_id, color, active, token_version, must_change_password FROM users WHERE id = ?')
      .get(parsed.id);
    if (!u || !u.active || u.role !== parsed.role) return null;
    if ((parsed.tv ?? 1) !== (u.token_version ?? 1)) return null;
    return {
      id: u.id,
      name: u.name,
      role: u.role,
      roleId: u.role_id || `ROLE-${String(u.role || 'Employee').toUpperCase()}`,
      color: u.color,
      subtitle: u.email,
      mustChangePassword: Boolean(u.must_change_password),
    };
  }

  getServiceItem(itemId, actor = null) {
    const item = this.db.prepare('SELECT * FROM service_items WHERE id = ?').get(itemId);
    if (!item) return null;
    let scopes = this.db.prepare('SELECT scope_label FROM service_scopes WHERE item_id = ?').all(itemId).map((r) => r.scope_label);
    let settingsEnabled = Boolean(item.settings_enabled);
    let operateEnabled = Boolean(item.operate_enabled);

    if (actor && actor.role && actor.role !== 'Client') {
      const roleId = actor.roleId || `ROLE-${String(actor.role).toUpperCase()}`;
      const rp = this.db
        .prepare('SELECT settings_enabled, operate_enabled, scopes_json FROM role_permissions WHERE role_id = ? AND service_id = ?')
        .get(roleId, itemId);
      if (rp) {
        settingsEnabled = settingsEnabled && Boolean(rp.settings_enabled);
        operateEnabled = operateEnabled && Boolean(rp.operate_enabled);
        try {
          const parsedScopes = JSON.parse(rp.scopes_json || '[]');
          if (Array.isArray(parsedScopes) && parsedScopes.length > 0) {
            scopes = parsedScopes;
          }
        } catch {
          // keep global scopes fallback
        }
      }
    }

    return {
      id: item.id,
      name: item.name,
      settingsEnabled,
      operateEnabled,
      scopes,
    };
  }

  mapTicketRow(t, comments, remarks, attachments, actorRole) {
    return {
      id: t.id,
      issueDate: t.issue_date,
      status: t.status,
      statusCode: t.status_code,
      tcode: t.tcode,
      natureOfTicket: t.nature_of_ticket,
      refIssueNo: t.ref_issue_no,
      server: t.server,
      pri: t.priority,
      title: t.title,
      description: t.description,
      proj: t.project_id,
      asg: t.assignee_id,
      mod: t.module_name,
      raisedBy: t.raised_by,
      raisedById: t.raised_by_id || '',
      department: t.department,
      closedBy: t.closed_by,
      closedById: t.closed_by_id || '',
      closureDate: t.closure_date,
      targetFsDt: t.target_fs_dt,
      targetDevDt: t.target_dev_dt,
      targetPrdMove: t.target_prd_move,
      fut: t.fut_date,
      uat: t.uat_date,
      uatConfirmedBy: t.uat_confirmed_by,
      uatConfirmedById: t.uat_confirmed_by_id || '',
      trClient: t.tr_client,
      issueType: t.issue_type,
      requestTask: t.request_task,
      functional: t.functional,
      developer: t.developer,
      devStatus: t.dev_status,
      listOfTr: t.list_of_tr,
      generalNotes: t.general_notes,
      closureRemarks: t.closure_remarks,
      updateRemarks: remarks,
      attachments,
      impact: t.impact,
      affectedUsers: t.affected_users,
      hrs: t.hrs,
      slaHrsLeft: computeLiveSlaHrsLeft(t),
      slaDueAt: t.sla_due_at || '',
      slaPaused: PAUSED_SLA_STATUSES.has(t.status),
      consultantRating: t.consultant_rating ?? null,
      ratingComment: t.rating_comment || '',
      ratedBy: t.rated_by || '',
      ratedAt: t.rated_at || '',
      version: t.version,
      createdAt: t.created_at,
      updatedAt: t.updated_at,
      comments: actorRole === 'Client' ? comments.filter((c) => c.role !== 'internal') : comments,
    };
  }

  getTicketById(id, actor = null) {
    const t = this.db.prepare('SELECT * FROM tickets WHERE id = ?').get(id);
    if (!t) return null;

    if (actor) {
      if (actor.role === 'Client') {
        const proj = this.db.prepare('SELECT client_id FROM projects WHERE id = ?').get(t.project_id);
        if (!proj || proj.client_id !== actor.id) return null;
      } else if (actor.role === 'Employee') {
        // Strict consultant isolation (N-03, N-06): Employees only access tickets directly assigned to them
        if (t.assignee_id !== actor.id) return null;
      }
    }

    const comments = this.db
      .prepare('SELECT id, role, who, text, at_label, created_at FROM ticket_comments WHERE ticket_id = ? ORDER BY rowid ASC')
      .all(id)
      .map((cm) => ({
        id: cm.id,
        role: cm.role,
        who: cm.who,
        text: cm.text,
        at: cm.at_label || formatTimestampLabel(cm.created_at),
      }));

    const remarks = this.db
      .prepare('SELECT serial_no, remark_date, user_id, remark FROM ticket_update_remarks WHERE ticket_id = ? ORDER BY serial_no ASC')
      .all(id)
      .map((r) => ({ serialNo: r.serial_no, date: r.remark_date, userId: r.user_id, remark: r.remark }));

    const attachments = this.db
      .prepare('SELECT id, category, file_name, size, storage_path, uploaded_by, uploaded_at FROM ticket_attachments WHERE ticket_id = ? ORDER BY rowid ASC')
      .all(id)
      .map((a) => ({
        id: a.id,
        category: a.category,
        fileName: a.file_name,
        size: a.size,
        hasFile: Boolean(a.storage_path && fs.existsSync(path.join(this.uploadsDir, path.basename(a.storage_path)))),
        uploadedBy: a.uploaded_by,
        uploadedAt: a.uploaded_at,
      }));

    return this.mapTicketRow(t, comments, remarks, attachments, actor?.role || null);
  }

  getAttachmentRecord(ticketId, attachmentId, actor) {
    const ticket = this.getTicketById(ticketId, actor);
    if (!ticket) throw { status: 403, message: 'Access denied or ticket not found.' };
    const att = this.db
      .prepare('SELECT * FROM ticket_attachments WHERE id = ? AND ticket_id = ?')
      .get(attachmentId, ticketId);
    if (!att) throw { status: 404, message: 'Attachment not found.' };
    if (!att.storage_path) throw { status: 404, message: 'No uploaded binary stored for this attachment.' };
    const filePath = path.join(this.uploadsDir, path.basename(att.storage_path));
    if (!fs.existsSync(filePath)) throw { status: 404, message: 'Attachment file is missing from storage.' };
    return { attachment: att, filePath };
  }

  getState(actor = null, options = {}) {
    const settingsRow = this.db
      .prepare('SELECT theme_id, currency, overhead_multiplier, revision FROM portal_settings WHERE id = 1')
      .get();
    const seqRows = this.db.prepare('SELECT name, next_val FROM sequences').all();
    const seqMap = Object.fromEntries(seqRows.map((r) => [r.name, r.next_val]));

    const weekAgoIso = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    const weeklyRows = this.db
      .prepare('SELECT user_id, SUM(hours) AS hrs FROM ticket_time_logs WHERE logged_at >= ? GROUP BY user_id')
      .all(weekAgoIso);
    const weeklyByUser = new Map(weeklyRows.map((r) => [r.user_id, Math.round((Number(r.hrs) || 0) * 10) / 10]));

    const role = actor?.role || 'INTERNAL';
    const isClient = role === 'Client';
    const isEmployee = role === 'Employee';

    const contactRows = isClient
      ? this.db.prepare('SELECT id, client_id, name, email, role, is_primary FROM client_contacts WHERE client_id = ?').all(actor.id)
      : isEmployee
        ? []
        : this.db.prepare('SELECT id, client_id, name, email, role, is_primary FROM client_contacts').all();
    const contactsByClient = new Map();
    for (const c of contactRows) {
      const list = contactsByClient.get(c.client_id) || [];
      list.push({ id: c.id, name: c.name, email: c.email, role: c.role, isPrimary: Boolean(c.is_primary) });
      contactsByClient.set(c.client_id, list);
    }

    const clients = (
      isClient
        ? this.db
            .prepare('SELECT id, name, company, code, email, active, password_last_reset FROM clients WHERE id = ?')
            .all(actor.id)
        : this.db
            .prepare('SELECT id, name, company, code, email, active, password_last_reset FROM clients ORDER BY rowid ASC')
            .all()
    ).map((c) => ({
      id: c.id,
      name: c.name,
      company: c.company,
      code: c.code,
      email: isEmployee ? '' : c.email,
      active: Boolean(c.active),
      passwordLastReset: c.password_last_reset,
      contacts: isEmployee ? [] : contactsByClient.get(c.id) || [],
    }));

    const memberRows = isClient
      ? this.db
          .prepare(
            `SELECT pm.project_id, pm.user_id, pm.allocated_hours
             FROM project_members pm
             JOIN projects p ON p.id = pm.project_id
             WHERE p.client_id = ?`
          )
          .all(actor.id)
      : this.db.prepare('SELECT project_id, user_id, allocated_hours FROM project_members').all();

    const membersByProject = new Map();
    const allocMapByProject = new Map();
    const clientVisibleUserIds = new Set();
    for (const m of memberRows) {
      const list = membersByProject.get(m.project_id) || [];
      list.push(m.user_id);
      membersByProject.set(m.project_id, list);

      if (isClient) {
        clientVisibleUserIds.add(m.user_id);
      } else {
        const allocObj = allocMapByProject.get(m.project_id) || {};
        allocObj[m.user_id] = m.allocated_hours ?? 8;
        allocMapByProject.set(m.project_id, allocObj);
      }
    }

    const rawProjects = isClient
      ? this.db
          .prepare('SELECT id, name, code, client_id, manager_id, status, type, budget, hourly_rate, overhead_mult FROM projects WHERE client_id = ? ORDER BY rowid ASC')
          .all(actor.id)
      : this.db
          .prepare('SELECT id, name, code, client_id, manager_id, status, type, budget, hourly_rate, overhead_mult FROM projects ORDER BY rowid ASC')
          .all();

    if (isClient) {
      for (const p of rawProjects) {
        if (p.manager_id) clientVisibleUserIds.add(p.manager_id);
      }
      const assignedOnClientTickets = this.db
        .prepare(
          `SELECT DISTINCT t.assignee_id
           FROM tickets t
           JOIN projects p ON p.id = t.project_id
           WHERE p.client_id = ? AND t.assignee_id IS NOT NULL`
        )
        .all(actor.id);
      for (const r of assignedOnClientTickets) clientVisibleUserIds.add(r.assignee_id);
    }

    const projects = rawProjects.map((p) => {
      const team = isClient ? [] : membersByProject.get(p.id) || [];
      const projObj = {
        id: p.id,
        name: p.name,
        code: p.code,
        client: p.client_id,
        mgr: p.manager_id,
        team,
        memberAllocations: isClient ? {} : allocMapByProject.get(p.id) || {},
        status: p.status,
        type: p.type,
      };
      if (!isClient && !isEmployee) {
        projObj.budget = p.budget ?? 25000;
        projObj.hourlyRate = p.hourly_rate ?? 110;
        projObj.overheadMult = p.overhead_mult ?? 1.7;
      }
      return projObj;
    });

    const users = this.db
      .prepare(
        `SELECT u.id, u.name, u.email, u.department, u.role, u.role_id, rd.name AS role_name,
                u.color, u.cap, u.hourly_cost,
                u.employee_code, u.designation, u.primary_module, u.cloud_type, u.sap_experience,
                u.primary_skillset, u.secondary_skillset, u.location, u.delivery_mode, u.reporting_to_id, u.date_of_joining,
                u.active
         FROM users u
         LEFT JOIN role_definitions rd ON rd.id = u.role_id
         ORDER BY u.rowid ASC`
      )
      .all()
      .filter((u) => (!isClient ? true : clientVisibleUserIds.has(u.id)))
      .map((u) => {
        const resolvedRoleId = u.role_id || `ROLE-${String(u.role || 'Employee').toUpperCase()}`;
        const resolvedRoleName = u.role_name || u.role;
        // Strict client roster privacy (N-08): never expose staff roster, capacity, workload, cost, or skills to Clients
        if (isClient) {
          return {
            id: u.id,
            name: u.name,
            email: '',
            department: '',
            role: u.role,
            roleId: '',
            roleName: u.role,
            color: u.color,
            cap: 0,
            employeeCode: '',
            designation: '',
            primaryModule: '',
            cloudType: 'N/A',
            sapExperience: '',
            primarySkillset: '',
            secondarySkillset: '',
            location: '',
            deliveryMode: 'Offshore',
            reportingToId: null,
            dateOfJoining: '',
            weeklyLoggedHrs: 0,
            active: Boolean(u.active),
          };
        }
        const base = {
          id: u.id,
          name: u.name,
          email: isEmployee && u.id !== actor.id ? '' : u.email,
          department: u.department,
          role: u.role,
          roleId: resolvedRoleId,
          roleName: resolvedRoleName,
          color: u.color,
          cap: u.cap,
          employeeCode: u.employee_code || '',
          designation: u.designation || '',
          primaryModule: u.primary_module || 'ABAP',
          cloudType: u.cloud_type || 'N/A',
          sapExperience: u.sap_experience || 'L3',
          primarySkillset: u.primary_skillset || '',
          secondarySkillset: u.secondary_skillset || '',
          location: u.location || 'Delhi',
          deliveryMode: u.delivery_mode === 'Onshore' ? 'Onshore' : 'Offshore',
          reportingToId: u.reporting_to_id || null,
          dateOfJoining: u.date_of_joining || '',
          weeklyLoggedHrs: weeklyByUser.get(u.id) || 0,
          active: Boolean(u.active),
        };
        if (!isEmployee || u.id === actor?.id) {
          base.hourlyCost = u.hourly_cost ?? 65;
        }
        return base;
      });

    const ticketLimit = options.ticketLimit === undefined ? 200 : Number(options.ticketLimit);
    const limitClause = ticketLimit > 0 ? ` LIMIT ${Math.floor(ticketLimit)}` : '';

    let totalTicketCount = 0;
    let rawTickets;
    if (isClient) {
      totalTicketCount =
        this.db
          .prepare('SELECT COUNT(*) AS cnt FROM tickets t JOIN projects p ON p.id = t.project_id WHERE p.client_id = ?')
          .get(actor.id)?.cnt || 0;
      rawTickets = this.db
        .prepare(
          `SELECT t.* FROM tickets t
           JOIN projects p ON p.id = t.project_id
           WHERE p.client_id = ?
           ORDER BY t.created_at DESC, t.rowid DESC${limitClause}`
        )
        .all(actor.id);
    } else if (isEmployee) {
      // Strict consultant isolation (N-03): never return unassigned tickets or peer consultants' tickets
      totalTicketCount =
        this.db.prepare('SELECT COUNT(*) AS cnt FROM tickets WHERE assignee_id = ?').get(actor.id)?.cnt || 0;
      rawTickets = this.db
        .prepare(`SELECT * FROM tickets WHERE assignee_id = ? ORDER BY created_at DESC, rowid DESC${limitClause}`)
        .all(actor.id);
    } else {
      totalTicketCount = this.db.prepare('SELECT COUNT(*) AS cnt FROM tickets').get()?.cnt || 0;
      rawTickets = this.db.prepare(`SELECT * FROM tickets ORDER BY created_at DESC, rowid DESC${limitClause}`).all();
    }

    const hydratedTickets = this.hydrateTickets(rawTickets, role);

    const allocationRequests =
      isClient || isEmployee
        ? []
        : this.db
            .prepare('SELECT * FROM allocation_requests ORDER BY rowid DESC')
            .all()
            .map((a) => ({
              id: a.id,
              projectId: a.project_id,
              consultantId: a.consultant_id,
              requestedById: a.requested_by_id,
              requestedByName: a.requested_by_name,
              hours: a.hours,
              reason: a.reason,
              status: a.status,
              createdAt: a.created_at_label || formatTimestampLabel(a.created_at),
              resolvedBy: a.resolved_by,
            }));

    const groupRows = this.db.prepare('SELECT * FROM service_groups ORDER BY sort_order ASC').all();
    const itemRows = this.db.prepare('SELECT * FROM service_items ORDER BY sort_order ASC').all();
    const scopeRows = this.db.prepare('SELECT * FROM service_scopes').all();

    const scopesByItem = new Map();
    for (const s of scopeRows) {
      const list = scopesByItem.get(s.item_id) || [];
      list.push(s.scope_label);
      scopesByItem.set(s.item_id, list);
    }

    const itemsByGroup = new Map();
    for (const it of itemRows) {
      const list = itemsByGroup.get(it.group_id) || [];
      list.push({
        id: it.id,
        name: it.name,
        settingsEnabled: Boolean(it.settings_enabled),
        operateEnabled: Boolean(it.operate_enabled),
        scopes: scopesByItem.get(it.id) || [],
      });
      itemsByGroup.set(it.group_id, list);
    }

    const serviceMatrix = groupRows.map((g) => ({
      id: g.id,
      name: g.name,
      iconKey: g.icon_key,
      tintBg: g.tint_bg,
      tintColor: g.tint_color,
      children: itemsByGroup.get(g.id) || [],
    }));

    let roleDefinitions = [];
    if (!isClient) {
      const roleRows = this.db
        .prepare('SELECT id, name, base_role, is_system, created_at FROM role_definitions ORDER BY is_system DESC, rowid ASC')
        .all();
      const rpRows = this.db
        .prepare('SELECT role_id, service_id, settings_enabled, operate_enabled, scopes_json FROM role_permissions')
        .all();
      const rpByRole = new Map();
      for (const rp of rpRows) {
        const list = rpByRole.get(rp.role_id) || [];
        let parsedScopes = [];
        try {
          parsedScopes = JSON.parse(rp.scopes_json || '[]');
        } catch {
          parsedScopes = [];
        }
        list.push({
          serviceId: rp.service_id,
          settingsEnabled: Boolean(rp.settings_enabled),
          operateEnabled: Boolean(rp.operate_enabled),
          scopes: Array.isArray(parsedScopes) ? parsedScopes : [],
        });
        rpByRole.set(rp.role_id, list);
      }
      roleDefinitions = roleRows.map((rd) => ({
        id: rd.id,
        name: rd.name,
        baseRole: rd.base_role,
        isSystem: Boolean(rd.is_system),
        permissions: rpByRole.get(rd.id) || [],
        createdAt: formatTimestampLabel(rd.created_at),
      }));
    }

    const auditLog = isClient
      ? []
      : (isEmployee
          ? this.db
              .prepare('SELECT id, at_label, actor, actor_role, category, target_id, action, created_at FROM audit_log WHERE actor_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 120')
              .all(actor.id)
          : this.db
              .prepare('SELECT id, at_label, actor, actor_role, category, target_id, action, created_at FROM audit_log ORDER BY created_at DESC, rowid DESC LIMIT 250')
              .all()
        ).map((a) => ({
          id: a.id,
          at: formatTimestampLabel(a.created_at),
          actor: a.actor,
          actorRole: a.actor_role,
          category: a.category,
          targetId: a.target_id,
          action: a.action,
        }));

    const travelRequests = isClient
      ? []
      : (isEmployee
          ? this.db.prepare('SELECT * FROM travel_requests WHERE employee_id = ? ORDER BY rowid DESC').all(actor.id)
          : this.db.prepare('SELECT * FROM travel_requests ORDER BY rowid DESC').all()
        ).map((tr) => ({
          id: tr.id,
          employeeId: tr.employee_id,
          employeeName: tr.employee_name,
          projectId: tr.project_id,
          fromLocation: tr.from_location,
          toLocation: tr.to_location,
          departureDate: tr.departure_date,
          returnDate: tr.return_date,
          travelMode: tr.travel_mode,
          estimatedCost: tr.estimated_cost,
          accommodationNeeded: Boolean(tr.accommodation_needed),
          purpose: tr.purpose,
          status: tr.status,
          reviewedBy: tr.reviewed_by,
          createdAt: formatTimestampLabel(tr.created_at),
        }));

    const sosRequests = isClient
      ? []
      : (isEmployee
          ? this.db.prepare('SELECT * FROM sos_requests WHERE employee_id = ? ORDER BY rowid DESC').all(actor.id)
          : this.db.prepare('SELECT * FROM sos_requests ORDER BY rowid DESC').all()
        ).map((s) => ({
          id: s.id,
          employeeId: s.employee_id,
          employeeName: s.employee_name,
          projectId: s.project_id,
          category: s.category,
          urgency: s.urgency,
          location: s.location,
          subject: s.subject,
          details: s.details,
          status: s.status,
          handledBy: s.handled_by,
          resolutionNote: s.resolution_note,
          createdAt: formatTimestampLabel(s.created_at),
        }));

    return {
      meta: {
        tkSeq: seqMap.ticket || 1001,
        userSeq: seqMap.user || 2,
        clientSeq: seqMap.client || 1,
        projSeq: seqMap.project || 1,
        auditSeq: seqMap.audit || 2,
        allocSeq: seqMap.alloc || 1,
        travelSeq: seqMap.travel || 1,
        sosSeq: seqMap.sos || 1,
        revision: settingsRow?.revision || 1,
        totalTickets: totalTicketCount,
        ticketsTruncated: totalTicketCount > hydratedTickets.length,
      },
      settings: {
        themeId: settingsRow?.theme_id || 'sgn-royal',
        currency: settingsRow?.currency || 'INR',
        overheadMultiplier: settingsRow?.overhead_multiplier ?? 1.7,
      },
      users,
      clients,
      projects,
      tickets: hydratedTickets,
      allocationRequests,
      travelRequests,
      sosRequests,
      serviceMatrix,
      roleDefinitions,
      auditLog,
    };
  }

  hydrateTickets(rawTickets, actorRole = 'INTERNAL') {
    const visibleIds = rawTickets.map((t) => t.id);
    const commentsByTicket = new Map();
    const remarksByTicket = new Map();
    const attachByTicket = new Map();

    if (visibleIds.length > 0) {
      const useInClause = visibleIds.length <= 500;
      const ph = useInClause ? visibleIds.map(() => '?').join(',') : '';
      const visibleSet = new Set(visibleIds);

      const commentsRows = useInClause
        ? this.db
            .prepare(`SELECT id, ticket_id, role, who, text, at_label, created_at FROM ticket_comments WHERE ticket_id IN (${ph}) ORDER BY rowid ASC`)
            .all(...visibleIds)
        : this.db
            .prepare('SELECT id, ticket_id, role, who, text, at_label, created_at FROM ticket_comments ORDER BY rowid ASC')
            .all();

      for (const cm of commentsRows) {
        if (!useInClause && !visibleSet.has(cm.ticket_id)) continue;
        if (actorRole === 'Client' && cm.role === 'internal') continue;
        const list = commentsByTicket.get(cm.ticket_id) || [];
        list.push({
          id: cm.id,
          role: cm.role,
          who: cm.who,
          text: cm.text,
          at: cm.at_label || formatTimestampLabel(cm.created_at),
        });
        commentsByTicket.set(cm.ticket_id, list);
      }

      const remarksRows = useInClause
        ? this.db
            .prepare(`SELECT ticket_id, serial_no, remark_date, user_id, remark FROM ticket_update_remarks WHERE ticket_id IN (${ph}) ORDER BY serial_no ASC`)
            .all(...visibleIds)
        : this.db
            .prepare('SELECT ticket_id, serial_no, remark_date, user_id, remark FROM ticket_update_remarks ORDER BY serial_no ASC')
            .all();

      for (const r of remarksRows) {
        if (!useInClause && !visibleSet.has(r.ticket_id)) continue;
        const list = remarksByTicket.get(r.ticket_id) || [];
        list.push({ serialNo: r.serial_no, date: r.remark_date, userId: r.user_id, remark: r.remark });
        remarksByTicket.set(r.ticket_id, list);
      }

      const attachRows = useInClause
        ? this.db
            .prepare(`SELECT id, ticket_id, category, file_name, size, storage_path, uploaded_by, uploaded_at FROM ticket_attachments WHERE ticket_id IN (${ph}) ORDER BY rowid ASC`)
            .all(...visibleIds)
        : this.db
            .prepare('SELECT id, ticket_id, category, file_name, size, storage_path, uploaded_by, uploaded_at FROM ticket_attachments ORDER BY rowid ASC')
            .all();

      for (const a of attachRows) {
        if (!useInClause && !visibleSet.has(a.ticket_id)) continue;
        const list = attachByTicket.get(a.ticket_id) || [];
        list.push({
          id: a.id,
          category: a.category,
          fileName: a.file_name,
          size: a.size,
          hasFile: Boolean(a.storage_path && fs.existsSync(path.join(this.uploadsDir, path.basename(a.storage_path)))),
          uploadedBy: a.uploaded_by,
          uploadedAt: a.uploaded_at,
        });
        attachByTicket.set(a.ticket_id, list);
      }
    }

    return rawTickets.map((t) =>
      this.mapTicketRow(
        t,
        commentsByTicket.get(t.id) || [],
        remarksByTicket.get(t.id) || [],
        attachByTicket.get(t.id) || [],
        actorRole
      )
    );
  }

  listTicketsPaginated(actor, query = {}) {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(200, Math.max(1, Number(query.limit) || 50));
    const offset = (page - 1) * limit;
    const role = actor?.role || 'INTERNAL';

    const where = [];
    const params = [];
    let fromClause = 'FROM tickets t';

    if (role === 'Client') {
      fromClause += ' JOIN projects p ON p.id = t.project_id';
      where.push('p.client_id = ?');
      params.push(actor.id);
    } else if (role === 'Employee') {
      where.push('t.assignee_id = ?');
      params.push(actor.id);
    }

    if (query.status && query.status !== 'All') {
      where.push('t.status = ?');
      params.push(String(query.status));
    }
    if (query.pri && query.pri !== 'All') {
      where.push('t.priority = ?');
      params.push(String(query.pri));
    }
    if (query.proj && query.proj !== 'All') {
      where.push('t.project_id = ?');
      params.push(String(query.proj));
    }
    if (query.search && String(query.search).trim()) {
      const like = `%${String(query.search).trim().toLowerCase()}%`;
      where.push('(lower(t.id) LIKE ? OR lower(t.title) LIKE ? OR lower(t.tcode) LIKE ? OR lower(t.module_name) LIKE ?)');
      params.push(like, like, like, like);
    }

    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const total = this.db.prepare(`SELECT COUNT(*) AS cnt ${fromClause} ${whereSql}`).get(...params)?.cnt || 0;
    const rows = this.db
      .prepare(`SELECT t.* ${fromClause} ${whereSql} ORDER BY t.created_at DESC, t.rowid DESC LIMIT ? OFFSET ?`)
      .all(...params, limit, offset);

    return {
      tickets: this.hydrateTickets(rows, role),
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  checkRateLimit(key) {
    const entry = this.loginFailures.get(key);
    if (!entry) return;
    const now = Date.now();
    if (entry.lockedUntil && entry.lockedUntil > now) {
      throw { status: 429, message: 'Too many failed sign-in attempts. Account temporarily locked for 5 minutes.' };
    }
    if (now - entry.firstAt > LOCKOUT_WINDOW_MS) {
      this.loginFailures.delete(key);
    }
  }

  recordLoginFailure(key, maxAttempts = LOCKOUT_MAX_ATTEMPTS) {
    const now = Date.now();
    const entry = this.loginFailures.get(key);
    if (!entry || now - entry.firstAt > LOCKOUT_WINDOW_MS) {
      this.loginFailures.set(key, { count: 1, firstAt: now, lockedUntil: 0 });
      return;
    }
    entry.count += 1;
    if (entry.count >= maxAttempts) {
      entry.lockedUntil = now + LOCKOUT_DURATION_MS;
    }
  }

  async loginAsync(payload, clientIp = 'local') {
    const identifier = String(payload?.identifier || '').trim().toLowerCase();
    const password = String(payload?.password || '');
    if (!identifier || !password) {
      throw { status: 400, message: 'Email / User ID / Client Code and password are required.' };
    }

    const idKey = `id:${identifier}`;
    this.checkRateLimit(idKey);

    const user = this.db
      .prepare(
        `SELECT * FROM users
         WHERE lower(email) = ? OR lower(id) = ? OR lower(employee_code) = ?
         LIMIT 1`
      )
      .get(identifier, identifier, identifier);

    if (user) {
      const ok = await verifyPasswordAsync(password, user.password_hash);
      if (!ok) {
        this.recordLoginFailure(idKey, LOCKOUT_MAX_ATTEMPTS);
        throw { status: 401, message: 'Invalid credentials.' };
      }
      if (!user.active) {
        throw { status: 403, message: `Account ${user.name} has been deactivated by Administrator.` };
      }
      this.loginFailures.delete(idKey);
      this.tx(() => {
        this.addAudit({
          actor: user.name,
          actorId: user.id,
          actorRole: user.role,
          category: 'Security',
          targetId: user.id,
          action: `${user.name} signed in (${user.role})`,
        });
      });
      const actor = {
        id: user.id,
        name: user.name,
        role: user.role,
        color: user.color,
        subtitle: user.email,
        mustChangePassword: Boolean(user.must_change_password),
      };
      return {
        actor,
        token: signToken({ ...actor, tv: user.token_version ?? 1 }),
      };
    }

    const client = this.db
      .prepare(
        `SELECT * FROM clients
         WHERE lower(email) = ? OR lower(code) = ? OR lower(id) = ?
         LIMIT 1`
      )
      .get(identifier, identifier, identifier);

    if (client) {
      const ok = await verifyPasswordAsync(password, client.password_hash);
      if (!ok) {
        this.recordLoginFailure(idKey, LOCKOUT_MAX_ATTEMPTS);
        throw { status: 401, message: 'Invalid credentials.' };
      }
      if (!client.active) {
        throw { status: 403, message: `Client account ${client.company} is currently suspended.` };
      }
      this.loginFailures.delete(idKey);
      this.tx(() => {
        this.addAudit({
          actor: client.name,
          actorId: client.id,
          actorRole: 'Client',
          category: 'Security',
          targetId: client.id,
          action: `${client.company} (${client.code}) signed in`,
        });
      });
      const actor = {
        id: client.id,
        name: client.name,
        role: 'Client',
        color: '#0284c7',
        subtitle: client.company,
        mustChangePassword: Boolean(client.must_change_password),
      };
      return {
        actor,
        token: signToken({ ...actor, tv: client.token_version ?? 1 }),
      };
    }

    // Constant-time password burn for unknown accounts so wrong password & unknown account match (NEG-01)
    await verifyPasswordAsync(password, DUMMY_PASSWORD_HASH);
    this.recordLoginFailure(idKey, LOCKOUT_MAX_ATTEMPTS);
    throw { status: 401, message: 'Invalid credentials.' };
  }

  async changePasswordAsync(actor, payload) {
    const currentPassword = String(payload?.currentPassword || '');
    const newPassword = String(payload?.newPassword || '');
    if (!currentPassword || !newPassword) {
      throw { status: 400, message: 'Current and new password are required.' };
    }
    if (newPassword.length < 8) {
      throw { status: 400, message: 'New password must be at least 8 characters long.' };
    }
    if (newPassword === 'password123' || newPassword === currentPassword) {
      throw { status: 400, message: 'Choose a distinct new password (default password is not allowed).' };
    }

    const table = actor.role === 'Client' ? 'clients' : 'users';
    const row = this.db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(actor.id);
    if (!row) throw { status: 404, message: 'Account not found.' };

    const valid = await verifyPasswordAsync(currentPassword, row.password_hash);
    if (!valid) throw { status: 401, message: 'Current password is incorrect.' };

    const newHash = await hashPasswordAsync(newPassword);
    const now = new Date().toISOString();
    const nextTv = (row.token_version ?? 1) + 1;

    this.tx(() => {
      this.db
        .prepare(`UPDATE ${table} SET password_hash = ?, must_change_password = 0, token_version = ?, updated_at = ? WHERE id = ?`)
        .run(newHash, nextTv, now, actor.id);
      this.addAudit({
        actor: actor.name,
        actorId: actor.id,
        actorRole: actor.role,
        category: 'Security',
        targetId: actor.id,
        action: 'Updated account password',
      });
    });

    const updatedActor = { ...actor, mustChangePassword: false };
    return {
      actor: updatedActor,
      token: signToken({ ...updatedActor, tv: nextTv }),
    };
  }

  requestPasswordReset(payload) {
    const identifier = String(payload?.identifier || '').trim();
    if (identifier.length < 2) {
      throw { status: 400, message: 'Enter your Email, User ID, or Client Code to request a reset.' };
    }
    const lower = identifier.toLowerCase();
    const user = this.db
      .prepare(
        'SELECT id, name, email FROM users WHERE active = 1 AND (lower(email) = ? OR lower(id) = ? OR lower(employee_code) = ?)'
      )
      .get(lower, lower, lower);
    const client = !user
      ? this.db
          .prepare(
            'SELECT id, name, company, code FROM clients WHERE active = 1 AND (lower(email) = ? OR lower(code) = ? OR lower(id) = ?)'
          )
          .get(lower, lower, lower)
      : null;

    if (user || client) {
      const targetId = user ? user.id : client.id;
      const targetLabel = user ? `${user.name} (${user.email})` : `${client.company} (${client.code})`;
      this.tx(() => {
        this.addAudit({
          actor: user ? user.name : client.name,
          actorId: targetId,
          actorRole: user ? 'User' : 'Client',
          category: 'Security',
          targetId,
          action: `Password reset requested at Sign-In screen for ${targetLabel} — Admin one-time reset pending`,
        });
        this.bumpRevision();
      });
    }

    return {
      ok: true,
      message:
        'If an active account matches that identifier, your SPoC Administrator has been notified to issue a one-time temporary password.',
    };
  }

  createTicket(payload, actor) {
    if (actor.role === 'Admin' || actor.role === 'Director' || actor.role === 'Employee') {
      throw { status: 403, message: `Role ${actor.role} cannot create incidents.` };
    }

    // Service Matrix check (WF-06)
    const svcCreate = this.getServiceItem('SVC-INC-1', actor);
    if (svcCreate && !svcCreate.operateEnabled) {
      throw { status: 403, message: 'Incident creation service ("Create & Park Incident") is disabled by Admin.' };
    }

    const title = String(payload.title || '').trim();
    if (!title) throw { status: 400, message: 'Short description / title is required.' };
    if (title.length > 240) throw { status: 400, message: 'Title cannot exceed 240 characters.' };

    const pri = String(payload.pri || 'Medium');
    if (!ALLOWED_PRIORITIES.includes(pri)) {
      throw { status: 400, message: `Invalid priority "${pri}". Allowed: ${ALLOWED_PRIORITIES.join(', ')}.` };
    }

    const server = String(payload.server || 'PRD').trim().toUpperCase();
    if (!ALLOWED_SERVERS.includes(server)) {
      throw { status: 400, message: `Invalid server "${server}". Allowed: ${ALLOWED_SERVERS.join(', ')}.` };
    }
    if (svcCreate && svcCreate.scopes.length > 0 && !svcCreate.scopes.includes('Global') && !svcCreate.scopes.includes(server)) {
      throw {
        status: 403,
        message: `Server "${server}" is not permitted under active Service Matrix scopes (${svcCreate.scopes.join(', ')}).`,
      };
    }

    const mod = String(payload.mod || 'SD').trim();
    if (!ALLOWED_MODULES.includes(mod)) {
      throw { status: 400, message: `Invalid SAP module "${mod}".` };
    }

    const natureOfTicket = String(payload.natureOfTicket || 'Config').trim();
    if (!ALLOWED_NATURES.includes(natureOfTicket)) {
      throw { status: 400, message: `Invalid Nature of Ticket "${natureOfTicket}".` };
    }

    const impact = String(payload.impact || 'Medium').trim();
    if (!ALLOWED_IMPACTS.includes(impact)) {
      throw { status: 400, message: `Invalid business impact "${impact}".` };
    }

    const affectedUsers =
      payload.affectedUsers !== undefined && payload.affectedUsers !== ''
        ? Number(payload.affectedUsers)
        : 0;
    if (!Number.isInteger(affectedUsers) || affectedUsers < 0) {
      throw { status: 400, message: 'Affected Users must be a non-negative whole integer.' };
    }

    const issueDate = String(payload.issueDate || todayStr()).trim();
    if (!isValidIsoDate(issueDate)) {
      throw { status: 400, message: 'Issue Date must be in YYYY-MM-DD format.' };
    }

    const projId = String(payload.proj || '').trim();
    const proj = projId ? this.db.prepare('SELECT * FROM projects WHERE id = ?').get(projId) : null;
    if (!proj) throw { status: 400, message: 'A valid active project is required.' };
    if (actor.role === 'Client' && proj.client_id !== actor.id) {
      throw { status: 403, message: 'You can only raise incidents on your own organization projects.' };
    }
    if (proj.status === 'Completed') {
      throw { status: 400, message: `Project ${proj.name} is Completed and closed for new tickets.` };
    }

    let asg = null;
    if (payload.asg) {
      if (actor.role === 'Client') {
        throw { status: 403, message: 'Clients cannot directly assign consultants.' };
      }
      const svcAssign = this.getServiceItem('SVC-INC-2', actor);
      if (svcAssign && !svcAssign.operateEnabled) {
        throw { status: 403, message: 'Triage & Assignment service is currently disabled by Admin.' };
      }
      const candidate = this.db
        .prepare("SELECT id FROM users WHERE id = ? AND active = 1 AND role IN ('Employee', 'Manager')")
        .get(payload.asg);
      if (!candidate) {
        throw { status: 400, message: 'Assignee must be an active Employee or Manager consultant.' };
      }
      asg = candidate.id;
    }

    const isParked = Boolean(payload.parked);
    const status = isParked ? 'Parked' : asg ? 'In Progress' : 'Open';
    const statusCode = STATUS_CODES[status];
    const tcode = String(payload.tcode || '').trim().toUpperCase();
    const desc = String(payload.description || '').trim() || `Incident logged for ${proj.name}${tcode ? ` (${tcode})` : ''}.`;
    const slaHrs = SLA_MATRIX[pri];
    const slaSecs = slaHrs * 3600;
    const nowMs = Date.now();
    const now = new Date(nowMs).toISOString();
    const dueAt = isParked ? '' : new Date(nowMs + slaSecs * 1000).toISOString();

    return this.tx(() => {
      const id = `T-${this.nextSeq('ticket')}`;
      this.db
        .prepare(
          `INSERT INTO tickets (
            id, issue_date, status, status_code, tcode, nature_of_ticket, ref_issue_no,
            server, priority, title, description, project_id, assignee_id, module_name,
            raised_by, raised_by_id, department, tr_client, issue_type, dev_status,
            impact, affected_users, hrs, sla_hrs_left, sla_due_at, sla_paused_at, sla_remaining_secs,
            version, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, 1, ?, ?)`
        )
        .run(
          id,
          issueDate,
          status,
          statusCode,
          tcode,
          natureOfTicket,
          String(payload.refIssueNo || '').trim(),
          server,
          pri,
          title,
          desc,
          proj.id,
          asg,
          mod,
          actor.name,
          actor.id,
          String(payload.department || 'IT'),
          String(payload.trClient || '200'),
          String(payload.issueType || 'Standard'),
          String(payload.devStatus || 'Not Started'),
          impact,
          affectedUsers,
          slaHrs,
          dueAt,
          isParked ? now : '',
          slaSecs,
          now,
          now
        );

      const cmRole = actor.role === 'Client' ? 'client' : 'mgr';
      this.db
        .prepare(
          'INSERT INTO ticket_comments (id, ticket_id, role, who, author_id, text, at_label, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
        )
        .run(`CM-${Date.now()}`, id, cmRole, actor.name, actor.id, desc, formatTimestampLabel(now), now);

      this.db
        .prepare(
          'INSERT INTO ticket_update_remarks (ticket_id, serial_no, remark_date, user_id, author_id, remark) VALUES (?, 1, ?, ?, ?, ?)'
        )
        .run(
          id,
          todayStr(),
          actor.name.toUpperCase().replace(/\s+/g, '_'),
          actor.id,
          isParked ? `Incident parked as draft: ${title}` : desc
        );

      this.addAudit({
        actor: actor.name,
        actorId: actor.id,
        actorRole: actor.role,
        category: 'Ticket',
        targetId: id,
        action: `${isParked ? 'Parked draft' : 'Raised'} ${id} (${pri} · ${proj.name}${tcode ? ` · ${tcode}` : ''})`,
      });
      this.bumpRevision();
      return this.getTicketById(id, actor);
    });
  }

  updateTicket(id, payload, actor) {
    if (actor.role === 'Admin' || actor.role === 'Director') {
      throw { status: 403, message: `Role ${actor.role} is read-only for incident modifications.` };
    }

    const existing = this.db.prepare('SELECT * FROM tickets WHERE id = ?').get(id);
    if (!existing) throw { status: 404, message: `Ticket ${id} not found.` };

    const existingProj = this.db.prepare('SELECT id, client_id FROM projects WHERE id = ?').get(existing.project_id);
    if (actor.role === 'Client' && existingProj?.client_id !== actor.id) {
      throw { status: 403, message: 'Access denied: this ticket belongs to another organization.' };
    }
    if (actor.role === 'Employee' && existing.assignee_id !== actor.id) {
      throw { status: 403, message: 'Consultants can only modify tickets directly assigned to them.' };
    }

    if (payload.expectedVersion === undefined || payload.expectedVersion === null) {
      throw {
        status: 400,
        message: 'expectedVersion is required to save ticket changes safely.',
      };
    }
    if (Number(payload.expectedVersion) !== existing.version) {
      throw {
        status: 409,
        message: `${id} was updated by another user (v${existing.version}). Synced latest version.`,
        latest: this.getTicketById(id, actor),
      };
    }

    return this.tx(() => {
      const changes = [];
      const next = { ...existing };

      if (actor.role === 'Client') {
        const clientFieldToCol = {
          asg: 'assignee_id',
          proj: 'project_id',
          pri: 'priority',
          raisedBy: 'raised_by',
          targetFsDt: 'target_fs_dt',
          targetDevDt: 'target_dev_dt',
          targetPrdMove: 'target_prd_move',
          fut: 'fut_date',
          uat: 'uat_date',
          requestTask: 'request_task',
          trClient: 'tr_client',
          functional: 'functional',
          developer: 'developer',
          devStatus: 'dev_status',
          listOfTr: 'list_of_tr',
          generalNotes: 'general_notes',
          closureRemarks: 'closure_remarks',
        };
        for (const [jsKey, dbCol] of Object.entries(clientFieldToCol)) {
          if (payload[jsKey] !== undefined && String(payload[jsKey] ?? '') !== String(existing[dbCol] ?? '')) {
            throw { status: 403, message: `Clients cannot modify field "${jsKey}".` };
          }
        }
      }

      if (actor.role === 'Employee') {
        if (payload.asg !== undefined && payload.asg !== existing.assignee_id) {
          throw { status: 403, message: 'Only Managers can assign or reassign tickets.' };
        }
        if (payload.pri !== undefined && payload.pri !== existing.priority) {
          throw { status: 403, message: 'Only Managers can reprioritize tickets.' };
        }
        if (payload.proj !== undefined && payload.proj !== existing.project_id) {
          throw { status: 403, message: 'Only Managers can move tickets across projects.' };
        }
      }

      const transportKeys = ['trClient', 'requestTask', 'functional', 'developer', 'devStatus', 'listOfTr'];
      if (transportKeys.some((k) => payload[k] !== undefined && String(payload[k]) !== String(next[{
        trClient: 'tr_client',
        requestTask: 'request_task',
        functional: 'functional',
        developer: 'developer',
        devStatus: 'dev_status',
        listOfTr: 'list_of_tr',
      }[k]] ?? ''))) {
        const svcTr = this.getServiceItem('SVC-INC-3', actor);
        if (svcTr && !svcTr.operateEnabled) {
          throw { status: 403, message: 'Transport & TR Log service is currently disabled by Admin.' };
        }
      }

      const mapFields = {
        issueDate: 'issue_date',
        tcode: 'tcode',
        natureOfTicket: 'nature_of_ticket',
        refIssueNo: 'ref_issue_no',
        server: 'server',
        department: 'department',
        targetFsDt: 'target_fs_dt',
        targetDevDt: 'target_dev_dt',
        targetPrdMove: 'target_prd_move',
        trClient: 'tr_client',
        issueType: 'issue_type',
        requestTask: 'request_task',
        functional: 'functional',
        developer: 'developer',
        devStatus: 'dev_status',
        listOfTr: 'list_of_tr',
        generalNotes: 'general_notes',
        closureRemarks: 'closure_remarks',
      };

      const dateKeys = new Set(['issueDate', 'targetFsDt', 'targetDevDt', 'targetPrdMove']);
      for (const [jsKey, col] of Object.entries(mapFields)) {
        if (payload[jsKey] !== undefined) {
          const val = jsKey === 'tcode' ? String(payload[jsKey]).trim().toUpperCase() : String(payload[jsKey]).trim();
          if (jsKey === 'server') {
            const srv = val.toUpperCase();
            if (!ALLOWED_SERVERS.includes(srv)) throw { status: 400, message: `Invalid server "${srv}".` };
          }
          if (jsKey === 'natureOfTicket' && val && !ALLOWED_NATURES.includes(val)) {
            throw { status: 400, message: `Invalid nature "${val}".` };
          }
          if (jsKey === 'devStatus' && val && !ALLOWED_DEV_STATUSES.includes(val)) {
            throw { status: 400, message: `Invalid dev status "${val}".` };
          }
          if (dateKeys.has(jsKey) && val && !isValidIsoDate(val)) {
            throw { status: 400, message: `${jsKey} must be a valid YYYY-MM-DD date.` };
          }
          if (val !== String(next[col] ?? '')) {
            next[col] = val;
            changes.push(jsKey);
          }
        }
      }

      if (payload.title !== undefined) {
        const nextTitle = String(payload.title).trim();
        if (!nextTitle) throw { status: 400, message: 'Short description cannot be empty.' };
        if (nextTitle !== next.title) {
          next.title = nextTitle;
          changes.push('title');
        }
      }

      if (payload.description !== undefined && String(payload.description).trim() !== next.description) {
        next.description = String(payload.description).trim();
        changes.push('remarks');
      }

      if (payload.mod !== undefined && String(payload.mod) !== next.module_name) {
        const nextMod = String(payload.mod).trim();
        if (!ALLOWED_MODULES.includes(nextMod)) throw { status: 400, message: `Invalid module "${nextMod}".` };
        next.module_name = nextMod;
        changes.push(`module → ${next.module_name}`);
      }

      if (payload.pri !== undefined && payload.pri !== next.priority) {
        if (!ALLOWED_PRIORITIES.includes(payload.pri)) {
          throw { status: 400, message: `Invalid priority "${payload.pri}".` };
        }
        const currentRemaining = computeLiveSlaHrsLeft(next);
        const oldWin = SLA_MATRIX[next.priority];
        const newWin = SLA_MATRIX[payload.pri];
        const elapsed = Math.max(0, oldWin - currentRemaining);
        const newLeftHrs = Math.round((newWin - elapsed) * 10) / 10;
        next.priority = payload.pri;
        next.sla_hrs_left = newLeftHrs;
        next.sla_remaining_secs = Math.round(newLeftHrs * 3600);
        if (!PAUSED_SLA_STATUSES.has(next.status)) {
          next.sla_due_at = new Date(Date.now() + next.sla_remaining_secs * 1000).toISOString();
        }
        changes.push(`priority → ${next.priority}`);
      }

      if (payload.proj !== undefined && payload.proj !== next.project_id) {
        const proj = this.db.prepare('SELECT id, name, client_id FROM projects WHERE id = ?').get(payload.proj);
        if (!proj) throw { status: 400, message: 'Invalid project.' };
        // Cross-client ticket move block (N-02): applies to all roles including Manager
        if (proj.client_id !== existingProj?.client_id) {
          throw { status: 403, message: 'Cannot move a ticket across different Client organizations.' };
        }
        next.project_id = proj.id;
        changes.push(`project → ${proj.name}`);
      }

      if (payload.asg !== undefined && payload.asg !== next.assignee_id) {
        const svcAssign = this.getServiceItem('SVC-INC-2', actor);
        if (svcAssign && !svcAssign.operateEnabled) {
          throw { status: 403, message: 'Triage & Assignment service is currently disabled by Admin.' };
        }
        if (payload.asg === null || payload.asg === '') {
          next.assignee_id = null;
          changes.push('unassigned');
        } else {
          const assignee = this.db
            .prepare("SELECT id, name FROM users WHERE id = ? AND active = 1 AND role IN ('Employee', 'Manager')")
            .get(payload.asg);
          if (!assignee) {
            throw { status: 400, message: 'Assignee must be an active Employee or Manager.' };
          }
          next.assignee_id = assignee.id;
          if (next.status === 'Open') {
            next.status = 'In Progress';
            next.status_code = STATUS_CODES['In Progress'];
          }
          changes.push(`assigned → ${assignee.name}`);
        }
      }

      if (payload.status !== undefined && payload.status !== next.status) {
        const targetStatus = payload.status;
        const allowed = ALLOWED_TRANSITIONS[next.status] || [];
        if (!allowed.includes(targetStatus)) {
          throw { status: 400, message: `Transition ${next.status} → ${targetStatus} is not permitted.` };
        }

        // Strict per-role workflow rules (WF-01)
        if (actor.role === 'Client') {
          if (!['Closed', 'Reopened'].includes(targetStatus)) {
            throw { status: 403, message: 'Clients can only confirm UAT closure or reopen delivered tickets.' };
          }
          if (targetStatus === 'Closed') {
            const svcUat = this.getServiceItem('SVC-INC-4', actor);
            if (svcUat && !svcUat.operateEnabled) {
              throw { status: 403, message: 'UAT Confirmation service is currently disabled by Admin.' };
            }
          }
        } else if (actor.role === 'Employee') {
          if (targetStatus === 'Closed') {
            throw { status: 403, message: 'Only the Client organization can confirm UAT and close this ticket.' };
          }
          if (next.status === 'Awaiting Confirmation' && targetStatus === 'Reopened') {
            throw { status: 403, message: 'Only the Client organization can accept or reopen a ticket Awaiting Confirmation.' };
          }
          if (next.status === 'Closed' && targetStatus === 'Reopened') {
            throw { status: 403, message: 'Only the Client or a Manager can reopen a closed ticket.' };
          }
        } else if (actor.role === 'Manager') {
          if (targetStatus === 'Closed' && next.status === 'Awaiting Confirmation') {
            throw { status: 403, message: 'Client UAT confirmation is required before closing Awaiting Confirmation tickets.' };
          }
          if (next.status === 'Awaiting Confirmation' && targetStatus === 'Reopened') {
            throw { status: 403, message: 'Client UAT rejection is required before reopening a ticket Awaiting Confirmation.' };
          }
        }

        const wasPaused = PAUSED_SLA_STATUSES.has(next.status);
        const willBePaused = PAUSED_SLA_STATUSES.has(targetStatus);
        const currentRemainingHrs = computeLiveSlaHrsLeft(next);
        let nextRemSecs = Math.round(currentRemainingHrs * 3600);

        if (targetStatus === 'Reopened' && currentRemainingHrs <= 0) {
          nextRemSecs = Math.round(SLA_MATRIX[next.priority] * 0.5 * 3600);
        }

        const nowIso = new Date().toISOString();
        if (!wasPaused && willBePaused) {
          next.sla_remaining_secs = nextRemSecs;
          next.sla_paused_at = nowIso;
          next.sla_hrs_left = Math.round((nextRemSecs / 3600) * 10) / 10;
        } else if (wasPaused && !willBePaused) {
          const effectiveSecs = nextRemSecs > 0 ? nextRemSecs : SLA_MATRIX[next.priority] * 3600;
          next.sla_remaining_secs = effectiveSecs;
          next.sla_paused_at = '';
          next.sla_due_at = new Date(Date.now() + effectiveSecs * 1000).toISOString();
          next.sla_hrs_left = Math.round((effectiveSecs / 3600) * 10) / 10;
        }

        next.status = targetStatus;
        next.status_code = STATUS_CODES[targetStatus] || next.status_code;
        if (targetStatus === 'Closed') {
          next.closed_by = actor.name;
          next.closed_by_id = actor.id;
          next.closure_date = todayStr();
          if (actor.role === 'Client') {
            next.uat_confirmed_by = actor.name;
            next.uat_confirmed_by_id = actor.id;
          }
        }
        changes.push(`status → ${targetStatus}`);
      }

      if (payload.fut !== undefined && String(payload.fut).trim() !== next.fut_date) {
        const futVal = String(payload.fut).trim();
        if (futVal && !isValidIsoDate(futVal)) throw { status: 400, message: 'Target FUT Date must be YYYY-MM-DD.' };
        next.fut_date = futVal;
        changes.push('FUT date');
      }

      if (payload.uat !== undefined && String(payload.uat).trim() !== next.uat_date) {
        const uatVal = String(payload.uat).trim();
        if (uatVal && !isValidIsoDate(uatVal)) throw { status: 400, message: 'Target UAT Date must be YYYY-MM-DD.' };
        next.uat_date = uatVal;
        changes.push('UAT date');
      }

      // SAP sequence check (WF-07): FUT precedes UAT (fut_date <= uat_date)
      if (next.fut_date && next.uat_date && next.fut_date > next.uat_date) {
        throw { status: 400, message: 'Target FUT Date cannot be later than Target UAT Date (FUT precedes UAT).' };
      }

      if (payload.newRemark && String(payload.newRemark).trim()) {
        const maxRow = this.db
          .prepare('SELECT COALESCE(MAX(serial_no), 0) AS mx FROM ticket_update_remarks WHERE ticket_id = ?')
          .get(id);
        this.db
          .prepare(
            'INSERT INTO ticket_update_remarks (ticket_id, serial_no, remark_date, user_id, author_id, remark) VALUES (?, ?, ?, ?, ?, ?)'
          )
          .run(
            id,
            (maxRow?.mx || 0) + 1,
            todayStr(),
            actor.name.toUpperCase().replace(/\s+/g, '_'),
            actor.id,
            String(payload.newRemark).trim()
          );
        changes.push('added update remark');
      }

      if (changes.length > 0) {
        const now = new Date().toISOString();
        const upd = this.db
          .prepare(
            `UPDATE tickets SET
              issue_date = ?, status = ?, status_code = ?, tcode = ?, nature_of_ticket = ?,
              ref_issue_no = ?, server = ?, priority = ?, title = ?, description = ?,
              project_id = ?, assignee_id = ?, module_name = ?, department = ?,
              closed_by = ?, closed_by_id = ?, closure_date = ?, target_fs_dt = ?, target_dev_dt = ?,
              target_prd_move = ?, fut_date = ?, uat_date = ?, uat_confirmed_by = ?, uat_confirmed_by_id = ?,
              tr_client = ?, issue_type = ?, request_task = ?, functional = ?, developer = ?,
              dev_status = ?, list_of_tr = ?, general_notes = ?, closure_remarks = ?,
              sla_hrs_left = ?, sla_due_at = ?, sla_paused_at = ?, sla_remaining_secs = ?,
              version = version + 1, updated_at = ?
            WHERE id = ? AND version = ?`
          )
          .run(
            next.issue_date, next.status, next.status_code, next.tcode, next.nature_of_ticket,
            next.ref_issue_no, next.server, next.priority, next.title, next.description,
            next.project_id, next.assignee_id, next.module_name, next.department,
            next.closed_by, next.closed_by_id || '', next.closure_date, next.target_fs_dt, next.target_dev_dt,
            next.target_prd_move, next.fut_date, next.uat_date, next.uat_confirmed_by, next.uat_confirmed_by_id || '',
            next.tr_client, next.issue_type, next.request_task, next.functional, next.developer,
            next.dev_status, next.list_of_tr, next.general_notes, next.closure_remarks,
            next.sla_hrs_left, next.sla_due_at || '', next.sla_paused_at || '', next.sla_remaining_secs ?? 0,
            now, id, existing.version
          );

        if (upd.changes === 0) {
          throw { status: 409, message: `${id} was concurrently modified. Synced latest.`, latest: this.getTicketById(id, actor) };
        }

        this.addAudit({
          actor: actor.name,
          actorId: actor.id,
          actorRole: actor.role,
          category: payload.status === 'Escalated' ? 'SLA' : 'Ticket',
          targetId: id,
          action: `${id}: ${changes.join(', ')}`,
        });
        this.bumpRevision();
      }
      return this.getTicketById(id, actor);
    });
  }

  addAttachment(id, payload, actor, fileBuffer = null) {
    if (actor.role === 'Admin' || actor.role === 'Director') {
      throw { status: 403, message: `Role ${actor.role} cannot attach documents.` };
    }
    const ticket = this.db.prepare('SELECT id, project_id, assignee_id FROM tickets WHERE id = ?').get(id);
    if (!ticket) throw { status: 404, message: `Ticket ${id} not found.` };

    const proj = this.db.prepare('SELECT client_id FROM projects WHERE id = ?').get(ticket.project_id);
    if (actor.role === 'Client' && proj?.client_id !== actor.id) {
      throw { status: 403, message: 'Access denied: cannot attach files to another organization ticket.' };
    }
    if (actor.role === 'Employee' && ticket.assignee_id !== actor.id) {
      throw { status: 403, message: 'Consultants can only attach evidence on their own assigned tickets.' };
    }

    const rawName = path.basename(String(payload.fileName || '').trim());
    if (!rawName) throw { status: 400, message: 'File name is required.' };
    const ext = path.extname(rawName).toLowerCase();
    if (!ALLOWED_ATTACHMENT_EXTS.has(ext)) {
      throw {
        status: 400,
        message: `File type "${ext || 'unknown'}" is not allowed. Allowed: ${[...ALLOWED_ATTACHMENT_EXTS].join(', ')}`,
      };
    }

    if (!fileBuffer || !Buffer.isBuffer(fileBuffer) || fileBuffer.length === 0) {
      throw { status: 400, message: 'A non-empty file upload binary is required.' };
    }
    if (fileBuffer.length > 5 * 1024 * 1024) {
      throw { status: 413, message: 'File exceeds maximum allowed 5 MB size.' };
    }
    const sigErr = validateAttachmentBinary(ext, fileBuffer);
    if (sigErr) {
      throw { status: 400, message: sigErr };
    }

    const attId = `ATT-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const storagePath = `${attId}_${rawName.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
    fs.writeFileSync(path.join(this.uploadsDir, storagePath), fileBuffer);
    const sizeBytes = fileBuffer.length;
    const sizeLabel =
      sizeBytes >= 1024 * 1024
        ? `${(sizeBytes / (1024 * 1024)).toFixed(1)} MB`
        : `${Math.max(1, Math.round(sizeBytes / 1024))} KB`;
    const safeMimeType = ATTACHMENT_MIME_BY_EXT[ext] || 'application/octet-stream';

    return this.tx(() => {
      const category = String(payload.category || 'General');
      this.db
        .prepare(
          `INSERT INTO ticket_attachments (
            id, ticket_id, category, file_name, size, storage_path, mime_type, size_bytes, uploaded_by, uploaded_by_id, uploaded_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          attId,
          id,
          category,
          rawName,
          sizeLabel,
          storagePath,
          safeMimeType,
          sizeBytes,
          actor.name,
          actor.id,
          todayStr()
        );
      this.db
        .prepare('UPDATE tickets SET version = version + 1, updated_at = ? WHERE id = ?')
        .run(new Date().toISOString(), id);
      this.addAudit({
        actor: actor.name,
        actorId: actor.id,
        actorRole: actor.role,
        category: 'Ticket',
        targetId: id,
        action: `Attached ${category} document (${rawName}) to ${id}`,
      });
      this.bumpRevision();
      return this.getTicketById(id, actor);
    });
  }

  addComment(id, payload, actor) {
    if (actor.role === 'Admin' || actor.role === 'Director') {
      throw { status: 403, message: `Role ${actor.role} cannot post ticket comments.` };
    }
    const ticket = this.db.prepare('SELECT id, project_id, assignee_id FROM tickets WHERE id = ?').get(id);
    if (!ticket) throw { status: 404, message: `Ticket ${id} not found.` };

    const proj = this.db.prepare('SELECT client_id FROM projects WHERE id = ?').get(ticket.project_id);
    if (actor.role === 'Client' && proj?.client_id !== actor.id) {
      throw { status: 403, message: 'Access denied: cannot comment on another organization ticket.' };
    }
    if (actor.role === 'Employee' && ticket.assignee_id !== actor.id) {
      throw { status: 403, message: 'Consultants can only comment on tickets assigned to them.' };
    }

    const text = String(payload.text || '').trim();
    if (!text) throw { status: 400, message: 'Comment text cannot be empty.' };
    if (text.length > 10000) {
      throw { status: 413, message: 'Comment text exceeds the 10,000-character limit.' };
    }

    return this.tx(() => {
      const isInternal = Boolean(payload.internal) && actor.role !== 'Client';
      const roleTag = isInternal
        ? 'internal'
        : actor.role === 'Client'
          ? 'client'
          : actor.role === 'Manager'
            ? 'mgr'
            : 'emp';
      const now = new Date().toISOString();

      this.db
        .prepare(
          'INSERT INTO ticket_comments (id, ticket_id, role, who, author_id, text, at_label, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
        )
        .run(`CM-${Date.now()}-${Math.floor(Math.random() * 1000)}`, id, roleTag, actor.name, actor.id, text, formatTimestampLabel(now), now);

      if (!isInternal) {
        const maxRow = this.db
          .prepare('SELECT COALESCE(MAX(serial_no), 0) AS mx FROM ticket_update_remarks WHERE ticket_id = ?')
          .get(id);
        this.db
          .prepare(
            'INSERT INTO ticket_update_remarks (ticket_id, serial_no, remark_date, user_id, author_id, remark) VALUES (?, ?, ?, ?, ?, ?)'
          )
          .run(id, (maxRow?.mx || 0) + 1, todayStr(), actor.name.toUpperCase().replace(/\s+/g, '_'), actor.id, text);
      }

      this.db.prepare('UPDATE tickets SET version = version + 1, updated_at = ? WHERE id = ?').run(now, id);

      this.addAudit({
        actor: actor.name,
        actorId: actor.id,
        actorRole: actor.role,
        category: 'Comment',
        targetId: id,
        action: `${isInternal ? 'Added internal note' : 'Commented'} on ${id}`,
      });
      this.bumpRevision();
      return this.getTicketById(id, actor);
    });
  }

  logHours(id, payload, actor) {
    if (actor.role === 'Admin' || actor.role === 'Director' || actor.role === 'Client') {
      throw { status: 403, message: `Role ${actor.role} cannot log effort hours.` };
    }
    const svcTime = this.getServiceItem('SVC-TIME-1', actor);
    if (svcTime && !svcTime.operateEnabled) {
      throw { status: 403, message: 'Weekly Effort Logging service is currently disabled by Admin.' };
    }

    const ticket = this.db.prepare('SELECT id, hrs, assignee_id FROM tickets WHERE id = ?').get(id);
    if (!ticket) throw { status: 404, message: `Ticket ${id} not found.` };
    if (actor.role === 'Employee' && ticket.assignee_id !== actor.id) {
      throw { status: 403, message: 'Consultants can only log effort on tickets assigned to them.' };
    }

    const hrs = Number(payload.hours);
    if (!Number.isFinite(hrs) || hrs < 0.1 || hrs > 24) {
      throw { status: 400, message: 'Hours must be between 0.1 and 24 per entry.' };
    }
    if (Math.abs(Math.round(hrs * 10) - hrs * 10) > 1e-6) {
      throw { status: 400, message: 'Hours must be in 0.1h increments (minimum 0.1h).' };
    }

    const dayPrefix = `${todayStr()}%`;
    const dailyRow = this.db
      .prepare('SELECT COALESCE(SUM(hours), 0) AS total FROM ticket_time_logs WHERE user_id = ? AND logged_at LIKE ?')
      .get(actor.id, dayPrefix);
    if ((dailyRow?.total || 0) + hrs > 24) {
      throw {
        status: 400,
        message: `Daily effort limit exceeded: ${dailyRow?.total || 0}h already logged today (max 24h/day).`,
      };
    }

    return this.tx(() => {
      const nextHrs = Math.round((ticket.hrs + hrs) * 10) / 10;
      const now = new Date().toISOString();

      this.db
        .prepare('INSERT INTO ticket_time_logs (ticket_id, user_id, hours, logged_by, logged_at) VALUES (?, ?, ?, ?, ?)')
        .run(id, actor.id, hrs, actor.name, now);

      this.db
        .prepare('UPDATE tickets SET hrs = ?, version = version + 1, updated_at = ? WHERE id = ?')
        .run(nextHrs, now, id);

      this.addAudit({
        actor: actor.name,
        actorId: actor.id,
        actorRole: actor.role,
        category: 'Timesheet',
        targetId: id,
        action: `Logged ${hrs}h on ${id} (total ${nextHrs}h)`,
      });
      this.bumpRevision();
      return this.getTicketById(id, actor);
    });
  }

  rateConsultant(id, payload, actor) {
    if (actor.role !== 'Client') {
      throw { status: 403, message: 'Only the owning Client organization can submit consultant ratings.' };
    }
    const ticket = this.db.prepare('SELECT * FROM tickets WHERE id = ?').get(id);
    if (!ticket) throw { status: 404, message: `Ticket ${id} not found.` };
    if (!ticket.assignee_id) {
      throw { status: 400, message: 'Cannot rate: no consultant is assigned to this ticket.' };
    }
    if (!['Resolved', 'Awaiting Confirmation', 'Closed'].includes(ticket.status)) {
      throw { status: 400, message: 'Consultant can only be rated once the ticket is Resolved, Awaiting Confirmation, or Closed.' };
    }

    const project = this.db.prepare('SELECT client_id FROM projects WHERE id = ?').get(ticket.project_id);
    if (!project || project.client_id !== actor.id) {
      throw { status: 403, message: 'You can only rate consultants on your own organization tickets.' };
    }

    const rating = Number(payload.rating);
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      throw { status: 400, message: 'Rating must be a whole integer between 1 and 5.' };
    }
    const comment = String(payload.comment || '').trim();

    return this.tx(() => {
      const now = new Date().toISOString();
      this.db
        .prepare(
          `UPDATE tickets SET
            consultant_rating = ?, rating_comment = ?, rated_by = ?, rated_at = ?,
            version = version + 1, updated_at = ?
           WHERE id = ?`
        )
        .run(rating, comment, actor.name, todayStr(), now, id);

      const consultant = this.db.prepare('SELECT name FROM users WHERE id = ?').get(ticket.assignee_id);
      this.addAudit({
        actor: actor.name,
        actorId: actor.id,
        actorRole: actor.role,
        category: 'Rating',
        targetId: id,
        action: `Rated ${consultant?.name || ticket.assignee_id} ${rating}/5 ★ on ${id}${comment ? ` — "${comment}"` : ''}`,
      });
      this.bumpRevision();
      return this.getTicketById(id, actor);
    });
  }

  checkUniqueIdentifierAcrossPortal(email, codeOrId, excludeUserId = null, excludeClientId = null) {
    if (email) {
      const uEmail = this.db
        .prepare('SELECT id FROM users WHERE lower(email) = lower(?) AND id != ?')
        .get(email, excludeUserId || '');
      const cEmail = this.db
        .prepare('SELECT id FROM clients WHERE lower(email) = lower(?) AND id != ?')
        .get(email, excludeClientId || '');
      if (uEmail || cEmail) {
        throw { status: 400, message: `Email ${email} already belongs to another account.` };
      }
    }
    if (codeOrId) {
      const uCode = this.db
        .prepare('SELECT id FROM users WHERE (upper(id) = upper(?) OR upper(employee_code) = upper(?)) AND id != ?')
        .get(codeOrId, codeOrId, excludeUserId || '');
      const cCode = this.db
        .prepare('SELECT id FROM clients WHERE (upper(code) = upper(?) OR upper(id) = upper(?)) AND id != ?')
        .get(codeOrId, codeOrId, excludeClientId || '');
      if (uCode || cCode) {
        throw { status: 400, message: `Identifier/code ${codeOrId} collides with an existing account.` };
      }
    }
  }

  resolveRoleAssignment(payload) {
    if (payload?.roleId) {
      const rd = this.db
        .prepare('SELECT id, name, base_role FROM role_definitions WHERE id = ?')
        .get(String(payload.roleId).trim());
      if (!rd) {
        throw { status: 400, message: `Invalid role definition "${payload.roleId}".` };
      }
      return { roleId: rd.id, roleName: rd.name, role: rd.base_role };
    }
    const rawRole = String(payload?.role || '').trim();
    if (!['Admin', 'Director', 'Manager', 'Employee'].includes(rawRole)) {
      const byName = rawRole
        ? this.db
            .prepare('SELECT id, name, base_role FROM role_definitions WHERE lower(name) = lower(?)')
            .get(rawRole)
        : null;
      if (byName) {
        return { roleId: byName.id, roleName: byName.name, role: byName.base_role };
      }
      throw { status: 400, message: `Invalid role "${payload?.role}". Allowed: Admin, Director, Manager, Employee.` };
    }
    const sysId = `ROLE-${rawRole.toUpperCase()}`;
    const sysRow = this.db.prepare('SELECT id, name, base_role FROM role_definitions WHERE id = ?').get(sysId);
    return {
      roleId: sysRow?.id || sysId,
      roleName: sysRow?.name || rawRole,
      role: rawRole,
    };
  }

  createUser(payload, actor) {
    const name = String(payload.name || '').trim();
    if (!name) throw { status: 400, message: 'User name is required.' };
    const { role, roleId, roleName } = this.resolveRoleAssignment(payload);

    const cap = Number(payload.cap ?? 40);
    if (!Number.isFinite(cap) || cap < 5 || cap > 80) {
      throw { status: 400, message: 'Weekly capacity must be between 5 and 80 hours.' };
    }

    const defaultRate = role === 'Director' ? 150 : role === 'Manager' ? 95 : 65;
    const hourlyCost = payload.hourlyCost !== undefined && payload.hourlyCost !== '' ? Number(payload.hourlyCost) : defaultRate;
    if (!Number.isFinite(hourlyCost) || hourlyCost < 0) {
      throw { status: 400, message: 'Hourly cost rate cannot be negative.' };
    }

    const email = String(payload.email || `${name.toLowerCase().replace(/\s+/g, '.')}@spoc.local`).trim();
    if (!EMAIL_REGEX.test(email)) {
      throw { status: 400, message: 'A valid corporate email address is required.' };
    }

    const doj = String(payload.dateOfJoining || todayStr()).trim();
    if (!isValidIsoDate(doj)) {
      throw { status: 400, message: 'Date of Joining must be a valid YYYY-MM-DD date.' };
    }

    if (payload.employeeCode) {
      this.checkUniqueIdentifierAcrossPortal(null, payload.employeeCode.trim(), null, null);
    }
    this.checkUniqueIdentifierAcrossPortal(email, null, null, null);

    let initialPassword = payload.password !== undefined ? String(payload.password) : '';
    if (initialPassword) {
      if (initialPassword.length < 8 || initialPassword === 'password123') {
        throw { status: 400, message: 'Initial password must be at least 8 characters and cannot use the retired default.' };
      }
    } else {
      initialPassword = generateTemporaryPassword();
    }

    return this.tx(() => {
      const seq = this.nextSeq('user');
      const prefix = role === 'Admin' ? 'A' : role === 'Director' ? 'D' : role === 'Manager' ? 'M' : 'E';
      const id = `${prefix}${seq}`;
      const colors = ['#2563EB', '#0284c7', '#10b981', '#4f46e5', '#15803d', '#0f766e'];
      const color = payload.color || colors[seq % colors.length];
      const now = new Date().toISOString();

      const employeeCode = String(payload.employeeCode || `#SGN_${400 + seq * 7}`).trim();
      const designation = String(
        payload.designation ||
          (role === 'Director'
            ? 'Executive Director — SAP Practice'
            : role === 'Manager'
              ? 'Senior Project Manager'
              : role === 'Admin'
                ? 'System Governance Admin'
                : 'SAP Functional & ABAP Consultant')
      ).trim();
      const primaryModule = String(payload.primaryModule || 'ABAP').trim() || 'ABAP';
      const cloudType = String(payload.cloudType || 'N/A').trim() || 'N/A';
      const sapExperience = String(payload.sapExperience || 'L3').trim() || 'L3';
      const deliveryMode = payload.deliveryMode === 'Onshore' ? 'Onshore' : 'Offshore';
      let reportingToId = payload.reportingToId || null;
      if (!reportingToId && role === 'Employee') {
        const mgr = this.db.prepare("SELECT id FROM users WHERE role = 'Manager' AND active = 1 ORDER BY rowid ASC LIMIT 1").get();
        reportingToId = mgr?.id || null;
      }

      this.db
        .prepare(
          `INSERT INTO users (
            id, name, email, password_hash, department, role, role_id, color, cap, hourly_cost,
            employee_code, designation, primary_module, cloud_type, sap_experience,
            primary_skillset, secondary_skillset, location, delivery_mode, reporting_to_id, date_of_joining,
            token_version, must_change_password, active, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, 1, ?, ?)`
        )
        .run(
          id,
          name,
          email,
          hashPassword(initialPassword),
          String(payload.department || (role === 'Director' ? 'Executive Management' : 'SAP Delivery')),
          role,
          roleId,
          color,
          cap,
          hourlyCost,
          employeeCode,
          designation,
          primaryModule,
          cloudType,
          sapExperience,
          String(payload.primarySkillset || `${primaryModule} Configuration & Support`).trim(),
          String(payload.secondarySkillset || 'SAP Fiori, Workflow').trim(),
          String(payload.location || 'Delhi').trim() || 'Delhi',
          deliveryMode,
          reportingToId,
          doj,
          now,
          now
        );

      this.addAudit({
        actor: actor?.name || 'Admin',
        actorId: actor?.id || '',
        actorRole: actor?.role || 'Admin',
        category: 'User',
        targetId: id,
        action: `Created ${roleName} user ${name} (${employeeCode} · ${primaryModule} · ${cap}h/wk; temporary password issued)`,
      });
      this.bumpRevision();
      return {
        user: this.getState(actor).users.find((u) => u.id === id),
        temporaryPassword: initialPassword,
      };
    });
  }

  updateUser(id, payload, actor) {
    const user = this.db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    if (!user) throw { status: 404, message: 'User not found.' };

    const nextRoleAssignment =
      payload.roleId !== undefined || payload.role !== undefined
        ? this.resolveRoleAssignment(payload)
        : null;

    if (actor && actor.id === id) {
      if (payload.active === false) {
        throw { status: 400, message: 'You cannot deactivate your own active Admin account.' };
      }
      if (nextRoleAssignment && nextRoleAssignment.role !== user.role) {
        throw { status: 400, message: 'You cannot demote or change your own active Admin role.' };
      }
    }

    const activeAdminCount =
      this.db.prepare("SELECT COUNT(*) AS cnt FROM users WHERE role = 'Admin' AND active = 1").get()?.cnt || 0;
    if (user.role === 'Admin' && user.active) {
      const losingAdmin = payload.active === false || (nextRoleAssignment !== null && nextRoleAssignment.role !== 'Admin');
      if (losingAdmin && activeAdminCount <= 1) {
        throw { status: 400, message: 'Cannot deactivate or demote the last active Administrator.' };
      }
    }

    return this.tx(() => {
      const changes = [];
      let {
        name,
        email,
        role,
        role_id,
        cap,
        active,
        department,
        hourly_cost,
        employee_code,
        designation,
        primary_module,
        cloud_type,
        sap_experience,
        primary_skillset,
        secondary_skillset,
        location,
        delivery_mode,
        reporting_to_id,
        date_of_joining,
        token_version,
      } = user;

      if (payload.name !== undefined) {
        const next = String(payload.name).trim();
        if (!next) throw { status: 400, message: 'Name cannot be empty.' };
        if (next !== name) {
          name = next;
          changes.push(`name → ${next}`);
        }
      }
      if (payload.email !== undefined && payload.email.trim() !== email) {
        const nextEmail = String(payload.email).trim();
        if (!EMAIL_REGEX.test(nextEmail)) throw { status: 400, message: 'Invalid email address.' };
        this.checkUniqueIdentifierAcrossPortal(nextEmail, null, id, null);
        email = nextEmail;
        changes.push('email updated');
      }
      if (payload.department !== undefined && payload.department !== department) {
        department = String(payload.department);
        changes.push('department updated');
      }
      if (nextRoleAssignment) {
        if (nextRoleAssignment.role !== role || nextRoleAssignment.roleId !== (role_id || `ROLE-${role.toUpperCase()}`)) {
          const prevLabel = role;
          role = nextRoleAssignment.role;
          role_id = nextRoleAssignment.roleId;
          changes.push(`role ${prevLabel} → ${nextRoleAssignment.roleName}`);
        }
      }
      if (payload.cap !== undefined) {
        const nextCap = Number(payload.cap);
        if (!Number.isFinite(nextCap) || nextCap < 5 || nextCap > 80) {
          throw { status: 400, message: 'Weekly capacity must be between 5 and 80 hours.' };
        }
        if (nextCap !== cap) {
          cap = nextCap;
          changes.push(`capacity → ${nextCap}h`);
        }
      }
      if (payload.hourlyCost !== undefined) {
        const nextCost = Number(payload.hourlyCost);
        if (!Number.isFinite(nextCost) || nextCost < 0) {
          throw { status: 400, message: 'Hourly cost rate cannot be negative.' };
        }
        if (nextCost !== hourly_cost) {
          hourly_cost = nextCost;
          changes.push(`cost rate updated`);
        }
      }

      const strUpdates = [
        ['employeeCode', 'employee_code'],
        ['designation', 'designation'],
        ['primaryModule', 'primary_module'],
        ['cloudType', 'cloud_type'],
        ['sapExperience', 'sap_experience'],
        ['primarySkillset', 'primary_skillset'],
        ['secondarySkillset', 'secondary_skillset'],
        ['location', 'location'],
        ['dateOfJoining', 'date_of_joining'],
      ];
      const fieldState = {
        employee_code: employee_code || '',
        designation: designation || '',
        primary_module: primary_module || 'ABAP',
        cloud_type: cloud_type || 'N/A',
        sap_experience: sap_experience || 'L3',
        primary_skillset: primary_skillset || '',
        secondary_skillset: secondary_skillset || '',
        location: location || 'Delhi',
        date_of_joining: date_of_joining || '',
      };
      for (const [jsKey, dbCol] of strUpdates) {
        if (payload[jsKey] !== undefined && String(payload[jsKey]).trim() !== String(fieldState[dbCol])) {
          const val = String(payload[jsKey]).trim();
          if (jsKey === 'employeeCode' && val) this.checkUniqueIdentifierAcrossPortal(null, val, id, null);
          if (jsKey === 'dateOfJoining' && val && !isValidIsoDate(val)) {
            throw { status: 400, message: 'Date of Joining must be YYYY-MM-DD.' };
          }
          fieldState[dbCol] = val;
          changes.push(`${jsKey} updated`);
        }
      }
      if (payload.deliveryMode !== undefined) {
        if (!['Onshore', 'Offshore'].includes(payload.deliveryMode)) {
          throw { status: 400, message: 'Delivery mode must be Onshore or Offshore.' };
        }
        if (payload.deliveryMode !== delivery_mode) {
          delivery_mode = payload.deliveryMode;
          changes.push(`mode → ${delivery_mode}`);
        }
      }
      if (payload.reportingToId !== undefined && (payload.reportingToId || null) !== (reporting_to_id || null)) {
        reporting_to_id = payload.reportingToId || null;
        changes.push('reporting manager updated');
      }

      if (payload.active !== undefined && (payload.active ? 1 : 0) !== active) {
        active = payload.active ? 1 : 0;
        if (!active) token_version = (token_version ?? 1) + 1;
        changes.push(active ? 'reactivated' : 'deactivated (soft)');
      }

      if (changes.length > 0) {
        this.db
          .prepare(
            `UPDATE users SET
              name = ?, email = ?, department = ?, role = ?, role_id = ?, cap = ?, hourly_cost = ?,
              employee_code = ?, designation = ?, primary_module = ?, cloud_type = ?, sap_experience = ?,
              primary_skillset = ?, secondary_skillset = ?, location = ?, delivery_mode = ?, reporting_to_id = ?, date_of_joining = ?,
              token_version = ?, active = ?, updated_at = ?
             WHERE id = ?`
          )
          .run(
            name,
            email,
            department,
            role,
            role_id || `ROLE-${role.toUpperCase()}`,
            cap,
            hourly_cost ?? 65,
            fieldState.employee_code,
            fieldState.designation,
            fieldState.primary_module,
            fieldState.cloud_type,
            fieldState.sap_experience,
            fieldState.primary_skillset,
            fieldState.secondary_skillset,
            fieldState.location,
            delivery_mode || 'Offshore',
            reporting_to_id || null,
            fieldState.date_of_joining,
            token_version ?? 1,
            active,
            new Date().toISOString(),
            id
          );

        this.addAudit({
          actor: actor?.name || 'Admin',
          actorId: actor?.id || '',
          actorRole: actor?.role || 'Admin',
          category: 'User',
          targetId: id,
          action: `Updated ${name}: ${changes.join(', ')}`,
        });
        this.bumpRevision();
      }
      return this.getState(actor).users.find((u) => u.id === id);
    });
  }

  resetUserPassword(id, actor) {
    const user = this.db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    if (!user) throw { status: 404, message: 'User not found.' };
    if (actor && actor.id === id) {
      throw { status: 400, message: 'Use Change Password in your account menu to update your own active password.' };
    }

    const tempPassword = generateTemporaryPassword();
    return this.tx(() => {
      const now = new Date().toISOString();
      this.db
        .prepare('UPDATE users SET password_hash = ?, must_change_password = 1, token_version = token_version + 1, updated_at = ? WHERE id = ?')
        .run(hashPassword(tempPassword), now, id);

      this.addAudit({
        actor: actor?.name || 'Admin',
        actorId: actor?.id || '',
        actorRole: actor?.role || 'Admin',
        category: 'Security',
        targetId: id,
        action: `Generated one-time temporary password (forced change on next login) for ${user.name} (${user.email})`,
      });
      this.bumpRevision();
      return {
        user: this.getState(actor).users.find((u) => u.id === id),
        temporaryPassword: tempPassword,
      };
    });
  }

  createClient(payload, actor) {
    const name = String(payload.name || '').trim();
    const company = String(payload.company || '').trim();
    const code = String(payload.code || '').trim().toUpperCase();
    const email = String(payload.email || '').trim();
    if (!name || !company || !code || !email) {
      throw { status: 400, message: 'Name, company, code, and email are required.' };
    }
    if (!CLIENT_CODE_REGEX.test(code)) {
      throw { status: 400, message: 'Company code must be 3–20 alphanumeric characters (- or _ allowed).' };
    }
    if (!EMAIL_REGEX.test(email)) {
      throw { status: 400, message: 'A valid client contact email address is required.' };
    }

    this.checkUniqueIdentifierAcrossPortal(email, code, null, null);

    const contacts = Array.isArray(payload.contacts) && payload.contacts.length
      ? payload.contacts.filter((ct) => ct?.name?.trim() && ct?.email?.trim())
      : [{ id: `CC-${Date.now()}`, name, email, role: 'Process Owner', isPrimary: true }];

    if (contacts.length === 0) {
      throw { status: 400, message: 'Client organization requires at least one contact person.' };
    }
    if (!contacts.some((c) => c.isPrimary)) contacts[0].isPrimary = true;
    let seenPrimary = false;
    for (const ct of contacts) {
      if (!EMAIL_REGEX.test(String(ct.email).trim())) {
        throw { status: 400, message: `Invalid email address on contact "${ct.name}".` };
      }
      if (ct.isPrimary) {
        if (seenPrimary) ct.isPrimary = false;
        seenPrimary = true;
      }
    }

    let initialPassword = payload.password !== undefined ? String(payload.password) : '';
    if (initialPassword) {
      if (initialPassword.length < 8 || initialPassword === 'password123') {
        throw { status: 400, message: 'Initial password must be at least 8 characters and cannot use the retired default.' };
      }
    } else {
      initialPassword = generateTemporaryPassword();
    }

    return this.tx(() => {
      const id = `C${this.nextSeq('client')}`;
      const now = new Date().toISOString();
      const active = payload.active !== undefined ? (payload.active ? 1 : 0) : 1;

      this.db
        .prepare(
          `INSERT INTO clients (id, name, company, code, email, password_hash, token_version, must_change_password, active, password_last_reset, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, 1, 1, ?, ?, ?, ?)`
        )
        .run(id, name, company, code, email, hashPassword(initialPassword), active, now, now, now);

      const insContact = this.db.prepare(
        'INSERT INTO client_contacts (id, client_id, name, email, role, is_primary) VALUES (?, ?, ?, ?, ?, ?)'
      );
      for (const ct of contacts) {
        insContact.run(
          ct.id || `CC-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          id,
          ct.name.trim(),
          ct.email.trim(),
          ct.role || 'Contact User',
          ct.isPrimary ? 1 : 0
        );
      }

      this.addAudit({
        actor: actor?.name || 'Admin',
        actorId: actor?.id || '',
        actorRole: actor?.role || 'Admin',
        category: 'Client',
        targetId: id,
        action: `Created client ${company} (${code}) with ${contacts.length} contact(s); temporary password issued`,
      });
      this.bumpRevision();
      return {
        client: this.getState(actor).clients.find((c) => c.id === id),
        temporaryPassword: initialPassword,
      };
    });
  }

  updateClient(id, payload, actor) {
    const client = this.db.prepare('SELECT * FROM clients WHERE id = ?').get(id);
    if (!client) throw { status: 404, message: 'Client not found.' };

    return this.tx(() => {
      const changes = [];
      let { name, company, code, email, active, token_version } = client;

      if (payload.name !== undefined && payload.name.trim() && payload.name.trim() !== name) {
        name = payload.name.trim();
        changes.push('name');
      }
      if (payload.company !== undefined && payload.company.trim() && payload.company.trim() !== company) {
        company = payload.company.trim();
        changes.push('company');
      }
      if (payload.code !== undefined && payload.code.trim()) {
        const nextCode = payload.code.trim().toUpperCase();
        if (!CLIENT_CODE_REGEX.test(nextCode)) {
          throw { status: 400, message: 'Company code must be 3–20 alphanumeric characters.' };
        }
        if (nextCode !== code) {
          this.checkUniqueIdentifierAcrossPortal(null, nextCode, null, id);
          code = nextCode;
          changes.push(`code → ${nextCode}`);
        }
      }
      if (payload.email !== undefined && payload.email.trim() && payload.email.trim() !== email) {
        const nextEmail = payload.email.trim();
        if (!EMAIL_REGEX.test(nextEmail)) throw { status: 400, message: 'Invalid client email.' };
        this.checkUniqueIdentifierAcrossPortal(nextEmail, null, null, id);
        email = nextEmail;
        changes.push('email');
      }
      if (payload.active !== undefined && (payload.active ? 1 : 0) !== active) {
        active = payload.active ? 1 : 0;
        if (!active) token_version = (token_version ?? 1) + 1;
        changes.push(active ? 'reactivated' : 'suspended');
      }

      if (Array.isArray(payload.contacts)) {
        const valid = payload.contacts.filter((c) => c?.name?.trim() && c?.email?.trim());
        if (valid.length === 0) {
          throw { status: 400, message: 'At least one primary client contact is required.' };
        }
        let hasPrimary = false;
        for (const ct of valid) {
          if (!EMAIL_REGEX.test(ct.email.trim())) {
            throw { status: 400, message: `Invalid contact email "${ct.email}".` };
          }
          if (ct.isPrimary) {
            if (hasPrimary) ct.isPrimary = false;
            hasPrimary = true;
          }
        }
        if (!hasPrimary) valid[0].isPrimary = true;

        this.db.prepare('DELETE FROM client_contacts WHERE client_id = ?').run(id);
        const insContact = this.db.prepare(
          'INSERT INTO client_contacts (id, client_id, name, email, role, is_primary) VALUES (?, ?, ?, ?, ?, ?)'
        );
        for (const ct of valid) {
          insContact.run(
            ct.id || `CC-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
            id,
            ct.name.trim(),
            ct.email.trim(),
            ct.role || 'Contact User',
            ct.isPrimary ? 1 : 0
          );
        }
        changes.push(`contacts (${valid.length})`);
      }

      if (changes.length > 0) {
        this.db
          .prepare('UPDATE clients SET name = ?, company = ?, code = ?, email = ?, token_version = ?, active = ?, updated_at = ? WHERE id = ?')
          .run(name, company, code, email, token_version ?? 1, active, new Date().toISOString(), id);

        this.addAudit({
          actor: actor?.name || 'Admin',
          actorId: actor?.id || '',
          actorRole: actor?.role || 'Admin',
          category: 'Client',
          targetId: id,
          action: `Updated client ${company}: ${changes.join(', ')}`,
        });
        this.bumpRevision();
      }
      return this.getState(actor).clients.find((c) => c.id === id);
    });
  }

  resetClientPassword(id, actor) {
    const client = this.db.prepare('SELECT * FROM clients WHERE id = ?').get(id);
    if (!client) throw { status: 404, message: 'Client not found.' };

    const tempPassword = generateTemporaryPassword();
    return this.tx(() => {
      const now = new Date().toISOString();
      this.db
        .prepare('UPDATE clients SET password_hash = ?, must_change_password = 1, token_version = token_version + 1, password_last_reset = ?, updated_at = ? WHERE id = ?')
        .run(hashPassword(tempPassword), now, now, id);

      this.addAudit({
        actor: actor?.name || 'Admin',
        actorId: actor?.id || '',
        actorRole: actor?.role || 'Admin',
        category: 'Security',
        targetId: id,
        action: `Generated one-time temporary password (forced change on next login) for ${client.company} (${client.code})`,
      });
      this.bumpRevision();
      return {
        client: this.getState(actor).clients.find((c) => c.id === id),
        temporaryPassword: tempPassword,
      };
    });
  }

  createProject(payload, actor) {
    const name = String(payload.name || '').trim();
    const code = String(payload.code || '').trim();
    if (!name || !code) throw { status: 400, message: 'Project name and code are required.' };

    const dup = this.db.prepare('SELECT id FROM projects WHERE lower(code) = lower(?)').get(code);
    if (dup) throw { status: 400, message: `Project code ${code} already exists.` };

    const clientId = payload.client;
    const clientRow = clientId ? this.db.prepare('SELECT id, active FROM clients WHERE id = ?').get(clientId) : null;
    if (!clientRow) throw { status: 400, message: 'A valid Client organization is required.' };

    const mgrId = payload.mgr || (actor?.role === 'Manager' ? actor.id : null);
    const mgrRow = mgrId
      ? this.db.prepare("SELECT id FROM users WHERE id = ? AND active = 1 AND role = 'Manager'").get(mgrId)
      : null;
    if (!mgrRow) throw { status: 400, message: 'Lead Manager must be an active user with role Manager.' };

    const status = payload.status || 'Active';
    if (!ALLOWED_PROJECT_STATUSES.includes(status)) {
      throw { status: 400, message: `Invalid project status "${status}".` };
    }
    const type = payload.type || 'Implementation';
    if (!ALLOWED_PROJECT_TYPES.includes(type)) {
      throw { status: 400, message: `Invalid project type "${type}".` };
    }

    const budget = payload.budget !== undefined ? Number(payload.budget) : 25000;
    const hourlyRate = payload.hourlyRate !== undefined ? Number(payload.hourlyRate) : 110;
    if (!Number.isFinite(budget) || budget < 0) throw { status: 400, message: 'Project budget cannot be negative.' };
    if (!Number.isFinite(hourlyRate) || hourlyRate < 0) throw { status: 400, message: 'Hourly rate cannot be negative.' };

    const team = Array.isArray(payload.team) ? [...new Set(payload.team)] : [];
    for (const uid of team) {
      const emp = this.db.prepare("SELECT id, name, cap FROM users WHERE id = ? AND active = 1 AND role = 'Employee'").get(uid);
      if (!emp) {
        throw { status: 400, message: `Team member "${uid}" must be an active Employee consultant.` };
      }
      if (status !== 'Completed') {
        const allocated = this.getAllocatedHoursForConsultant(emp.id);
        if (allocated + 8 > emp.cap) {
          throw {
            status: 400,
            message: `${emp.name} does not have 8h/wk free capacity (${allocated}h of ${emp.cap}h already allocated). Use an Allocation Request or adjust workload.`,
          };
        }
      }
    }

    return this.tx(() => {
      const id = `P${this.nextSeq('project')}`;
      const now = new Date().toISOString();

      this.db
        .prepare(
          'INSERT INTO projects (id, name, code, client_id, manager_id, status, type, budget, hourly_rate, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        )
        .run(id, name, code, clientRow.id, mgrRow.id, status, type, budget, hourlyRate, now);

      const insMem = this.db.prepare('INSERT INTO project_members (project_id, user_id, allocated_hours, assigned_at) VALUES (?, ?, 8, ?)');
      for (const uid of team) insMem.run(id, uid, now);

      this.addAudit({
        actor: actor?.name || 'Manager',
        actorId: actor?.id || '',
        actorRole: actor?.role || 'Manager',
        category: 'Project',
        targetId: id,
        action: `Created project ${name} (${code}) with ${team.length} member(s)`,
      });
      this.bumpRevision();
      return this.getState(actor).projects.find((p) => p.id === id);
    });
  }

  updateProject(id, payload, actor) {
    const project = this.db.prepare('SELECT * FROM projects WHERE id = ?').get(id);
    if (!project) throw { status: 404, message: 'Project not found.' };

    // Segregation of Duties (WF-03, NEG-38): Only Lead Manager or Admin can update project
    if (actor.role === 'Manager' && project.manager_id !== actor.id) {
      throw { status: 403, message: 'Only the assigned Lead Manager or an Admin can edit this project.' };
    }

    return this.tx(() => {
      const changes = [];
      let { name, code, client_id, manager_id, status, type, budget, hourly_rate } = project;

      if (payload.name !== undefined && payload.name.trim() && payload.name.trim() !== name) {
        name = payload.name.trim();
        changes.push(`name → ${name}`);
      }
      if (payload.code !== undefined && payload.code.trim() && payload.code.trim() !== code) {
        const dup = this.db.prepare('SELECT id FROM projects WHERE id != ? AND lower(code) = lower(?)').get(id, payload.code.trim());
        if (dup) throw { status: 400, message: `Project code ${payload.code.trim()} already exists.` };
        code = payload.code.trim();
        changes.push(`code → ${code}`);
      }
      if (payload.client !== undefined && payload.client !== client_id) {
        const cl = this.db.prepare('SELECT id FROM clients WHERE id = ?').get(payload.client);
        if (!cl) throw { status: 400, message: 'Client does not exist.' };
        client_id = payload.client;
        changes.push('client changed');
      }
      if (payload.mgr !== undefined && payload.mgr !== manager_id) {
        const mg = this.db.prepare("SELECT id FROM users WHERE id = ? AND active = 1 AND role = 'Manager'").get(payload.mgr);
        if (!mg) throw { status: 400, message: 'Lead Manager must be an active Manager.' };
        manager_id = payload.mgr;
        changes.push('lead manager changed');
      }
      if (payload.type !== undefined && payload.type !== type) {
        if (!ALLOWED_PROJECT_TYPES.includes(payload.type)) throw { status: 400, message: `Invalid project type "${payload.type}".` };
        type = payload.type;
        changes.push(`type → ${type}`);
      }
      if (payload.status !== undefined && payload.status !== status) {
        if (!ALLOWED_PROJECT_STATUSES.includes(payload.status)) throw { status: 400, message: `Invalid project status "${payload.status}".` };
        status = payload.status;
        changes.push(`status → ${status}`);
      }
      if (payload.budget !== undefined) {
        const nextBudget = Number(payload.budget);
        if (!Number.isFinite(nextBudget) || nextBudget < 0) throw { status: 400, message: 'Budget cannot be negative.' };
        if (nextBudget !== budget) {
          budget = nextBudget;
          changes.push(`budget updated`);
        }
      }
      if (payload.hourlyRate !== undefined) {
        const nextRate = Number(payload.hourlyRate);
        if (!Number.isFinite(nextRate) || nextRate < 0) throw { status: 400, message: 'Hourly rate cannot be negative.' };
        if (nextRate !== hourly_rate) {
          hourly_rate = nextRate;
          changes.push(`rate updated`);
        }
      }
      if (Array.isArray(payload.team)) {
        const uniqueTeam = [...new Set(payload.team)];
        const existingAlloc = new Map(
          this.db.prepare('SELECT user_id, allocated_hours FROM project_members WHERE project_id = ?').all(id).map((r) => [r.user_id, r.allocated_hours])
        );
        for (const uid of uniqueTeam) {
          const emp = this.db.prepare("SELECT id, name, cap FROM users WHERE id = ? AND active = 1 AND role = 'Employee'").get(uid);
          if (!emp) throw { status: 400, message: `Team member "${uid}" must be an active Employee.` };
          if (!existingAlloc.has(uid) && status !== 'Completed') {
            const allocatedOther = this.db
              .prepare(
                `SELECT COALESCE(SUM(pm.allocated_hours), 0) AS alloc_hrs
                 FROM project_members pm
                 JOIN projects p ON p.id = pm.project_id
                 WHERE pm.user_id = ? AND p.status != 'Completed' AND pm.project_id != ?`
              )
              .get(emp.id, id)?.alloc_hrs || 0;
            if (allocatedOther + 8 > emp.cap) {
              throw {
                status: 400,
                message: `Cannot add ${emp.name}: requires 8h/wk free capacity (${allocatedOther}h of ${emp.cap}h already allocated).`,
              };
            }
          }
        }
        this.db.prepare('DELETE FROM project_members WHERE project_id = ?').run(id);
        const insMem = this.db.prepare('INSERT INTO project_members (project_id, user_id, allocated_hours, assigned_at) VALUES (?, ?, ?, ?)');
        const now = new Date().toISOString();
        for (const uid of uniqueTeam) insMem.run(id, uid, existingAlloc.get(uid) ?? 8, now);
        changes.push(`team (${uniqueTeam.length} members)`);
      }

      if (changes.length > 0) {
        this.db
          .prepare('UPDATE projects SET name = ?, code = ?, client_id = ?, manager_id = ?, status = ?, type = ?, budget = ?, hourly_rate = ? WHERE id = ?')
          .run(name, code, client_id, manager_id, status, type, budget ?? 25000, hourly_rate ?? 110, id);

        this.addAudit({
          actor: actor?.name || 'Manager',
          actorId: actor?.id || '',
          actorRole: actor?.role || 'Manager',
          category: 'Project',
          targetId: id,
          action: `Updated project ${name}: ${changes.join(', ')}`,
        });
        this.bumpRevision();
      }
      return this.getState(actor).projects.find((p) => p.id === id);
    });
  }

  getAllocatedHoursForConsultant(userId) {
    const row = this.db
      .prepare(
        `SELECT COALESCE(SUM(pm.allocated_hours), 0) AS alloc_hrs
         FROM project_members pm
         JOIN projects p ON p.id = pm.project_id
         WHERE pm.user_id = ? AND p.status != 'Completed'`
      )
      .get(userId);
    return Number(row?.alloc_hrs || 0);
  }

  createAllocationRequest(payload, actor) {
    const svcAlloc = this.getServiceItem('SVC-PRJ-2', actor);
    if (svcAlloc && !svcAlloc.operateEnabled) {
      throw { status: 403, message: 'Allocation Tree & Bandwidth service is currently disabled by Admin.' };
    }

    const project = this.db.prepare('SELECT id, name, status FROM projects WHERE id = ?').get(payload.projectId);
    if (!project) throw { status: 400, message: 'Valid target project is required.' };
    if (project.status === 'Completed') throw { status: 400, message: 'Cannot allocate resources to a Completed project.' };

    const consultant = this.db
      .prepare("SELECT id, name, cap, role FROM users WHERE id = ? AND active = 1 AND role = 'Employee'")
      .get(payload.consultantId);
    if (!consultant) {
      throw { status: 400, message: 'Consultant must be an active Employee.' };
    }

    const already = this.db
      .prepare('SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ?')
      .get(project.id, consultant.id);
    if (already) {
      throw { status: 400, message: `${consultant.name} is already allocated to ${project.name}.` };
    }

    const hours = Number(payload.hours);
    if (!Number.isInteger(hours) || hours < 2 || hours > 40) {
      throw { status: 400, message: 'Requested allocation must be between 2 and 40 hours/week.' };
    }
    const existingAlloc = this.getAllocatedHoursForConsultant(consultant.id);
    const freeHrs = Math.max(0, consultant.cap - existingAlloc);
    if (hours > freeHrs) {
      throw {
        status: 400,
        message: `Requested ${hours}h/wk exceeds ${consultant.name}'s available capacity (${freeHrs}h free of ${consultant.cap}h cap).`,
      };
    }

    return this.tx(() => {
      const id = `AL-${this.nextSeq('alloc')}`;
      const reason = String(payload.reason || '').trim() || `Support bandwidth requested for ${project.name}`;
      const now = new Date().toISOString();

      this.db
        .prepare(
          `INSERT INTO allocation_requests (
            id, project_id, consultant_id, requested_by_id, requested_by_name,
            hours, reason, status, created_at_label, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 'Pending', ?, ?)`
        )
        .run(id, project.id, consultant.id, actor.id, actor.name, hours, reason, formatTimestampLabel(now), now);

      this.addAudit({
        actor: actor.name,
        actorId: actor.id,
        actorRole: actor.role,
        category: 'Allocation',
        targetId: id,
        action: `Requested ${hours}h/wk from ${consultant.name} for ${project.name}`,
      });
      this.bumpRevision();
      return this.getState(actor).allocationRequests.find((a) => a.id === id);
    });
  }

  resolveAllocationRequest(id, payload, actor) {
    const reqItem = this.db.prepare('SELECT * FROM allocation_requests WHERE id = ?').get(id);
    if (!reqItem) throw { status: 404, message: 'Allocation request not found.' };
    if (reqItem.status !== 'Pending') {
      throw { status: 400, message: `Request ${id} is already ${reqItem.status}.` };
    }
    // SoD (WF-03, NEG-63): Requester cannot approve their own allocation request
    if (reqItem.requested_by_id === actor.id && payload.status === 'Approved') {
      throw { status: 403, message: 'Segregation of duties: you cannot approve your own allocation request.' };
    }

    return this.tx(() => {
      const decision = payload.status === 'Approved' ? 'Approved' : 'Declined';
      const resolver = actor.name;
      const consultant = this.db.prepare('SELECT id, name, cap, role, active FROM users WHERE id = ?').get(reqItem.consultant_id);
      const project = this.db.prepare('SELECT name, status FROM projects WHERE id = ?').get(reqItem.project_id);

      if (decision === 'Approved') {
        if (!consultant || !consultant.active || consultant.role !== 'Employee') {
          throw { status: 400, message: 'Target consultant is no longer an active Employee.' };
        }
        if (!project || project.status === 'Completed') {
          throw { status: 400, message: 'Cannot approve allocation onto a missing or Completed project.' };
        }
        const currentAllocOther =
          this.db
            .prepare(
              `SELECT COALESCE(SUM(pm.allocated_hours), 0) AS alloc_hrs
               FROM project_members pm
               JOIN projects p ON p.id = pm.project_id
               WHERE pm.user_id = ? AND p.status != 'Completed' AND pm.project_id != ?`
            )
            .get(reqItem.consultant_id, reqItem.project_id)?.alloc_hrs || 0;
        if (currentAllocOther + reqItem.hours > consultant.cap) {
          throw {
            status: 400,
            message: `Cannot approve ${reqItem.hours}h/wk: ${consultant.name} already has ${currentAllocOther}h allocated of ${consultant.cap}h/wk capacity.`,
          };
        }

        this.db
          .prepare(
            `INSERT INTO project_members (project_id, user_id, allocated_hours, assigned_at)
             VALUES (?, ?, ?, ?)
             ON CONFLICT(project_id, user_id) DO UPDATE SET allocated_hours = excluded.allocated_hours`
          )
          .run(reqItem.project_id, reqItem.consultant_id, reqItem.hours, new Date().toISOString());
      }

      this.db
        .prepare('UPDATE allocation_requests SET status = ?, resolved_by = ? WHERE id = ?')
        .run(decision, resolver, id);

      this.addAudit({
        actor: resolver,
        actorId: actor.id,
        actorRole: actor.role,
        category: 'Allocation',
        targetId: id,
        action: `${decision} bandwidth request (${reqItem.hours}h/wk) for ${consultant?.name || reqItem.consultant_id} → ${project?.name || reqItem.project_id}`,
      });
      this.bumpRevision();
      return this.getState(actor).allocationRequests.find((a) => a.id === id);
    });
  }

  updateSettings(payload, actor) {
    const current = this.db.prepare('SELECT theme_id, currency FROM portal_settings WHERE id = 1').get();
    if (payload.themeId !== undefined && !ALLOWED_THEMES.includes(payload.themeId)) {
      throw { status: 400, message: `Unknown portal theme "${payload.themeId}". Allowed: ${ALLOWED_THEMES.join(', ')}.` };
    }
    if (payload.currency !== undefined && !ALLOWED_CURRENCIES.includes(payload.currency)) {
      throw { status: 400, message: `Unsupported currency "${payload.currency}". Allowed: ${ALLOWED_CURRENCIES.join(', ')}.` };
    }

    const nextTheme = payload.themeId || current?.theme_id || 'sgn-royal';
    const nextCurrency = payload.currency || current?.currency || 'INR';

    if (nextTheme !== current?.theme_id || nextCurrency !== current?.currency) {
      this.tx(() => {
        this.db
          .prepare('UPDATE portal_settings SET theme_id = ?, currency = ?, updated_at = ? WHERE id = 1')
          .run(nextTheme, nextCurrency, new Date().toISOString());
        this.addAudit({
          actor: actor?.name || 'Admin',
          actorId: actor?.id || '',
          actorRole: actor?.role || 'Admin',
          category: 'Branding',
          targetId: 'PORTAL',
          action: `Updated portal settings (theme → ${nextTheme}, currency → ${nextCurrency})`,
        });
        this.bumpRevision();
      });
    }
    return this.getState(actor).settings;
  }

  updateServiceConfig(id, payload, actor) {
    const item = this.db.prepare('SELECT * FROM service_items WHERE id = ?').get(id);
    if (!item) throw { status: 404, message: `Service item ${id} not found.` };

    return this.tx(() => {
      const changes = [];
      let settingsEnabled = item.settings_enabled;
      let operateEnabled = item.operate_enabled;

      if (payload.settingsEnabled !== undefined && (payload.settingsEnabled ? 1 : 0) !== settingsEnabled) {
        settingsEnabled = payload.settingsEnabled ? 1 : 0;
        changes.push(`Settings=${settingsEnabled ? 'ON' : 'OFF'}`);
      }
      if (payload.operateEnabled !== undefined && (payload.operateEnabled ? 1 : 0) !== operateEnabled) {
        operateEnabled = payload.operateEnabled ? 1 : 0;
        changes.push(`Data/Operation=${operateEnabled ? 'ON' : 'OFF'}`);
      }
      if (settingsEnabled !== item.settings_enabled || operateEnabled !== item.operate_enabled) {
        this.db
          .prepare('UPDATE service_items SET settings_enabled = ?, operate_enabled = ? WHERE id = ?')
          .run(settingsEnabled, operateEnabled, id);
      }

      if (Array.isArray(payload.scopes)) {
        const cleanScopes = [...new Set(payload.scopes.map((s) => String(s).trim()).filter(Boolean))];
        this.db.prepare('DELETE FROM service_scopes WHERE item_id = ?').run(id);
        const ins = this.db.prepare('INSERT INTO service_scopes (item_id, scope_label) VALUES (?, ?)');
        for (const s of cleanScopes) ins.run(id, s);
        changes.push(`Scopes(${cleanScopes.length})`);
      }

      if (changes.length > 0) {
        this.addAudit({
          actor: actor?.name || 'Admin',
          actorId: actor?.id || '',
          actorRole: actor?.role || 'Admin',
          category: 'Branding',
          targetId: id,
          action: `Updated SPoC service "${item.name}": ${changes.join(', ')}`,
        });
        this.bumpRevision();
      }

      for (const grp of this.getState(actor).serviceMatrix) {
        const match = grp.children.find((c) => c.id === id);
        if (match) return match;
      }
      return null;
    });
  }

  createRole(payload, actor) {
    const name = String(payload?.name || '').trim();
    if (name.length < 2 || name.length > 60) {
      throw { status: 400, message: 'Role name must be between 2 and 60 characters.' };
    }
    const baseRole = String(payload?.baseRole || 'Employee').trim();
    if (!['Admin', 'Director', 'Manager', 'Employee'].includes(baseRole)) {
      throw { status: 400, message: `Invalid portal base workspace "${baseRole}".` };
    }
    const dup = this.db.prepare('SELECT id FROM role_definitions WHERE lower(name) = lower(?)').get(name);
    if (dup) {
      throw { status: 400, message: `Role name "${name}" already exists.` };
    }

    return this.tx(() => {
      const seq = this.nextSeq('role');
      const roleId = `ROLE-${seq}`;
      const now = new Date().toISOString();
      this.db
        .prepare('INSERT INTO role_definitions (id, name, base_role, is_system, created_at) VALUES (?, ?, ?, 0, ?)')
        .run(roleId, name, baseRole, now);

      const overrides = new Map();
      if (Array.isArray(payload?.permissions)) {
        for (const p of payload.permissions) {
          if (p && p.serviceId) overrides.set(String(p.serviceId), p);
        }
      }

      const items = this.db.prepare('SELECT id, settings_enabled, operate_enabled FROM service_items').all();
      const scopeRows = this.db.prepare('SELECT item_id, scope_label FROM service_scopes').all();
      const scopeMap = new Map();
      for (const sc of scopeRows) {
        const list = scopeMap.get(sc.item_id) || [];
        list.push(sc.scope_label);
        scopeMap.set(sc.item_id, list);
      }

      const insPerm = this.db.prepare(
        'INSERT INTO role_permissions (role_id, service_id, settings_enabled, operate_enabled, scopes_json) VALUES (?, ?, ?, ?, ?)'
      );
      for (const it of items) {
        const ov = overrides.get(it.id);
        const settingsEnabled = ov?.settingsEnabled !== undefined ? (ov.settingsEnabled ? 1 : 0) : it.settings_enabled;
        const operateEnabled = ov?.operateEnabled !== undefined ? (ov.operateEnabled ? 1 : 0) : it.operate_enabled;
        const scopes = Array.isArray(ov?.scopes)
          ? [...new Set(ov.scopes.map((s) => String(s).trim()).filter(Boolean))]
          : scopeMap.get(it.id) || [];
        insPerm.run(roleId, it.id, settingsEnabled, operateEnabled, JSON.stringify(scopes));
      }

      this.addAudit({
        actor: actor?.name || 'Admin',
        actorId: actor?.id || '',
        actorRole: actor?.role || 'Admin',
        category: 'Security',
        targetId: roleId,
        action: `Created custom role "${name}" (portal workspace: ${baseRole})`,
      });
      this.bumpRevision();
      return this.getState(actor).roleDefinitions.find((r) => r.id === roleId);
    });
  }

  updateRole(id, payload, actor) {
    const rd = this.db.prepare('SELECT * FROM role_definitions WHERE id = ?').get(id);
    if (!rd) throw { status: 404, message: `Role ${id} not found.` };

    return this.tx(() => {
      const changes = [];
      let nextName = rd.name;
      let nextBaseRole = rd.base_role;

      if (payload?.name !== undefined) {
        const trimmed = String(payload.name).trim();
        if (trimmed.length < 2 || trimmed.length > 60) {
          throw { status: 400, message: 'Role name must be between 2 and 60 characters.' };
        }
        if (trimmed.toLowerCase() !== rd.name.toLowerCase()) {
          if (rd.is_system) {
            throw { status: 400, message: 'Built-in system role names cannot be renamed.' };
          }
          const dup = this.db
            .prepare('SELECT id FROM role_definitions WHERE lower(name) = lower(?) AND id != ?')
            .get(trimmed, id);
          if (dup) throw { status: 400, message: `Role name "${trimmed}" already exists.` };
          nextName = trimmed;
          changes.push(`renamed → ${trimmed}`);
        }
      }

      if (payload?.baseRole !== undefined && payload.baseRole !== rd.base_role) {
        if (rd.is_system) {
          throw { status: 400, message: 'Built-in system workspace mappings cannot be changed.' };
        }
        const br = String(payload.baseRole).trim();
        if (!['Admin', 'Director', 'Manager', 'Employee'].includes(br)) {
          throw { status: 400, message: `Invalid portal base workspace "${br}".` };
        }
        nextBaseRole = br;
        changes.push(`workspace → ${br}`);
      }

      if (nextName !== rd.name || nextBaseRole !== rd.base_role) {
        this.db.prepare('UPDATE role_definitions SET name = ?, base_role = ? WHERE id = ?').run(nextName, nextBaseRole, id);
        if (nextBaseRole !== rd.base_role) {
          this.db.prepare('UPDATE users SET role = ? WHERE role_id = ?').run(nextBaseRole, id);
        }
      }

      const permList = [];
      if (payload?.serviceId) {
        permList.push({
          serviceId: payload.serviceId,
          settingsEnabled: payload.settingsEnabled,
          operateEnabled: payload.operateEnabled,
          scopes: payload.scopes,
        });
      } else if (Array.isArray(payload?.permissions)) {
        permList.push(...payload.permissions);
      }

      for (const p of permList) {
        if (!p?.serviceId) continue;
        const item = this.db.prepare('SELECT id, name, settings_enabled, operate_enabled FROM service_items WHERE id = ?').get(p.serviceId);
        if (!item) throw { status: 404, message: `Service item ${p.serviceId} not found.` };

        const existing = this.db
          .prepare('SELECT settings_enabled, operate_enabled, scopes_json FROM role_permissions WHERE role_id = ? AND service_id = ?')
          .get(id, item.id);
        let settingsEnabled = existing ? existing.settings_enabled : item.settings_enabled;
        let operateEnabled = existing ? existing.operate_enabled : item.operate_enabled;
        let scopesJson = existing ? existing.scopes_json : '[]';

        if (p.settingsEnabled !== undefined) settingsEnabled = p.settingsEnabled ? 1 : 0;
        if (p.operateEnabled !== undefined) operateEnabled = p.operateEnabled ? 1 : 0;
        if (Array.isArray(p.scopes)) {
          const cleanScopes = [...new Set(p.scopes.map((s) => String(s).trim()).filter(Boolean))];
          scopesJson = JSON.stringify(cleanScopes);
        }

        this.db
          .prepare(
            `INSERT INTO role_permissions (role_id, service_id, settings_enabled, operate_enabled, scopes_json)
             VALUES (?, ?, ?, ?, ?)
             ON CONFLICT(role_id, service_id) DO UPDATE SET
               settings_enabled = excluded.settings_enabled,
               operate_enabled = excluded.operate_enabled,
               scopes_json = excluded.scopes_json`
          )
          .run(id, item.id, settingsEnabled, operateEnabled, scopesJson);
        changes.push(`${item.name}`);
      }

      if (changes.length > 0) {
        this.addAudit({
          actor: actor?.name || 'Admin',
          actorId: actor?.id || '',
          actorRole: actor?.role || 'Admin',
          category: 'Security',
          targetId: id,
          action: `Updated role "${nextName}" permissions (${changes.join(', ')})`,
        });
        this.bumpRevision();
      }
      return this.getState(actor).roleDefinitions.find((r) => r.id === id);
    });
  }

  createTravelRequest(payload, actor) {
    const fromLoc = String(payload.fromLocation || '').trim();
    const toLoc = String(payload.toLocation || '').trim();
    const depDate = String(payload.departureDate || '').trim();
    const retDate = String(payload.returnDate || '').trim();
    const purpose = String(payload.purpose || '').trim();
    if (!fromLoc || !toLoc || !depDate || !retDate || !purpose) {
      throw { status: 400, message: 'From, To, Departure/Return dates, and Purpose are required.' };
    }
    if (!isValidIsoDate(depDate) || !isValidIsoDate(retDate)) {
      throw { status: 400, message: 'Departure and Return dates must be valid YYYY-MM-DD dates.' };
    }
    if (retDate < depDate) {
      throw { status: 400, message: 'Return date cannot be earlier than departure date.' };
    }

    const mode = payload.travelMode || 'Flight';
    if (!ALLOWED_TRAVEL_MODES.includes(mode)) {
      throw { status: 400, message: `Invalid travel mode "${mode}".` };
    }
    const cost = Number(payload.estimatedCost ?? 0);
    if (!Number.isFinite(cost) || cost < 0) {
      throw { status: 400, message: 'Estimated travel cost cannot be negative.' };
    }
    const projectId = payload.projectId || null;
    if (projectId && !this.db.prepare('SELECT id FROM projects WHERE id = ?').get(projectId)) {
      throw { status: 400, message: 'Linked project does not exist.' };
    }

    return this.tx(() => {
      const id = `TRV-${this.nextSeq('travel')}`;
      const now = new Date().toISOString();
      this.db
        .prepare(
          `INSERT INTO travel_requests (
            id, employee_id, employee_name, project_id, from_location, to_location,
            departure_date, return_date, travel_mode, estimated_cost, accommodation_needed,
            purpose, status, reviewed_by, created_at_label, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending', NULL, ?, ?)`
        )
        .run(
          id,
          actor.id,
          actor.name,
          projectId,
          fromLoc,
          toLoc,
          depDate,
          retDate,
          mode,
          cost,
          payload.accommodationNeeded ? 1 : 0,
          purpose,
          formatTimestampLabel(now),
          now
        );

      this.addAudit({
        actor: actor.name,
        actorId: actor.id,
        actorRole: actor.role,
        category: 'Travel',
        targetId: id,
        action: `Submitted travel request ${id} (${fromLoc} → ${toLoc}, ${mode}, INR ${cost})`,
      });
      this.bumpRevision();
      return this.getState(actor).travelRequests.find((t) => t.id === id);
    });
  }

  resolveTravelRequest(id, payload, actor) {
    const row = this.db.prepare('SELECT * FROM travel_requests WHERE id = ?').get(id);
    if (!row) throw { status: 404, message: 'Travel request not found.' };
    if (row.status !== 'Pending') {
      throw { status: 400, message: `Travel request ${id} is already ${row.status}.` };
    }
    // SoD (WF-03, NEG-72)
    if (row.employee_id === actor.id && payload.status === 'Approved') {
      throw { status: 403, message: 'Segregation of duties: you cannot approve your own travel request.' };
    }
    const decision = payload.status === 'Approved' ? 'Approved' : 'Declined';

    return this.tx(() => {
      this.db.prepare('UPDATE travel_requests SET status = ?, reviewed_by = ? WHERE id = ?').run(decision, actor.name, id);
      this.addAudit({
        actor: actor.name,
        actorId: actor.id,
        actorRole: actor.role,
        category: 'Travel',
        targetId: id,
        action: `${decision} travel request ${id} for ${row.employee_name} (INR ${row.estimated_cost})`,
      });
      this.bumpRevision();
      return this.getState(actor).travelRequests.find((t) => t.id === id);
    });
  }

  createSosRequest(payload, actor) {
    const category = payload.category || 'Hardware';
    if (!ALLOWED_SOS_CATEGORIES.includes(category)) {
      throw { status: 400, message: `Invalid SOS category "${category}".` };
    }
    const urgency = payload.urgency || 'High';
    if (!['Critical', 'High', 'Medium'].includes(urgency)) {
      throw { status: 400, message: `Invalid urgency "${urgency}".` };
    }
    const subject = String(payload.subject || '').trim();
    if (!subject) throw { status: 400, message: 'SOS subject is required.' };
    if (payload.projectId && !this.db.prepare('SELECT id FROM projects WHERE id = ?').get(payload.projectId)) {
      throw { status: 400, message: 'Linked project does not exist.' };
    }

    return this.tx(() => {
      const id = `SOS-${this.nextSeq('sos')}`;
      const now = new Date().toISOString();
      this.db
        .prepare(
          `INSERT INTO sos_requests (
            id, employee_id, employee_name, project_id, category, urgency,
            location, subject, details, status, handled_by, resolution_note, created_at_label, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Open', NULL, '', ?, ?)`
        )
        .run(
          id,
          actor.id,
          actor.name,
          payload.projectId || null,
          category,
          urgency,
          String(payload.location || '').trim(),
          subject,
          String(payload.details || '').trim(),
          formatTimestampLabel(now),
          now
        );

      this.addAudit({
        actor: actor.name,
        actorId: actor.id,
        actorRole: actor.role,
        category: 'SOS',
        targetId: id,
        action: `Raised ${urgency} SOS (${category}): ${subject}`,
      });
      this.bumpRevision();
      return this.getState(actor).sosRequests.find((s) => s.id === id);
    });
  }

  resolveSosRequest(id, payload, actor) {
    const row = this.db.prepare('SELECT * FROM sos_requests WHERE id = ?').get(id);
    if (!row) throw { status: 404, message: 'SOS request not found.' };
    if (row.status === 'Resolved') {
      throw { status: 400, message: `SOS ${id} is already Resolved and cannot be reopened or downgraded.` };
    }
    const nextStatus = ['Acknowledged', 'Resolved'].includes(payload.status) ? payload.status : 'Resolved';

    return this.tx(() => {
      const note = payload.resolutionNote !== undefined ? String(payload.resolutionNote).trim() : row.resolution_note;
      this.db
        .prepare('UPDATE sos_requests SET status = ?, handled_by = ?, resolution_note = ? WHERE id = ?')
        .run(nextStatus, actor.name, note, id);

      this.addAudit({
        actor: actor.name,
        actorId: actor.id,
        actorRole: actor.role,
        category: 'SOS',
        targetId: id,
        action: `Marked SOS ${id} (${row.category}) as ${nextStatus}`,
      });
      this.bumpRevision();
      return this.getState(actor).sosRequests.find((s) => s.id === id);
    });
  }

  getDirectorAnalytics() {
    const state = this.getState(null, { ticketLimit: 0 });
    const mult = state.settings?.overheadMultiplier ?? 1.7;
    const currency = state.settings?.currency || 'INR';
    const userMap = new Map(state.users.map((u) => [u.id, u]));
    const activeEmployees = state.users.filter((u) => u.role === 'Employee' && u.active);
    const doneStatuses = new Set(['Resolved', 'Awaiting Confirmation', 'Closed']);

    const approvedTravels = (state.travelRequests || []).filter((t) => t.status === 'Approved');
    const travelByProject = new Map();
    for (const tr of approvedTravels) {
      if (!tr.projectId) continue;
      travelByProject.set(tr.projectId, (travelByProject.get(tr.projectId) || 0) + (Number(tr.estimatedCost) || 0));
    }
    const totalApprovedTravel = Math.round(approvedTravels.reduce((s, t) => s + (Number(t.estimatedCost) || 0), 0) * 100) / 100;
    const unlinkedApprovedTravel = Math.round(
      approvedTravels.filter((t) => !t.projectId).reduce((s, t) => s + (Number(t.estimatedCost) || 0), 0) * 100
    ) / 100;

    const projectCosting = state.projects.map((p) => {
      const pMult = p.overheadMult ?? mult;
      const projectValue = p.budget ?? 25000;
      const tks = state.tickets.filter((t) => t.proj === p.id);
      const baseLaborCost = tks.reduce((sum, t) => {
        const emp = t.asg ? userMap.get(t.asg) : null;
        const rate = emp?.hourlyCost ?? p.hourlyRate ?? 65;
        return sum + (Number(t.hrs) || 0) * rate;
      }, 0);
      const loadedLaborCost = Math.round(baseLaborCost * pMult * 100) / 100;
      const approvedTravelCost = Math.round((travelByProject.get(p.id) || 0) * 100) / 100;
      const netMargin = Math.round((projectValue - loadedLaborCost - approvedTravelCost) * 100) / 100;
      return {
        projectId: p.id,
        projectName: p.name,
        projectValue,
        baseLaborCost: Math.round(baseLaborCost * 100) / 100,
        overheadMultiplier: pMult,
        loadedLaborCost,
        approvedTravelCost,
        netMargin,
      };
    });

    const totalProjectValue = Math.round(projectCosting.reduce((s, p) => s + p.projectValue, 0) * 100) / 100;
    const totalLoadedLaborCost = Math.round(projectCosting.reduce((s, p) => s + p.loadedLaborCost, 0) * 100) / 100;
    const totalNetMargin = Math.round((totalProjectValue - totalLoadedLaborCost - totalApprovedTravel) * 100) / 100;

    const empStats = activeEmployees.map((emp) => {
      const mine = state.tickets.filter((t) => t.asg === emp.id && t.status !== 'Parked');
      const open = mine.filter((t) => !doneStatuses.has(t.status));
      const done = mine.filter((t) => doneStatuses.has(t.status));
      const closed = mine.filter((t) => t.status === 'Closed');
      const hrs = Math.round(mine.reduce((s, t) => s + (Number(t.hrs) || 0), 0) * 10) / 10;
      const weeklyLogged = emp.weeklyLoggedHrs ?? 0;

      const allocatedProjects = state.projects.filter((p) => p.status !== 'Completed' && p.team.includes(emp.id));
      const memberAllocatedHrs = allocatedProjects.reduce(
        (s, p) => s + (p.memberAllocations?.[emp.id] ?? 8),
        0
      );
      const allocatedHrs = Math.max(memberAllocatedHrs, weeklyLogged);
      const cap = emp.cap > 0 ? emp.cap : 40;
      const util = Math.round((allocatedHrs / cap) * 100);
      const allocPct = Math.round((memberAllocatedHrs / cap) * 100);
      const breach = mine.filter((t) => !doneStatuses.has(t.status) && t.slaHrsLeft < 0).length;
      const slaMet = mine.length ? Math.round(((mine.length - breach) / mine.length) * 100) : 100;
      const avgHrsPerDone = done.length
        ? Math.round((done.reduce((s, t) => s + (Number(t.hrs) || 0), 0) / done.length) * 10) / 10
        : 0;
      const loadedCost = Math.round(hrs * (emp.hourlyCost ?? 65) * mult * 100) / 100;
      const ratedTickets = mine.filter((t) => typeof t.consultantRating === 'number' && t.consultantRating >= 1);
      const avgRating = ratedTickets.length
        ? Math.round((ratedTickets.reduce((s, t) => s + t.consultantRating, 0) / ratedTickets.length) * 10) / 10
        : 0;

      return {
        id: emp.id,
        name: emp.name,
        department: emp.department,
        cap,
        hrs,
        activeHrs: weeklyLogged,
        allocatedHrs,
        util,
        allocPct,
        openCount: open.length,
        doneCount: done.length,
        closedCount: closed.length,
        breach,
        slaMet,
        avgHrsPerDone,
        loadedCost,
        projectCount: allocatedProjects.length,
        avgRating,
        ratingCount: ratedTickets.length,
      };
    });

    const kpiLists = {
      overloaded: empStats.filter((e) => e.util > 100 || e.allocPct >= 100 || e.openCount >= 4),
      underLoaded: empStats.filter((e) => e.util < 40 && e.allocPct < 50),
      fastExecutioners: empStats
        .filter((e) => e.doneCount >= 1 && e.breach === 0 && e.avgHrsPerDone <= 6)
        .sort((a, b) => a.avgHrsPerDone - b.avgHrsPerDone),
      poorPerformers: empStats.filter(
        (e) => e.breach > 0 || e.slaMet < 80 || (e.ratingCount > 0 && e.avgRating < 3)
      ),
      clientHeroes: empStats
        .filter((e) => e.ratingCount >= 1 && e.avgRating >= 4.5)
        .sort((a, b) => b.avgRating - a.avgRating || b.ratingCount - a.ratingCount),
    };

    const deliveryResources = state.users.filter((u) => (u.role === 'Employee' || u.role === 'Manager') && u.active);
    const fullCapacityCount = deliveryResources.filter((u) => {
      const alloc = this.getAllocatedHoursForConsultant(u.id);
      const pct = u.cap > 0 ? Math.round((alloc / u.cap) * 100) : 0;
      const projCount = state.projects.filter((p) => p.status !== 'Completed' && (p.team.includes(u.id) || p.mgr === u.id)).length;
      return pct >= 75 || projCount >= 2;
    }).length;
    const multiProjCount = deliveryResources.filter((u) => {
      const projCount = state.projects.filter((p) => p.status !== 'Completed' && (p.team.includes(u.id) || p.mgr === u.id)).length;
      return projCount >= 2;
    }).length;
    const onshoreCount = deliveryResources.filter((u) => u.deliveryMode === 'Onshore').length;
    const offshoreCount = deliveryResources.length - onshoreCount;

    const modCounts = new Map();
    for (const r of deliveryResources) {
      const mod = r.primaryModule || 'ABAP';
      modCounts.set(mod, (modCounts.get(mod) || 0) + 1);
    }
    const moduleDistribution = Array.from(modCounts.entries())
      .map(([module, count]) => ({ module, count }))
      .sort((a, b) => b.count - a.count);

    return {
      formula: 'Project Value - (((employee hrs * employee rate) * overheadMultiplier) + approved travel)',
      currency,
      overheadMultiplier: mult,
      projectCosting,
      totalProjectValue,
      totalLoadedLaborCost,
      totalApprovedTravel,
      unlinkedApprovedTravel,
      totalNetMargin,
      kpiLists,
      resourceSummary: {
        totalConsultants: deliveryResources.length,
        fullCapacity: fullCapacityCount,
        lessCapacity: Math.max(0, deliveryResources.length - fullCapacityCount),
        multiProjectRate: deliveryResources.length ? Math.round((multiProjCount / deliveryResources.length) * 100) : 0,
        onshoreCount,
        offshoreCount,
        moduleDistribution,
      },
    };
  }
}
