# SPoC Portal — Standard Operating Procedures (SOPs), Security Architecture & User Manual

> [!NOTE]
> This manual aligns with the hardened SGN-themed SPoC build (`SGN · SPoC`), covering **Admin**, **Director**, **Manager**, **Employee (Consultant)**, and **Client** portals, live WebSocket ticket-delta sync, multipart attachment storage, real-time SLA clocks, and `1.7×` project costing in **INR (`₹`)**. A clean database seeds the governance **Admin** (`A1`) and reporting **Executive Director** (`D1`).

---

## Part 1: Verified E2E Stage-by-Stage Execution & Evidence (`stage_01` – `stage_12`)

> Visual screenshots for all 12 workflow stages remain attached in the artifact directory (`stage_01_login.png` through `stage_12_audit_log.png`).

````carousel
### Stage 1 — Hardened SGN Login Portal
- **Context:** Unauthenticated entry (`http://localhost:4000`) renders only the public SGN theme/currency config and empty login inputs (zero account lists or pre-filled passwords; zero unauthenticated `/api/state` or `/ws` access).
![Stage 1 — Clean Login Screen](C:/Users/DELL/.gemini/antigravity/brain/e3d06aa2-4a2a-48b7-b4dc-aac72edf4087/stage_01_login.png)
<!-- slide -->
### Stage 2 — Admin Onboarding (Users, Resource Metadata & Multi-Client Orgs)
- **Login Context:** `Admin` (`admin@spoc.local`)
- **Actions:** Created Managers, SAP Consultants (with `#SGN_...` Employee ID, Module, Cloud, Level `L1–L5`, Location, Onshore/Offshore, Reporting Manager), and isolated Clients with mandatory primary contacts.
![Stage 2 — Admin Users & Clients Onboarded](C:/Users/DELL/.gemini/antigravity/brain/e3d06aa2-4a2a-48b7-b4dc-aac72edf4087/stage_02_admin_users.png)
<!-- slide -->
### Stage 3 — Admin Services / Forms Toggle & Server Scope Enforcement
- **Login Context:** `Admin` (`admin@spoc.local`)
- **Actions:** Configured **Services & Forms** (`Settings` & `Data/Operation` switches + environment scope chips `PRD` / `QAS` / `DEV` / `SBX`), enforced in real time on ticket creation, transport logging, effort entry, allocation, and UAT closure.
![Stage 3 — Services & Forms Matrix](C:/Users/DELL/.gemini/antigravity/brain/e3d06aa2-4a2a-48b7-b4dc-aac72edf4087/stage_03_services_matrix.png)
<!-- slide -->
### Stage 4 — Manager Login & Single-User Multi-Project / Multi-Client Setup
- **Login Context:** `Manager`
- **Actions:** Created projects across separate clients with shared consultants staffed concurrently and inspected cross-project allocation & free weekly hours.
![Stage 4 — Cross-Project Employee Engagement](C:/Users/DELL/.gemini/antigravity/brain/e3d06aa2-4a2a-48b7-b4dc-aac72edf4087/stage_04_multi_project_engagement.png)
<!-- slide -->
### Stage 5 — Project Allocation Tree & SoD Bandwidth Approval
- **Login Context:** `Manager`
- **Actions:** Requested consultant bandwidth (`2–40h/wk` validated against free capacity), approved/declined by a separate Manager (enforcing Segregation of Duties), automatically writing `allocated_hours` into `project_members`.
![Stage 5 — Allocation Tree & Approved Request](C:/Users/DELL/.gemini/antigravity/brain/e3d06aa2-4a2a-48b7-b4dc-aac72edf4087/stage_05_allocation_tree.png)
<!-- slide -->
### Stage 6 — Client 1 Login: Park Draft, Raise P1 & Upload Evidence
- **Login Context:** Client Organization 1
- **Actions:** Parked drafts (`PARK`, SLA paused), raised prioritized incidents (`NEW`, live running `sla_due_at` countdown), and uploaded allow-listed binary attachments.
![Stage 6 — Client 1 Incidents (Parked & Open)](C:/Users/DELL/.gemini/antigravity/brain/e3d06aa2-4a2a-48b7-b4dc-aac72edf4087/stage_06_client1_incidents.png)
<!-- slide -->
### Stage 7 — Client 2 Login: Strict Organization Isolation
- **Login Context:** Client Organization 2
- **Actions:** Verified Client 2 only receives its own projects, tickets, and contacts across REST (`/api/state`), Search (`Ctrl+K`), WebSocket deltas, and attachment downloads.
![Stage 7 — Client 2 Multi-Client Isolation](C:/Users/DELL/.gemini/antigravity/brain/e3d06aa2-4a2a-48b7-b4dc-aac72edf4087/stage_07_client2_isolation.png)
<!-- slide -->
### Stage 8 — Manager Triage & Transport Details (Optimistic Lock Draft Retention)
- **Login Context:** `Manager`
- **Actions:** Assigned consultants (`Employee`/`Manager` only), populated SAP Transport Details with `expectedVersion` locking, and verified unsaved form drafts are preserved across version bumps/remarks.
![Stage 8 — Manager Incident & Transport Workspace](C:/Users/DELL/.gemini/antigravity/brain/e3d06aa2-4a2a-48b7-b4dc-aac72edf4087/stage_08_manager_incident_drawer.png)
<!-- slide -->
### Stage 9 — Employee Execution, Daily Effort Cap (24h/day) & UAT Handoff
- **Login Context:** `Employee`
- **Actions:** Logged `0.1h–24h` effort on assigned tickets (capped at `24h/day`), added private Internal Notes, uploaded & stored real `FUT` evidence, verified **FUT precedes UAT** date rule, and moved tickets `Resolved → Awaiting Confirmation`.
![Stage 9 — Employee Multi-Client Timesheet](C:/Users/DELL/.gemini/antigravity/brain/e3d06aa2-4a2a-48b7-b4dc-aac72edf4087/stage_09_employee_timesheet.png)
<!-- slide -->
### Stage 10 — Client UAT Confirmation, Download Evidence & Consultant Rating
- **Login Context:** Owning `Client`
- **Actions:** Downloaded `FUT` deliverable inside `Display (N)` modal, confirmed UAT via **Confirm & Close** (`Closed`, `Closed By` + `UAT Confirmed By` recorded), and rated consultant `1–5 ★` (feeding Director **Client Hero** KPI).
![Stage 10 — Client 1 UAT Closure](C:/Users/DELL/.gemini/antigravity/brain/e3d06aa2-4a2a-48b7-b4dc-aac72edf4087/stage_10_client_closure.png)
<!-- slide -->
### Stage 11 — Manager & Director Performance, Resources & Costing
- **Login Context:** `Manager` / `Director`
- **Actions:** Reviewed `Team Performance`, **Director → Project Management & Resources** (5 KPI telemetry cards, 7 filters, List/Grid, CSV Export), and `1.7×` Project Costing in `₹`.
![Stage 11 — Team Performance Drill-Down](C:/Users/DELL/.gemini/antigravity/brain/e3d06aa2-4a2a-48b7-b4dc-aac72edf4087/stage_11_team_performance.png)
<!-- slide -->
### Stage 12 — Admin Immutable Audit Log & Governance
- **Login Context:** `Admin` (`admin@spoc.local`)
- **Actions:** Verified immutable ISO-timestamped `audit_log` trail preserved across backups/resets and role-scoped visibility.
![Stage 12 — Admin Live Audit Log](C:/Users/DELL/.gemini/antigravity/brain/e3d06aa2-4a2a-48b7-b4dc-aac72edf4087/stage_12_audit_log.png)
````

