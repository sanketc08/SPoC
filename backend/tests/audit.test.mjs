import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';

const PORT = 4299;
const BASE = `http://127.0.0.1:${PORT}`;
const TEST_ROOT = path.join(os.tmpdir(), 'spoc-audit-test');
const TEST_DB = path.join(TEST_ROOT, 'audit-test-spoc.db');
const TEST_UPLOADS = path.join(TEST_ROOT, 'uploads');

try { fs.rmSync(TEST_ROOT, { recursive: true, force: true }); } catch {}
fs.mkdirSync(TEST_ROOT, { recursive: true });

const child = spawn('node', ['backend/index.js'], {
  env: {
    ...process.env,
    PORT: String(PORT),
    SPOC_DB_PATH: TEST_DB,
    SPOC_UPLOADS_DIR: TEST_UPLOADS,
    SPOC_SUPPRESS_BOOTSTRAP_LOG: '',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let childLogs = '';
child.stdout.on('data', (d) => { childLogs += d.toString(); });
child.stderr.on('data', (d) => { childLogs += d.toString(); });

async function waitForHealth() {
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(`${BASE}/api/health`);
      if (r.ok) return await r.json();
    } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('Server failed to become healthy');
}

const headers = (tok) => ({
  'Content-Type': 'application/json',
  ...(tok ? { Authorization: `Bearer ${tok}` } : {}),
});

async function apiJson(method, url, token, body) {
  const res = await fetch(`${BASE}${url}`, {
    method,
    headers: headers(token),
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data, headers: res.headers };
}

async function login(identifier, password) {
  return apiJson('POST', '/api/auth/login', null, { identifier, password });
}

function extractBootstrapPassword(accountId) {
  const re = new RegExp(`- ${accountId} \\([^)]+\\): (.+)`);
  const match = childLogs.match(re);
  if (!match) throw new Error(`Missing bootstrap password log for ${accountId}. Logs:\n${childLogs}`);
  return match[1].trim();
}

async function completeFirstLogin(identifier, tempPwd, newPwd) {
  const first = await login(identifier, tempPwd);
  assert.equal(first.status, 200);
  assert.equal(first.data.actor.mustChangePassword, true);
  assert.equal((await apiJson('GET', '/api/state', first.data.token)).status, 403);
  const changed = await apiJson('POST', '/api/auth/change-password', first.data.token, {
    currentPassword: tempPwd,
    newPassword: newPwd,
  });
  assert.equal(changed.status, 200);
  assert.equal(changed.data.actor.mustChangePassword, false);
  return changed.data.token;
}

try {
  await waitForHealth();

  // SEC-01 / NEG-11: Unauthenticated state & tickets blocked; forgot-password non-enumerating
  assert.equal((await apiJson('GET', '/api/state', null)).status, 401);
  assert.equal((await apiJson('GET', '/api/tickets', null)).status, 401);
  assert.equal((await apiJson('POST', '/api/auth/forgot-password', null, { identifier: '' })).status, 400);
  const fpKnown = await apiJson('POST', '/api/auth/forgot-password', null, { identifier: 'admin@spoc.local' });
  const fpUnknown = await apiJson('POST', '/api/auth/forgot-password', null, { identifier: 'nobody@example.com' });
  assert.equal(fpKnown.status, 200);
  assert.equal(fpUnknown.status, 200);
  assert.equal(fpKnown.data.message, fpUnknown.data.message);

  // N-15 CORS allowlist: unknown origin receives NO Access-Control-Allow-Origin header
  const foreignCors = await fetch(`${BASE}/api/health`, { headers: { Origin: 'https://evil-attacker.example' } });
  assert.equal(foreignCors.headers.get('access-control-allow-origin'), null);

  // N-15 WS auth: URL query token MUST be rejected (no JWT in URL), first-message auth works
  const admBootPwd = extractBootstrapPassword('A1');
  const dirBootPwd = extractBootstrapPassword('D1');

  await new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws?token=invalid_query_tok`);
    let gotData = false;
    ws.on('message', () => { gotData = true; });
    ws.on('close', (code) => {
      assert.equal(gotData, false);
      assert.equal(code, 1008);
      resolve();
    });
    ws.on('open', () => {
      ws.send(JSON.stringify({ type: 'bad', token: 'nope' }));
    });
    ws.on('error', () => resolve());
    setTimeout(() => reject(new Error('WS close timeout')), 3000);
  });

  // SEC-04 / NEG-08: Forged Admin token rejected
  const forgedHeader = Buffer.from(JSON.stringify({ id: 'A99', name: 'Fake', role: 'Admin', exp: Date.now() + 999999 })).toString('base64url');
  assert.equal((await apiJson('GET', '/api/state', `${forgedHeader}.fake_sig`)).status, 401);

  // SEC-07 / N-04: Account-only lockout! Locking locktest@spoc.local MUST NOT lock admin@spoc.local from same IP
  const bad1 = await login('nobody@spoc.local', 'wrong');
  const bad2 = await login('admin@spoc.local', 'wrong');
  assert.equal(bad1.status, 401);
  assert.equal(bad2.status, 401);
  assert.equal(bad1.data.error, bad2.data.error);

  for (let i = 0; i < 6; i++) {
    await login('locktest@spoc.local', 'wrong');
  }
  const locked = await login('locktest@spoc.local', 'wrong');
  assert.equal(locked.status, 429);

  // N-01 & N-04: Admin signs in cleanly from same IP using random bootstrap password & must set personal password
  const admToken = await completeFirstLogin('admin@spoc.local', admBootPwd, 'AdminStrongPass2026!');
  const dirToken = await completeFirstLogin('director@spoc.local', dirBootPwd, 'DirectorStrongPass2026!');

  // Verified WebSocket handshake over first message { type: 'auth', token }
  await new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
    ws.on('open', () => {
      ws.send(JSON.stringify({ type: 'auth', token: admToken }));
    });
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.type === 'state:sync') {
        assert.ok(msg.payload.state);
        ws.close();
        resolve();
      }
    });
    ws.on('error', reject);
    setTimeout(() => reject(new Error('Authenticated WS timeout')), 3000);
  });

  // SEC-07 / NEG-05: Sign in with display name should fail
  assert.equal((await login('Executive Director', 'DirectorStrongPass2026!')).status, 401);

  // UI-04 / NEG-77: Admin cannot deactivate or demote self / last active Admin
  assert.equal((await apiJson('PATCH', '/api/users/A1', admToken, { active: false })).status, 400);
  assert.equal((await apiJson('PATCH', '/api/users/A1', admToken, { role: 'Employee' })).status, 400);

  // UI-06: Validation rejections (no silent clamping)
  assert.equal((await apiJson('POST', '/api/users', admToken, { name: 'Bad Cap', cap: 200, email: 'badcap@spoc.local', role: 'Employee' })).status, 400);
  assert.equal((await apiJson('POST', '/api/users', admToken, { name: 'Bad Email', cap: 40, email: 'not-an-email', role: 'Employee' })).status, 400);
  assert.equal((await apiJson('PATCH', '/api/settings', admToken, { themeId: 'hacker-pink' })).status, 400);

  // N-01: Create Managers, Consultants & Clients -> every new account receives a unique temporaryPassword with forced change
  const m1Res = (await apiJson('POST', '/api/users', admToken, { name: 'Priya Mgr', email: 'priya@spoc.local', role: 'Manager', cap: 40, hourlyCost: 95, employeeCode: '#SGN_201', deliveryMode: 'Onshore' })).data;
  const m2Res = (await apiJson('POST', '/api/users', admToken, { name: 'Vikram Mgr', email: 'vikram@spoc.local', role: 'Manager', cap: 40, hourlyCost: 95, employeeCode: '#SGN_202' })).data;
  const e1Res = (await apiJson('POST', '/api/users', admToken, { name: 'Rohan Emp', email: 'rohan@spoc.local', role: 'Employee', cap: 40, hourlyCost: 70, employeeCode: '#SGN_301', primaryModule: 'FI', deliveryMode: 'Offshore' })).data;
  const e2Res = (await apiJson('POST', '/api/users', admToken, { name: 'Ankit Emp', email: 'ankit@spoc.local', role: 'Employee', cap: 35, hourlyCost: 65, employeeCode: '#SGN_302', primaryModule: 'ABAP' })).data;

  assert.ok(m1Res.temporaryPassword && m1Res.temporaryPassword !== 'password123');
  assert.ok(e1Res.temporaryPassword && e1Res.temporaryPassword !== m1Res.temporaryPassword);
  const m1 = m1Res.user;
  const m2 = m2Res.user;
  const e1 = e1Res.user;
  const e2 = e2Res.user;

  // Cross-table collision blocked (DB-07)
  assert.equal((await apiJson('POST', '/api/clients', admToken, { name: 'Col', company: 'Col Co', code: e1.id, email: 'col@test.com' })).status, 400);
  assert.equal((await apiJson('POST', '/api/clients', admToken, { name: 'Col', company: 'Col Co', code: 'COL01', email: 'rohan@spoc.local' })).status, 400);

  const c1Res = (await apiJson('POST', '/api/clients', admToken, { name: 'Apex Lead', company: 'Apex Corp', code: 'APEX01', email: 'apex@test.com' })).data;
  const c2Res = (await apiJson('POST', '/api/clients', admToken, { name: 'Blue Lead', company: 'Bluestar Co', code: 'BLUE02', email: 'blue@test.com' })).data;
  assert.ok(c1Res.temporaryPassword && c1Res.temporaryPassword !== 'password123');
  const c1 = c1Res.client;
  const c2 = c2Res.client;

  const mgr1Token = await completeFirstLogin('priya@spoc.local', m1Res.temporaryPassword, 'Mgr1Pass!2026');
  const mgr2Token = await completeFirstLogin('vikram@spoc.local', m2Res.temporaryPassword, 'Mgr2Pass!2026');
  const emp1Token = await completeFirstLogin('rohan@spoc.local', e1Res.temporaryPassword, 'Emp1Pass!2026');
  const emp2Token = await completeFirstLogin('ankit@spoc.local', e2Res.temporaryPassword, 'Emp2Pass!2026');
  const c1Token = await completeFirstLogin('APEX01', c1Res.temporaryPassword, 'ApexStrongPass!2026');

  // One-time client reset password -> forced password change
  const rst = await apiJson('POST', `/api/clients/${c2.id}/reset-password`, admToken);
  assert.equal(rst.status, 200);
  assert.ok(rst.data.temporaryPassword);
  const c2Token = await completeFirstLogin('BLUE02', rst.data.temporaryPassword, 'StrongBluePassword99!');

  // N-08: Clients MUST NOT receive full staff roster/skills/workload
  const c1StateInit = (await apiJson('GET', '/api/state', c1Token)).data.state;
  assert.equal(c1StateInit.users.length, 0);

  // WF-03 / NEG-38: Project creation & Lead Manager lock
  const p1 = (await apiJson('POST', '/api/projects', mgr1Token, { name: 'Apex SAP', code: 'APX01', client: c1.id, mgr: m1.id, budget: 50000, hourlyRate: 110, team: [e1.id] })).data.project;
  const p2 = (await apiJson('POST', '/api/projects', mgr2Token, { name: 'Blue SAP', code: 'BLU01', client: c2.id, mgr: m2.id, budget: 30000, hourlyRate: 100, team: [e2.id] })).data.project;
  assert.equal((await apiJson('PATCH', `/api/projects/${p1.id}`, mgr2Token, { budget: 1 })).status, 403);

  // N-09: Allocation bandwidth capacity enforced at both Request & Approval time
  assert.equal((await apiJson('POST', '/api/allocations', mgr1Token, { projectId: p1.id, consultantId: e2.id, hours: 100, reason: 'Over' })).status, 400);
  const al = (await apiJson('POST', '/api/allocations', mgr1Token, { projectId: p1.id, consultantId: e2.id, hours: 12, reason: 'Support' })).data.allocation;
  assert.equal((await apiJson('PATCH', `/api/allocations/${al.id}`, mgr1Token, { status: 'Approved' })).status, 403);
  const alAppr = await apiJson('PATCH', `/api/allocations/${al.id}`, mgr2Token, { status: 'Approved' });
  assert.equal(alAppr.status, 200);
  assert.equal(alAppr.data.state.projects.find((p) => p.id === p1.id).memberAllocations[e2.id], 12);

  // Approve exceeding capacity via pending request when cap changes blocked (Ankit cap 35h: 8+12=20h used, 14h <= 15h free)
  const p1Extra = (await apiJson('POST', '/api/projects', mgr1Token, { name: 'Apex Rollout', code: 'APX02', client: c1.id, mgr: m1.id, team: [] })).data.project;
  const alOver = (await apiJson('POST', '/api/allocations', mgr1Token, { projectId: p1Extra.id, consultantId: e2.id, hours: 14, reason: 'Near cap' })).data.allocation;
  // Shrink Ankit's cap to 30h so 20+14 = 34 > 30h at approval time!
  await apiJson('PATCH', `/api/users/${e2.id}`, admToken, { cap: 30 });
  assert.equal((await apiJson('PATCH', `/api/allocations/${alOver.id}`, mgr2Token, { status: 'Approved' })).status, 400);
  await apiJson('PATCH', `/api/users/${e2.id}`, admToken, { cap: 35 });

  // N-16 & WF-06: SBX allowed in seeded SVC-INC-1 scopes; DEV can still be restricted by scope change
  const tkSbx = await apiJson('POST', '/api/tickets', c1Token, { title: 'Sandbox Test', proj: p1.id, server: 'SBX', pri: 'Low', mod: 'MM' });
  assert.equal(tkSbx.status, 200);
  await apiJson('PATCH', '/api/services/SVC-INC-1', admToken, { scopes: ['PRD', 'QAS'] });
  assert.equal((await apiJson('POST', '/api/tickets', c1Token, { title: 'Blocked DEV', proj: p1.id, server: 'DEV', pri: 'High', mod: 'FI' })).status, 403);
  assert.equal((await apiJson('POST', '/api/tickets', c1Token, { title: 'Bad Server', proj: p1.id, server: 'XYZ', pri: 'High', mod: 'FI' })).status, 400);
  assert.equal((await apiJson('POST', '/api/tickets', c1Token, { title: 'Neg Users', proj: p1.id, server: 'PRD', pri: 'Low', mod: 'SD', affectedUsers: -5 })).status, 400);

  // SEC-02 / NEG-23: Cross-org ticket raise & self-assign blocked
  assert.equal((await apiJson('POST', '/api/tickets', c1Token, { title: 'Cross org', proj: p2.id, server: 'PRD', pri: 'High', mod: 'FI' })).status, 403);
  assert.equal((await apiJson('POST', '/api/tickets', c1Token, { title: 'Self assign', proj: p1.id, server: 'PRD', pri: 'High', mod: 'FI', asg: e1.id })).status, 403);

  // Client 1 raises real ticket (unassigned!)
  const tk = (await apiJson('POST', '/api/tickets', c1Token, { title: 'Real SAP Issue', proj: p1.id, server: 'PRD', pri: 'High', mod: 'FI' })).data.ticket;
  assert.ok(tk.slaDueAt);

  // N-03 & WF-02: Employee NEVER receives unassigned tickets or other client's contact emails!
  const emp1StateBeforeAssign = (await apiJson('GET', '/api/state', emp1Token)).data.state;
  assert.equal(emp1StateBeforeAssign.tickets.some((t) => t.id === tk.id), false);
  assert.equal(emp1StateBeforeAssign.clients.every((cl) => cl.contacts.length === 0 && cl.email === ''), true);
  assert.equal((await apiJson('POST', `/api/tickets/${tk.id}/comments`, emp1Token, { text: 'Not assigned yet' })).status, 403);

  // N-05 & N-07: Client Save full allowed payload succeeds (200), editing generalNotes or closureRemarks fails (403)
  const c1Saved = await apiJson('PATCH', `/api/tickets/${tk.id}`, c1Token, {
    issueDate: tk.issueDate,
    tcode: 'VA01',
    natureOfTicket: tk.natureOfTicket,
    refIssueNo: 'REF-1',
    server: 'PRD',
    title: 'Real SAP Issue Updated',
    mod: 'FI',
    department: 'Finance',
    issueType: 'Standard',
    description: 'Updated by Client',
    generalNotes: tk.generalNotes,
    closureRemarks: tk.closureRemarks,
    expectedVersion: tk.version,
  });
  assert.equal(c1Saved.status, 200);
  assert.equal((await apiJson('PATCH', `/api/tickets/${tk.id}`, c1Token, { generalNotes: 'Sneaky internal note', expectedVersion: c1Saved.data.ticket.version })).status, 403);
  assert.equal((await apiJson('PATCH', `/api/tickets/${tk.id}`, c1Token, { closureRemarks: 'Sneaky closure', expectedVersion: c1Saved.data.ticket.version })).status, 403);

  // N-02: Cross-client ticket move MUST be rejected for Manager too!
  assert.equal((await apiJson('PATCH', `/api/tickets/${tk.id}`, mgr1Token, { proj: p2.id, expectedVersion: c1Saved.data.ticket.version })).status, 403);

  // Client 2 cannot see or touch Client 1 ticket
  const c2State = (await apiJson('GET', '/api/state', c2Token)).data.state;
  assert.equal(c2State.tickets.some((t) => t.id === tk.id), false);
  assert.equal((await apiJson('POST', `/api/tickets/${tk.id}/comments`, c2Token, { text: 'Spying' })).status, 403);

  // WF-05: Expected version required, Admin read-only, assign Admin blocked
  assert.equal((await apiJson('PATCH', `/api/tickets/${tk.id}`, mgr1Token, { asg: e1.id })).status, 400);
  assert.equal((await apiJson('PATCH', `/api/tickets/${tk.id}`, admToken, { pri: 'Low', expectedVersion: c1Saved.data.ticket.version })).status, 403);
  assert.equal((await apiJson('PATCH', `/api/tickets/${tk.id}`, mgr1Token, { asg: 'A1', expectedVersion: c1Saved.data.ticket.version })).status, 400);

  // Manager assigns to Rohan (Employee 1, without needing project_members entry - tests N-06 too)
  const tkAssigned = (await apiJson('PATCH', `/api/tickets/${tk.id}`, mgr1Token, { asg: e1.id, expectedVersion: c1Saved.data.ticket.version })).data.ticket;

  // N-03 / WF-02: Ankit (Employee 2) cannot see, comment, log hours, or reprioritize Rohan's ticket
  assert.equal((await apiJson('POST', `/api/tickets/${tk.id}/hours`, emp2Token, { hours: 2 })).status, 403);
  assert.equal((await apiJson('POST', `/api/tickets/${tk.id}/comments`, emp2Token, { text: 'Peer note' })).status, 403);
  assert.equal((await apiJson('PATCH', `/api/tickets/${tk.id}`, emp2Token, { pri: 'Low', expectedVersion: tkAssigned.version })).status, 403);

  // SLA-04 & N-06: Effort boundaries, 24h daily limit & clean 200 on comment/hours
  assert.equal((await apiJson('POST', `/api/tickets/${tk.id}/hours`, emp1Token, { hours: 0.01 })).status, 400);
  const log20 = await apiJson('POST', `/api/tickets/${tk.id}/hours`, emp1Token, { hours: 20 });
  assert.equal(log20.status, 200);
  assert.equal((await apiJson('POST', `/api/tickets/${tk.id}/hours`, emp1Token, { hours: 5 })).status, 400);

  // WF-07: FUT precedes UAT
  const tkNow = (await apiJson('GET', '/api/state', emp1Token)).data.state.tickets.find((t) => t.id === tk.id);
  assert.equal((await apiJson('PATCH', `/api/tickets/${tk.id}`, emp1Token, { fut: '2026-12-10', uat: '2026-12-08', expectedVersion: tkNow.version })).status, 400);
  const tkDates = (await apiJson('PATCH', `/api/tickets/${tk.id}`, emp1Token, { fut: '2026-12-06', uat: '2026-12-08', expectedVersion: tkNow.version })).data.ticket;

  // UI-02 & N-10: Multipart binary upload, magic-byte validation, empty/metadata-only blocked, X-Content-Type-Options: nosniff
  assert.equal((await apiJson('POST', `/api/tickets/${tk.id}/attachments`, emp1Token, { category: 'FUT', fileName: 'fake.pdf' })).status, 400);
  const badPdf = new FormData();
  badPdf.append('category', 'FUT');
  badPdf.append('file', new Blob(['NOT_A_PDF_EXE_MZ'], { type: 'application/pdf' }), 'spoofed.pdf');
  assert.equal((await fetch(`${BASE}/api/tickets/${tk.id}/attachments`, { method: 'POST', headers: { Authorization: `Bearer ${emp1Token}` }, body: badPdf })).status, 400);

  const form = new FormData();
  form.append('category', 'FUT');
  form.append('file', new Blob(['%PDF-1.4\n%Valid mock SAP FUT test report\n'], { type: 'text/plain' }), 'fut_report.pdf');
  const upRes = await fetch(`${BASE}/api/tickets/${tk.id}/attachments`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${emp1Token}` },
    body: form,
  });
  assert.equal(upRes.status, 200);
  const upTicket = (await upRes.json()).ticket;
  const att = upTicket.attachments[0];
  assert.equal(att.hasFile, true);
  assert.equal((await fetch(`${BASE}/api/tickets/${tk.id}/attachments/${att.id}/download`, { headers: { Authorization: `Bearer ${c2Token}` } })).status, 403);
  const dlRes = await fetch(`${BASE}/api/tickets/${tk.id}/attachments/${att.id}/download`, { headers: { Authorization: `Bearer ${c1Token}` } });
  assert.equal(dlRes.status, 200);
  assert.equal(dlRes.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(dlRes.headers.get('content-type'), 'application/pdf');

  // PERF-01: Paginated tickets endpoint works cleanly
  const pageRes = await apiJson('GET', '/api/tickets?page=1&limit=1', emp1Token);
  assert.equal(pageRes.status, 200);
  assert.equal(pageRes.data.tickets.length, 1);

  // WF-01: Resolved -> Awaiting Confirmation -> Employee & Manager CANNOT bypass Client confirmation or pull back to Reopened!
  const tkRslv = (await apiJson('PATCH', `/api/tickets/${tk.id}`, emp1Token, { status: 'Resolved', expectedVersion: upTicket.version })).data.ticket;
  const tkWait = (await apiJson('PATCH', `/api/tickets/${tk.id}`, emp1Token, { status: 'Awaiting Confirmation', expectedVersion: tkRslv.version })).data.ticket;
  assert.equal((await apiJson('PATCH', `/api/tickets/${tk.id}`, emp1Token, { status: 'Closed', expectedVersion: tkWait.version })).status, 403);
  assert.equal((await apiJson('PATCH', `/api/tickets/${tk.id}`, emp1Token, { status: 'Reopened', expectedVersion: tkWait.version })).status, 403);
  assert.equal((await apiJson('PATCH', `/api/tickets/${tk.id}`, mgr1Token, { status: 'Reopened', expectedVersion: tkWait.version })).status, 403);

  const tkClosed = (await apiJson('PATCH', `/api/tickets/${tk.id}`, c1Token, { status: 'Closed', expectedVersion: tkWait.version })).data.ticket;
  assert.equal(tkClosed.uatConfirmedBy, c1.name);
  assert.equal((await apiJson('POST', `/api/tickets/${tk.id}/rating`, c1Token, { rating: 5, comment: 'Top class' })).status, 200);

  // WF-03 / SLA-03 / WF-08: Unlinked Travel + Project Travel deducted from Net Margin + SOS finality
  const trv = (await apiJson('POST', '/api/travels', emp1Token, { fromLocation: 'Delhi', toLocation: 'Mumbai', departureDate: '2026-12-10', returnDate: '2026-12-12', estimatedCost: 18000, purpose: 'Client Workshop' })).data.travel;
  const trvMgr = (await apiJson('POST', '/api/travels', mgr1Token, { fromLocation: 'Delhi', toLocation: 'London', departureDate: '2026-12-15', returnDate: '2026-12-18', estimatedCost: 90000, purpose: 'Executive' })).data.travel;
  assert.equal((await apiJson('PATCH', `/api/travels/${trvMgr.id}`, mgr1Token, { status: 'Approved' })).status, 403);
  assert.equal((await apiJson('PATCH', `/api/travels/${trv.id}`, mgr1Token, { status: 'Approved' })).status, 200);
  const sos = (await apiJson('POST', '/api/sos', emp1Token, { category: 'Hardware', urgency: 'High', subject: 'SSD Failed' })).data.sos;
  assert.equal((await apiJson('PATCH', `/api/sos/${sos.id}`, mgr1Token, { status: 'Resolved', resolutionNote: 'Issued' })).status, 200);
  assert.equal((await apiJson('PATCH', `/api/sos/${sos.id}`, mgr1Token, { status: 'Acknowledged' })).status, 400);

  // Director Report checks: INR currency, 1.7x costing (20h * 70 * 1.7 = 2380), totalNetMargin includes unlinked 18000 travel, Client Hero = Rohan
  const rep = (await apiJson('GET', '/api/reports/director', dirToken)).data;
  assert.equal(rep.currency, 'INR');
  assert.equal(rep.unlinkedApprovedTravel, 18000);
  assert.equal(rep.projectCosting.find((p) => p.projectId === p1.id).loadedLaborCost, 2380);
  assert.equal(rep.totalNetMargin, rep.totalProjectValue - rep.totalLoadedLaborCost - rep.totalApprovedTravel);
  assert.equal(rep.kpiLists.clientHeroes[0].id, e1.id);
  assert.equal(rep.resourceSummary.totalConsultants, 4);

  // SEC-05: Deactivated user existing token fails IMMEDIATELY on API!
  assert.equal((await apiJson('PATCH', `/api/users/${e2.id}`, admToken, { active: false })).status, 200);
  assert.equal((await apiJson('GET', '/api/state', emp2Token)).status, 401);

  // Roles & User Password Reset (#5 & #6): Custom role creation + permission enforcement + internal password reset
  const roleRes = await apiJson('POST', '/api/roles', admToken, {
    name: 'Restricted Basis',
    baseRole: 'Employee',
  });
  assert.equal(roleRes.status, 200);
  const restrictedRole = roleRes.data.role;
  assert.equal(restrictedRole.baseRole, 'Employee');

  const rolePatch = await apiJson('PATCH', `/api/roles/${restrictedRole.id}`, admToken, {
    serviceId: 'SVC-TIME-1',
    operateEnabled: false,
  });
  assert.equal(rolePatch.status, 200);

  const uCustomRes = await apiJson('POST', '/api/users', admToken, {
    name: 'Karan Restricted',
    email: 'karan.restricted@spoc.local',
    roleId: restrictedRole.id,
  });
  assert.equal(uCustomRes.status, 200);
  assert.ok(uCustomRes.data.temporaryPassword);
  assert.equal(uCustomRes.data.user.role, 'Employee');
  assert.equal(uCustomRes.data.user.roleId, restrictedRole.id);
  assert.equal(uCustomRes.data.user.roleName, 'Restricted Basis');

  const customToken = await completeFirstLogin(
    'karan.restricted@spoc.local',
    uCustomRes.data.temporaryPassword,
    'KaranCustom#2026'
  );
  assert.equal((await apiJson('POST', `/api/tickets/${tk.id}/hours`, customToken, { hours: 1 })).status, 403);

  // Admin self-reset blocked (400), other user reset issues unique one-time temporary password (200)
  assert.equal((await apiJson('POST', '/api/users/A1/reset-password', admToken, {})).status, 400);
  const resetUserRes = await apiJson('POST', `/api/users/${uCustomRes.data.user.id}/reset-password`, admToken, {});
  assert.equal(resetUserRes.status, 200);
  assert.ok(resetUserRes.data.temporaryPassword);
  assert.equal((await apiJson('GET', '/api/state', customToken)).status, 401);
  const reAuthRes = await apiJson('POST', '/api/auth/login', null, {
    identifier: 'karan.restricted@spoc.local',
    password: resetUserRes.data.temporaryPassword,
  });
  assert.equal(reAuthRes.status, 200);
  assert.equal(reAuthRes.data.actor.mustChangePassword, true);

  // N-11: Reset requires RESET SPOC, clears operational tables & uploads ONLY, preserves users/clients/projects/audit_log!
  assert.equal((await apiJson('POST', '/api/reset', admToken, {})).status, 400);
  const resetOk = await apiJson('POST', '/api/reset', admToken, { confirmText: 'RESET SPOC' });
  assert.equal(resetOk.status, 200);
  assert.equal(resetOk.data.state.tickets.length, 0);
  assert.equal(resetOk.data.state.travelRequests.length, 0);
  assert.equal(resetOk.data.state.clients.length, 2);
  assert.equal(resetOk.data.state.projects.length, 3);
  assert.ok(resetOk.data.state.users.length >= 6);
  assert.ok(resetOk.data.state.auditLog.length > 5);
  assert.equal(fs.readdirSync(TEST_UPLOADS).length, 0);

  console.log('ALL SECURITY, WORKFLOW, SLA, COSTING, UPLOAD & GOVERNANCE AUDIT TESTS PASSED');
} catch (err) {
  console.error('Server logs:', childLogs);
  throw err;
} finally {
  child.kill();
  await new Promise((resolve) => {
    child.once('exit', resolve);
    setTimeout(resolve, 1500);
  });
  try { fs.rmSync(TEST_ROOT, { recursive: true, force: true }); } catch {}
}
