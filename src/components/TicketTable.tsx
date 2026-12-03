import { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowUpDown, ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { ALLOWED_TRANSITIONS, getLiveSlaHrsLeft, isTicketSlaBreached } from '../lib/metrics';
import { AppState, PresenceUser, RoleType, Ticket, TicketStatus } from '../types';
import { Avatar, PriorityBadge, SlaIndicator, StatusBadge } from './ui';

type QuickFilter = 'all' | 'unassigned' | 'breached' | 'escalated' | 'awaiting' | 'parked';

export function TicketTable({
  tickets,
  state,
  role,
  selectedId,
  lastSyncedTicketId,
  onSelect,
  onOpen,
  onQuickAssign,
  onQuickStatus,
  presence = [],
  showAssignee = true,
}: {
  tickets: Ticket[];
  state: AppState;
  role: RoleType;
  selectedId: string | null;
  lastSyncedTicketId?: string | null;
  onSelect: (id: string) => void;
  onOpen: (id: string, readOnly: boolean) => void;
  onQuickAssign?: (ticketId: string, assigneeId: string | null) => void;
  onQuickStatus?: (ticketId: string, status: TicketStatus) => void;
  presence?: PresenceUser[];
  showAssignee?: boolean;
}) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<QuickFilter>('all');
  const [sortBy, setSortBy] = useState<'id' | 'sla' | 'pri' | 'hrs'>('id');
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 25;

  useEffect(() => {
    setPage(1);
  }, [search, filter, sortBy, tickets.length]);

  const projMap = useMemo(() => new Map(state.projects.map((p) => [p.id, p])), [state.projects]);
  const userMap = useMemo(() => new Map(state.users.map((u) => [u.id, u])), [state.users]);
  const activeEmps = useMemo(
    () => state.users.filter((u) => u.active && u.role === 'Employee'),
    [state.users]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const priRank: Record<string, number> = { Critical: 0, High: 1, Medium: 2, Low: 3 };

    const list = tickets.filter((t) => {
      if (filter === 'unassigned' && (t.asg !== null || t.status === 'Closed' || t.status === 'Parked')) return false;
      if (filter === 'breached' && !isTicketSlaBreached(t)) return false;
      if (filter === 'escalated' && t.status !== 'Escalated') return false;
      if (filter === 'awaiting' && t.status !== 'Awaiting Confirmation') return false;
      if (filter === 'parked' && t.status !== 'Parked') return false;

      if (!q) return true;
      const proj = projMap.get(t.proj);
      const asg = t.asg ? userMap.get(t.asg) : null;
      return (
        t.id.toLowerCase().includes(q) ||
        t.title.toLowerCase().includes(q) ||
        t.mod.toLowerCase().includes(q) ||
        (t.tcode || '').toLowerCase().includes(q) ||
        (t.server || '').toLowerCase().includes(q) ||
        t.status.toLowerCase().includes(q) ||
        (proj?.name.toLowerCase().includes(q) ?? false) ||
        (asg?.name.toLowerCase().includes(q) ?? false)
      );
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'sla') return getLiveSlaHrsLeft(a) - getLiveSlaHrsLeft(b);
      if (sortBy === 'pri') return (priRank[a.pri] ?? 9) - (priRank[b.pri] ?? 9);
      if (sortBy === 'hrs') return b.hrs - a.hrs;
      return b.id.localeCompare(a.id);
    });
  }, [tickets, search, filter, sortBy, projMap, userMap]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedRows = useMemo(
    () => filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [filtered, safePage]
  );

  const canQuickEdit = role === 'Manager' || role === 'Employee';
  const quickFilters: [QuickFilter, string][] =
    role === 'Employee'
      ? [
          ['all', 'All'],
          ['breached', 'SLA Breached'],
          ['escalated', 'Escalated'],
          ['awaiting', 'Awaiting Confirm'],
        ]
      : [
          ['all', 'All'],
          ['unassigned', 'Unassigned'],
          ['breached', 'SLA Breached'],
          ['escalated', 'Escalated'],
          ['awaiting', 'Awaiting Confirm'],
          ['parked', 'Parked'],
        ];

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by ID, TCode, title, project, SAP module, server..."
            className="w-full rounded-lg border border-slate-200 bg-ash-50/70 py-1.5 pl-8 pr-3 text-xs text-slate-900 transition focus:border-brand-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-100"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {quickFilters.map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                filter === key
                  ? 'bg-brand-600 text-white shadow-sm'
                  : 'bg-ash-50 text-ash-700 hover:bg-ash-100'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() =>
            setSortBy((prev) =>
              prev === 'id' ? 'sla' : prev === 'sla' ? 'pri' : prev === 'pri' ? 'hrs' : 'id'
            )
          }
          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
          title="Cycle sort order"
        >
          <ArrowUpDown className="h-3 w-3" />
          Sort: {sortBy.toUpperCase()}
        </button>
      </div>

      {!filtered.length ? (
        <div className="rounded-xl border border-dashed border-slate-200 py-8 text-center text-xs text-slate-500">
          No matching incidents.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200/80">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-slate-200 bg-ash-50 text-[10.5px] font-bold uppercase tracking-wider text-ash-500">
                <th className="px-3 py-2.5">Issue No / TCode</th>
                <th className="px-3 py-2.5">Short Description</th>
                <th className="px-3 py-2.5">Project / Server</th>
                <th className="px-3 py-2.5">Priority</th>
                {showAssignee && <th className="px-3 py-2.5">Responsible</th>}
                <th className="px-3 py-2.5">Effort</th>
                <th className="px-3 py-2.5">SLA</th>
                <th className="px-3 py-2.5">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white text-xs">
              {pagedRows.map((t, idx) => {
                const proj = projMap.get(t.proj);
                const asg = t.asg ? userMap.get(t.asg) : null;
                const viewers = presence.filter((p) => p.activeTicketId === t.id);
                const isSelected = selectedId === t.id;
                const justSynced = lastSyncedTicketId === t.id;
                const nextStatuses = (ALLOWED_TRANSITIONS[t.status] || []).filter((s) => {
                  if (role === 'Employee') {
                    if (s === 'Closed') return false;
                    if (t.status === 'Awaiting Confirmation' && s === 'Reopened') return false;
                    if (t.status === 'Closed' && s === 'Reopened') return false;
                  }
                  if (role === 'Manager' && t.status === 'Awaiting Confirmation' && ['Closed', 'Reopened'].includes(s)) {
                    return false;
                  }
                  return true;
                });

                return (
                  <motion.tr
                    key={t.id}
                    initial={{ opacity: 0, y: 4 }}
                    animate={{
                      opacity: 1,
                      y: 0,
                      backgroundColor: justSynced
                        ? 'rgba(0, 92, 185, 0.14)'
                        : isSelected
                          ? 'rgba(235, 243, 252, 0.85)'
                          : '#ffffff',
                    }}
                    transition={{ duration: 0.2, delay: Math.min(0.18, idx * 0.02) }}
                    onClick={() => onSelect(t.id)}
                    onDoubleClick={() => onOpen(t.id, false)}
                    className={`cursor-pointer transition-colors hover:bg-ash-50 ${
                      isSelected ? 'shadow-[inset_3px_0_0_rgb(var(--brand-600))]' : ''
                    }`}
                  >
                    <td className="whitespace-nowrap px-3 py-2.5">
                      <div className="flex items-center gap-1.5">
                        <span className="font-bold text-brand-700">{t.id}</span>
                        <span className="rounded bg-ash-100 px-1.5 py-0.5 text-[10px] font-semibold text-ash-700">
                          {t.mod}
                        </span>
                      </div>
                      {t.tcode && (
                        <div className="mt-0.5 font-mono text-[10px] text-slate-400">{t.tcode}</div>
                      )}
                    </td>
                    <td className="max-w-[300px] px-3 py-2.5">
                      <div className="truncate font-semibold text-slate-900">{t.title}</div>
                      {viewers.length > 0 && (
                        <div className="mt-0.5 flex items-center gap-1 text-[10px] font-medium text-emerald-700">
                          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
                          {viewers.map((v) => v.actorName).join(', ')} viewing
                        </div>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5">
                      <div className="text-slate-700">{proj?.name || t.proj}</div>
                      <div className="text-[10px] font-semibold text-ash-500">
                        {t.server || 'PRD'} · {t.natureOfTicket || 'Config'}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5">
                      <PriorityBadge priority={t.pri} />
                    </td>
                    {showAssignee && (
                      <td
                        className="whitespace-nowrap px-3 py-2.5"
                        onClick={(e) => {
                          if (role === 'Manager' && onQuickAssign) e.stopPropagation();
                        }}
                      >
                        {role === 'Manager' && onQuickAssign ? (
                          <select
                            value={t.asg || ''}
                            onChange={(e) => onQuickAssign(t.id, e.target.value || null)}
                            className={`rounded-md border px-2 py-1 text-[11px] font-medium focus:border-brand-600 focus:outline-none ${
                              !t.asg
                                ? 'border-rose-200 bg-rose-50 text-rose-700'
                                : 'border-slate-200 bg-white text-slate-700'
                            }`}
                          >
                            <option value="">Unassigned</option>
                            {activeEmps.map((emp) => (
                              <option key={emp.id} value={emp.id}>
                                {emp.name}
                              </option>
                            ))}
                          </select>
                        ) : asg ? (
                          <div className="flex items-center gap-1.5">
                            <Avatar name={asg.name} color={asg.color} size={20} />
                            <span className="font-medium text-slate-700">{asg.name}</span>
                          </div>
                        ) : (
                          <span className="font-semibold text-rose-600">Unassigned</span>
                        )}
                      </td>
                    )}
                    <td className="whitespace-nowrap px-3 py-2.5 font-semibold text-slate-700">
                      {t.hrs}h
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5">
                      <SlaIndicator ticket={t} />
                    </td>
                    <td
                      className="whitespace-nowrap px-3 py-2.5"
                      onClick={(e) => {
                        if (canQuickEdit && onQuickStatus && nextStatuses.length > 0) {
                          e.stopPropagation();
                        }
                      }}
                    >
                      {canQuickEdit && onQuickStatus && nextStatuses.length > 0 ? (
                        <select
                          value={t.status}
                          onChange={(e) => onQuickStatus(t.id, e.target.value as TicketStatus)}
                          className="rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-slate-800 focus:border-brand-600 focus:outline-none"
                        >
                          <option value={t.status}>{t.status}</option>
                          {nextStatuses.map((s) => (
                            <option key={s} value={s}>
                              → {s}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <StatusBadge status={t.status} />
                      )}
                    </td>
                  </motion.tr>
                );
              })}
            </tbody>
          </table>
          {totalPages > 1 && (
            <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
              <span>
                Showing <b>{(safePage - 1) * PAGE_SIZE + 1}</b>–
                <b>{Math.min(safePage * PAGE_SIZE, filtered.length)}</b> of{' '}
                <b>{filtered.length}</b> incidents
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="inline-flex items-center gap-0.5 rounded-md border border-slate-200 bg-white px-2 py-1 font-semibold disabled:opacity-40"
                >
                  <ChevronLeft className="h-3.5 w-3.5" /> Prev
                </button>
                <span className="px-1.5 font-bold">
                  Page {safePage} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="inline-flex items-center gap-0.5 rounded-md border border-slate-200 bg-white px-2 py-1 font-semibold disabled:opacity-40"
                >
                  Next <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
