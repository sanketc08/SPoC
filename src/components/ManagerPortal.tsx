import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle, BarChart3, CheckCircle2, ChevronRight, Plane, ShieldAlert, Users, X, XCircle } from 'lucide-react';
import {
  computeEmployeeMetrics,
  computeProjectMetrics,
  fmtCurrency,
  getCurrencySymbol,
  isTicketSlaBreached,
  isTicketSlaWarning,
} from '../lib/metrics';
import {
  ActorIdentity,
  AppState,
  PresenceUser,
  Project,
  ProjectStatus,
  ProjectType,
  Ticket,
  TicketStatus,
} from '../types';
import {
  Avatar,
  Card,
  CrudToolbar,
  KpiCard,
  PriorityBadge,
  ProgressBar,
  StatusBadge,
} from './ui';
import { TicketTable } from './TicketTable';
import { AllocationTree } from './AllocationTree';
import { createEmptyIncidentDraft, IncidentDraft, SapIncidentForm } from './SapIncidentForm';

interface ManagerPortalProps {
  tab: number;
  state: AppState;
  actor: ActorIdentity;
  presence: PresenceUser[];
  lastSyncedTicketId?: string | null;
  quickCreateSignal: number;
  onNavigateTab: (tab: number) => void;
  onOpenTicket: (id: string, readOnly: boolean) => void;
  onQuickAssign: (id: string, assigneeId: string | null) => Promise<void>;
  onQuickStatus: (id: string, status: TicketStatus) => Promise<void>;
  onCreateTicket: (payload: Record<string, unknown>) => Promise<boolean>;
  onCreateProject: (payload: Partial<Project>) => Promise<boolean>;
  onUpdateProject: (id: string, payload: Partial<Project>) => Promise<boolean>;
  onRequestAllocation: (payload: {
    projectId: string;
    consultantId: string;
    hours: number;
    reason: string;
  }) => Promise<boolean>;
  onResolveAllocation: (id: string, status: 'Approved' | 'Declined') => Promise<void>;
  onResolveTravel: (id: string, status: 'Approved' | 'Declined') => Promise<void>;
  onResolveSos: (
    id: string,
    payload: { status: 'Acknowledged' | 'Resolved'; resolutionNote?: string }
  ) => Promise<void>;
}

const STATUS_COLORS: Record<TicketStatus, string> = {
  Parked: '#64748b',
  Open: '#005CB9',
  'In Progress': '#d97706',
  Escalated: '#dc2626',
  Resolved: '#16a34a',
  'Awaiting Confirmation': '#0284c7',
  Closed: '#94a3b8',
  Reopened: '#be185d',
};

