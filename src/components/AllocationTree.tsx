import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  CheckCircle2,
  ChevronRight,
  GitBranch,
  UserPlus,
  X,
  XCircle,
} from 'lucide-react';
import { computeEmployeeMetrics } from '../lib/metrics';
import { AppState, Project, User } from '../types';
import { Avatar, Card, ProgressBar } from './ui';

interface AllocationTreeProps {
  state: AppState;
  onRequestAllocation: (payload: {
    projectId: string;
    consultantId: string;
    hours: number;
    reason: string;
  }) => Promise<boolean>;
  onResolveAllocation: (id: string, status: 'Approved' | 'Declined') => Promise<void>;
}

export function AllocationTree({
  state,
  onRequestAllocation,
  onResolveAllocation,
}: AllocationTreeProps) {
  const [viewMode, setViewMode] = useState<'project' | 'consultant'>('project');
  const [expanded, setExpanded] = useState<Record<string, boolean>>(() => {
    const init: Record<string, boolean> = {};
    for (const p of state.projects) init[`p-${p.id}`] = true;
    return init;
  });

  const [requestTargetProj, setRequestTargetProj] = useState<Project | null>(null);
  const [requestConsultant, setRequestConsultant] = useState<string>('');
  const [requestHours, setRequestHours] = useState<number>(8);
  const [requestReason, setRequestReason] = useState<string>('');

  const activeEmployees = useMemo(
    () => state.users.filter((u) => u.active && u.role === 'Employee'),
    [state.users]
  );
  const clientMap = useMemo(() => new Map(state.clients.map((c) => [c.id, c])), [state.clients]);
  const userMap = useMemo(() => new Map(state.users.map((u) => [u.id, u])), [state.users]);
  const projMap = useMemo(() => new Map(state.projects.map((p) => [p.id, p])), [state.projects]);

  const employeePool = useMemo(() => {
    return activeEmployees
      .map((emp) => {
        const metrics = computeEmployeeMetrics(emp, state.tickets, null, state.projects);
        const engagedProjects = state.projects.filter((p) => p.team.includes(emp.id));
        return { emp, metrics, engagedProjects };
      })
      .sort((a, b) => b.metrics.freeHrs - a.metrics.freeHrs);
  }, [activeEmployees, state.tickets, state.projects]);

  const availableCandidates = useMemo(() => {
    if (!requestTargetProj) return [];
    return employeePool.filter(
      ({ emp, metrics }) =>
        !requestTargetProj.team.includes(emp.id) && metrics.freeHrs > 0
    );
  }, [requestTargetProj, employeePool]);

  const requests = state.allocationRequests || [];

  function toggleNode(key: string) {
    setExpanded((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  function openRequestForProject(p: Project) {
    setRequestTargetProj(p);
    const firstAvailable = employeePool.find(
      ({ emp, metrics }) => !p.team.includes(emp.id) && metrics.freeHrs > 0
    );
    setRequestConsultant(firstAvailable?.emp.id || '');
    setRequestHours(Math.min(8, firstAvailable?.metrics.freeHrs || 8));
    setRequestReason('');
  }

  async function submitRequest(e: React.FormEvent) {
    e.preventDefault();
    if (!requestTargetProj || !requestConsultant) return;
    const ok = await onRequestAllocation({
      projectId: requestTargetProj.id,
      consultantId: requestConsultant,
      hours: requestHours,
      reason: requestReason.trim() || `Bandwidth requested for ${requestTargetProj.name}`,
    });
    if (ok) {
      setRequestTargetProj(null);
      setRequestReason('');
    }
  }

  return (
    <div className="space-y-4">
      <Card
        title="Project Allocation Tree & Bandwidth Pool"
        subtitle="Visual hierarchy of project staffing & consultant free capacity — ask for consultants where bandwidth exists"
        actions={
          <div className="inline-flex rounded-lg bg-ash-100 p-1 text-xs">
            <button
              type="button"
              onClick={() => setViewMode('project')}
              className={`rounded-md px-3 py-1 font-semibold transition ${
                viewMode === 'project' ? 'bg-white text-brand-700 shadow-sm' : 'text-ash-500'
              }`}
            >
              Project → Consultants
            </button>
            <button
              type="button"
              onClick={() => setViewMode('consultant')}
              className={`rounded-md px-3 py-1 font-semibold transition ${
                viewMode === 'consultant' ? 'bg-white text-brand-700 shadow-sm' : 'text-ash-500'
              }`}
            >
              Consultant → Engagements
            </button>
          </div>
        }
      >
        {/* Root Node */}
        <div className="mb-3 inline-flex items-center gap-2 rounded-xl border border-brand-200 bg-brand-50 px-3.5 py-2 text-xs font-extrabold text-brand-900">
          <GitBranch className="h-4 w-4 text-brand-600" />
          {viewMode === 'project'
            ? `Delivery Portfolio (${state.projects.length} Projects · ${activeEmployees.length} Consultants)`
            : `Consultant Bandwidth Pool (${activeEmployees.length} Active Consultants)`}
        </div>

        {/* Visual Tree with Ash/Blue Stems */}
        <div className="ml-4 space-y-3 border-l-2 border-brand-200 pl-5">
          {viewMode === 'project'
            ? state.projects.map((p, idx) => {
                const key = `p-${p.id}`;
                const isOpen = Boolean(expanded[key]);
                const cli = clientMap.get(p.client);
                const teamMembers = p.team
                  .map((id) => employeePool.find((x) => x.emp.id === id))
                  .filter(Boolean) as Array<{
                  emp: User;
                  metrics: ReturnType<typeof computeEmployeeMetrics>;
                  engagedProjects: Project[];
                }>;

                return (
                  <motion.div
                    key={p.id}
                    initial={{ opacity: 0, x: -8 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ duration: 0.25, delay: idx * 0.04 }}
                    className="relative"
                  >
                    {/* Horizontal branch connector */}
                    <span className="absolute -left-5 top-5 h-0.5 w-5 bg-brand-200" />

                    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                      <div className="flex flex-wrap items-center gap-2.5 px-4 py-3 hover:bg-ash-50/70">
                        <button
                          type="button"
                          onClick={() => toggleNode(key)}
                          className="flex flex-1 flex-wrap items-center gap-2.5 text-left text-xs"
                        >
                          <ChevronRight
                            className={`h-4 w-4 text-brand-600 transition-transform ${
                              isOpen ? 'rotate-90' : ''
                            }`}
                          />
                          <span className="font-extrabold text-slate-900">{p.name}</span>
                          <span className="rounded bg-ash-100 px-1.5 py-0.5 font-mono text-[10.5px] font-semibold text-ash-700">
                            {p.code}
                          </span>
                          <span className="text-ash-500">{cli?.company}</span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              p.status === 'Active'
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-amber-50 text-amber-700'
                            }`}
                          >
                            {p.status}
                          </span>
                          <span className="rounded-md bg-brand-50 px-2 py-0.5 text-[10.5px] font-bold text-brand-700">
                            {teamMembers.length} allocated
                          </span>
                        </button>

                        {p.status !== 'Completed' && (
                          <button
                            type="button"
                            onClick={() => openRequestForProject(p)}
                            className="inline-flex items-center gap-1 rounded-lg bg-brand-600 px-2.5 py-1 text-[11px] font-bold text-white shadow-sm transition hover:bg-brand-700"
                          >
                            <UserPlus className="h-3.5 w-3.5" /> Request Consultant
                          </button>
                        )}
                      </div>

                      <AnimatePresence>
                        {isOpen && (
                          <motion.div
                            initial={{ opacity: 0, height: 0 }}
                            animate={{ opacity: 1, height: 'auto' }}
                            exit={{ opacity: 0, height: 0 }}
                            className="border-t border-slate-100 bg-ash-50/60 px-4 py-3"
                          >
                            <div className="ml-4 space-y-2 border-l-2 border-slate-300 pl-4">
                              {teamMembers.length === 0 ? (
                                <p className="text-xs text-slate-400">
                                  No consultants allocated yet — use Request Consultant above.
                                </p>
                              ) : (
                                teamMembers.map(({ emp, metrics, engagedProjects }) => {
                                  const otherProjects = engagedProjects.filter((ep) => ep.id !== p.id);
                                  const loadPct = Math.min(
                                    100,
                                    Math.round((metrics.allocatedHrs / emp.cap) * 100)
                                  );
                                  return (
                                    <div
                                      key={emp.id}
                                      className="relative flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                                    >
                                      <span className="absolute -left-4 top-1/2 h-0.5 w-4 bg-slate-300" />
                                      <Avatar name={emp.name} color={emp.color} size={26} />
                                      <div className="min-w-[110px]">
                                        <div className="font-bold text-slate-900">{emp.name}</div>
                                        <div className="text-[10px] text-ash-500">
                                          {emp.department || 'SAP Consultant'}
                                        </div>
                                      </div>

                                      <div className="min-w-[140px] flex-1">
                                        <div className="mb-1 flex justify-between text-[10px] font-semibold text-ash-500">
                                          <span>
                                            Allocated {metrics.allocatedHrs}h / {emp.cap}h
                                          </span>
                                          <span
                                            className={
                                              metrics.freeHrs > 0
                                                ? 'font-bold text-emerald-700'
                                                : 'font-bold text-rose-600'
                                            }
                                          >
                                            {metrics.freeHrs > 0
                                              ? `${metrics.freeHrs}h free bandwidth`
                                              : 'Full capacity'}
                                          </span>
                                        </div>
                                        <ProgressBar
                                          pct={loadPct}
                                          height="h-1.5"
                                          color={
                                            loadPct >= 100
                                              ? 'bg-rose-600'
                                              : loadPct >= 75
                                                ? 'bg-amber-500'
                                                : 'bg-brand-600'
                                          }
                                        />
                                      </div>

                                      <div className="flex flex-wrap items-center gap-1">
                                        {otherProjects.length > 0 ? (
                                          otherProjects.map((op) => (
                                            <span
                                              key={op.id}
                                              className="rounded-md bg-ash-100 px-2 py-0.5 text-[10px] font-semibold text-ash-700"
                                              title={`Also engaged on ${op.name}`}
                                            >
                                              Also: {op.name}
                                            </span>
                                          ))
                                        ) : (
                                          <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                                            Dedicated
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                  );
                                })
                              )}
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  </motion.div>
                );
              })
            : employeePool.map(({ emp, metrics, engagedProjects }, idx) => {
                const key = `c-${emp.id}`;
                const isOpen = Boolean(expanded[key]);
                const loadPct = Math.min(100, Math.round((metrics.allocatedHrs / emp.cap) * 100));

                return (
                  <motion.div
                    key={emp.id}
                    initial={{ opacity: 0, x: -8 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ duration: 0.25, delay: idx * 0.04 }}
                    className="relative"
                  >
                    <span className="absolute -left-5 top-5 h-0.5 w-5 bg-brand-200" />
                    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                      <button
                        type="button"
                        onClick={() => toggleNode(key)}
                        className="flex w-full flex-wrap items-center gap-3 px-4 py-3 text-left text-xs hover:bg-ash-50"
                      >
                        <ChevronRight
                          className={`h-4 w-4 text-brand-600 transition-transform ${
                            isOpen ? 'rotate-90' : ''
                          }`}
                        />
                        <Avatar name={emp.name} color={emp.color} size={26} />
                        <span className="min-w-[95px] font-extrabold text-slate-900">
                          {emp.name}
                        </span>
                        <span className="rounded bg-ash-100 px-2 py-0.5 text-[10.5px] font-semibold text-ash-700">
                          {engagedProjects.length} project(s)
                        </span>
                        <div className="w-36">
                          <ProgressBar
                            pct={loadPct}
                            height="h-1.5"
                            color={
                              loadPct >= 100
                                ? 'bg-rose-600'
                                : loadPct >= 75
                                  ? 'bg-amber-500'
                                  : 'bg-brand-600'
                            }
                          />
                        </div>
                        <span
                          className={`ml-auto rounded-full px-2.5 py-0.5 text-[10.5px] font-bold ${
                            metrics.freeHrs > 0
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-rose-50 text-rose-700'
                          }`}
                        >
                          {metrics.freeHrs > 0
                            ? `${metrics.freeHrs}h available bandwidth`
                            : '0h free (Full)'}
                        </span>
                      </button>

                      <AnimatePresence>
                        {isOpen && (
                          <motion.div
                            initial={{ opacity: 0, height: 0 }}
                            animate={{ opacity: 1, height: 'auto' }}
                            exit={{ opacity: 0, height: 0 }}
                            className="border-t border-slate-100 bg-ash-50/60 px-4 py-3"
                          >
                            <div className="ml-4 space-y-2 border-l-2 border-slate-300 pl-4">
                              {engagedProjects.length === 0 ? (
                                <p className="text-xs text-slate-500">
                                  Unallocated — 100% bandwidth available for project assignment.
                                </p>
                              ) : (
                                engagedProjects.map((ep) => {
                                  const pm = computeEmployeeMetrics(emp, state.tickets, ep.id);
                                  return (
                                    <div
                                      key={ep.id}
                                      className="relative flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                                    >
                                      <span className="absolute -left-4 top-1/2 h-0.5 w-4 bg-slate-300" />
                                      <div>
                                        <span className="font-bold text-slate-900">{ep.name}</span>{' '}
                                        <span className="font-mono text-[10.5px] text-ash-500">
                                          ({ep.code})
                                        </span>
                                      </div>
                                      <div className="flex items-center gap-2 text-[11px] font-semibold text-ash-700">
                                        <span>{pm.open} open tickets</span>
                                        <span>·</span>
                                        <span>{pm.hrs}h logged</span>
                                      </div>
                                    </div>
                                  );
                                })
                              )}
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  </motion.div>
                );
              })}
        </div>
      </Card>

      {/* Bandwidth Allocation Requests Queue */}
      <Card
        title={`Consultant Bandwidth Requests (${requests.length})`}
        subtitle="Real-time cross-project staffing requests — approving automatically adds the consultant to the project team"
      >
        {requests.length === 0 ? (
          <p className="py-4 text-center text-xs text-slate-400">
            No bandwidth requests yet. Use Request Consultant on any project in the tree above.
          </p>
        ) : (
          <div className="space-y-2">
            {requests.map((reqItem) => {
              const targetProj = projMap.get(reqItem.projectId);
              const consultant = userMap.get(reqItem.consultantId);
              return (
                <div
                  key={reqItem.id}
                  className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-ash-50/50 px-3.5 py-2.5 text-xs"
                >
                  {consultant && <Avatar name={consultant.name} color={consultant.color} size={26} />}
                  <div className="min-w-[220px] flex-1">
                    <div className="font-bold text-slate-900">
                      {consultant?.name || reqItem.consultantId}{' '}
                      <span className="font-normal text-ash-500">requested for</span>{' '}
                      <span className="text-brand-700">{targetProj?.name || reqItem.projectId}</span>
                    </div>
                    <div className="text-[11px] text-ash-500">
                      {reqItem.hours}h/wk · Requested by {reqItem.requestedByName} ({reqItem.createdAt})
                      — {reqItem.reason}
                    </div>
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-bold ${
                      reqItem.status === 'Approved'
                        ? 'bg-emerald-50 text-emerald-700'
                        : reqItem.status === 'Declined'
                          ? 'bg-rose-50 text-rose-700'
                          : 'bg-amber-50 text-amber-800'
                    }`}
                  >
                    {reqItem.status}
                  </span>
                  {reqItem.status === 'Pending' && (
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => onResolveAllocation(reqItem.id, 'Approved')}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-700"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" /> Approve
                      </button>
                      <button
                        type="button"
                        onClick={() => onResolveAllocation(reqItem.id, 'Declined')}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-100"
                      >
                        <XCircle className="h-3.5 w-3.5" /> Decline
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Request Consultant Modal */}
      <AnimatePresence>
        {requestTargetProj && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setRequestTargetProj(null)}
              className="fixed inset-0 bg-ash-950/50 backdrop-blur-[2px]"
            />
            <motion.form
              initial={{ opacity: 0, scale: 0.95, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              onSubmit={submitRequest}
              className="relative z-10 w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl"
            >
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <h4 className="text-sm font-extrabold text-slate-900">
                    Request Consultant — {requestTargetProj.name}
                  </h4>
                  <p className="text-[11px] text-ash-500">
                    Only consultants not yet on this project with free bandwidth are shown first
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setRequestTargetProj(null)}
                  className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {availableCandidates.length === 0 ? (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-800">
                  All active consultants are either already allocated to this project or currently at
                  100% bandwidth capacity.
                </div>
              ) : (
                <div className="space-y-3">
                  <div>
                    <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-brand-700">
                      Available Consultant (with Bandwidth)
                    </label>
                    <select
                      required
                      value={requestConsultant}
                      onChange={(e) => setRequestConsultant(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold"
                    >
                      {availableCandidates.map(({ emp, metrics, engagedProjects }) => (
                        <option key={emp.id} value={emp.id}>
                          {emp.name} — {metrics.freeHrs}h free / {emp.cap}h (Currently:{' '}
                          {engagedProjects.map((ep) => ep.name).join(', ') || 'Bench'})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-brand-700">
                        Requested Hours / Week
                      </label>
                      <input
                        type="number"
                        min={2}
                        max={40}
                        value={requestHours}
                        onChange={(e) => setRequestHours(Number(e.target.value))}
                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-brand-700">
                        Purpose / Ticket Ref
                      </label>
                      <input
                        value={requestReason}
                        onChange={(e) => setRequestReason(e.target.value)}
                        placeholder="e.g. Support F110 & UAT cycle"
                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setRequestTargetProj(null)}
                      className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="rounded-lg bg-brand-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-brand-700"
                    >
                      Send Bandwidth Request
                    </button>
                  </div>
                </div>
              )}
            </motion.form>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