---

## Part 2: Full Standard Operating Procedure (SOP) List

| SOP ID | Procedure Title | Authorized Role(s) | Trigger / Frequency | Key Steps & Enforced Controls |
|---|---|---|---|---|
| **SOP-01** | **Authentication, Account Lockout & Password Rotation** | All Roles | Every browser session | Sign in with unique Email, User ID, Employee Code (`#SGN_...`), or Client Code (display names rejected). `5` failed logins on an account identifier lock that account only for `5m` (`429`). Every bootstrap, Admin-created, or reset account receives a unique random one-time password (`must_change_password = 1`). Tokens require `SPOC_TOKEN_SECRET` in production and verify live `active` + `token_version` on REST requests and WebSocket frames. |
| **SOP-02** | **Internal User Onboarding & Governance** | Admin | New hire / exit / edit | Create `Admin`, `Director`, `Manager`, or `Employee` (`5–80h` cap, non-negative rate, SAP module, cloud, experience `L1–L5`, Onshore/Offshore, reporting manager). Admin displays the generated one-time password (`must_change_password = 1`) once for handoff. Soft-deactivate only; Admin cannot deactivate/demote self or last active Admin. |
| **SOP-03** | **Client Directory & One-Time Password Reset** | Admin | New client / credential reset | Unique uppercase code (`3–20` chars) & email checked globally across users + clients; `>=1` primary contact required. New clients & **Issue Reset** receive a unique single-use temporary password (`must_change_password = 1`) forcing password change at next login. |
| **SOP-04** | **Service Matrix, Currency & SGN Theme Control** | Admin | Policy / branding update | Toggle `Settings` / `Data/Operation` switches (`SVC-INC-1..4`, `SVC-PRJ-2`, `SVC-TIME-1`) & allowed Server scopes (`PRD`, `QAS`, `DEV`, `SBX`). Configure global Currency (`INR ₹` default / `USD $` / `EUR €`) and Theme (`SGN Royal Blue` default). |
| **SOP-05** | **Project Creation & Lead Ownership** | Lead Manager / Admin | New SOW / CR / AMS | Link valid Client + active `Manager` + active `Employee` team (validated against available capacity). Only the assigned Lead Manager or Admin can update project budget, rate, or staffing. |
| **SOP-06** | **Allocation Bandwidth Request & SoD Approval** | Manager | Staffing shortfall | Request `2–40h/wk` for an active `Employee` within remaining free capacity. Approval re-verifies live capacity before writing `allocated_hours` into `project_members` and requires a different Manager/Admin (self-approval blocked `403`). |
| **SOP-07** | **SAP Incident Creation (Park vs. Raise)** | Client / Manager | New issue or draft | Blocked if `SVC-INC-1` is disabled or server (`PRD`/`QAS`/`DEV`/`SBX`) is outside active Service Matrix scopes. **Park** pauses SLA timer (`PARK`); **Raise** starts live `sla_due_at` countdown (`8h` Critical, `24h` High, `72h` Medium, `120h` Low). |
| **SOP-08** | **Triage, Transport Details & Optimistic Locking** | Manager / Employee | Active incident | Managers assign (`Employee`/`Manager` only), set priorities, or move projects within the **same Client organization** (cross-client ticket moves blocked `403`); assigned Consultants update SAP dates (**FUT ≤ UAT**), Transport Details (`SVC-INC-3`), and Update Remarks (`expectedVersion` required; `baseVersionRef` stays pinned during concurrent edits to surface `409` conflicts safely). |
| **SOP-09** | **Effort Logging, Comments & Real File Attachments** | Employee / Manager | During resolution | Assigned consultants only (`assignee_id = actor.id`) may view, comment, attach files, or log `0.1h–24h` (`<=24h/day` cap). Uploads require real non-empty binaries matching magic-byte file signatures (`pdf`, `png`, `jpg`, `webp`, `xlsx`, `docx`, `xls`, `doc`, `txt`, `csv`); downloads serve canonical MIME + `X-Content-Type-Options: nosniff`. Move `In Progress → Resolved → Awaiting Confirmation`. |
| **SOP-10** | **Client UAT Confirmation & Consultant Rating** | Client (Owner Only) | `Awaiting Confirmation` | Admin is strictly read-only on incidents. Only the owning **Client** can close or reopen an `Awaiting Confirmation` ticket (consultants & managers cannot bypass Client sign-off), submit `1–5 ★` rating (avg `>= 4.5 ★` qualifies **Client Hero**), and edit allowed client-safe fields (`generalNotes` and `closureRemarks` are staff-only `403`). |
| **SOP-11** | **Director Insights, 1.7× Costing & KPI Review** | Director | Executive governance | Read-only portfolio reporting: **Project Management & Resources** (5 KPI cards, 7 filters, List/Grid, CSV Export), `Project Value − (((Hrs × Rate) × overheadMultiplier) + Approved Travel)` costing (including unlinked/general approved travel in portfolio margin), and 5 Workforce KPI lists (`Overloaded`, `Under Loaded`, `Fast Executioner`, `Poor Performer`, `Client Hero`). |
| **SOP-12** | **Consultant Travel Requests & Emergency SOS** | Employee / Manager | Travel or urgent need | Employees/Managers submit Travel (ISO dates, cost `>= 0`, dynamic portal currency) and SOS alerts (`Accommodation`, `Hardware`, `IT Access / VPN`, etc.). Managers/Admins approve/decline (SoD: self-approval blocked) and resolve SOS (final state; cannot reopen Resolved SOS). |

