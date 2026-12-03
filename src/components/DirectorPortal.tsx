import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Activity,
  AlertTriangle,
  Award,
  ChevronRight,
  Flame,
  Gauge,
  Plane,
  ShieldAlert,
  TrendingDown,
  Zap,
} from 'lucide-react';
import {
  computeEmployeeMetrics,
  computeProjectMetrics,
  fmtCurrency as formatMoney,
  isTicketSlaBreached,
} from '../lib/metrics';
import { AppState, Ticket } from '../types';
import { ResourceInsightsPanel } from './ResourceInsightsPanel';
import { Avatar, Card, KpiCard, PriorityBadge, ProgressBar, StatusBadge } from './ui';

interface DirectorPortalProps {
  tab: number;
  state: AppState;
  onNavigateTab: (tab: number) => void;
  onOpenTicket: (id: string, readOnly: boolean) => void;
}

type KpiSegmentKey =
  | 'all'
  | 'overloaded'
  | 'underLoaded'
  | 'fastExecutioners'
  | 'poorPerformers'
  | 'clientHeroes';

export function DirectorPortal({
  tab,
  state,
  onNavigateTab,
  onOpenTicket,
}: DirectorPortalProps) {
  const [expandedProjCost, setExpandedProjCost] = useState<Record<string, boolean>>({});
  const [expandedEmpPerf, setExpandedEmpPerf] = useState<Record<string, boolean>>({});
  const [treeOpen, setTreeOpen] = useState<Record<string, boolean>>({});
  const [empSearch, setEmpSearch] = useState('');
  const [kpiFilter, setKpiFilter] = useState<KpiSegmentKey>('all');

  const currency = state.settings?.currency || 'INR';
  const fmtCurrency = (n: number) => formatMoney(n, currency);
  const overheadMult = state.settings?.overheadMultiplier ?? 1.7;
  const clientMap = useMemo(() => new Map(state.clients.map((c) => [c.id, c])), [state.clients]);
  const userMap = useMemo(() => new Map(state.users.map((u) => [u.id, u])), [state.users]);
  const employees = useMemo(
    () => state.users.filter((u) => u.role === 'Employee' && u.active),
    [state.users]
  );
  const travels = state.travelRequests || [];
  const sosList = state.sosRequests || [];

  // Exact Costing Formula: Project Value - ((employee hrs * employee rate) * 1.7)
  const projectSummaries = useMemo(() => {
    return state.projects.map((p) => {
      const pm = computeProjectMetrics(p.id, state.tickets);
      const tks = state.tickets.filter((t) => t.proj === p.id);
      const escalations = tks.filter((t) => t.status === 'Escalated').length;
      const projectValue = p.budget ?? 25000;
      const fallbackRate = p.hourlyRate ?? 110;
      const pMult = p.overheadMult ?? overheadMult;

      const baseLaborCost = tks.reduce((sum, t) => {
        const asg = t.asg ? userMap.get(t.asg) : null;
        const empRate = asg?.hourlyCost ?? fallbackRate;
        return sum + (Number(t.hrs) || 0) * empRate;
      }, 0);

      const approvedTravelCost = travels
        .filter((tr) => tr.projectId === p.id && tr.status === 'Approved')
        .reduce((sum, tr) => sum + (Number(tr.estimatedCost) || 0), 0);

      const loadedCost = Math.round(baseLaborCost * pMult * 100) / 100;
      const netMargin = Math.round((projectValue - loadedCost - approvedTravelCost) * 100) / 100;
      const burnPct = projectValue > 0 ? Math.round(((loadedCost + approvedTravelCost) / projectValue) * 100) : 0;

      const health: 'Healthy' | 'At Risk' | 'Critical' =
        pm.breach > 0 || escalations > 0 || netMargin < 0 || burnPct > 100
          ? 'Critical'
          : pm.unassigned > 0 || burnPct > 80 || p.status === 'On Hold'
            ? 'At Risk'
            : 'Healthy';

      return {
        project: p,
        metrics: pm,
        tickets: tks,
        escalations,
        projectValue,
        fallbackRate,
        pMult,
        baseLaborCost: Math.round(baseLaborCost * 100) / 100,
        loadedCost,
        netMargin,
        burnPct,
        approvedTravelCost,
        health,
      };
    });
  }, [state.projects, state.tickets, travels, userMap, overheadMult]);

  const portfolio = useMemo(() => {
    const totalValue = projectSummaries.reduce((s, x) => s + x.projectValue, 0);
    const totalBaseLabor = projectSummaries.reduce((s, x) => s + x.baseLaborCost, 0);
    const totalLoadedCost = projectSummaries.reduce((s, x) => s + x.loadedCost, 0);
    const approvedTravels = travels.filter((t) => t.status === 'Approved');
    const totalTravel = Math.round(approvedTravels.reduce((s, x) => s + (Number(x.estimatedCost) || 0), 0) * 100) / 100;
    const totalNetMargin = Math.round((totalValue - totalLoadedCost - totalTravel) * 100) / 100;
    const unlinkedTravel = approvedTravels
      .filter((t) => !t.projectId)
      .reduce((s, x) => s + (Number(x.estimatedCost) || 0), 0);

    const totalTickets = state.tickets.filter((t) => t.status !== 'Parked').length;
    const totalBreach = state.tickets.filter((t) => isTicketSlaBreached(t)).length;
    const slaCompliance = totalTickets
      ? Math.round(((totalTickets - totalBreach) / totalTickets) * 100)
      : 100;
    const healthyProjects = projectSummaries.filter((p) => p.health === 'Healthy').length;
    const healthPct = projectSummaries.length
      ? Math.round((healthyProjects / projectSummaries.length) * 100)
      : 100;
    const pendingTravels = travels.filter((t) => t.status === 'Pending').length;
    const openSos = sosList.filter((s) => s.status !== 'Resolved').length;

    return {
      totalValue,
      totalBaseLabor,
      totalLoadedCost,
      totalNetMargin,
      totalTravel,
      unlinkedTravel,
      marginPct: totalValue > 0 ? Math.round((totalNetMargin / totalValue) * 100) : 100,
      slaCompliance,
      healthPct,
      pendingTravels,
      openSos,
    };
  }, [projectSummaries, state.tickets, travels, sosList]);

  const moduleBreakdown = useMemo(() => {
    const map: Record<string, { total: number; breach: number; hrs: number }> = {};
    for (const t of state.tickets) {
      if (!map[t.mod]) map[t.mod] = { total: 0, breach: 0, hrs: 0 };
      map[t.mod].total += 1;
      if (isTicketSlaBreached(t)) map[t.mod].breach += 1;
      map[t.mod].hrs += t.hrs || 0;
    }
    return Object.entries(map).sort((a, b) => b[1].total - a[1].total);
  }, [state.tickets]);

  const employeeScorecards = useMemo(() => {
    return employees.map((emp) => {
      const m = computeEmployeeMetrics(emp, state.tickets, null, state.projects);
      const engagedProjects = state.projects.filter((p) => p.team.includes(emp.id));
      const empTickets = state.tickets.filter((t) => t.asg === emp.id);
      const doneTks = empTickets.filter((t) =>
        ['Resolved', 'Awaiting Confirmation', 'Closed'].includes(t.status)
      );
      const closedCount = empTickets.filter((t) => t.status === 'Closed').length;
      const avgHrsPerDone = doneTks.length
        ? Math.round((doneTks.reduce((s, t) => s + (Number(t.hrs) || 0), 0) / doneTks.length) * 10) / 10
        : 0;
      const allocPct = emp.cap > 0 ? Math.round((m.allocatedHrs / emp.cap) * 100) : 0;
      const loadedCost = Math.round(m.hrs * (emp.hourlyCost ?? 65) * overheadMult * 100) / 100;
      const ratedTickets = empTickets.filter(
        (t) => typeof t.consultantRating === 'number' && t.consultantRating >= 1
      );
      const avgRating = ratedTickets.length
        ? Math.round(
            (ratedTickets.reduce((s, t) => s + (t.consultantRating || 0), 0) / ratedTickets.length) *
              10
          ) / 10
        : 0;

      const tags: KpiSegmentKey[] = [];
      if (m.util > 100 || allocPct >= 100 || m.open >= 4) tags.push('overloaded');
      if (m.util < 40 && allocPct < 50) tags.push('underLoaded');
      if (m.done >= 1 && m.breach === 0 && avgHrsPerDone <= 6) tags.push('fastExecutioners');
      if (m.breach > 0 || m.slaMet < 80 || (ratedTickets.length > 0 && avgRating < 3))
        tags.push('poorPerformers');
      if (ratedTickets.length >= 1 && avgRating >= 4.5) tags.push('clientHeroes');

      return {
        emp,
        m,
        engagedProjects,
        empTickets,
        closedCount,
        avgHrsPerDone,
        allocPct,
        loadedCost,
        avgRating,
        ratingCount: ratedTickets.length,
        tags,
      };
    });
  }, [employees, state.tickets, state.projects, overheadMult]);

  const kpiSegments = useMemo(() => {
    return {
      overloaded: employeeScorecards.filter((x) => x.tags.includes('overloaded')),
      underLoaded: employeeScorecards.filter((x) => x.tags.includes('underLoaded')),
      fastExecutioners: employeeScorecards
        .filter((x) => x.tags.includes('fastExecutioners'))
        .sort((a, b) => a.avgHrsPerDone - b.avgHrsPerDone),
      poorPerformers: employeeScorecards.filter((x) => x.tags.includes('poorPerformers')),
      clientHeroes: employeeScorecards
        .filter((x) => x.tags.includes('clientHeroes'))
        .sort((a, b) => b.avgRating - a.avgRating || b.ratingCount - a.ratingCount),
    };
  }, [employeeScorecards]);

  const filteredScorecards = useMemo(() => {
    const q = empSearch.trim().toLowerCase();
    return employeeScorecards
      .filter((x) => {
        if (kpiFilter !== 'all' && !x.tags.includes(kpiFilter)) return false;
        if (!q) return true;
        return (
          x.emp.name.toLowerCase().includes(q) ||
          (x.emp.department || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.m.eng - a.m.eng);
  }, [employeeScorecards, kpiFilter, empSearch]);

  function renderReadOnlyTicketRow(t: Ticket) {
    return (
      <button
        key={t.id}
        type="button"
        onClick={() => onOpenTicket(t.id, true)}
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

  const KPI_DEFS: Array<{
    key: Exclude<KpiSegmentKey, 'all'>;
    label: string;
    rule: string;
    tone: 'danger' | 'warn' | 'brand' | 'success';
    icon: React.ReactNode;
    items: typeof employeeScorecards;
  }> = [
    {
      key: 'overloaded',
      label: 'Overloaded',
      rule: 'Alloc ≥ 100% or > 100% util',
      tone: 'danger',
      icon: <Flame className="h-4 w-4 text-rose-600" />,
      items: kpiSegments.overloaded,
    },
    {
      key: 'underLoaded',
      label: 'Under Loaded',
      rule: 'Util < 40% & Alloc < 50%',
      tone: 'warn',
      icon: <Gauge className="h-4 w-4 text-amber-600" />,
      items: kpiSegments.underLoaded,
    },
    {
      key: 'fastExecutioners',
      label: 'Fast Executioner',
      rule: '0 SLA breach · avg ≤ 6h/ticket',
      tone: 'brand',
      icon: <Zap className="h-4 w-4 text-brand-600" />,
      items: kpiSegments.fastExecutioners,
    },
    {
      key: 'poorPerformers',
      label: 'Poor Performer',
      rule: 'SLA breach > 0, SLA < 80%, or ★ < 3.0',
      tone: 'danger',
      icon: <TrendingDown className="h-4 w-4 text-rose-600" />,
      items: kpiSegments.poorPerformers,
    },
    {
      key: 'clientHeroes',
      label: 'Client Hero',
      rule: 'Client rating ≥ 4.5 ★',
      tone: 'success',
      icon: <Award className="h-4 w-4 text-emerald-600" />,
      items: kpiSegments.clientHeroes,
    },
  ];

  // TAB 0: EXECUTIVE OVERVIEW
  if (tab === 0) {
    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-brand-200 bg-gradient-to-r from-brand-600 via-brand-700 to-brand-900 px-4 py-3 text-xs text-white shadow-sm sm:px-5">
          <span className="min-w-0 font-semibold">
            Executive Management Reporting (Read-Only) · Formula:{' '}
            <code className="break-words rounded bg-white/15 px-2 py-0.5 font-mono text-[11px] text-white">
              Project Value − (((Employee Hrs × Employee Rate) × {overheadMult}) + Approved Travel)
            </code>
          </span>
          <span className="shrink-0 rounded-full bg-white px-3 py-0.5 text-[10px] font-bold uppercase text-brand-700 shadow-sm">
            Director Insights · SGN
          </span>
        </div>

        {/* SGN Project Management & Resources Insights + Filterable Resource Directory */}
        <ResourceInsightsPanel state={state} onOpenTicket={onOpenTicket} />

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5">
          <KpiCard
            label="Portfolio Health"
            value={`${portfolio.healthPct}%`}
            sub={`${state.projects.length} projects`}
            tone={portfolio.healthPct >= 75 ? 'success' : 'warn'}
            delay={0}
            onClick={() => onNavigateTab(3)}
          />
          <KpiCard
            label="SLA Compliance"
            value={`${portfolio.slaCompliance}%`}
            tone={portfolio.slaCompliance >= 85 ? 'success' : 'danger'}
            delay={0.04}
            onClick={() => onNavigateTab(3)}
          />
          <KpiCard
            label={`Net Margin (${overheadMult}× + Travel)`}
            value={fmtCurrency(portfolio.totalNetMargin)}
            sub={`${portfolio.marginPct}% of ${fmtCurrency(portfolio.totalValue)} · Travel ${fmtCurrency(portfolio.totalTravel)}`}
            tone={portfolio.totalNetMargin >= 0 ? 'brand' : 'danger'}
            delay={0.08}
            onClick={() => onNavigateTab(1)}
          />
          <KpiCard
            label="Loaded Labor Burn"
            value={fmtCurrency(portfolio.totalLoadedCost)}
            sub={`Base ${fmtCurrency(portfolio.totalBaseLabor)} × ${overheadMult}`}
            delay={0.12}
            onClick={() => onNavigateTab(1)}
          />
          <KpiCard
            label="Open SOS / Pending Travel"
            value={`${portfolio.openSos} / ${portfolio.pendingTravels}`}
            tone={portfolio.openSos > 0 ? 'danger' : 'default'}
            delay={0.16}
            onClick={() => onNavigateTab(3)}
          />
        </div>

        {/* 5 Director Talent & Workload KPI Lists */}
        <Card
          title="Director Workforce KPI Lists"
          subtitle="Click any KPI segment card to inspect consultant details & ticket drill-down"
          delay={0.05}
        >
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {KPI_DEFS.map((def) => (
              <motion.div
                key={def.key}
                whileHover={{ y: -2 }}
                onClick={() => {
                  setKpiFilter(def.key);
                  onNavigateTab(2);
                }}
                className="cursor-pointer rounded-2xl border border-slate-200 bg-ash-50/60 p-3.5 transition hover:border-brand-400 hover:bg-white hover:shadow-card"
              >
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-slate-900">
                    {def.icon}
                    {def.label}
                  </span>
                  <span className="rounded-full bg-white px-2 py-0.5 text-xs font-extrabold text-slate-800 shadow-sm">
                    {def.items.length}
                  </span>
                </div>
                <div className="mt-1 text-[10px] font-medium text-ash-500">{def.rule}</div>
                <div className="mt-2.5 space-y-1.5">
                  {def.items.length === 0 ? (
                    <div className="text-[11px] italic text-slate-400">None right now</div>
                  ) : (
                    def.items.slice(0, 3).map(({ emp, m, allocPct, avgHrsPerDone, avgRating, ratingCount }) => (
                      <div
                        key={emp.id}
                        className="flex items-center justify-between rounded-lg bg-white px-2 py-1 text-[11px] shadow-sm"
                      >
                        <span className="truncate font-semibold text-slate-800">{emp.name}</span>
                        <span className="ml-1 shrink-0 font-bold text-brand-700">
                          {def.key === 'overloaded'
                            ? `${Math.max(m.util, allocPct)}%`
                            : def.key === 'underLoaded'
                              ? `${m.freeHrs}h free`
                              : def.key === 'fastExecutioners'
                                ? `${avgHrsPerDone}h avg`
                                : def.key === 'poorPerformers'
                                  ? `${m.slaMet}% SLA`
                                  : `★ ${avgRating} (${ratingCount})`}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </motion.div>
            ))}
          </div>
        </Card>

        <div className="grid gap-4 lg:grid-cols-[1.55fr_1fr]">
          <Card
            title="Portfolio Project Health Matrix"
            subtitle="Click a project to inspect full drill-down"
            delay={0.08}
          >
            {projectSummaries.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-400">No projects onboarded yet.</p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-ash-50 text-[10.5px] font-bold uppercase tracking-wider text-ash-500">
                      <th className="px-3 py-2.5">Project / Client</th>
                      <th className="px-3 py-2.5">Health</th>
                      <th className="px-3 py-2.5">Tickets</th>
                      <th className="px-3 py-2.5">Progress</th>
                      <th className="px-3 py-2.5 text-right">Net Margin</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {projectSummaries.map(({ project, metrics, netMargin, burnPct, health }) => (
                      <tr
                        key={project.id}
                        onClick={() => {
                          setTreeOpen({ [`d-${project.id}`]: true });
                          onNavigateTab(3);
                        }}
                        className="cursor-pointer hover:bg-ash-50"
                      >
                        <td className="px-3 py-2.5">
                          <div className="font-bold text-slate-900">{project.name}</div>
                          <div className="text-[10.5px] text-ash-500">
                            {clientMap.get(project.client)?.company || project.client} ·{' '}
                            {userMap.get(project.mgr)?.name || project.mgr}
                          </div>
                        </td>
                        <td className="px-3 py-2.5">
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-bold ${
                              health === 'Healthy'
                                ? 'bg-emerald-50 text-emerald-700'
                                : health === 'At Risk'
                                  ? 'bg-amber-50 text-amber-800'
                                  : 'bg-rose-50 text-rose-700'
                            }`}
                          >
                            {health}
                          </span>
                        </td>
                        <td className="px-3 py-2.5">
                          <span className="font-semibold text-slate-800">
                            {metrics.open}/{metrics.total} open
                          </span>
                          {metrics.breach > 0 && (
                            <span className="ml-1.5 rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700">
                              {metrics.breach} breach
                            </span>
                          )}
                        </td>
                        <td className="min-w-[110px] px-3 py-2.5">
                          <ProgressBar pct={metrics.prog} />
                          <span className="mt-0.5 block text-[10px] text-slate-400">
                            {metrics.prog}% closed
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <div
                            className={`font-bold ${
                              netMargin >= 0 ? 'text-emerald-700' : 'text-rose-600'
                            }`}
                          >
                            {fmtCurrency(netMargin)}
                          </div>
                          <div className="text-[10px] text-ash-500">{burnPct}% cost burn</div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card title="SAP Module Load & Breach Density" delay={0.12}>
            {moduleBreakdown.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-400">No incident activity yet.</p>
            ) : (
              <div className="space-y-3">
                {moduleBreakdown.map(([mod, data]) => {
                  const pct = state.tickets.length
                    ? Math.round((data.total / state.tickets.length) * 100)
                    : 0;
                  return (
                    <div key={mod} className="space-y-1 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-slate-800">SAP {mod}</span>
                        <span className="text-[11px] font-semibold text-ash-500">
                          {data.total} ticket(s) · {data.hrs}h
                          {data.breach > 0 && (
                            <span className="ml-1.5 text-rose-600">({data.breach} breach)</span>
                          )}
                        </span>
                      </div>
                      <ProgressBar
                        pct={pct}
                        height="h-1.5"
                        color={data.breach > 0 ? 'bg-rose-600' : 'bg-brand-600'}
                      />
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </div>
      </div>
    );
  }

  // TAB 1: PROJECT COSTING & MARGIN (Exact Formula: Project Value - (((hrs * rate) * 1.7) + approved travel))
  if (tab === 1) {
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-brand-200 bg-brand-50/70 px-4 py-3 text-xs text-brand-900">
          <div>
            <b>Costing Formula:</b>{' '}
            <code className="rounded bg-white px-2 py-0.5 font-mono font-bold text-brand-700">
              Net Margin = Project Value − (((Employee Hrs × Employee Rate) × {overheadMult}) + Approved Travel)
            </code>
          </div>
          <span className="text-[11px] font-semibold text-ash-700">
            Approved Travel: {fmtCurrency(portfolio.totalTravel)}
            {portfolio.unlinkedTravel > 0
              ? ` (incl. ${fmtCurrency(portfolio.unlinkedTravel)} unlinked / general)`
              : ''}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <KpiCard label="Total Project Value" value={fmtCurrency(portfolio.totalValue)} tone="brand" />
          <KpiCard label="Base Labor (Hrs × Rate)" value={fmtCurrency(portfolio.totalBaseLabor)} />
          <KpiCard
            label={`Loaded Labor + Travel (${overheadMult}×)`}
            value={fmtCurrency(portfolio.totalLoadedCost + portfolio.totalTravel)}
            sub={`Labor ${fmtCurrency(portfolio.totalLoadedCost)} + Travel ${fmtCurrency(portfolio.totalTravel)}`}
            tone="warn"
          />
          <KpiCard
            label="Net Portfolio Margin"
            value={fmtCurrency(portfolio.totalNetMargin)}
            sub={`${portfolio.marginPct}% remaining`}
            tone={portfolio.totalNetMargin >= 0 ? 'success' : 'danger'}
          />
        </div>

        <Card
          title="Project Costing Breakdown (1.7× Loaded Formula + Approved Travel)"
          subtitle="Click any project row to expand ticket-by-ticket (Hrs × Rate) × 1.7 calculation"
        >
          {projectSummaries.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-600">No projects to cost yet.</p>
          ) : (
            <div className="space-y-2.5">
              {projectSummaries.map((ps) => {
                const open = Boolean(expandedProjCost[ps.project.id]);
                return (
                  <div
                    key={ps.project.id}
                    className="overflow-hidden rounded-xl border border-slate-200 bg-white"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedProjCost((prev) => ({
                          ...prev,
                          [ps.project.id]: !prev[ps.project.id],
                        }))
                      }
                      className="grid w-full grid-cols-2 items-center gap-3 px-4 py-3 text-left text-xs hover:bg-ash-50 sm:grid-cols-3 lg:grid-cols-[1.5fr_1fr_1fr_1fr_1fr_1.1fr]"
                    >
                      <div className="flex items-center gap-2">
                        <ChevronRight
                          className={`h-4 w-4 text-brand-600 transition-transform ${
                            open ? 'rotate-90' : ''
                          }`}
                        />
                        <div>
                          <div className="font-bold text-slate-900">{ps.project.name}</div>
                          <div className="text-[10.5px] text-ash-500">
                            {clientMap.get(ps.project.client)?.company} · {ps.metrics.hrs}h logged
                          </div>
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] uppercase text-ash-500">Project Value</div>
                        <div className="font-bold text-slate-900">
                          {fmtCurrency(ps.projectValue)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] uppercase text-ash-500">Hrs × Rate</div>
                        <div className="font-semibold text-slate-700">
                          {fmtCurrency(ps.baseLaborCost)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] uppercase text-ash-500">
                          Loaded ({ps.pMult}×)
                        </div>
                        <div className="font-bold text-amber-700">
                          {fmtCurrency(ps.loadedCost)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] uppercase text-ash-500">Net Margin</div>
                        <div
                          className={`font-bold ${
                            ps.netMargin >= 0 ? 'text-emerald-700' : 'text-rose-600'
                          }`}
                        >
                          {fmtCurrency(ps.netMargin)}
                        </div>
                      </div>
                      <div>
                        <div className="mb-1 flex justify-between text-[10px] font-semibold text-ash-500">
                          <span>Cost Burn</span>
                          <span>{ps.burnPct}%</span>
                        </div>
                        <ProgressBar
                          pct={ps.burnPct}
                          height="h-1.5"
                          color={
                            ps.burnPct > 95
                              ? 'bg-rose-600'
                              : ps.burnPct > 75
                                ? 'bg-amber-500'
                                : 'bg-brand-600'
                          }
                        />
                      </div>
                    </button>

                    <AnimatePresence>
                      {open && (
                        <motion.div
                          initial={{ opacity: 0, height: 0 }}
                          animate={{ opacity: 1, height: 'auto' }}
                          exit={{ opacity: 0, height: 0 }}
                          className="border-t border-slate-100 bg-ash-50/70 p-3 pl-9"
                        >
                          {ps.tickets.length === 0 ? (
                            <p className="text-xs text-slate-400">
                              No tickets logged on this project.
                            </p>
                          ) : (
                            <table className="w-full border-collapse text-left text-xs">
                              <thead>
                                <tr className="border-b border-slate-200 text-[10px] font-bold uppercase text-ash-500">
                                  <th className="py-1.5">Ticket</th>
                                  <th className="py-1.5">Responsible</th>
                                  <th className="py-1.5">Hours</th>
                                  <th className="py-1.5">Emp Rate</th>
                                  <th className="py-1.5">Base (H×R)</th>
                                  <th className="py-1.5 text-right">Loaded ({ps.pMult}×)</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-200/60">
                                {ps.tickets.map((t) => {
                                  const asg = t.asg ? userMap.get(t.asg) : null;
                                  const rate = asg?.hourlyCost ?? ps.fallbackRate;
                                  const base = (Number(t.hrs) || 0) * rate;
                                  const loaded = base * ps.pMult;
                                  return (
                                    <tr
                                      key={t.id}
                                      onClick={() => onOpenTicket(t.id, true)}
                                      className="cursor-pointer hover:bg-white"
                                    >
                                      <td className="py-1.5">
                                        <span className="font-bold text-brand-700">{t.id}</span>{' '}
                                        <span className="text-slate-700">{t.title}</span>
                                      </td>
                                      <td className="py-1.5 text-slate-600">
                                        {asg?.name || 'Unassigned'}
                                      </td>
                                      <td className="py-1.5 font-semibold">{t.hrs}h</td>
                                      <td className="py-1.5 text-slate-500">{fmtCurrency(rate)}/h</td>
                                      <td className="py-1.5 text-slate-700">{fmtCurrency(base)}</td>
                                      <td className="py-1.5 text-right font-bold text-slate-900">
                                        {fmtCurrency(loaded)}
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          )}
                          {ps.approvedTravelCost > 0 && (
                            <div className="mt-2 border-t border-slate-200 pt-2 text-[11px] font-semibold text-ash-600">
                              Approved Project Travel Expenses: {fmtCurrency(ps.approvedTravelCost)}
                            </div>
                          )}
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </div>
    );
  }

  // TAB 2: EMPLOYEE PERFORMANCE & DIRECTOR KPI SEGMENTS
  if (tab === 2) {
    return (
      <div className="space-y-4">
        <Card
          title="Director Employee KPI Classifications"
          subtitle="Filter scorecard by Overloaded, Under Loaded, Fast Executioner, Poor Performer & Client Hero"
          actions={
            <input
              value={empSearch}
              onChange={(e) => setEmpSearch(e.target.value)}
              placeholder="Search consultant or dept..."
              className="rounded-lg border border-slate-200 bg-ash-50 px-3 py-1.5 text-xs focus:border-brand-600 focus:bg-white focus:outline-none"
            />
          }
        >
          <div className="mb-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setKpiFilter('all')}
              className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                kpiFilter === 'all'
                  ? 'border-brand-600 bg-brand-600 text-white shadow-sm'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-ash-50'
              }`}
            >
              All Consultants ({employeeScorecards.length})
            </button>
            {KPI_DEFS.map((def) => {
              const active = kpiFilter === def.key;
              return (
                <button
                  key={def.key}
                  type="button"
                  onClick={() => setKpiFilter(active ? 'all' : def.key)}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                    active
                      ? 'border-brand-600 bg-brand-600 text-white shadow-sm'
                      : 'border-slate-200 bg-ash-50 text-slate-700 hover:border-brand-300'
                  }`}
                >
                  {!active && def.icon}
                  {def.label} ({def.items.length})
                </button>
              );
            })}
          </div>

          {filteredScorecards.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-400">
              No consultants match the selected KPI filter.
            </p>
          ) : (
            <div className="space-y-2.5">
              {filteredScorecards.map(
                ({
                  emp,
                  m,
                  engagedProjects,
                  loadedCost,
                  empTickets,
                  avgHrsPerDone,
                  avgRating,
                  ratingCount,
                  tags,
                }) => {
                  const open = Boolean(expandedEmpPerf[emp.id]);
                  return (
                    <div
                      key={emp.id}
                      className="overflow-hidden rounded-xl border border-slate-200 bg-white"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedEmpPerf((prev) => ({ ...prev, [emp.id]: !prev[emp.id] }))
                        }
                        className="flex w-full flex-wrap items-center gap-3 px-4 py-3 text-left text-xs hover:bg-ash-50"
                      >
                        <ChevronRight
                          className={`h-4 w-4 text-brand-600 transition-transform ${
                            open ? 'rotate-90' : ''
                          }`}
                        />
                        <Avatar name={emp.name} color={emp.color} size={28} />
                        <div className="min-w-[130px]">
                          <div className="font-bold text-slate-900">{emp.name}</div>
                          <div className="text-[10.5px] text-ash-500">
                            {emp.department || 'SAP Consultant'} · {engagedProjects.length}{' '}
                            project(s)
                          </div>
                        </div>

                        {/* KPI Classification Pills */}
                        <div className="flex flex-wrap gap-1">
                          {tags.map((tag) => {
                            const label =
                              tag === 'overloaded'
                                ? 'Overloaded'
                                : tag === 'underLoaded'
                                  ? 'Under Loaded'
                                  : tag === 'fastExecutioners'
                                    ? 'Fast Executioner'
                                    : tag === 'poorPerformers'
                                      ? 'Poor Performer'
                                      : 'Client Hero';
                            const cls =
                              tag === 'overloaded' || tag === 'poorPerformers'
                                ? 'bg-rose-50 text-rose-700 ring-rose-200'
                                : tag === 'underLoaded'
                                  ? 'bg-amber-50 text-amber-800 ring-amber-200'
                                  : tag === 'clientHeroes'
                                    ? 'bg-emerald-50 text-emerald-700 ring-emerald-200'
                                    : 'bg-brand-50 text-brand-700 ring-brand-200';
                            return (
                              <span
                                key={tag}
                                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ring-1 ring-inset ${cls}`}
                              >
                                {label}
                              </span>
                            );
                          })}
                        </div>

                        <span className="rounded bg-ash-100 px-2 py-0.5 text-[10.5px] font-semibold text-ash-700">
                          {m.open} open · {m.done} done · {m.hrs}h
                          {avgHrsPerDone > 0 ? ` (${avgHrsPerDone}h/tk)` : ''}
                        </span>
                        <span className="rounded bg-brand-50 px-2 py-0.5 text-[10.5px] font-bold text-brand-700">
                          Loaded Cost: {fmtCurrency(loadedCost)}
                        </span>
                        {ratingCount > 0 && (
                          <span className="rounded bg-amber-50 px-2 py-0.5 text-[10.5px] font-bold text-amber-800">
                            ★ {avgRating}/5 ({ratingCount})
                          </span>
                        )}

                        <div className="ml-auto flex items-center gap-4">
                          <div className="w-24">
                            <div className="flex justify-between text-[10px] text-ash-500">
                              <span>Util</span>
                              <span>{m.util}%</span>
                            </div>
                            <ProgressBar pct={m.util} height="h-1.5" />
                          </div>
                          <div className="text-right">
                            <div className="text-[10px] text-ash-500">SLA / Engage</div>
                            <div className="font-bold text-slate-800">
                              <span
                                className={m.slaMet >= 80 ? 'text-emerald-700' : 'text-rose-600'}
                              >
                                {m.slaMet}%
                              </span>{' '}
                              · {m.eng}%
                            </div>
                          </div>
                        </div>
                      </button>

                      <AnimatePresence>
                        {open && (
                          <motion.div
                            initial={{ opacity: 0, height: 0 }}
                            animate={{ opacity: 1, height: 'auto' }}
                            exit={{ opacity: 0, height: 0 }}
                            className="border-t border-slate-100 bg-ash-50/70 p-3 pl-9"
                          >
                            <div className="mb-2 flex flex-wrap gap-1.5">
                              {engagedProjects.map((ep) => (
                                <span
                                  key={ep.id}
                                  className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700"
                                >
                                  {ep.name} ({clientMap.get(ep.client)?.company})
                                </span>
                              ))}
                            </div>
                            {empTickets.length === 0 ? (
                              <p className="text-xs text-slate-400">No tickets assigned yet.</p>
                            ) : (
                              <div className="space-y-1">
                                {empTickets.map(renderReadOnlyTicketRow)}
                              </div>
                            )}
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  );
                }
              )}
            </div>
          )}
        </Card>
      </div>
    );
  }

  // TAB 3: FULL DRILL-DOWN & TRAVEL / SOS WELFARE GOVERNANCE
  return (
    <div className="space-y-4">
      <Card
        title="Project Health & Ticket Drill-Down"
        subtitle="Complete hierarchy (Project → Consultant / Unassigned → Ticket) — read-only inspection"
      >
        {projectSummaries.length === 0 ? (
          <p className="py-6 text-center text-xs text-slate-400">No projects found.</p>
        ) : (
          <div className="space-y-2.5">
            {projectSummaries.map((ps) => {
              const key = `d-${ps.project.id}`;
              const open = Boolean(treeOpen[key]);
              const unassigned = ps.tickets.filter((t) => !t.asg);
              const memberIds = Array.from(
                new Set([
                  ...ps.project.team,
                  ...(ps.tickets.map((t) => t.asg).filter(Boolean) as string[]),
                ])
              );
              return (
                <div
                  key={ps.project.id}
                  className="overflow-hidden rounded-xl border border-slate-200 bg-white"
                >
                  <button
                    type="button"
                    onClick={() => setTreeOpen((prev) => ({ ...prev, [key]: !prev[key] }))}
                    className="flex w-full flex-wrap items-center gap-2.5 px-4 py-3 text-left text-xs hover:bg-ash-50"
                  >
                    <ChevronRight
                      className={`h-4 w-4 text-brand-600 transition-transform ${
                        open ? 'rotate-90' : ''
                      }`}
                    />
                    <span className="font-bold text-slate-900">{ps.project.name}</span>
                    <span className="text-ash-500">{clientMap.get(ps.project.client)?.company}</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        ps.health === 'Healthy'
                          ? 'bg-emerald-50 text-emerald-700'
                          : ps.health === 'At Risk'
                            ? 'bg-amber-50 text-amber-800'
                            : 'bg-rose-50 text-rose-700'
                      }`}
                    >
                      {ps.health}
                    </span>
                    <span className="ml-auto font-semibold text-ash-700">
                      {ps.metrics.open}/{ps.metrics.total} open · Loaded{' '}
                      {fmtCurrency(ps.loadedCost)} · Margin {fmtCurrency(ps.netMargin)}
                    </span>
                  </button>

                  {open && (
                    <div className="space-y-2 border-t border-slate-100 bg-ash-50/70 p-3 pl-8">
                      {unassigned.length > 0 && (
                        <div className="rounded-xl border border-rose-200 bg-rose-50/60 p-2">
                          <div className="mb-1 text-[11px] font-bold text-rose-700">
                            Unassigned Incidents ({unassigned.length})
                          </div>
                          {unassigned.map(renderReadOnlyTicketRow)}
                        </div>
                      )}
                      {memberIds.map((uid) => {
                        const emp = userMap.get(uid);
                        if (!emp) return null;
                        const tks = ps.tickets.filter((t) => t.asg === uid);
                        return (
                          <div key={uid} className="rounded-xl border border-slate-200 bg-white p-2.5">
                            <div className="mb-1.5 flex items-center gap-2 text-xs font-bold text-slate-800">
                              <Avatar name={emp.name} color={emp.color} size={20} />
                              {emp.name}
                              <span className="ml-auto text-[11px] font-medium text-ash-500">
                                {tks.length} ticket(s)
                              </span>
                            </div>
                            {tks.length > 0 ? (
                              tks.map(renderReadOnlyTicketRow)
                            ) : (
                              <p className="px-2 text-[11px] text-slate-400">No assigned tickets.</p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card
          title={`Travel Requests Report (${travels.length})`}
          subtitle="Executive visibility into project travel & approved expenses"
        >
          {travels.length === 0 ? (
            <p className="py-4 text-center text-xs text-slate-400">No travel requests submitted.</p>
          ) : (
            <div className="space-y-2 text-xs">
              {travels.map((tr) => (
                <div
                  key={tr.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-ash-50/60 px-3 py-2"
                >
                  <div>
                    <div className="font-bold text-slate-900">
                      <Plane className="mr-1 inline h-3.5 w-3.5 text-brand-600" />
                      {tr.employeeName}: {tr.fromLocation} → {tr.toLocation}
                    </div>
                    <div className="text-[11px] text-ash-500">
                      {tr.departureDate} to {tr.returnDate} · {tr.travelMode} ·{' '}
                      {fmtCurrency(tr.estimatedCost)}
                    </div>
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-bold ${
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
              ))}
            </div>
          )}
        </Card>

        <Card
          title={`Employee SOS Escalations Report (${sosList.length})`}
          subtitle="Accommodation, Hardware, IT Access & Safety alerts"
        >
          {sosList.length === 0 ? (
            <p className="py-4 text-center text-xs text-slate-400">No SOS alerts raised.</p>
          ) : (
            <div className="space-y-2 text-xs">
              {sosList.map((s) => (
                <div
                  key={s.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-ash-50/60 px-3 py-2"
                >
                  <div>
                    <div className="font-bold text-slate-900">
                      <ShieldAlert className="mr-1 inline h-3.5 w-3.5 text-rose-600" />
                      {s.employeeName} · {s.category}: {s.subject}
                    </div>
                    <div className="text-[11px] text-ash-500">
                      {s.urgency} · {s.location || 'Remote'} · {s.createdAt}
                    </div>
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-bold ${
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
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

void Activity;
void AlertTriangle;
