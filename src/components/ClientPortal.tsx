import { useMemo, useState } from 'react';
import { AlertTriangle, Bell, CheckCircle2, Star } from 'lucide-react';
import { computeProjectMetrics } from '../lib/metrics';
import { ActorIdentity, AppState, PresenceUser, TicketStatus } from '../types';
import { Card, CrudToolbar, ProgressBar } from './ui';
import { TicketTable } from './TicketTable';
import { createEmptyIncidentDraft, IncidentDraft, SapIncidentForm } from './SapIncidentForm';

interface ClientPortalProps {
  tab: number;
  state: AppState;
  actor: ActorIdentity;
  presence: PresenceUser[];
  lastSyncedTicketId?: string | null;
  onNavigateTab: (tab: number) => void;
  onOpenTicket: (id: string, readOnly: boolean) => void;
  onQuickStatus: (id: string, status: TicketStatus) => Promise<void>;
  onRateConsultant: (id: string, rating: number, comment: string) => Promise<void>;
  onCreateTicket: (payload: Record<string, unknown>) => Promise<boolean>;
}

export function ClientPortal({
  tab,
  state,
  actor,
  presence,
  lastSyncedTicketId,
  onNavigateTab,
  onOpenTicket,
  onQuickStatus,
  onRateConsultant,
  onCreateTicket,
}: ClientPortalProps) {
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [incidentDraft, setIncidentDraft] = useState<IncidentDraft>(() =>
    createEmptyIncidentDraft(state, actor)
  );

  const client = useMemo(
    () => state.clients.find((c) => c.id === actor.id) || state.clients[0],
    [state.clients, actor.id]
  );

  const myProjects = useMemo(
    () => (client ? state.projects.filter((p) => p.client === client.id) : []),
    [state.projects, client]
  );

  const myTickets = useMemo(() => {
    const projIds = new Set(myProjects.map((p) => p.id));
    return state.tickets.filter((t) => projIds.has(t.proj));
  }, [state.tickets, myProjects]);

  const userMap = useMemo(() => new Map(state.users.map((u) => [u.id, u])), [state.users]);

  if (!client) {
    return (
      <Card title="Client Portal">
        <p className="text-xs text-slate-500">No client profile found.</p>
      </Card>
    );
  }

  if (tab === 0) {
    return (
      <div className="space-y-4">
        {myProjects.length === 0 ? (
          <Card title="My Projects">
            <p className="text-xs text-slate-500">No projects linked to {client.company}.</p>
          </Card>
        ) : (
          myProjects.map((p) => {
            const m = computeProjectMetrics(p.id, state.tickets);
            const mgr = userMap.get(p.mgr);
            return (
              <Card
                key={p.id}
                title={
                  <span className="flex items-center gap-2">
                    {p.name}
                    <span className="rounded bg-ash-100 px-2 py-0.5 text-[10.5px] font-semibold text-ash-700">
                      {p.type}
                    </span>
                  </span>
                }
                subtitle={`${m.closed}/${m.total} incidents closed · ${m.prog}% complete`}
              >
                <div className="grid gap-4 text-xs sm:grid-cols-4">
                  <div>
                    <div className="text-[10px] font-bold uppercase text-slate-400">Status</div>
                    <div className="mt-1 font-bold text-slate-800">{p.status}</div>
                  </div>
                  <div>
                    <div className="text-[10px] font-bold uppercase text-slate-400">Lead Manager</div>
                    <div className="mt-1 font-semibold text-slate-800">{mgr?.name || p.mgr}</div>
                  </div>
                  <div>
                    <div className="text-[10px] font-bold uppercase text-slate-400">Open Incidents</div>
                    <div className="mt-1 font-bold text-brand-700">{m.open}</div>
                  </div>
                  <div>
                    <div className="mb-1.5 text-[10px] font-bold uppercase text-slate-400">
                      Delivery Progress
                    </div>
                    <ProgressBar pct={m.prog} />
                  </div>
                </div>
              </Card>
            );
          })
        )}
      </div>
    );
  }

  if (tab === 1) {
    const awaiting = myTickets.filter((t) => t.status === 'Awaiting Confirmation');
    const rateable = myTickets.filter(
      (t) =>
        t.asg &&
        ['Resolved', 'Awaiting Confirmation', 'Closed'].includes(t.status) &&
        !t.consultantRating
    );
    return (
      <div className="space-y-4">
        {awaiting.length > 0 && (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
            <div className="flex items-center gap-2 font-bold">
              <Bell className="h-4 w-4 text-amber-600" />
              {awaiting.length} incident(s) await your UAT confirmation
            </div>
            <div className="mt-2.5 flex flex-wrap gap-2">
              {awaiting.map((t) => (
                <div
                  key={t.id}
                  className="flex items-center gap-2 rounded-xl border border-amber-200 bg-white px-3 py-1.5"
                >
                  <button
                    type="button"
                    onClick={() => onOpenTicket(t.id, false)}
                    className="font-bold text-brand-700 hover:underline"
                  >
                    {t.id}
                  </button>
                  <span className="max-w-[200px] truncate text-slate-700">{t.title}</span>
                  <button
                    type="button"
                    onClick={() => onQuickStatus(t.id, 'Closed')}
                    className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-emerald-700"
                  >
                    <CheckCircle2 className="h-3 w-3" /> Confirm
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {rateable.length > 0 && (
          <div className="rounded-2xl border border-brand-200 bg-brand-50/70 p-4 text-xs text-brand-900">
            <div className="flex items-center gap-2 font-bold">
              <Star className="h-4 w-4 fill-amber-400 text-amber-500" />
              Rate Consultant Performance ({rateable.length} ticket(s) pending your star rating)
            </div>
            <div className="mt-2.5 flex flex-wrap gap-2.5">
              {rateable.map((t) => {
                const asg = userMap.get(t.asg || '');
                return (
                  <div
                    key={t.id}
                    className="flex flex-wrap items-center gap-2 rounded-xl border border-brand-200 bg-white px-3 py-1.5"
                  >
                    <button
                      type="button"
                      onClick={() => onOpenTicket(t.id, false)}
                      className="font-bold text-brand-700 hover:underline"
                    >
                      {t.id}
                    </button>
                    <span className="text-slate-600">{asg?.name || t.asg}:</span>
                    <div className="flex items-center gap-0.5">
                      {[1, 2, 3, 4, 5].map((star) => (
                        <button
                          key={star}
                          type="button"
                          onClick={() => onRateConsultant(t.id, star, `Rated ${star}/5`)}
                          className="p-0.5 transition hover:scale-125"
                          title={`Rate ${asg?.name || 'consultant'} ${star}/5`}
                        >
                          <Star className="h-4 w-4 text-amber-400 hover:fill-amber-400" />
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <Card
          title={`My Incidents — ${client.company}`}
          subtitle="Select a row then Change (reply / confirm UAT / reopen) or Display"
        >
          <CrudToolbar
            hasSelection={Boolean(selectedTicketId)}
            createLabel="Create Incident"
            onCreate={() => {
              setIncidentDraft(createEmptyIncidentDraft(state, actor));
              onNavigateTab(2);
            }}
            onChange={() => selectedTicketId && onOpenTicket(selectedTicketId, false)}
            onDisplay={() => selectedTicketId && onOpenTicket(selectedTicketId, true)}
          />
          <TicketTable
            tickets={myTickets}
            state={state}
            role="Client"
            selectedId={selectedTicketId}
            lastSyncedTicketId={lastSyncedTicketId}
            onSelect={(id) => setSelectedTicketId((prev) => (prev === id ? null : id))}
            onOpen={onOpenTicket}
            presence={presence}
            showAssignee={false}
          />
        </Card>
      </div>
    );
  }

  // Tab 2: Raise Incident (full SAP Incident screen)
  const clientSuspended = !client.active;

  async function handleRaise(parked = false) {
    if (!incidentDraft.title.trim()) return;
    const ok = await onCreateTicket({
      ...incidentDraft,
      asg: null,
      parked,
    });
    if (ok) {
      setIncidentDraft(createEmptyIncidentDraft(state, actor));
      onNavigateTab(1);
    }
  }

  return (
    <Card title={`Create Incident — ${client.company}`}>
      {clientSuspended ? (
        <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs font-semibold text-rose-800">
          <AlertTriangle className="h-4 w-4" />
          Account is currently suspended. Contact your ProjectHub administrator to raise new incidents.
        </div>
      ) : (
        <SapIncidentForm
          mode="create"
          draft={incidentDraft}
          state={state}
          actor={actor}
          onChange={(patch) => setIncidentDraft((prev) => ({ ...prev, ...patch }))}
          onRaiseOrSave={handleRaise}
        />
      )}
    </Card>
  );
}