export function ManagerPortal({
  tab,
  state,
  actor,
  presence,
  lastSyncedTicketId,
  quickCreateSignal,
  onNavigateTab,
  onOpenTicket,
  onQuickAssign,
  onQuickStatus,
  onCreateTicket,
  onCreateProject,
  onUpdateProject,
  onRequestAllocation,
  onResolveAllocation,
  onResolveTravel,
  onResolveSos,
}: ManagerPortalProps) {
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [showTicketCreate, setShowTicketCreate] = useState(false);
  const [lastSignal, setLastSignal] = useState(quickCreateSignal);
  const [incidentDraft, setIncidentDraft] = useState<IncidentDraft>(() =>
    createEmptyIncidentDraft(state, actor)
  );

  if (quickCreateSignal !== lastSignal) {
    setLastSignal(quickCreateSignal);
    setIncidentDraft(createEmptyIncidentDraft(state, actor));
    setShowTicketCreate(true);
  }

  // Project CRUD + Cross-project employee engagement inspector
  const [selectedProjId, setSelectedProjId] = useState<string | null>(null);
  const [projFormMode, setProjFormMode] = useState<'create' | 'change' | 'display' | null>(null);
  const [projDraft, setProjDraft] = useState<Partial<Project>>({});
  const [inspectedEmpId, setInspectedEmpId] = useState<string | null>(null);
  const [sosNotes, setSosNotes] = useState<Record<string, string>>({});

  // Team Performance tree state
  const [treeMode, setTreeMode] = useState<'project' | 'person'>('project');
  const [treeOpen, setTreeOpen] = useState<Record<string, boolean>>({});

  const activeEmployees = useMemo(
    () => state.users.filter((u) => u.active && u.role === 'Employee'),
    [state.users]
  );
  const managers = useMemo(
    () => state.users.filter((u) => u.active && u.role === 'Manager'),
    [state.users]
  );
  const clientMap = useMemo(() => new Map(state.clients.map((c) => [c.id, c])), [state.clients]);
  const userMap = useMemo(() => new Map(state.users.map((u) => [u.id, u])), [state.users]);

  const stats = useMemo(() => {
    const activeTks = state.tickets.filter((t) => t.status !== 'Parked');
    const total = state.tickets.length;
    const open = activeTks.filter((t) => t.status === 'Open' || t.status === 'Reopened').length;
    const prog = activeTks.filter((t) => t.status === 'In Progress').length;
    const esc = activeTks.filter((t) => t.status === 'Escalated').length;
    const breach = activeTks.filter((t) => isTicketSlaBreached(t)).length;
    const unassigned = activeTks.filter((t) => !t.asg && t.status !== 'Closed');
    const attention = activeTks.filter(
      (t) =>
        t.status === 'Escalated' ||
        isTicketSlaBreached(t) ||
        isTicketSlaWarning(t) ||
        (!t.asg && t.status !== 'Closed')
    );
    return { total, open, prog, esc, breach, unassigned, attention };
  }, [state.tickets]);

  function toggleTree(key: string) {
    setTreeOpen((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  function openProjectForm(mode: 'create' | 'change' | 'display') {
    if (mode === 'create') {
      setProjDraft({
        name: '',
        code: '',
        client: state.clients[0]?.id || '',
        mgr: managers[0]?.id || 'M1',
        type: 'Implementation',
        status: 'Active',
        budget: 25000,
        hourlyRate: 110,
        team: [],
      });
      setProjFormMode('create');
      return;
    }
    const target = state.projects.find((p) => p.id === selectedProjId);
    if (!target) return;
    setProjDraft({ ...target, team: [...target.team] });
    setProjFormMode(mode);
  }

  async function saveProjectForm() {
    if (projFormMode === 'display') {
      setProjFormMode(null);
      return;
    }
    const ok =
      projFormMode === 'create'
        ? await onCreateProject(projDraft)
        : projDraft.id
          ? await onUpdateProject(projDraft.id, projDraft)
          : false;
    if (ok) {
      setProjFormMode(null);
      setSelectedProjId(null);
    }
  }

  async function submitIncident(parked = false) {
    if (!incidentDraft.title.trim()) return;
    const ok = await onCreateTicket({
      ...incidentDraft,
      asg: incidentDraft.asg || null,
      parked,
    });
    if (ok) {
      setShowTicketCreate(false);
      setIncidentDraft(createEmptyIncidentDraft(state, actor));
    }
  }

  // TAB 0: DASHBOARD
  if (tab === 0) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          <KpiCard label="Total Incidents" value={stats.total} delay={0} onClick={() => onNavigateTab(1)} />
          <KpiCard
            label="Open / Reopened"
            value={stats.open}
            tone="brand"
            delay={0.04}
            onClick={() => onNavigateTab(1)}
          />
          <KpiCard
            label="In Progress"
            value={stats.prog}
            tone="warn"
            delay={0.08}
            onClick={() => onNavigateTab(1)}
          />
          <KpiCard
            label="Escalated"
            value={stats.esc}
            tone="danger"
            delay={0.12}
            onClick={() => onNavigateTab(1)}
          />
          <KpiCard
            label="SLA Breached"
            value={stats.breach}
            tone="danger"
            delay={0.16}
            onClick={() => onNavigateTab(1)}
          />
        </div>

        {stats.unassigned.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-900"
          >
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
              <span>
                <b>{stats.unassigned.length} unassigned incident(s)</b> awaiting triage:{' '}
                <b>{stats.unassigned.map((t) => t.id).join(', ')}</b>
              </span>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab(1)}
              className="rounded-lg bg-rose-600 px-3 py-1 font-semibold text-white hover:bg-rose-700"
            >
              Open Triage Queue
            </button>
          </motion.div>
        )}

        <div className="grid gap-4 lg:grid-cols-[1.55fr_1fr]">
          <Card
            title="Needs Attention"
            subtitle="Escalated, SLA at-risk, or unassigned — assign or update inline"
            delay={0.08}
          >
            <TicketTable
              tickets={stats.attention}
              state={state}
              role="Manager"
              selectedId={selectedTicketId}
              lastSyncedTicketId={lastSyncedTicketId}
              onSelect={(id) => setSelectedTicketId((prev) => (prev === id ? null : id))}
              onOpen={onOpenTicket}
              onQuickAssign={onQuickAssign}
              onQuickStatus={onQuickStatus}
              presence={presence}
            />
          </Card>

          <Card title="Live Team Bandwidth" subtitle="Click an operator to inspect drill-down" delay={0.12}>
            <div className="space-y-2">
              {activeEmployees.map((emp) => {
                const m = computeEmployeeMetrics(emp, state.tickets, null, state.projects);
                return (
                  <motion.button
                    key={emp.id}
                    whileHover={{ x: 3 }}
                    type="button"
                    onClick={() => {
                      setTreeMode('person');
                      setTreeOpen({ [`pe-${emp.id}`]: true });
                      onNavigateTab(3);
                    }}
                    className="flex w-full items-center gap-3 rounded-xl border border-transparent px-3 py-2 text-left text-xs transition hover:border-brand-200 hover:bg-brand-50/50"
                  >
                    <Avatar name={emp.name} color={emp.color} size={28} />
                    <span className="w-24 truncate font-bold text-slate-800">{emp.name}</span>
                    <span className="rounded-md bg-ash-100 px-2 py-0.5 text-[10.5px] font-semibold text-ash-700">
                      {m.open} open
                    </span>
                    <div className="flex-1">
                      <ProgressBar
                        pct={m.util}
                        color={
                          m.util > 100
                            ? 'bg-rose-600'
                            : m.util > 75
                              ? 'bg-amber-500'
                              : 'bg-brand-600'
                        }
                      />
                    </div>
                    <span className="w-16 text-right font-semibold text-emerald-700">
                      {m.freeHrs}h free
                    </span>
                  </motion.button>
                );
              })}
            </div>
          </Card>
        </div>
      </div>
    );
  }

  // TAB 1: TICKETS (SAP Incident Create + Queue)
  if (tab === 1) {
    return (
      <Card
        title="Incident Helpdesk — All Tickets"
        subtitle="Select a row then Change / Display · Double-click opens Incident Workspace · Create Incident supports Raise & Park"
      >
        <CrudToolbar
          hasSelection={Boolean(selectedTicketId)}
          mode={showTicketCreate ? 'create' : null}
          createLabel="Create Incident"
          onCreate={() => {
            setIncidentDraft(createEmptyIncidentDraft(state, actor));
            setShowTicketCreate((v) => !v);
          }}
          onChange={() => selectedTicketId && onOpenTicket(selectedTicketId, false)}
          onDisplay={() => selectedTicketId && onOpenTicket(selectedTicketId, true)}
        />

        <AnimatePresence>
          {showTicketCreate && (
            <motion.div
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              className="mb-5 rounded-2xl border-2 border-brand-600 bg-ash-50 p-4"
            >
              <SapIncidentForm
                mode="create"
                draft={incidentDraft}
                state={state}
                actor={actor}
                onChange={(patch) => setIncidentDraft((prev) => ({ ...prev, ...patch }))}
                onRaiseOrSave={submitIncident}
                onCancel={() => setShowTicketCreate(false)}
              />
            </motion.div>
          )}
        </AnimatePresence>

        <TicketTable
          tickets={state.tickets}
          state={state}
          role="Manager"
          selectedId={selectedTicketId}
          lastSyncedTicketId={lastSyncedTicketId}
          onSelect={(id) => setSelectedTicketId((prev) => (prev === id ? null : id))}
          onOpen={onOpenTicket}
          onQuickAssign={onQuickAssign}
          onQuickStatus={onQuickStatus}
          presence={presence}
        />
      </Card>
    );
  }

  // TAB 2: PROJECTS (with Cross-Project Employee Engagement Inspector)
  if (tab === 2) {
    const ro = projFormMode === 'display';
    const inspectedEmp = inspectedEmpId ? userMap.get(inspectedEmpId) : null;
    const inspectedEngagements = inspectedEmp
      ? state.projects.filter((p) => p.team.includes(inspectedEmp.id))
      : [];
    const inspectedMetrics = inspectedEmp
      ? computeEmployeeMetrics(inspectedEmp, state.tickets, null, state.projects)
      : null;

    return (
      <div className="space-y-4">
        <Card
          title="Projects & Cross-Project Employee Engagement"
          subtitle="Click any team member chip to inspect where that employee is engaged across all projects"
        >
          <CrudToolbar
            hasSelection={Boolean(selectedProjId)}
            mode={projFormMode}
            createLabel="Create Project"
            onCreate={() => openProjectForm('create')}
            onChange={() => openProjectForm('change')}
            onDisplay={() => openProjectForm('display')}
            extra={
              <button
                type="button"
                disabled={!selectedProjId}
                onClick={() => {
                  if (!selectedProjId) return;
                  setTreeMode('project');
                  setTreeOpen({ [`pr-${selectedProjId}`]: true });
                  onNavigateTab(3);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-brand-700 hover:border-brand-300 disabled:cursor-not-allowed disabled:opacity-45"
              >
                <BarChart3 className="h-3.5 w-3.5" /> Performance
              </button>
            }
          />

          {/* Quick Employee Engagement Filter Bar */}
          <div className="mb-3 flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 bg-ash-50 px-3 py-2">
            <span className="mr-1 text-[10.5px] font-bold uppercase tracking-wider text-ash-500">
              Inspect Employee Engagement:
            </span>
            {activeEmployees.map((emp) => {
              const active = inspectedEmpId === emp.id;
              const count = state.projects.filter((p) => p.team.includes(emp.id)).length;
              return (
                <button
                  key={emp.id}
                  type="button"
                  onClick={() => setInspectedEmpId(active ? null : emp.id)}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
                    active
                      ? 'border-brand-600 bg-brand-600 text-white shadow-sm'
                      : 'border-slate-200 bg-white text-slate-700 hover:border-brand-300'
                  }`}
                >
                  <Avatar name={emp.name} color={emp.color} size={16} />
                  {emp.name}
                  <span
                    className={`rounded-full px-1.5 text-[9.5px] ${
                      active ? 'bg-white/20 text-white' : 'bg-ash-100 text-ash-700'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Animated Cross-Project Employee Engagement Panel */}
          <AnimatePresence>
            {inspectedEmp && inspectedMetrics && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                className="mb-4 overflow-hidden rounded-2xl border-2 border-brand-600 bg-brand-50/40 p-4"
              >
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <Avatar name={inspectedEmp.name} color={inspectedEmp.color} size={32} />
                    <div>
                      <div className="text-sm font-extrabold text-slate-900">
                        {inspectedEmp.name} — Cross-Project Engagement
                      </div>
                      <div className="text-[11px] text-ash-500">
                        {inspectedEngagements.length} active project(s) · Allocated{' '}
                        {inspectedMetrics.allocatedHrs}h / {inspectedEmp.cap}h ·{' '}
                        <span className="font-bold text-emerald-700">
                          {inspectedMetrics.freeHrs}h free bandwidth
                        </span>
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setInspectedEmpId(null)}
                    className="rounded-lg p-1 text-slate-400 hover:bg-white"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                {inspectedEngagements.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    Not assigned to any project team yet (100% available).
                  </p>
                ) : (
                  <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                    {inspectedEngagements.map((ep) => {
                      const em = computeEmployeeMetrics(inspectedEmp, state.tickets, ep.id);
                      return (
                        <div
                          key={ep.id}
                          className="rounded-xl border border-slate-200 bg-white p-3 text-xs shadow-sm"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-bold text-slate-900">{ep.name}</span>
                            <span className="rounded bg-ash-100 px-1.5 py-0.5 font-mono text-[10px] text-ash-700">
                              {ep.code}
                            </span>
                          </div>
                          <div className="mt-1 text-[11px] text-ash-500">
                            {clientMap.get(ep.client)?.company} · {ep.status}
                          </div>
                          <div className="mt-2 flex items-center gap-2 text-[11px] font-semibold">
                            <span className="rounded bg-brand-50 px-2 py-0.5 text-brand-700">
                              {em.open} open
                            </span>
                            <span className="rounded bg-ash-100 px-2 py-0.5 text-ash-700">
                              {em.hrs}h logged
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>

          {projFormMode && (
            <motion.div
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              className="mb-4 rounded-xl border-2 border-brand-600 bg-brand-50/30 p-4"
            >
              <h4 className="mb-3 text-xs font-extrabold uppercase tracking-wider text-brand-900">
                {projFormMode === 'create'
                  ? 'Create Project'
                  : `${projFormMode === 'change' ? 'Edit' : 'View'} Project — ${projDraft.name}`}
              </h4>
              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-brand-700">
                    Project Name *
                  </label>
                  <input
                    disabled={ro}
                    value={projDraft.name || ''}
                    onChange={(e) => setProjDraft({ ...projDraft, name: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs disabled:bg-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-brand-700">
                    Project Code *
                  </label>
                  <input
                    disabled={ro}
                    value={projDraft.code || ''}
                    onChange={(e) => setProjDraft({ ...projDraft, code: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs disabled:bg-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-brand-700">
                    Client
                  </label>
                  <select
                    disabled={ro}
                    value={projDraft.client || ''}
                    onChange={(e) => setProjDraft({ ...projDraft, client: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-100"
                  >
                    {state.clients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.company}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-brand-700">
                    Type
                  </label>
                  <select
                    disabled={ro}
                    value={projDraft.type || 'Implementation'}
                    onChange={(e) =>
                      setProjDraft({ ...projDraft, type: e.target.value as ProjectType })
                    }
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-100"
                  >
                    {['Implementation', 'CR', 'AMC', 'Demo', 'Rollout'].map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-brand-700">
                    Lead Manager
                  </label>
                  <select
                    disabled={ro}
                    value={projDraft.mgr || ''}
                    onChange={(e) => setProjDraft({ ...projDraft, mgr: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-100"
                  >
                    {managers.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-brand-700">
                    Status
                  </label>
                  <select
                    disabled={ro}
                    value={projDraft.status || 'Active'}
                    onChange={(e) =>
                      setProjDraft({ ...projDraft, status: e.target.value as ProjectStatus })
                    }
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-100"
                  >
                    {['Active', 'On Hold', 'Completed'].map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-brand-700">
                    Project Value ({getCurrencySymbol(state.settings?.currency)})
                  </label>
                  <input
                    disabled={ro}
                    type="number"
                    value={projDraft.budget ?? 25000}
                    onChange={(e) => setProjDraft({ ...projDraft, budget: Number(e.target.value) })}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs disabled:bg-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-brand-700">
                    Rate ({getCurrencySymbol(state.settings?.currency)}/hr)
                  </label>
                  <input
                    disabled={ro}
                    type="number"
                    value={projDraft.hourlyRate ?? 110}
                    onChange={(e) =>
                      setProjDraft({ ...projDraft, hourlyRate: Number(e.target.value) })
                    }
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs disabled:bg-slate-100"
                  />
                </div>
              </div>

              <div className="mt-3 rounded-xl border border-slate-200 bg-white p-3">
                <div className="mb-2 flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-slate-500">
                  <Users className="h-3.5 w-3.5" /> Assigned Project Team ({projDraft.team?.length || 0})
                </div>
                <div className="flex flex-wrap gap-2">
                  {activeEmployees.map((emp) => {
                    const assigned = (projDraft.team || []).includes(emp.id);
                    return (
                      <button
                        key={emp.id}
                        type="button"
                        disabled={ro}
                        onClick={() => {
                          const cur = projDraft.team || [];
                          setProjDraft({
                            ...projDraft,
                            team: assigned ? cur.filter((id) => id !== emp.id) : [...cur, emp.id],
                          });
                        }}
                        className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition ${
                          assigned
                            ? 'border-brand-600 bg-brand-600 text-white'
                            : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-brand-300'
                        } disabled:opacity-60`}
                      >
                        <Avatar name={emp.name} color={emp.color} size={18} />
                        {emp.name}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="mt-3 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setProjFormMode(null)}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600"
                >
                  Cancel
                </button>
                {ro ? (
                  <button
                    type="button"
                    onClick={() => setProjFormMode('change')}
                    className="rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    Switch to Change
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={saveProjectForm}
                    className="rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-700"
                  >
                    {projFormMode === 'create' ? 'Create Project' : 'Save Changes'}
                  </button>
                )}
              </div>
            </motion.div>
          )}

          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-ash-50 text-[10.5px] font-bold uppercase tracking-wider text-ash-500">
                  <th className="px-3 py-2.5">Project</th>
                  <th className="px-3 py-2.5">Client</th>
                  <th className="px-3 py-2.5">Type</th>
                  <th className="px-3 py-2.5">Lead Manager</th>
                  <th className="px-3 py-2.5">Team (Click to inspect engagement)</th>
                  <th className="px-3 py-2.5">Tickets (Open/Total)</th>
                  <th className="px-3 py-2.5">Progress</th>
                  <th className="px-3 py-2.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {state.projects.map((p) => {
                  const m = computeProjectMetrics(p.id, state.tickets);
                  const selected = selectedProjId === p.id;
                  const mgr = userMap.get(p.mgr);
                  const cli = clientMap.get(p.client);
                  return (
                    <tr
                      key={p.id}
                      onClick={() => {
                        setSelectedProjId(selected ? null : p.id);
                        setProjFormMode(null);
                      }}
                      className={`cursor-pointer transition-colors ${
                        selected
                          ? 'bg-brand-50/80 shadow-[inset_3px_0_0_rgb(var(--brand-600))]'
                          : 'hover:bg-ash-50'
                      }`}
                    >
                      <td className="px-3 py-2.5">
                        <span className="font-bold text-slate-900">{p.name}</span>{' '}
                        <span className="rounded bg-ash-100 px-1.5 py-0.5 font-mono text-[10.5px] text-ash-700">
                          {p.code}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-slate-600">{cli?.company || p.client}</td>
                      <td className="px-3 py-2.5 text-slate-600">{p.type}</td>
                      <td className="px-3 py-2.5 font-medium text-slate-800">{mgr?.name || p.mgr}</td>
                      <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
                        <div className="flex flex-wrap gap-1">
                          {p.team.length > 0 ? (
                            p.team.map((eid) => {
                              const emp = userMap.get(eid);
                              if (!emp) return null;
                              const isHighlighted = inspectedEmpId === eid;
                              return (
                                <button
                                  key={eid}
                                  type="button"
                                  onClick={() =>
                                    setInspectedEmpId(isHighlighted ? null : eid)
                                  }
                                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-semibold transition ${
                                    isHighlighted
                                      ? 'border-brand-600 bg-brand-600 text-white'
                                      : 'border-slate-200 bg-ash-50 text-slate-700 hover:border-brand-400'
                                  }`}
                                  title="Click to see all projects this employee is engaged on"
                                >
                                  <Avatar name={emp.name} color={emp.color} size={16} />
                                  {emp.name}
                                </button>
                              );
                            })
                          ) : (
                            <span className="text-slate-400">No team</span>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <span className="font-semibold text-slate-800">
                          {m.open} / {m.total}
                        </span>{' '}
                        {m.breach > 0 && (
                          <span className="ml-1 rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                            {m.breach} breach
                          </span>
                        )}
                      </td>
                      <td className="min-w-[120px] px-3 py-2.5">
                        <ProgressBar pct={m.prog} />
                        <span className="mt-0.5 block text-[10.5px] text-slate-400">
                          {m.prog}% closed
                        </span>
                      </td>
                      <td className="px-3 py-2.5">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-bold ${
                            p.status === 'Active'
                              ? 'bg-emerald-50 text-emerald-700'
                              : p.status === 'On Hold'
                                ? 'bg-amber-50 text-amber-700'
                                : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {p.status}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    );
  }

  // TAB 4: PROJECT ALLOCATION TREE & BANDWIDTH REQUESTS
  if (tab === 4) {
    return (
      <AllocationTree
        state={state}
        onRequestAllocation={onRequestAllocation}
        onResolveAllocation={onResolveAllocation}
      />
    );
  }

  // TAB 5: TRAVEL REQUESTS & EMPLOYEE SOS ALERTS
  if (tab === 5) {
    const travels = state.travelRequests || [];
    const sosList = state.sosRequests || [];
    return (
      <div className="grid gap-4 lg:grid-cols-2">
        <Card
          title={`Employee Travel Requests (${travels.length})`}
          subtitle="Approve or decline travel — approved cost updates Director Project Costing"
        >
          {travels.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-400">No travel requests submitted.</p>
          ) : (
            <div className="space-y-2.5 text-xs">
              {travels.map((tr) => (
                <div
                  key={tr.id}
                  className="rounded-xl border border-slate-200 bg-ash-50/60 p-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-slate-900">
                      <Plane className="mr-1 inline h-3.5 w-3.5 text-brand-600" />
                      {tr.employeeName} · {tr.fromLocation} → {tr.toLocation}
                    </span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                        tr.status === 'Approved'
                          ? 'bg-emerald-50 text-emerald-700'
                          : tr.status === 'Declined'
                            ? 'bg-rose-50 text-rose-700'
                            : 'bg-amber-50 text-amber-800'
                      }`}
                    >
                      {tr.status}
                    </span>
                  </div>
                  <div className="mt-1 text-[11px] text-ash-500">
                    {tr.departureDate} to {tr.returnDate} · {tr.travelMode} ·{' '}
                    {fmtCurrency(tr.estimatedCost, state.settings?.currency || 'INR')}
                    {tr.accommodationNeeded ? ' · Hotel Requested' : ''}
                  </div>
                  <div className="mt-1 text-slate-700">{tr.purpose}</div>
                  {tr.status === 'Pending' && tr.employeeId !== actor.id && (
                    <div className="mt-2.5 flex gap-2">
                      <button
                        type="button"
                        onClick={() => onResolveTravel(tr.id, 'Approved')}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-700"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" /> Approve
                      </button>
                      <button
                        type="button"
                        onClick={() => onResolveTravel(tr.id, 'Declined')}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-100"
                      >
                        <XCircle className="h-3.5 w-3.5" /> Decline
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card
          title={`Employee SOS Alerts (${sosList.length})`}
          subtitle="Acknowledge and resolve Accommodation, Hardware, IT Access & Safety requests"
        >
          {sosList.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-400">No SOS alerts raised.</p>
          ) : (
            <div className="space-y-2.5 text-xs">
              {sosList.map((s) => (
                <div
                  key={s.id}
                  className="rounded-xl border border-slate-200 bg-ash-50/60 p-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-slate-900">
                      <ShieldAlert className="mr-1 inline h-3.5 w-3.5 text-rose-600" />
                      {s.employeeName} · [{s.category}] {s.subject}
                    </span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                        s.status === 'Resolved'
                          ? 'bg-emerald-50 text-emerald-700'
                          : s.status === 'Acknowledged'
                            ? 'bg-amber-50 text-amber-800'
                            : 'bg-rose-50 text-rose-700'
                      }`}
                    >
                      {s.status}
                    </span>
                  </div>
                  <div className="mt-1 text-[11px] text-ash-500">
                    Urgency: <b>{s.urgency}</b> · {s.location || 'Remote'} · {s.createdAt}
                  </div>
                  {s.details && <div className="mt-1 text-slate-700">{s.details}</div>}
                  {s.status !== 'Resolved' && (
                    <div className="mt-2.5 flex flex-wrap gap-2">
                      <input
                        value={sosNotes[s.id] ?? s.resolutionNote ?? ''}
                        onChange={(e) =>
                          setSosNotes((prev) => ({ ...prev, [s.id]: e.target.value }))
                        }
                        placeholder="Resolution / action note..."
                        className="min-w-[160px] flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs"
                      />
                      {s.status === 'Open' && (
                        <button
                          type="button"
                          onClick={() =>
                            onResolveSos(s.id, {
                              status: 'Acknowledged',
                              resolutionNote: sosNotes[s.id] || 'Acknowledged — team acting on this',
                            })
                          }
                          className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-800 hover:bg-amber-100"
                        >
                          Acknowledge
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          onResolveSos(s.id, {
                            status: 'Resolved',
                            resolutionNote: sosNotes[s.id] || 'Resolved by Management',
                          })
                        }
                        className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-700"
                      >
                        Resolve
                      </button>
                    </div>
                  )}
                  {s.status === 'Resolved' && s.resolutionNote && (
                    <div className="mt-1.5 rounded-lg bg-white px-2.5 py-1 text-[11px] text-emerald-800">
                      <b>Resolved ({s.handledBy}):</b> {s.resolutionNote}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    );
  }

  // TAB 3: TEAM PERFORMANCE
  const empMetricRows = activeEmployees.map((emp) => ({
    emp,
    m: computeEmployeeMetrics(emp, state.tickets, null, state.projects),
  }));

  const statusCounts = state.tickets.reduce<Record<string, number>>((acc, t) => {
    acc[t.status] = (acc[t.status] || 0) + 1;
    return acc;
  }, {});
  const totalTickets = state.tickets.length;

  let accPct = 0;
  const donutGradient =
    totalTickets > 0
      ? Object.entries(statusCounts)
          .map(([status, count]) => {
            const start = (accPct / totalTickets) * 100;
            accPct += count;
            const end = (accPct / totalTickets) * 100;
            return `${STATUS_COLORS[status as TicketStatus] || '#64748b'} ${start}% ${end}%`;
          })
          .join(', ')
      : '#e2e8f0 0% 100%';

  function renderTicketLeaf(t: Ticket) {
    return (
      <button
        key={t.id}
        type="button"
        onClick={() => onOpenTicket(t.id, false)}
        className="flex w-full items-center gap-2.5 rounded-lg px-3 py-1.5 text-left text-xs transition hover:bg-brand-50/70"
      >
        <span className="font-bold text-brand-700">{t.id}</span>
        <span className="min-w-0 flex-1 truncate font-medium text-slate-800">{t.title}</span>
        <PriorityBadge priority={t.pri} />
        <span className="rounded bg-ash-100 px-2 py-0.5 text-[10.5px] font-semibold text-ash-700">
          {t.hrs}h
        </span>
        <StatusBadge status={t.status} />
      </button>
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Utilization vs Capacity" subtitle="Line = 100% of weekly cap" delay={0}>
          <div className="space-y-3">
            {empMetricRows.map(({ emp, m }) => (
              <div key={emp.id} className="flex items-center gap-2.5 text-xs">
                <span className="w-20 truncate text-right font-semibold text-slate-700">
                  {emp.name}
                </span>
                <div className="relative h-4 flex-1 overflow-hidden rounded-md bg-ash-100">
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${Math.min(100, m.util / 1.5)}%` }}
                    transition={{ duration: 0.55 }}
                    className={`h-full rounded-md ${
                      m.util > 100
                        ? 'bg-rose-600'
                        : m.util > 75
                          ? 'bg-amber-500'
                          : 'bg-gradient-to-r from-brand-700 to-brand-400'
                    }`}
                  />
                  <span
                    className="absolute bottom-0 top-0 w-0.5 bg-ash-900/40"
                    style={{ left: `${100 / 1.5}%` }}
                  />
                </div>
                <span className="w-10 text-right font-bold text-slate-600">{m.util}%</span>
              </div>
            ))}
          </div>
        </Card>

        <Card title="Ticket Status Mix" delay={0.05}>
          <div className="flex items-center gap-5">
            <motion.div
              initial={{ scale: 0.85, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ duration: 0.45 }}
              className="relative h-32 w-32 shrink-0 rounded-full"
              style={{ background: `conic-gradient(${donutGradient})` }}
            >
              <div className="absolute inset-6 flex flex-col items-center justify-center rounded-full bg-white shadow-inner">
                <span className="text-xl font-extrabold text-slate-900">{totalTickets}</span>
                <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400">
                  Tickets
                </span>
              </div>
            </motion.div>
            <div className="flex-1 space-y-1.5 text-xs">
              {Object.entries(statusCounts).map(([status, count]) => (
                <div key={status} className="flex items-center gap-2">
                  <span
                    className="h-2.5 w-2.5 rounded-sm"
                    style={{ backgroundColor: STATUS_COLORS[status as TicketStatus] || '#64748b' }}
                  />
                  <span className="truncate text-slate-700">{status}</span>
                  <span className="ml-auto font-bold text-slate-500">
                    {count} · {totalTickets ? Math.round((count / totalTickets) * 100) : 0}%
                  </span>
                </div>
              ))}
            </div>
          </div>
        </Card>

        <Card title="SLA Compliance & Engagement" delay={0.1}>
          <div className="space-y-3">
            {empMetricRows.map(({ emp, m }) => (
              <div key={emp.id} className="flex items-center gap-2.5 text-xs">
                <span className="w-20 truncate text-right font-semibold text-slate-700">
                  {emp.name}
                </span>
                <div className="flex-1 space-y-1">
                  <div className="flex justify-between text-[10px] font-semibold text-slate-500">
                    <span>SLA {m.slaMet}%</span>
                    <span>Engage {m.eng}%</span>
                  </div>
                  <ProgressBar
                    pct={m.slaMet}
                    height="h-1.5"
                    color={m.slaMet >= 80 ? 'bg-emerald-600' : 'bg-rose-600'}
                  />
                  <ProgressBar pct={m.eng} height="h-1.5" color="bg-brand-500" />
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <Card
        title="Drill-Down Performance Tree"
        subtitle="Includes unassigned triage & all assignees — click any ticket leaf to inspect or edit"
        actions={
          <div className="inline-flex rounded-lg bg-ash-100 p-1 text-xs">
            <button
              type="button"
              onClick={() => setTreeMode('project')}
              className={`rounded-md px-3 py-1 font-semibold transition ${
                treeMode === 'project' ? 'bg-white text-brand-700 shadow-sm' : 'text-ash-500'
              }`}
            >
              Project-wise
            </button>
            <button
              type="button"
              onClick={() => setTreeMode('person')}
              className={`rounded-md px-3 py-1 font-semibold transition ${
                treeMode === 'person' ? 'bg-white text-brand-700 shadow-sm' : 'text-ash-500'
              }`}
            >
              Person-wise
            </button>
          </div>
        }
      >
        <div className="space-y-2.5">
          {treeMode === 'project'
            ? state.projects.map((p) => {
                const key = `pr-${p.id}`;
                const open = Boolean(treeOpen[key]);
                const pm = computeProjectMetrics(p.id, state.tickets);
                const projTickets = state.tickets.filter((t) => t.proj === p.id);
                const unassignedTickets = projTickets.filter((t) => !t.asg);
                const involvedUserIds = Array.from(
                  new Set([...p.team, ...projTickets.map((t) => t.asg).filter(Boolean) as string[]])
                );

                return (
                  <div key={p.id} className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                    <button
                      type="button"
                      onClick={() => toggleTree(key)}
                      className="flex w-full flex-wrap items-center gap-2.5 px-4 py-3 text-left text-xs hover:bg-ash-50"
                    >
                      <ChevronRight
                        className={`h-4 w-4 text-brand-600 transition-transform ${
                          open ? 'rotate-90' : ''
                        }`}
                      />
                      <span className="font-bold text-slate-900">{p.name}</span>
                      <span className="rounded bg-ash-100 px-1.5 py-0.5 font-mono text-[10.5px] text-ash-700">
                        {p.code}
                      </span>
                      <span className="text-slate-400">{clientMap.get(p.client)?.company}</span>
                      <div className="ml-auto flex flex-wrap items-center gap-2">
                        <span className="rounded bg-ash-100 px-2 py-0.5 text-[10.5px] font-semibold text-ash-700">
                          {pm.open}/{pm.total} open
                        </span>
                        <span className="rounded bg-ash-100 px-2 py-0.5 text-[10.5px] font-semibold text-ash-700">
                          {pm.hrs}h
                        </span>
                        {pm.unassigned > 0 && (
                          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                            {pm.unassigned} unassigned
                          </span>
                        )}
                        {pm.breach > 0 && (
                          <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                            {pm.breach} breach
                          </span>
                        )}
                        <div className="w-20">
                          <ProgressBar pct={pm.prog} />
                        </div>
                      </div>
                    </button>

                    <AnimatePresence>
                      {open && (
                        <motion.div
                          initial={{ opacity: 0, height: 0 }}
                          animate={{ opacity: 1, height: 'auto' }}
                          exit={{ opacity: 0, height: 0 }}
                          className="space-y-2 border-t border-slate-100 bg-ash-50/70 p-3 pl-8"
                        >
                          {unassignedTickets.length > 0 && (
                            <div className="rounded-xl border border-rose-200 bg-rose-50/60 p-2.5">
                              <div className="mb-1.5 text-[11px] font-bold text-rose-700">
                                Unassigned Triage ({unassignedTickets.length})
                              </div>
                              <div className="space-y-1">
                                {unassignedTickets.map(renderTicketLeaf)}
                              </div>
                            </div>
                          )}

                          {involvedUserIds.map((uid) => {
                            const emp = userMap.get(uid);
                            if (!emp) return null;
                            const subKey = `${key}-${uid}`;
                            const subOpen = Boolean(treeOpen[subKey]);
                            const em = computeEmployeeMetrics(emp, state.tickets, p.id);
                            const tks = projTickets.filter((t) => t.asg === uid);

                            return (
                              <div
                                key={uid}
                                className="overflow-hidden rounded-xl border border-slate-200 bg-white"
                              >
                                <button
                                  type="button"
                                  onClick={() => toggleTree(subKey)}
                                  className="flex w-full flex-wrap items-center gap-2.5 px-3 py-2 text-left text-xs hover:bg-ash-50"
                                >
                                  <ChevronRight
                                    className={`h-3.5 w-3.5 text-slate-500 transition-transform ${
                                      subOpen ? 'rotate-90' : ''
                                    }`}
                                  />
                                  <Avatar name={emp.name} color={emp.color} size={22} />
                                  <span className="font-bold text-slate-900">{emp.name}</span>
                                  <span className="rounded bg-ash-100 px-2 py-0.5 text-[10.5px] font-semibold text-ash-700">
                                    {em.open} open · {em.done} done · {em.hrs}h
                                  </span>
                                  {em.breach > 0 && (
                                    <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                                      {em.breach} SLA
                                    </span>
                                  )}
                                  <span className="ml-auto font-bold text-slate-600">
                                    SLA {em.slaMet}%
                                  </span>
                                </button>
                                {subOpen && (
                                  <div className="border-t border-slate-100 bg-ash-50/40 p-2 pl-7">
                                    {tks.length > 0 ? (
                                      tks.map(renderTicketLeaf)
                                    ) : (
                                      <p className="px-2 py-1 text-[11px] text-slate-400">
                                        No tickets assigned on this project yet.
                                      </p>
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                );
              })
            : activeEmployees.map((emp) => {
                const key = `pe-${emp.id}`;
                const open = Boolean(treeOpen[key]);
                const em = computeEmployeeMetrics(emp, state.tickets);
                const empTickets = state.tickets.filter((t) => t.asg === emp.id);
                const projIds = Array.from(new Set(empTickets.map((t) => t.proj)));

                return (
                  <div key={emp.id} className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                    <button
                      type="button"
                      onClick={() => toggleTree(key)}
                      className="flex w-full flex-wrap items-center gap-2.5 px-4 py-3 text-left text-xs hover:bg-ash-50"
                    >
                      <ChevronRight
                        className={`h-4 w-4 text-brand-600 transition-transform ${
                          open ? 'rotate-90' : ''
                        }`}
                      />
                      <Avatar name={emp.name} color={emp.color} size={24} />
                      <span className="min-w-[90px] font-bold text-slate-900">{emp.name}</span>
                      <span className="rounded bg-ash-100 px-2 py-0.5 text-[10.5px] font-semibold text-ash-700">
                        {em.open} open · {em.done} done · {em.hrs}h
                      </span>
                      {em.breach > 0 && (
                        <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                          {em.breach} SLA
                        </span>
                      )}
                      <div className="ml-auto flex items-center gap-3">
                        <span className="text-[11px] font-semibold text-slate-500">
                          Load {em.util}%
                        </span>
                        <span
                          className={`text-[11px] font-bold ${
                            em.slaMet >= 80 ? 'text-emerald-600' : 'text-rose-600'
                          }`}
                        >
                          SLA {em.slaMet}%
                        </span>
                      </div>
                    </button>

                    <AnimatePresence>
                      {open && (
                        <motion.div
                          initial={{ opacity: 0, height: 0 }}
                          animate={{ opacity: 1, height: 'auto' }}
                          exit={{ opacity: 0, height: 0 }}
                          className="space-y-2 border-t border-slate-100 bg-ash-50/70 p-3 pl-8"
                        >
                          {projIds.length === 0 ? (
                            <p className="text-xs text-slate-400">
                              No active assignments — available for triage.
                            </p>
                          ) : (
                            projIds.map((pid) => {
                              const p = state.projects.find((x) => x.id === pid);
                              const subKey = `${key}-${pid}`;
                              const subOpen = Boolean(treeOpen[subKey]);
                              const pEm = computeEmployeeMetrics(emp, state.tickets, pid);
                              const tks = empTickets.filter((t) => t.proj === pid);

                              return (
                                <div
                                  key={pid}
                                  className="overflow-hidden rounded-xl border border-slate-200 bg-white"
                                >
                                  <button
                                    type="button"
                                    onClick={() => toggleTree(subKey)}
                                    className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-xs hover:bg-ash-50"
                                  >
                                    <ChevronRight
                                      className={`h-3.5 w-3.5 text-slate-500 transition-transform ${
                                        subOpen ? 'rotate-90' : ''
                                      }`}
                                    />
                                    <span className="font-bold text-slate-900">
                                      {p?.name || pid}
                                    </span>
                                    <span className="ml-auto text-[11px] font-semibold text-slate-500">
                                      {pEm.open} open · {pEm.hrs}h
                                    </span>
                                  </button>
                                  {subOpen && (
                                    <div className="border-t border-slate-100 bg-ash-50/40 p-2 pl-7">
                                      {tks.map(renderTicketLeaf)}
                                    </div>
                                  )}
                                </div>
                              );
                            })
                          )}
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                );
              })}
        </div>
      </Card>
    </div>
  );
}