---

## Part 3: User Manual Highlights (Hardened Build)

### 1. Security & Workspace Architecture
- **Strict Role-Scoped Sync, Pagination & Deltas:** Logins (`/api/auth/login`), `/api/state`, `/api/tickets` (paginated), first-message authenticated WebSocket (`/ws` receiving `{ type: 'auth', token }` frame — never JWT in query string), Search (`Ctrl+K`), and attachment downloads strictly return only records authorized for the signed-in role and organization (`Client` never receives other clients' records, internal notes, or staff roster/workload/skills; `Employee` receives **only** tickets directly assigned to them — never unassigned tickets or peer consultants' tickets — and zero client contact emails). Ticket edits push compact `ticket:delta` frames; deactivated/suspended sockets disconnect immediately (`1008`).
- **Ctrl + K Command Palette:** Supports keyboard navigation (`↑` / `↓` / **`Enter`** to open highlighted ticket/tab match or Fast Action; `Esc` closes).
- **Documents Modal & Drawers:** Pressing `Esc` inside the **Display (N)** attachment modal closes only that modal, leaving the Incident Workspace open.
- **Operational-Only Clear Protection:** **Clear Operational Data (Admin Only)** requires typing **`RESET SPOC`**, aborts safely if the `.db` backup fails, deletes only operational tables (`tickets`, comments, remarks, attachments + uploaded binaries, allocations, travel, SOS), and preserves all `users`, `clients`, `projects`, `service_*`, `portal_settings`, and the immutable `audit_log` (disabled in `NODE_ENV=production` unless `SPOC_ALLOW_RESET=1`).

