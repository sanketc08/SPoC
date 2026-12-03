import { useEffect, useMemo, useRef, useState } from 'react';
import { Clock, Lock, MessageSquare, Send, ShieldAlert, Star } from 'lucide-react';
import { ALLOWED_TRANSITIONS } from '../lib/metrics';
import {
  ActorIdentity,
  AppState,
  PresenceUser,
  Ticket,
  TicketStatus,
} from '../types';
import { Avatar, PriorityBadge, SlaIndicator, SlideOverDrawer, StatusBadge } from './ui';
import { IncidentDraft, SapIncidentForm, ticketToDraft } from './SapIncidentForm';

interface TicketDrawerProps {
  ticket: Ticket | null;
  readOnly: boolean;
  onSwitchToEdit: () => void;
  onClose: () => void;
  state: AppState;
  actor: ActorIdentity;
  presence: PresenceUser[];
  sessionId: string;
  onUpdateTicket: (
    id: string,
    patch: Partial<Ticket> & { expectedVersion: number; newRemark?: string }
  ) => Promise<boolean>;
  onAddComment: (id: string, text: string, internal: boolean) => Promise<void>;
  onAddAttachment: (
    id: string,
    payload: { category: string; fileName: string; size: string; file?: File }
  ) => Promise<void>;
  onLogHours: (id: string, hours: number) => Promise<void>;
  onRateConsultant: (id: string, rating: number, comment: string) => Promise<void>;
}

