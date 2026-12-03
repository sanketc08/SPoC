import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowUpRight,
  Award,
  Check,
  Download,
  Filter,
  Info,
  LayoutGrid,
  List,
  MapPin,
  MoreVertical,
  Search,
  Star,
  X,
} from 'lucide-react';
import { computeEmployeeMetrics, fmtCurrency } from '../lib/metrics';
import { AppState, User } from '../types';
import { Avatar, PriorityBadge, ProgressBar, StatusBadge } from './ui';

interface ResourceInsightsPanelProps {
  state: AppState;
  onOpenTicket: (id: string, readOnly: boolean) => void;
}

const TREEMAP_COLORS = [
  { bg: 'bg-[#2563EB]', text: 'text-white' },
  { bg: 'bg-[#10B981]', text: 'text-white' },
  { bg: 'bg-[#F59E0B]', text: 'text-white' },
  { bg: 'bg-[#EC4899]', text: 'text-white' },
  { bg: 'bg-[#8B5CF6]', text: 'text-white' },
  { bg: 'bg-[#06B6D4]', text: 'text-white' },
  { bg: 'bg-[#3B82F6]', text: 'text-white' },
];

export interface EnrichedResource {
  user: User;
  employeeCode: string;
  designation: string;
  module: string;
  cloud: string;
  experience: string;
  primarySkillset: string;
  secondarySkillset: string;
  location: string;
  deliveryMode: 'Onshore' | 'Offshore';
  reportingToName: string;
  reportingMgrCode: string;
  dateOfJoining: string;
  engagedProjects: AppState['projects'];
  activeProjectCount: number;
  isMultiProject: boolean;
  utilPct: number;
  allocPct: number;
  capacityStatus: 'Full Capacity' | 'Less Capacity';
  avgRating: number;
  ratingCount: number;
  isClientHero: boolean;
  isFastExecutioner: boolean;
  isOverloaded: boolean;
  tickets: AppState['tickets'];
}