### 2. Default Currency, SLA Clock & Effort Rules
- **Live SLA Clock (`sla_due_at`):** Ticks continuously in real time during `Open`, `In Progress`, `Escalated`, and `Reopened` states, and pauses during `Parked`, `Resolved`, `Awaiting Confirmation`, and `Closed`.
- **SAP Date Sequence:** **Target FUT Date** must be on or before **Target UAT Date** (`FUT <= UAT`).
- **Bandwidth Calculation:** `Allocated Hours = MAX(SUM(project_members.allocated_hours), Weekly Logged Hours)`; `Free Bandwidth = Weekly Cap − Allocated Hours`.
- **Currency Formatting:** Defaults to **INR (`₹`)** (`Admin → Theme & Palette` switches globally between `INR ₹`, `USD $`, and `EUR €`).

### 3. Production Launch Requirements
```powershell
cd C:\Users\DELL\OneDrive\Desktop\SPOC
# Required in production:
$env:NODE_ENV = "production"
$env:SPOC_TOKEN_SECRET = "<your-long-random-32+-char-secret>"
npm start
```
For local desktop evaluation (`start-portal.bat` / `npm start` without `NODE_ENV=production`), SPoC automatically generates and persists a random 384-bit runtime secret in `database/.spoc_runtime_secret` (never stored in source code).