export function TicketDrawer({
  ticket,
  readOnly,
  onSwitchToEdit,
  onClose,
  state,
  actor,
  presence,
  sessionId,
  onUpdateTicket,
  onAddComment,
  onAddAttachment,
  onLogHours,
  onRateConsultant,
}: TicketDrawerProps) {
  const [commentText, setCommentText] = useState('');
  const [hoursInput, setHoursInput] = useState('');
  const [draft, setDraft] = useState<IncidentDraft | null>(null);
  const [ratingVal, setRatingVal] = useState<number>(5);
  const [ratingNote, setRatingNote] = useState('');
  const [remoteUpdateNotice, setRemoteUpdateNotice] = useState<string | null>(null);

  const loadedTicketIdRef = useRef<string | null>(null);
  const loadedVersionRef = useRef<number | null>(null);
  const baseVersionRef = useRef<number | null>(null);
  const dirtyFieldsRef = useRef<Set<keyof IncidentDraft>>(new Set());

  useEffect(() => {
    if (!ticket) {
      loadedTicketIdRef.current = null;
      loadedVersionRef.current = null;
      baseVersionRef.current = null;
      dirtyFieldsRef.current.clear();
      setRemoteUpdateNotice(null);
      setDraft(null);
      return;
    }

    const fresh = ticketToDraft(ticket);
    if (loadedTicketIdRef.current !== ticket.id) {
      // Opened a different ticket: full reset
      loadedTicketIdRef.current = ticket.id;
      loadedVersionRef.current = ticket.version;
      baseVersionRef.current = ticket.version;
      dirtyFieldsRef.current.clear();
      setRemoteUpdateNotice(null);
      setDraft(fresh);
      setCommentText('');
      setHoursInput('');
      setRatingVal(ticket.consultantRating || 5);
      setRatingNote(ticket.ratingComment || '');
      return;
    }

    if (loadedVersionRef.current !== ticket.version) {
      loadedVersionRef.current = ticket.version;
      const dirty = dirtyFieldsRef.current;
      // Preserve baseVersionRef when user has unsaved edits so concurrent edits raise 409 conflict cleanly (N-14)
      if (dirty.size === 0) {
        baseVersionRef.current = ticket.version;
      }
      setDraft((prev) => {
        if (!prev) return fresh;
        const merged = { ...fresh };
        for (const key of dirty) {
          (merged as Record<string, unknown>)[key as string] = prev[key];
        }
        return merged;
      });
      if (dirty.size > 0) {
        setRemoteUpdateNotice(
          `${ticket.id} updated to v${ticket.version} — your unsaved edits (${[...dirty].join(', ')}) were preserved. Review or reset draft before saving.`
        );
      }
    }
  }, [ticket]);

  const proj = useMemo(
    () => (ticket ? state.projects.find((p) => p.id === ticket.proj) : undefined),
    [ticket, state.projects]
  );
  const client = useMemo(
    () => (proj ? state.clients.find((c) => c.id === proj.client) : undefined),
    [proj, state.clients]
  );
  const otherViewers = useMemo(
    () =>
      ticket
        ? presence.filter((p) => p.activeTicketId === ticket.id && p.sessionId !== sessionId)
        : [],
    [presence, ticket, sessionId]
  );

  if (!ticket || !draft) {
    return (
      <SlideOverDrawer open={false} onClose={onClose} title="">
        <div />
      </SlideOverDrawer>
    );
  }

  const isMgr = actor.role === 'Manager' && !readOnly;
  const isEmp = actor.role === 'Employee' && !readOnly;
  const isCli = actor.role === 'Client' && !readOnly;
  const isStaff = isMgr || isEmp;
  const canComment = !readOnly && actor.role !== 'Admin';

  const visibleComments =
    actor.role === 'Client'
      ? ticket.comments.filter((c) => c.role !== 'internal')
      : ticket.comments;

  const nextStatuses = (ALLOWED_TRANSITIONS[ticket.status] || []).filter((s) => {
    if (isEmp) {
      if (s === 'Closed') return false;
      if (ticket.status === 'Awaiting Confirmation' && s === 'Reopened') return false;
      if (ticket.status === 'Closed' && s === 'Reopened') return false;
    }
    if (isMgr && ticket.status === 'Awaiting Confirmation' && ['Closed', 'Reopened'].includes(s)) {
      return false;
    }
    return true;
  });

  async function submitComment(internal: boolean) {
    if (!canComment || !ticket) return;
    const text = commentText.trim();
    if (!text) return;
    setCommentText('');
    await onAddComment(ticket.id, text, internal);
  }

  async function submitHours(amount?: number) {
    if (!isStaff || !ticket) return;
    const val = amount ?? Number(hoursInput);
    if (!Number.isFinite(val) || val <= 0 || val > 24) return;
    setHoursInput('');
    await onLogHours(ticket.id, val);
  }

  async function saveIncidentDraft() {
    if (!ticket || !draft || readOnly) return;
    const expectedVersion = baseVersionRef.current ?? ticket.version;
    const patch: Partial<Ticket> & { expectedVersion: number } = isCli
      ? {
          issueDate: draft.issueDate,
          tcode: draft.tcode,
          natureOfTicket: draft.natureOfTicket,
          refIssueNo: draft.refIssueNo,
          server: draft.server,
          title: draft.title,
          mod: draft.mod,
          department: draft.department,
          issueType: draft.issueType,
          description: draft.description,
          expectedVersion,
        }
      : {
          issueDate: draft.issueDate,
          tcode: draft.tcode,
          natureOfTicket: draft.natureOfTicket,
          refIssueNo: draft.refIssueNo,
          server: draft.server,
          pri: draft.pri,
          title: draft.title,
          asg: draft.asg || null,
          mod: draft.mod,
          department: draft.department,
          targetFsDt: draft.targetFsDt,
          targetDevDt: draft.targetDevDt,
          targetPrdMove: draft.targetPrdMove,
          fut: draft.fut,
          uat: draft.uat,
          description: draft.description,
          trClient: draft.trClient,
          issueType: draft.issueType,
          requestTask: draft.requestTask,
          functional: draft.functional,
          developer: draft.developer,
          devStatus: draft.devStatus,
          listOfTr: draft.listOfTr,
          generalNotes: draft.generalNotes,
          closureRemarks: draft.closureRemarks,
          expectedVersion,
        };
    const ok = await onUpdateTicket(ticket.id, patch);
    if (ok) {
      dirtyFieldsRef.current.clear();
      baseVersionRef.current = ticket.version + 1;
      setRemoteUpdateNotice(null);
    } else {
      // On 409 conflict, sync latest server base version so user can explicitly inspect & retry if intended
      baseVersionRef.current = null;
    }
  }

  return (
    <SlideOverDrawer
      open={Boolean(ticket)}
      onClose={onClose}
      title={`${ticket.id} — ${ticket.title}`}
      subtitle={`${proj?.name || ticket.proj} · ${client?.company || 'Internal'} · Status Code ${ticket.statusCode} · v${ticket.version}`}
      badge={
        readOnly ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-[10.5px] font-bold uppercase tracking-wider text-slate-600">
            <Lock className="h-3 w-3" /> Display Mode (Read Only)
          </span>
        ) : (
          <span className="rounded-full bg-brand-50 px-2.5 py-0.5 text-[10.5px] font-bold uppercase tracking-wider text-brand-700">
            Incident Workspace
          </span>
        )
      }
    >
      <div className="space-y-4">
        {readOnly && actor.role !== 'Admin' && (
          <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs text-slate-600">
            <span>Opened in strictly read-only Display mode. All inputs and comments are locked.</span>
            <button
              type="button"
              onClick={onSwitchToEdit}
              className="rounded-lg bg-brand-600 px-3 py-1 font-semibold text-white hover:bg-brand-700"
            >
              Switch to Change
            </button>
          </div>
        )}

        {otherViewers.length > 0 && (
          <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/80 px-4 py-2 text-xs font-medium text-emerald-800">
            <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-600" />
            Live collaboration:{' '}
            <b>{otherViewers.map((v) => `${v.actorName} (${v.actorRole})`).join(', ')}</b> currently
            viewing this incident.
          </div>
        )}

        {remoteUpdateNotice && (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs font-medium text-amber-900">
            <span>{remoteUpdateNotice}</span>
            <button
              type="button"
              onClick={() => {
                dirtyFieldsRef.current.clear();
                baseVersionRef.current = ticket.version;
                setRemoteUpdateNotice(null);
                setDraft(ticketToDraft(ticket));
              }}
              className="shrink-0 rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-bold text-amber-900 hover:bg-amber-100"
            >
              Reset Draft to Server
            </button>
          </div>
        )}

        {/* Status Bar + Workflow Transitions + Fast Effort */}
        <div className="flex flex-wrap items-center gap-2.5 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-card">
          <StatusBadge status={ticket.status} />
          <PriorityBadge priority={ticket.pri} />
          <SlaIndicator ticket={ticket} />
          <span className="rounded-md bg-ash-50 px-2 py-0.5 text-xs font-semibold text-ash-700">
            {ticket.hrs}h logged
          </span>

          {isStaff && (
            <div className="flex flex-wrap items-center gap-1.5 border-l border-slate-200 pl-3">
              {nextStatuses.map((s: TicketStatus) => (
                <button
                  key={s}
                  type="button"
                  onClick={() =>
                    onUpdateTicket(ticket.id, { status: s, expectedVersion: ticket.version })
                  }
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                    s === 'Escalated'
                      ? 'bg-rose-50 text-rose-700 ring-1 ring-rose-200 hover:bg-rose-100'
                      : 'bg-brand-50 text-brand-700 hover:bg-brand-600 hover:text-white'
                  }`}
                >
                  → {s}
                </button>
              ))}
            </div>
          )}

          {isStaff && (
            <div className="ml-auto flex flex-wrap items-center gap-1.5">
              <Clock className="h-3.5 w-3.5 text-brand-600" />
              {[0.5, 1, 2].map((h) => (
                <button
                  key={h}
                  type="button"
                  onClick={() => submitHours(h)}
                  className="rounded-md bg-ash-100 px-2 py-1 text-[11px] font-bold text-ash-800 hover:bg-brand-600 hover:text-white"
                >
                  +{h}h
                </button>
              ))}
              <input
                type="number"
                min="0.1"
                max="24"
                step="0.5"
                value={hoursInput}
                onChange={(e) => setHoursInput(e.target.value)}
                placeholder="hrs"
                className="w-16 rounded-md border border-slate-200 px-2 py-1 text-xs"
              />
              <button
                type="button"
                disabled={!hoursInput || Number(hoursInput) <= 0}
                onClick={() => submitHours()}
                className="rounded-md bg-ash-900 px-2.5 py-1 text-[11px] font-bold text-white disabled:opacity-40"
              >
                Log
              </button>
            </div>
          )}
        </div>

        {isCli && ticket.status === 'Awaiting Confirmation' && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
            <div className="font-bold">Action Required — UAT Confirmation</div>
            <p className="mt-1 text-amber-800">
              The delivery team has marked this incident ready for confirmation. Confirm the fix
              after your UAT or reopen it if an issue remains.
            </p>
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                onClick={() =>
                  onUpdateTicket(ticket.id, { status: 'Closed', expectedVersion: ticket.version })
                }
                className="rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-700"
              >
                Confirm & Close
              </button>
              <button
                type="button"
                onClick={() =>
                  onUpdateTicket(ticket.id, { status: 'Reopened', expectedVersion: ticket.version })
                }
                className="rounded-lg bg-rose-600 px-3 py-1.5 font-semibold text-white hover:bg-rose-700"
              >
                Reopen Incident
              </button>
            </div>
          </div>
        )}

        {/* Consultant Rating Card (Client rates 1-5 stars to decide Client Hero) */}
        {ticket.asg &&
          (['Resolved', 'Awaiting Confirmation', 'Closed'].includes(ticket.status) ||
            Boolean(ticket.consultantRating)) && (
            <div className="rounded-2xl border border-brand-200 bg-brand-50/50 p-4 text-xs shadow-card">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-extrabold text-slate-900">
                    Client Consultant Rating —{' '}
                    {state.users.find((u) => u.id === ticket.asg)?.name || ticket.asg}
                  </div>
                  <div className="text-[11px] text-ash-500">
                    Client ratings determine the <b>Client Hero</b> KPI in Director reporting
                  </div>
                </div>
                {ticket.consultantRating && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
                    <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-500" />
                    Rated {ticket.consultantRating}/5
                  </span>
                )}
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-1">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      disabled={!isCli}
                      onClick={() => setRatingVal(star)}
                      className="rounded-md p-1 transition hover:scale-110 disabled:cursor-default"
                      title={`${star} star(s)`}
                    >
                      <Star
                        className={`h-5 w-5 ${
                          star <= ratingVal
                            ? 'fill-amber-400 text-amber-500'
                            : 'text-slate-300'
                        }`}
                      />
                    </button>
                  ))}
                </div>
                <input
                  disabled={!isCli}
                  value={ratingNote}
                  onChange={(e) => setRatingNote(e.target.value)}
                  placeholder="Optional feedback on turnaround & quality..."
                  className="min-w-[200px] flex-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs disabled:bg-ash-50"
                />
                {isCli && (
                  <button
                    type="button"
                    onClick={() => onRateConsultant(ticket.id, ratingVal, ratingNote)}
                    className="rounded-lg bg-brand-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-brand-700"
                  >
                    {ticket.consultantRating ? 'Update Rating' : 'Submit Rating'}
                  </button>
                )}
              </div>
            </div>
          )}

        {/* Full SAP Incident Form */}
        <SapIncidentForm
          mode={readOnly || actor.role === 'Admin' ? 'display' : 'edit'}
          draft={draft}
          ticket={ticket}
          state={state}
          actor={actor}
          onChange={(patch) => {
            Object.keys(patch).forEach((k) =>
              dirtyFieldsRef.current.add(k as keyof IncidentDraft)
            );
            setDraft((prev) => (prev ? { ...prev, ...patch } : prev));
          }}
          onRaiseOrSave={saveIncidentDraft}
          onAttachFile={async (category, fileName, size, file) => {
            await onAddAttachment(ticket.id, { category, fileName, size, file });
          }}
          onAppendRemark={async (remark) => {
            await onUpdateTicket(ticket.id, {
              newRemark: remark,
              expectedVersion: ticket.version,
            });
          }}
        />

        {/* Conversation & Internal Notes */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-card">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
              <MessageSquare className="h-4 w-4 text-brand-600" />
              Live Conversation & Internal Notes ({visibleComments.length})
            </div>
            <span className="inline-flex items-center gap-1 text-[11px] text-ash-500">
              <ShieldAlert className="h-3.5 w-3.5" /> Public comments sync to Update Remarks
            </span>
          </div>

          <div className="max-h-60 space-y-2.5 overflow-y-auto pr-1">
            {visibleComments.length === 0 ? (
              <p className="py-3 text-center text-xs text-slate-400">No comments yet.</p>
            ) : (
              visibleComments.map((c) => (
                <div key={c.id} className="flex gap-2.5">
                  <Avatar
                    name={c.who}
                    color={
                      c.role === 'client'
                        ? '#5A626D'
                        : c.role === 'mgr'
                          ? '#005CB9'
                          : '#0d9488'
                    }
                    size={26}
                  />
                  <div
                    className={`flex-1 rounded-xl px-3 py-2 text-xs ${
                      c.role === 'internal'
                        ? 'border border-dashed border-amber-300 bg-amber-50/70'
                        : 'bg-ash-50'
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <span className="font-bold text-slate-900">{c.who}</span>
                      <span className="text-[10px] font-medium text-slate-500">
                        · {c.role === 'internal' ? 'Internal Note (hidden from client)' : c.role} ·{' '}
                        {c.at}
                      </span>
                    </div>
                    <p className="mt-1 whitespace-pre-wrap text-slate-700">{c.text}</p>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
            <input
              disabled={!canComment}
              value={commentText}
              onChange={(e) => setCommentText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  submitComment(e.ctrlKey && isStaff);
                }
              }}
              placeholder={
                readOnly
                  ? 'Comments disabled in Display mode'
                  : actor.role === 'Client'
                    ? 'Reply to delivery team (Enter to send)...'
                    : 'Public comment (Enter to send, Ctrl+Enter = internal note)...'
              }
              className="min-w-[200px] flex-1 rounded-lg border border-slate-200 bg-ash-50 px-3 py-2 text-xs focus:border-brand-600 focus:bg-white focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
            />
            <button
              type="button"
              disabled={!canComment || !commentText.trim()}
              onClick={() => submitComment(false)}
              className="inline-flex items-center gap-1 rounded-lg bg-brand-600 px-3 py-2 text-xs font-semibold text-white hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Send className="h-3.5 w-3.5" />
              Send
            </button>
            {isStaff && (
              <button
                type="button"
                disabled={!commentText.trim()}
                onClick={() => submitComment(true)}
                className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-45"
              >
                Internal Note
              </button>
            )}
          </div>
        </div>
      </div>
    </SlideOverDrawer>
  );
}