export function ResourceInsightsPanel({ state, onOpenTicket }: ResourceInsightsPanelProps) {
  const [modFilter, setModFilter] = useState('ALL');
  const [projFilter, setProjFilter] = useState('ALL');
  const [cloudFilter, setCloudFilter] = useState('ALL');
  const [expFilter, setExpFilter] = useState('ALL');
  const [locFilter, setLocFilter] = useState('ALL');
  const [modeFilter, setModeFilter] = useState<'ALL' | 'Onshore' | 'Offshore'>('ALL');
  const [capFilter, setCapFilter] = useState<'ALL' | 'Full Capacity' | 'Less Capacity'>('ALL');
  const [search, setSearch] = useState('');
  const [viewMode, setViewMode] = useState<'list' | 'grid'>('list');
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({});
  const [inspectedId, setInspectedId] = useState<string | null>(null);
  const [showRateTip, setShowRateTip] = useState(false);

  const userMap = useMemo(() => new Map(state.users.map((u) => [u.id, u])), [state.users]);

  const enrichedResources = useMemo<EnrichedResource[]>(() => {
    const activeStaff = state.users.filter(
      (u) => u.active && (u.role === 'Employee' || u.role === 'Manager')
    );

    return activeStaff.map((u, idx) => {
      const m = computeEmployeeMetrics(u, state.tickets, null, state.projects);
      const engagedProjects = state.projects.filter(
        (p) => p.status !== 'Completed' && (p.team.includes(u.id) || p.mgr === u.id)
      );
      const userTickets = state.tickets.filter((t) => t.asg === u.id && t.status !== 'Parked');
      const doneTks = userTickets.filter((t) =>
        ['Resolved', 'Awaiting Confirmation', 'Closed'].includes(t.status)
      );
      const avgHrsPerDone = doneTks.length
        ? doneTks.reduce((s, t) => s + (Number(t.hrs) || 0), 0) / doneTks.length
        : 0;
      const rated = userTickets.filter(
        (t) => typeof t.consultantRating === 'number' && t.consultantRating >= 1
      );
      const avgRating = rated.length
        ? Math.round(
            (rated.reduce((s, t) => s + (t.consultantRating || 0), 0) / rated.length) * 10
          ) / 10
        : 0;

      const allocPct = u.cap > 0 ? Math.round((m.allocatedHrs / u.cap) * 100) : 0;
      const capacityStatus: 'Full Capacity' | 'Less Capacity' =
        allocPct >= 75 || m.util >= 75 || engagedProjects.length >= 2
          ? 'Full Capacity'
          : 'Less Capacity';

      const mgr = u.reportingToId ? userMap.get(u.reportingToId) : null;
      const fallbackCode = `#SGN_${401 + idx * 17}`;

      return {
        user: u,
        employeeCode: u.employeeCode || fallbackCode,
        designation:
          u.designation ||
          (u.role === 'Manager' ? 'Senior Project Manager' : 'SAP Functional & ABAP Consultant'),
        module: u.primaryModule || 'ABAP',
        cloud: u.cloudType || 'N/A',
        experience: u.sapExperience || 'L3',
        primarySkillset: u.primarySkillset || `${u.primaryModule || 'SAP'} Delivery & Support`,
        secondarySkillset: u.secondarySkillset || 'SAP Fiori, Workflow',
        location: u.location || 'Delhi',
        deliveryMode: u.deliveryMode === 'Onshore' ? 'Onshore' : 'Offshore',
        reportingToName: mgr?.name || (u.role === 'Manager' ? 'Executive Director' : '—'),
        reportingMgrCode:
          mgr?.employeeCode || (u.role === 'Manager' ? '#SGN_002' : '—'),
        dateOfJoining: u.dateOfJoining || '2025-01-15',
        engagedProjects,
        activeProjectCount: engagedProjects.length,
        isMultiProject: engagedProjects.length >= 2,
        utilPct: m.util,
        allocPct,
        capacityStatus,
        avgRating,
        ratingCount: rated.length,
        isClientHero: rated.length >= 1 && avgRating >= 4.5,
        isFastExecutioner: m.done >= 1 && m.breach === 0 && avgHrsPerDone <= 6,
        isOverloaded: m.util > 100 || allocPct >= 100 || m.open >= 4,
        tickets: userTickets,
      };
    });
  }, [state.users, state.projects, state.tickets, userMap]);

  // Top 5 KPI Insights
  const summary = useMemo(() => {
    const total = enrichedResources.length;
    const fullCap = enrichedResources.filter((r) => r.capacityStatus === 'Full Capacity').length;
    const lessCap = total - fullCap;
    const multiCount = enrichedResources.filter((r) => r.isMultiProject).length;
    const multiRate = total > 0 ? Math.round((multiCount / total) * 100) : 0;
    const onshore = enrichedResources.filter((r) => r.deliveryMode === 'Onshore').length;
    const offshore = total - onshore;

    const modMap = new Map<string, number>();
    for (const r of enrichedResources) {
      modMap.set(r.module, (modMap.get(r.module) || 0) + 1);
    }
    const modules = Array.from(modMap.entries())
      .map(([module, count]) => ({ module, count }))
      .sort((a, b) => b.count - a.count);

    return { total, fullCap, lessCap, multiRate, onshore, offshore, modules };
  }, [enrichedResources]);

  // Dynamic Filter Options
  const filterOptions = useMemo(() => {
    const uniq = (arr: string[]) => Array.from(new Set(arr.filter(Boolean))).sort();
    return {
      modules: uniq(enrichedResources.map((r) => r.module)),
      clouds: uniq(enrichedResources.map((r) => r.cloud)),
      experiences: uniq(enrichedResources.map((r) => r.experience)),
      locations: uniq(enrichedResources.map((r) => r.location)),
    };
  }, [enrichedResources]);

  const filteredResources = useMemo(() => {
    const q = search.trim().toLowerCase();
    return enrichedResources.filter((r) => {
      if (modFilter !== 'ALL' && r.module !== modFilter) return false;
      if (projFilter !== 'ALL' && !r.engagedProjects.some((p) => p.id === projFilter)) return false;
      if (cloudFilter !== 'ALL' && r.cloud !== cloudFilter) return false;
      if (expFilter !== 'ALL' && r.experience !== expFilter) return false;
      if (locFilter !== 'ALL' && r.location !== locFilter) return false;
      if (modeFilter !== 'ALL' && r.deliveryMode !== modeFilter) return false;
      if (capFilter !== 'ALL' && r.capacityStatus !== capFilter) return false;
      if (!q) return true;
      return (
        r.user.name.toLowerCase().includes(q) ||
        r.employeeCode.toLowerCase().includes(q) ||
        r.designation.toLowerCase().includes(q) ||
        r.module.toLowerCase().includes(q) ||
        r.primarySkillset.toLowerCase().includes(q) ||
        r.secondarySkillset.toLowerCase().includes(q) ||
        r.location.toLowerCase().includes(q)
      );
    });
  }, [
    enrichedResources,
    modFilter,
    projFilter,
    cloudFilter,
    expFilter,
    locFilter,
    modeFilter,
    capFilter,
    search,
  ]);

  const hasActiveFilter =
    modFilter !== 'ALL' ||
    projFilter !== 'ALL' ||
    cloudFilter !== 'ALL' ||
    expFilter !== 'ALL' ||
    locFilter !== 'ALL' ||
    modeFilter !== 'ALL' ||
    capFilter !== 'ALL' ||
    search.trim() !== '';

  function clearFilters() {
    setModFilter('ALL');
    setProjFilter('ALL');
    setCloudFilter('ALL');
    setExpFilter('ALL');
    setLocFilter('ALL');
    setModeFilter('ALL');
    setCapFilter('ALL');
    setSearch('');
  }

  function exportCsv() {
    const picked = filteredResources.filter((r) => selectedIds[r.user.id]);
    const rows = picked.length > 0 ? picked : filteredResources;
    const headers = [
      'Employee ID',
      'Name',
      'Designation',
      'Role',
      'Module',
      'Cloud',
      'SAP Experience',
      'Primary Skillset',
      'Secondary Skillset',
      'Location',
      'Delivery Mode',
      'Reporting To',
      'Mgr ID',
      'Email',
      'Date Of Joining',
      'Active Projects',
      'Utilization %',
      'Capacity Status',
      'Client Rating',
    ];
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = [
      headers.map(esc).join(','),
      ...rows.map((r) =>
        [
          r.employeeCode,
          r.user.name,
          r.designation,
          r.user.role,
          r.module,
          r.cloud,
          r.experience,
          r.primarySkillset,
          r.secondarySkillset,
          r.location,
          r.deliveryMode,
          r.reportingToName,
          r.reportingMgrCode,
          r.user.email,
          r.dateOfJoining,
          r.activeProjectCount,
          `${r.utilPct}%`,
          r.capacityStatus,
          r.ratingCount > 0 ? `${r.avgRating}/5 (${r.ratingCount})` : 'N/A',
        ]
          .map(esc)
          .join(',')
      ),
    ].join('\n');

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `SGN_SPoC_Resources_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  // Semi-circular Gauge arc math (SVG arc radius = 44, circumference = pi * 44 ≈ 138.23)
  const arcRadius = 44;
  const arcLen = Math.PI * arcRadius;
  const filledArc = (Math.min(100, Math.max(0, summary.multiRate)) / 100) * arcLen;

  // Segmented Onshore/Offshore bars (24 bars)
  const totalBars = 24;
  const onshoreBars =
    summary.total > 0 ? Math.round((summary.onshore / summary.total) * totalBars) : 0;

  const inspected = inspectedId
    ? enrichedResources.find((r) => r.user.id === inspectedId) || null
    : null;

  const allSelected =
    filteredResources.length > 0 && filteredResources.every((r) => selectedIds[r.user.id]);

  return (
    <section className="min-w-0 space-y-4 overflow-hidden rounded-3xl border border-slate-200/90 bg-white p-4 shadow-card sm:p-5">
      {/* Header matching Project Management & Resources */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-extrabold tracking-tight text-slate-950">
            Project Management &amp; <span className="text-brand-600">Resources</span>
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Manage consultants, monitor capacity, and review active project deployments.
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-brand-200 bg-brand-50 px-3 py-1 text-[11px] font-bold text-brand-700">
          Live Workforce Telemetry
        </span>
      </div>

      {/* 5 Top Executive Insight Cards */}
      <div className="grid gap-3.5 md:grid-cols-2 xl:grid-cols-[0.82fr_1fr_0.95fr_1.15fr_1.55fr]">
        {/* 1. Total Consultants */}
        <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-brand-300">
          <div className="text-xs font-medium text-slate-500">Total Consultants</div>
          <div className="my-2 text-3xl font-extrabold tracking-tight text-slate-900">
            {summary.total}
          </div>
          <div className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600">
            <ArrowUpRight className="h-3.5 w-3.5" />
            Active
          </div>
        </div>

        {/* 2. Capacity Overview */}
        <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="text-xs font-medium text-slate-500">Capacity Overview</div>
          <div className="my-1 divide-y divide-slate-100">
            <button
              type="button"
              onClick={() =>
                setCapFilter((c) => (c === 'Full Capacity' ? 'ALL' : 'Full Capacity'))
              }
              className={`flex w-full items-center justify-between py-2 text-left text-xs transition ${
                capFilter === 'Full Capacity' ? 'font-bold text-emerald-700' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <span className="inline-flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-emerald-500" />
                Full Capacity
              </span>
              <span className="text-sm font-extrabold text-slate-900">{summary.fullCap}</span>
            </button>
            <button
              type="button"
              onClick={() =>
                setCapFilter((c) => (c === 'Less Capacity' ? 'ALL' : 'Less Capacity'))
              }
              className={`flex w-full items-center justify-between py-2 text-left text-xs transition ${
                capFilter === 'Less Capacity' ? 'font-bold text-amber-700' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <span className="inline-flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-amber-500" />
                Less Capacity
              </span>
              <span className="text-sm font-extrabold text-slate-900">{summary.lessCap}</span>
            </button>
          </div>
        </div>

        {/* 3. Multi - Project Rate Gauge */}
        <div className="relative flex flex-col items-center justify-between rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="w-full text-left text-xs font-medium text-slate-500">
            Multi - Project Rate
          </div>
          <div className="relative mt-1 flex flex-col items-center">
            <svg width="116" height="68" viewBox="0 0 116 68" className="overflow-visible">
              <defs>
                <linearGradient id="multiProjGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#EF4444" />
                  <stop offset="50%" stopColor="#F59E0B" />
                  <stop offset="100%" stopColor="#22C55E" />
                </linearGradient>
              </defs>
              {/* Background Semi-Circle Track */}
              <path
                d="M 14 58 A 44 44 0 0 1 102 58"
                fill="none"
                stroke="#F1F5F9"
                strokeWidth="12"
                strokeLinecap="round"
              />
              {/* Filled Multi-Project Arc */}
              <motion.path
                d="M 14 58 A 44 44 0 0 1 102 58"
                fill="none"
                stroke="url(#multiProjGrad)"
                strokeWidth="12"
                strokeLinecap="round"
                strokeDasharray={`${arcLen} ${arcLen}`}
                initial={{ strokeDashoffset: arcLen }}
                animate={{ strokeDashoffset: arcLen - filledArc }}
                transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
              />
            </svg>
            <div className="-mt-7 text-xl font-extrabold tracking-tight text-slate-900">
              {summary.multiRate}%
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowRateTip((v) => !v)}
            className="mt-1 inline-flex items-center gap-1 text-[10.5px] text-slate-400 hover:text-brand-600"
            title="Consultants deployed across 2+ concurrent active projects"
          >
            <Info className="h-3.5 w-3.5" />
            {showRateTip && <span>≥2 active projects</span>}
          </button>
        </div>

        {/* 4. Onshore / Offshore Segmented Bars */}
        <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="text-xs font-medium text-slate-500">Onshore / Offshore</div>
          <div className="my-2 grid grid-cols-12 gap-1 sm:grid-cols-[repeat(24,minmax(0,1fr))]">
            {Array.from({ length: totalBars }).map((_, i) => (
              <span
                key={i}
                className={`h-8 rounded-[2px] transition-colors ${
                  i < onshoreBars ? 'bg-[#10B981]' : 'bg-[#D1FAE5]'
                }`}
              />
            ))}
          </div>
          <div>
            <div className="text-2xl font-extrabold tracking-tight text-slate-900">
              {summary.onshore}{' '}
              <span className="text-lg font-bold text-slate-400">/ {summary.offshore}</span>
            </div>
            <div className="mt-1 flex items-center gap-4 text-[11px] font-medium text-slate-500">
              <button
                type="button"
                onClick={() => setModeFilter((m) => (m === 'Onshore' ? 'ALL' : 'Onshore'))}
                className={`inline-flex items-center gap-1.5 ${
                  modeFilter === 'Onshore' ? 'font-bold text-emerald-700' : ''
                }`}
              >
                <span className="h-2.5 w-2.5 rounded-[2px] bg-[#10B981]" />
                Onshore
              </button>
              <button
                type="button"
                onClick={() => setModeFilter((m) => (m === 'Offshore' ? 'ALL' : 'Offshore'))}
                className={`inline-flex items-center gap-1.5 ${
                  modeFilter === 'Offshore' ? 'font-bold text-slate-800' : ''
                }`}
              >
                <span className="h-2.5 w-2.5 rounded-[2px] bg-[#D1FAE5]" />
                Offshore
              </button>
            </div>
          </div>
        </div>

        {/* 5. Module Distribution Treemap Blocks */}
        <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Module Distribution</span>
            {modFilter !== 'ALL' && (
              <button
                type="button"
                onClick={() => setModFilter('ALL')}
                className="text-[10px] font-bold text-brand-600 hover:underline"
              >
                Reset
              </button>
            )}
          </div>
          {summary.modules.length === 0 ? (
            <div className="py-6 text-center text-xs text-slate-400">
              No consultants onboarded yet
            </div>
          ) : (
            <div className="mt-2 grid grid-cols-3 gap-1.5">
              {summary.modules.slice(0, 6).map((item, idx) => {
                const pal = TREEMAP_COLORS[idx % TREEMAP_COLORS.length];
                const active = modFilter === item.module;
                return (
                  <button
                    key={item.module}
                    type="button"
                    onClick={() =>
                      setModFilter((m) => (m === item.module ? 'ALL' : item.module))
                    }
                    className={`flex flex-col items-center justify-center rounded-lg px-2 py-2.5 text-center transition hover:opacity-95 ${pal.bg} ${pal.text} ${
                      active ? 'ring-2 ring-slate-900 ring-offset-1' : ''
                    }`}
                  >
                    <span className="truncate text-[11px] font-extrabold leading-tight">
                      {item.module}
                    </span>
                    <span className="text-[11px] font-semibold opacity-95">{item.count}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Filter Pill Bar (7 Dropdown Filters + Quick Search) */}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <select
          value={modFilter}
          onChange={(e) => setModFilter(e.target.value)}
          className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-sm focus:border-brand-500 focus:outline-none"
        >
          <option value="ALL">All Modules ({filterOptions.modules.length})</option>
          {filterOptions.modules.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>

        <select
          value={projFilter}
          onChange={(e) => setProjFilter(e.target.value)}
          className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-sm focus:border-brand-500 focus:outline-none"
        >
          <option value="ALL">All Projects ({state.projects.length})</option>
          {state.projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.code} · {p.name}
            </option>
          ))}
        </select>

        <select
          value={cloudFilter}
          onChange={(e) => setCloudFilter(e.target.value)}
          className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-sm focus:border-brand-500 focus:outline-none"
        >
          <option value="ALL">All Cloud Types</option>
          {filterOptions.clouds.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>

        <select
          value={expFilter}
          onChange={(e) => setExpFilter(e.target.value)}
          className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-sm focus:border-brand-500 focus:outline-none"
        >
          <option value="ALL">All Experience</option>
          {filterOptions.experiences.map((ex) => (
            <option key={ex} value={ex}>
              {ex}
            </option>
          ))}
        </select>

        <select
          value={locFilter}
          onChange={(e) => setLocFilter(e.target.value)}
          className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-sm focus:border-brand-500 focus:outline-none"
        >
          <option value="ALL">All Locations</option>
          {filterOptions.locations.map((l) => (
            <option key={l} value={l}>
              {l}
            </option>
          ))}
        </select>

        <select
          value={modeFilter}
          onChange={(e) => setModeFilter(e.target.value as 'ALL' | 'Onshore' | 'Offshore')}
          className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-sm focus:border-brand-500 focus:outline-none"
        >
          <option value="ALL">Onshore / Offshore</option>
          <option value="Onshore">Onshore</option>
          <option value="Offshore">Offshore</option>
        </select>

        <select
          value={capFilter}
          onChange={(e) =>
            setCapFilter(e.target.value as 'ALL' | 'Full Capacity' | 'Less Capacity')
          }
          className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-sm focus:border-brand-500 focus:outline-none"
        >
          <option value="ALL">All Capacity</option>
          <option value="Full Capacity">Full Capacity</option>
          <option value="Less Capacity">Less Capacity</option>
        </select>

        <div className="relative ml-auto min-w-[190px]">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter name, #SGN ID, skills..."
            className="w-full rounded-xl border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs text-slate-800 placeholder:text-slate-400 focus:border-brand-500 focus:bg-white focus:outline-none"
          />
        </div>
      </div>

      {/* Sub-header Bar: Count + View Switcher + Green Export CTA */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
        <div className="flex items-center gap-2 text-xs text-slate-500">
          <Filter className="h-3.5 w-3.5 text-slate-400" />
          <span>
            <b className="font-bold text-slate-800">{filteredResources.length}</b> resources found
          </span>
          {hasActiveFilter && (
            <button
              type="button"
              onClick={clearFilters}
              className="rounded-md bg-brand-50 px-2 py-0.5 text-[11px] font-semibold text-brand-700 hover:bg-brand-100"
            >
              Clear Filters
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-xl border border-slate-200 bg-white p-0.5 shadow-sm">
            <button
              type="button"
              onClick={() => setViewMode('list')}
              title="Table View"
              className={`rounded-lg px-2 py-1 text-xs transition ${
                viewMode === 'list'
                  ? 'bg-slate-100 font-bold text-slate-900'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <List className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              title="Card Grid View"
              className={`rounded-lg px-2 py-1 text-xs transition ${
                viewMode === 'grid'
                  ? 'bg-slate-100 font-bold text-slate-900'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <LayoutGrid className="h-4 w-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={exportCsv}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#15803D] px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-[#166534]"
          >
            <Download className="h-3.5 w-3.5" />
            Export
          </button>
        </div>
      </div>

      {/* Resource Directory — Table View or Grid View */}
      {filteredResources.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 py-10 text-center text-xs text-slate-500">
          No active consultants or managers match the selected criteria.
        </div>
      ) : viewMode === 'list' ? (
        <div className="overflow-x-auto rounded-2xl border border-slate-200">
          <table className="w-full min-w-[1160px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/90 text-[11px] font-semibold text-slate-500">
                <th className="w-9 px-3 py-3">
                  <button
                    type="button"
                    aria-label="Select all resources"
                    onClick={() => {
                      if (allSelected) {
                        setSelectedIds({});
                      } else {
                        const next: Record<string, boolean> = {};
                        filteredResources.forEach((r) => {
                          next[r.user.id] = true;
                        });
                        setSelectedIds(next);
                      }
                    }}
                    className={`flex h-4 w-4 items-center justify-center rounded border ${
                      allSelected
                        ? 'border-brand-600 bg-brand-600 text-white'
                        : 'border-slate-300 bg-white'
                    }`}
                  >
                    {allSelected && <Check className="h-3 w-3" />}
                  </button>
                </th>
                <th className="px-3 py-3">Resource</th>
                <th className="px-3 py-3">Module</th>
                <th className="px-3 py-3">Cloud</th>
                <th className="px-3 py-3">SAP Experience</th>
                <th className="px-3 py-3">Primary Skillset</th>
                <th className="px-3 py-3">Secondary Skillset</th>
                <th className="px-3 py-3">Location</th>
                <th className="px-3 py-3">Employee ID</th>
                <th className="px-3 py-3">Reporting To</th>
                <th className="px-3 py-3">Mgr ID</th>
                <th className="px-3 py-3">Email</th>
                <th className="px-3 py-3">Date Of Joining</th>
                <th className="px-3 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {filteredResources.map((r) => {
                const checked = Boolean(selectedIds[r.user.id]);
                const isInspected = inspectedId === r.user.id;
                return (
                  <tr
                    key={r.user.id}
                    className={`transition hover:bg-blue-50/40 ${isInspected ? 'bg-blue-50/60' : ''}`}
                  >
                    <td className="px-3 py-3">
                      <button
                        type="button"
                        aria-label={`Select ${r.user.name}`}
                        onClick={() =>
                          setSelectedIds((prev) => ({ ...prev, [r.user.id]: !prev[r.user.id] }))
                        }
                        className={`flex h-4 w-4 items-center justify-center rounded border ${
                          checked
                            ? 'border-brand-600 bg-brand-600 text-white'
                            : 'border-slate-300 bg-white'
                        }`}
                      >
                        {checked && <Check className="h-3 w-3" />}
                      </button>
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex items-center gap-2.5">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-900 text-[11px] font-bold text-white">
                          {r.user.name
                            .split(/\s+/)
                            .map((w) => w[0])
                            .slice(0, 2)
                            .join('')
                            .toUpperCase()}
                        </span>
                        <div className="min-w-[130px]">
                          <div className="flex items-center gap-1.5 font-bold text-slate-900">
                            <span>{r.user.name}</span>
                            {r.isClientHero && (
                              <span
                                className="inline-flex items-center gap-0.5 rounded bg-emerald-100 px-1.5 py-0.5 text-[9.5px] font-bold text-emerald-800"
                                title="Client Hero (Rating ≥ 4.5 ★)"
                              >
                                <Award className="h-2.5 w-2.5" />
                                Hero
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500">{r.designation}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-3 font-bold text-slate-900">{r.module}</td>
                    <td className="px-3 py-3">
                      <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600">
                        {r.cloud}
                      </span>
                    </td>
                    <td className="px-3 py-3 font-semibold text-slate-700">{r.experience}</td>
                    <td className="max-w-[180px] px-3 py-3 text-slate-700">
                      {r.primarySkillset}
                    </td>
                    <td className="max-w-[160px] px-3 py-3 text-slate-600">
                      {r.secondarySkillset}
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap text-slate-700">
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-3.5 w-3.5 text-slate-400" />
                        {r.location}
                      </span>
                      <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500">
                        {r.deliveryMode}
                      </span>
                    </td>
                    <td className="px-3 py-3 font-mono text-[11px] font-bold text-slate-800">
                      {r.employeeCode}
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap font-medium text-slate-700">
                      {r.reportingToName}
                    </td>
                    <td className="px-3 py-3 font-mono text-[11px] text-slate-600">
                      {r.reportingMgrCode}
                    </td>
                    <td className="px-3 py-3 font-medium text-slate-700">{r.user.email}</td>
                    <td className="px-3 py-3 whitespace-nowrap text-slate-600">
                      {r.dateOfJoining}
                    </td>
                    <td className="px-3 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => setInspectedId(isInspected ? null : r.user.id)}
                        title="Inspect workload & client ratings"
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 transition hover:bg-brand-50 hover:text-brand-600"
                      >
                        <MoreVertical className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
          {filteredResources.map((r) => (
            <div
              key={r.user.id}
              onClick={() => setInspectedId(inspectedId === r.user.id ? null : r.user.id)}
              className="cursor-pointer rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-brand-300 hover:shadow-md"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <Avatar name={r.user.name} color={r.user.color} size={36} />
                  <div>
                    <div className="text-sm font-bold text-slate-900">{r.user.name}</div>
                    <div className="text-[11px] text-slate-500">{r.designation}</div>
                  </div>
                </div>
                <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[10.5px] font-bold text-slate-700">
                  {r.employeeCode}
                </span>
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5 text-[10.5px] font-semibold">
                <span className="rounded-md bg-brand-50 px-2 py-0.5 text-brand-700">
                  {r.module}
                </span>
                <span className="rounded-md bg-slate-100 px-2 py-0.5 text-slate-700">
                  {r.experience} · {r.cloud}
                </span>
                <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-emerald-700">
                  {r.location} ({r.deliveryMode})
                </span>
                {r.ratingCount > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-2 py-0.5 text-amber-800">
                    <Star className="h-3 w-3 fill-amber-400 text-amber-500" />
                    {r.avgRating} ({r.ratingCount})
                  </span>
                )}
              </div>
              <div className="mt-3 text-[11px] text-slate-600">
                <b>Skills:</b> {r.primarySkillset}
              </div>
              <div className="mt-3 space-y-1">
                <div className="flex justify-between text-[11px] font-semibold text-slate-600">
                  <span>
                    {r.activeProjectCount} project(s) · {r.capacityStatus}
                  </span>
                  <span>{r.utilPct}% util</span>
                </div>
                <ProgressBar
                  pct={r.utilPct}
                  color={r.utilPct > 100 ? 'bg-rose-600' : 'bg-brand-600'}
                />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Drill-down Inspector Drawer/Card for Selected Resource */}
      {inspected && (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className="rounded-2xl border border-brand-200 bg-gradient-to-r from-blue-50/80 to-white p-4 shadow-sm"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <Avatar name={inspected.user.name} color={inspected.user.color} size={34} />
              <div>
                <div className="text-sm font-extrabold text-slate-900">
                  {inspected.user.name} ({inspected.employeeCode}) — Resource Drill-Down
                </div>
                <div className="text-[11px] text-slate-600">
                  {inspected.designation} · Reporting to {inspected.reportingToName} (
                  {inspected.reportingMgrCode}) ·{' '}
                  {fmtCurrency(inspected.user.hourlyCost ?? 65, state.settings?.currency || 'INR')}
                  /h base rate
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setInspectedId(null)}
              className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 hover:text-slate-900"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-white p-3">
              <div className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Active Project Deployments ({inspected.engagedProjects.length})
              </div>
              {inspected.engagedProjects.length === 0 ? (
                <div className="text-xs italic text-slate-400">On bench / unassigned</div>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {inspected.engagedProjects.map((p) => (
                    <span
                      key={p.id}
                      className="rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-semibold text-brand-700"
                    >
                      {p.code} · {p.name}
                    </span>
                  ))}
                </div>
              )}
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-3">
              <div className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Client Rating &amp; Tickets ({inspected.tickets.length})
              </div>
              {inspected.tickets.length === 0 ? (
                <div className="text-xs italic text-slate-400">No assigned incidents yet</div>
              ) : (
                <div className="max-h-36 space-y-1.5 overflow-y-auto">
                  {inspected.tickets.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => onOpenTicket(t.id, true)}
                      className="flex w-full items-center gap-2 rounded-lg px-2 py-1 text-left text-xs hover:bg-blue-50/70"
                    >
                      <span className="font-bold text-brand-700">{t.id}</span>
                      <span className="min-w-0 flex-1 truncate">{t.title}</span>
                      {t.consultantRating ? (
                        <span className="inline-flex items-center gap-0.5 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                          <Star className="h-2.5 w-2.5 fill-amber-400 text-amber-500" />
                          {t.consultantRating}
                        </span>
                      ) : null}
                      <PriorityBadge priority={t.pri} />
                      <StatusBadge status={t.status} />
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </motion.div>
      )}
    </section>
  );
}
