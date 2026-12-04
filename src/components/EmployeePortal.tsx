import { useMemo, useState } from 'react';
import { Clock, Plane, Send, ShieldAlert } from 'lucide-react';
import { computeEmployeeMetrics, fmtCurrency, getCurrencySymbol, todayIstDate } from '../lib/metrics';
import { ActorIdentity, AppState, PresenceUser, SosCategory, TicketStatus } from '../types';
import { Card, CrudToolbar, KpiCard, ProgressBar, StatusBadge } from './ui';
import { TicketTable } from './TicketTable';

interface EmployeePortalProps {
  tab: number;
  state: AppState;
  actor: ActorIdentity;
  presence: PresenceUser[];
  lastSyncedTicketId?: string | null;
  onOpenTicket: (id: string, readOnly: boolean) => void;
  onQuickStatus: (id: string, status: TicketStatus) => Promise<void>;
  onLogHours: (id: string, hours: number) => Promise<void>;
  onCreateTravel: (payload: Record<string, unknown>) => Promise<boolean>;
  onCreateSos: (payload: Record<string, unknown>) => Promise<boolean>;
}

const SOS_CATEGORIES: SosCategory[] = [
  'Accommodation',
  'Hardware',
  'IT Access / VPN',
  'Medical / Safety',
  'Travel Emergency',
  'Other',
];

export function EmployeePortal({
  tab,
  state,
  actor,
  presence,
  lastSyncedTicketId,
  onOpenTicket,
  onQuickStatus,
  onLogHours,
  onCreateTravel,
  onCreateSos,
}: EmployeePortalProps) {
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);

  // Travel Request form state
  const today = todayIstDate();
  const [trProject, setTrProject] = useState('');
  const [trFrom, setTrFrom] = useState('');
  const [trTo, setTrTo] = useState('');
  const [trDep, setTrDep] = useState(today);
  const [trRet, setTrRet] = useState(today);
  const [trMode, setTrMode] = useState<'Flight' | 'Train' | 'Cab' | 'Car'>('Flight');
  const [trCost, setTrCost] = useState('450');
  const [trAccom, setTrAccom] = useState(true);
  const [trPurpose, setTrPurpose] = useState('');

  // SOS Alert form state
  const [sosCategory, setSosCategory] = useState<SosCategory>('Accommodation');
  const [sosUrgency, setSosUrgency] = useState<'Critical' | 'High' | 'Medium'>('High');
  const [sosProject, setSosProject] = useState('');
  const [sosLocation, setSosLocation] = useState('');
  const [sosSubject, setSosSubject] = useState('');
  const [sosDetails, setSosDetails] = useState('');

  const me = useMemo(
    () => state.users.find((u) => u.id === actor.id) || state.users.find((u) => u.role === 'Employee'),
    [state.users, actor.id]
  );

  const myTickets = useMemo(
    () => (me ? state.tickets.filter((t) => t.asg === me.id) : []),
    [state.tickets, me]
  );

  const metrics = useMemo(
    () => (me ? computeEmployeeMetrics(me, state.tickets, null, state.projects) : null),
    [me, state.tickets, state.projects]
  );

  const projMap = useMemo(() => new Map(state.projects.map((p) => [p.id, p])), [state.projects]);

  const myTravels = useMemo(
    () => (state.travelRequests || []).filter((t) => t.employeeId === actor.id),
    [state.travelRequests, actor.id]
  );

  const mySos = useMemo(
    () => (state.sosRequests || []).filter((s) => s.employeeId === actor.id),
    [state.sosRequests, actor.id]
  );

  if (!me || !metrics) {
    return (
      <Card title="My Workspace">
        <p className="text-xs text-slate-500">No active employee profile selected.</p>
      </Card>
    );
  }

  if (tab === 0) {
    const openWipHours = Math.round(myTickets.filter((t) => t.status !== 'Closed').reduce((sum, t) => sum + t.hrs, 0) * 10) / 10;
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <KpiCard label="My Open Tickets" value={metrics.open} tone="brand" />
          <KpiCard label="Resolved / Closed" value={metrics.done} tone="success" />
          <KpiCard
            label="7-Day Logged Effort"
            value={`${metrics.activeHrs}h`}
            sub={`Open WIP: ${openWipHours}h · ${metrics.util}% of ${me.cap}h cap`}
          />
          <KpiCard
            label="My SLA Compliance"
            value={`${metrics.slaMet}%`}
            tone={metrics.slaMet >= 80 ? 'success' : 'danger'}
          />
        </div>

        <Card
          title={`My Tickets — ${me.name}`}
          subtitle="Select a row then Change / Display · Or update status inline"
        >
          <CrudToolbar
            canCreate={false}
            hasSelection={Boolean(selectedTicketId)}
            onChange={() => selectedTicketId && onOpenTicket(selectedTicketId, false)}
            onDisplay={() => selectedTicketId && onOpenTicket(selectedTicketId, true)}
          />
          <TicketTable
            tickets={myTickets}
            state={state}
            role="Employee"
            selectedId={selectedTicketId}
            lastSyncedTicketId={lastSyncedTicketId}
            onSelect={(id) => setSelectedTicketId((prev) => (prev === id ? null : id))}
            onOpen={onOpenTicket}
            onQuickStatus={onQuickStatus}
            presence={presence}
            showAssignee={false}
          />
        </Card>
      </div>
    );
  }

  if (tab === 1) {
    const activeHours = myTickets
      .filter((t) => t.status !== 'Closed')
      .reduce((sum, t) => sum + t.hrs, 0);
    const totalHours = Math.round(myTickets.reduce((sum, t) => sum + t.hrs, 0) * 10) / 10;

    return (
      <Card
        title={`My Timesheet — ${me.name}`}
        subtitle={`Weekly capacity ${me.cap}h · Quick-log hours directly from any assigned ticket`}
      >
        <div className="overflow-x-auto rounded-xl border border-slate-200">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-ash-50 text-[10.5px] font-bold uppercase tracking-wider text-ash-500">
                <th className="px-3 py-2.5">Ticket</th>
                <th className="px-3 py-2.5">Project</th>
                <th className="px-3 py-2.5">Status</th>
                <th className="px-3 py-2.5 text-right">Logged Hours</th>
                <th className="px-3 py-2.5 text-right">Fast Log</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {myTickets.map((t) => (
                <tr
                  key={t.id}
                  onClick={() => onOpenTicket(t.id, false)}
                  className="cursor-pointer hover:bg-ash-50"
                >
                  <td className="px-3 py-2.5">
                    <span className="font-bold text-brand-700">{t.id}</span>{' '}
                    <span className="font-medium text-slate-800">{t.title}</span>
                  </td>
                  <td className="px-3 py-2.5 text-slate-500">{projMap.get(t.proj)?.name || t.proj}</td>
                  <td className="px-3 py-2.5">
                    <StatusBadge status={t.status} />
                  </td>
                  <td className="px-3 py-2.5 text-right font-bold text-slate-900">{t.hrs}h</td>
                  <td className="px-3 py-2.5 text-right" onClick={(e) => e.stopPropagation()}>
                    <div className="inline-flex gap-1">
                      {[0.5, 1, 2].map((h) => (
                        <button
                          key={h}
                          type="button"
                          onClick={() => onLogHours(t.id, h)}
                          className="inline-flex items-center gap-0.5 rounded-md bg-brand-50 px-2 py-1 text-[11px] font-bold text-brand-700 hover:bg-brand-600 hover:text-white"
                        >
                          <Clock className="h-2.5 w-2.5" />+{h}h
                        </button>
                      ))}
                    </div>
                  </td>
                </tr>
              ))}
              <tr className="bg-ash-50 font-bold">
                <td colSpan={3} className="px-3 py-3 text-right text-slate-700">
                  Open WIP Hours: {Math.round(activeHours * 10) / 10}h · Total incl. closed: {totalHours}h · 7-Day Logged Effort vs {me.cap}h Cap
                </td>
                <td className="px-3 py-3 text-right text-slate-900">
                  {metrics.activeHrs}h
                </td>
                <td className="px-3 py-3" />
              </tr>
            </tbody>
          </table>
        </div>
        <div className="mt-4 max-w-sm space-y-1">
          <div className="flex justify-between text-xs font-semibold text-slate-600">
            <span>Weekly Utilization</span>
            <span>{metrics.util}%</span>
          </div>
          <ProgressBar
            pct={metrics.util}
            color={
              metrics.util > 100
                ? 'bg-rose-600'
                : metrics.util > 75
                  ? 'bg-amber-500'
                  : 'bg-emerald-600'
            }
          />
        </div>
      </Card>
    );
  }

  // TAB 2: TRAVEL REQUESTS & URGENT SOS ALERTS
  async function handleTravelSubmit(e: React.FormEvent) {
    e.preventDefault();
    const ok = await onCreateTravel({
      projectId: trProject || null,
      fromLocation: trFrom,
      toLocation: trTo,
      departureDate: trDep,
      returnDate: trRet,
      travelMode: trMode,
      estimatedCost: Number(trCost) || 0,
      accommodationNeeded: trAccom,
      purpose: trPurpose,
    });
    if (ok) {
      setTrFrom('');
      setTrTo('');
      setTrPurpose('');
    }
  }

  async function handleSosSubmit(e: React.FormEvent) {
    e.preventDefault();
    const ok = await onCreateSos({
      category: sosCategory,
      urgency: sosUrgency,
      projectId: sosProject || null,
      location: sosLocation,
      subject: sosSubject,
      details: sosDetails,
    });
    if (ok) {
      setSosSubject('');
      setSosDetails('');
    }
  }

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {/* Left: Travel Request */}
      <div className="space-y-4">
        <Card
          title={
            <span className="flex items-center gap-1.5">
              <Plane className="h-4 w-4 text-brand-600" />
              Raise Travel Request
            </span>
          }
          subtitle="Approved travel costs sync directly to Project Costing reports"
        >
          <form onSubmit={handleTravelSubmit} className="space-y-3 text-xs">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-brand-700">
                  Project (Optional)
                </label>
                <select
                  value={trProject}
                  onChange={(e) => setTrProject(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="">General / Internal</option>
                  {state.projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.code})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-brand-700">
                  Travel Mode
                </label>
                <select
                  value={trMode}
                  onChange={(e) => setTrMode(e.target.value as 'Flight' | 'Train' | 'Cab' | 'Car')}
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="Flight">Flight</option>
                  <option value="Train">Train</option>
                  <option value="Cab">Cab</option>
                  <option value="Car">Car</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-brand-700">
                  From Location *
                </label>
                <input
                  required
                  value={trFrom}
                  onChange={(e) => setTrFrom(e.target.value)}
                  placeholder="e.g. Bengaluru"
                  className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-brand-700">
                  To Location *
                </label>
                <input
                  required
                  value={trTo}
                  onChange={(e) => setTrTo(e.target.value)}
                  placeholder="e.g. Mumbai Client Site"
                  className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-brand-700">
                  Departure Date *
                </label>
                <input
                  required
                  type="date"
                  value={trDep}
                  onChange={(e) => setTrDep(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-brand-700">
                  Return Date *
                </label>
                <input
                  required
                  type="date"
                  value={trRet}
                  onChange={(e) => setTrRet(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-brand-700">
                  Estimated Cost ({getCurrencySymbol(state.settings?.currency)})
                </label>
                <input
                  type="number"
                  min={0}
                  value={trCost}
                  onChange={(e) => setTrCost(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs"
                />
              </div>
              <div className="flex items-end pb-1.5">
                <label className="flex items-center gap-2 font-bold text-brand-700">
                  <input
                    type="checkbox"
                    checked={trAccom}
                    onChange={(e) => setTrAccom(e.target.checked)}
                  />
                  Accommodation Required
                </label>
              </div>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-brand-700">
                Business Purpose *
              </label>
              <input
                required
                value={trPurpose}
                onChange={(e) => setTrPurpose(e.target.value)}
                placeholder="e.g. Go-live hypercare & UAT workshop"
                className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs"
              />
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-4 py-2 text-xs font-bold text-white hover:bg-brand-700"
              >
                <Send className="h-3.5 w-3.5" /> Submit Travel Request
              </button>
            </div>
          </form>
        </Card>

        <Card title={`My Travel Requests (${myTravels.length})`}>
          {myTravels.length === 0 ? (
            <p className="py-4 text-center text-xs text-slate-400">No travel requests submitted.</p>
          ) : (
            <div className="space-y-2 text-xs">
              {myTravels.map((tr) => (
                <div
                  key={tr.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-ash-50/70 px-3 py-2.5"
                >
                  <div>
                    <div className="font-bold text-slate-900">
                      {tr.id} · {tr.fromLocation} → {tr.toLocation}
                    </div>
                    <div className="text-[11px] text-ash-500">
                      {tr.departureDate} to {tr.returnDate} · {tr.travelMode} ·{' '}
                      {fmtCurrency(tr.estimatedCost, state.settings?.currency || 'INR')}
                      {tr.accommodationNeeded ? ' · Hotel' : ''}
                    </div>
                    <div className="text-[11px] text-slate-600">{tr.purpose}</div>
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
      </div>

      {/* Right: Urgent SOS Request */}
      <div className="space-y-4">
        <Card
          title={
            <span className="flex items-center gap-1.5 text-rose-700">
              <ShieldAlert className="h-4 w-4 text-rose-600" />
              Raise SOS Assistance Alert
            </span>
          }
          subtitle="Immediate escalation for Accommodation, Hardware, VPN/Access, or Safety matters"
        >
          <form onSubmit={handleSosSubmit} className="space-y-3 text-xs">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-brand-700">
                  SOS Matter / Category
                </label>
                <select
                  value={sosCategory}
                  onChange={(e) => setSosCategory(e.target.value as SosCategory)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold"
                >
                  {SOS_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-brand-700">
                  Urgency
                </label>
                <select
                  value={sosUrgency}
                  onChange={(e) => setSosUrgency(e.target.value as 'Critical' | 'High' | 'Medium')}
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold"
                >
                  <option value="Critical">Critical (Immediate)</option>
                  <option value="High">High</option>
                  <option value="Medium">Medium</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-brand-700">
                  Related Project (Optional)
                </label>
                <select
                  value={sosProject}
                  onChange={(e) => setSosProject(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="">General Support</option>
                  {state.projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-brand-700">
                  Current Location / Site
                </label>
                <input
                  value={sosLocation}
                  onChange={(e) => setSosLocation(e.target.value)}
                  placeholder="e.g. Mumbai Hotel / Remote"
                  className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs"
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-brand-700">
                Issue Subject *
              </label>
              <input
                required
                value={sosSubject}
                onChange={(e) => setSosSubject(e.target.value)}
                placeholder="e.g. Laptop SSD failure / Hotel booking not confirmed"
                className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-brand-700">
                Details &amp; Immediate Need
              </label>
              <textarea
                rows={2}
                value={sosDetails}
                onChange={(e) => setSosDetails(e.target.value)}
                placeholder="Share contact number, asset tag, or booking reference..."
                className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs"
              />
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700"
              >
                <ShieldAlert className="h-3.5 w-3.5" /> Raise SOS Alert
              </button>
            </div>
          </form>
        </Card>

        <Card title={`My SOS Alerts (${mySos.length})`}>
          {mySos.length === 0 ? (
            <p className="py-4 text-center text-xs text-slate-400">No SOS alerts raised.</p>
          ) : (
            <div className="space-y-2 text-xs">
              {mySos.map((s) => (
                <div
                  key={s.id}
                  className="rounded-xl border border-slate-200 bg-ash-50/70 px-3 py-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-slate-900">
                      {s.id} · [{s.category}] {s.subject}
                    </span>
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
                  <div className="mt-1 text-[11px] text-ash-500">
                    {s.urgency} · {s.location || 'Unspecified'} · {s.createdAt}
                  </div>
                  {s.resolutionNote && (
                    <div className="mt-1.5 rounded-lg bg-white px-2.5 py-1.5 text-[11px] text-emerald-800">
                      <b>Response ({s.handledBy}):</b> {s.resolutionNote}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
