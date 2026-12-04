import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Download, Eye, FileText, PauseCircle, Plus, Send, Upload, X } from 'lucide-react';
import { api } from '../lib/api';
import { SLA_MATRIX, todayIstDate } from '../lib/metrics';
import {
  ActorIdentity,
  AppState,
  Priority,
  Ticket,
  TicketAttachment,
} from '../types';

export interface IncidentDraft {
  proj: string;
  issueDate: string;
  status: string;
  statusCode: string;
  tcode: string;
  natureOfTicket: string;
  refIssueNo: string;
  server: string;
  pri: Priority;
  title: string;
  raisedBy: string;
  asg: string;
  mod: string;
  department: string;
  closedBy: string;
  closureDate: string;
  targetFsDt: string;
  targetDevDt: string;
  targetPrdMove: string;
  fut: string;
  uat: string;
  uatConfirmedBy: string;
  description: string;
  trClient: string;
  issueType: string;
  requestTask: string;
  functional: string;
  developer: string;
  devStatus: string;
  listOfTr: string;
  generalNotes: string;
  closureRemarks: string;
  attachments: TicketAttachment[];
}

export function createEmptyIncidentDraft(state: AppState, actor: ActorIdentity, defaultProjId?: string): IncidentDraft {
  const today = todayIstDate();
  const availableProjects =
    actor.role === 'Client'
      ? state.projects.filter((p) => p.client === actor.id && p.status !== 'Completed')
      : state.projects.filter((p) => p.status !== 'Completed');

  return {
    proj: defaultProjId || availableProjects[0]?.id || state.projects[0]?.id || '',
    issueDate: today,
    status: 'Open',
    statusCode: 'NEW',
    tcode: '',
    natureOfTicket: 'Config',
    refIssueNo: '',
    server: 'PRD',
    pri: 'Medium',
    title: '',
    raisedBy: actor.name,
    asg: '',
    mod: 'SD',
    department: 'IT',
    closedBy: '',
    closureDate: '',
    targetFsDt: '',
    targetDevDt: '',
    targetPrdMove: '',
    fut: '',
    uat: '',
    uatConfirmedBy: '',
    description: '',
    trClient: '200',
    issueType: 'Standard',
    requestTask: '',
    functional: '',
    developer: '',
    devStatus: 'Not Started',
    listOfTr: '',
    generalNotes: '',
    closureRemarks: '',
    attachments: [],
  };
}

export function ticketToDraft(t: Ticket): IncidentDraft {
  return {
    proj: t.proj,
    issueDate: t.issueDate || '',
    status: t.status,
    statusCode: t.statusCode || '',
    tcode: t.tcode || '',
    natureOfTicket: t.natureOfTicket || 'Config',
    refIssueNo: t.refIssueNo || '',
    server: t.server || 'PRD',
    pri: t.pri,
    title: t.title,
    raisedBy: t.raisedBy || '',
    asg: t.asg || '',
    mod: t.mod || 'SD',
    department: t.department || 'IT',
    closedBy: t.closedBy || '',
    closureDate: t.closureDate || '',
    targetFsDt: t.targetFsDt || '',
    targetDevDt: t.targetDevDt || '',
    targetPrdMove: t.targetPrdMove || '',
    fut: t.fut || '',
    uat: t.uat || '',
    uatConfirmedBy: t.uatConfirmedBy || '',
    description: t.description || '',
    trClient: t.trClient || '200',
    issueType: t.issueType || 'Standard',
    requestTask: t.requestTask || '',
    functional: t.functional || '',
    developer: t.developer || '',
    devStatus: t.devStatus || 'Not Started',
    listOfTr: t.listOfTr || '',
    generalNotes: t.generalNotes || '',
    closureRemarks: t.closureRemarks || '',
    attachments: t.attachments || [],
  };
}

interface SapIncidentFormProps {
  mode: 'create' | 'edit' | 'display';
  draft: IncidentDraft;
  ticket?: Ticket;
  state: AppState;
  actor: ActorIdentity;
  onChange: (patch: Partial<IncidentDraft>) => void;
  onRaiseOrSave: (parked?: boolean) => Promise<void>;
  onAttachFile?: (category: string, fileName: string, size: string, file?: File) => Promise<void>;
  onAppendRemark?: (remark: string) => Promise<void>;
  onCancel?: () => void;
}

const NATURES = ['Config', 'Enhancement', 'Bug Fix', 'DUMP', 'Report', 'Form', 'Interface', 'Authorization'];
const DEFAULT_SERVERS = ['PRD', 'QAS', 'DEV', 'SBX'];
const MODULES = ['SD', 'MM', 'FI', 'CO', 'ABAP', 'Basis', 'PP/QM', 'Ariba', 'EWM', 'BTP', 'TRM', 'HCM', 'S/4HANA'];
const TR_CLIENTS = ['100', '200', '300', '400', '500'];
const ISSUE_TYPES = ['Standard', 'Custom Z-Object', 'OSS Note', 'Config', 'Data Fix'];
const DEV_STATUSES = [
  'Not Started',
  'FS In Progress',
  'TS / Dev In Progress',
  'FUT Ready',
  'UAT Ready',
  'Moved to PRD',
];

export function SapIncidentForm({
  mode,
  draft,
  ticket,
  state,
  actor,
  onChange,
  onRaiseOrSave,
  onAttachFile,
  onAppendRemark,
  onCancel,
}: SapIncidentFormProps) {
  const ro = mode === 'display';
  const isClient = actor.role === 'Client';
  const isEmployee = actor.role === 'Employee';
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploadCategory, setUploadCategory] = useState<string>('General');
  const [showAttachmentsModal, setShowAttachmentsModal] = useState(false);
  const [remarkDraft, setRemarkDraft] = useState('');

  // Close ONLY the Attachments Modal on Escape before SlideOverDrawer sees it (UI-08, UAT-F02b)
  useEffect(() => {
    if (!showAttachmentsModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        setShowAttachmentsModal(false);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [showAttachmentsModal]);

  const activeStaff = state.users.filter((u) => u.active && (u.role === 'Employee' || u.role === 'Manager'));
  const svcCreate = (state.serviceMatrix || [])
    .flatMap((g) => g.children)
    .find((c) => c.id === 'SVC-INC-1');
  const allowedServers =
    svcCreate && svcCreate.scopes.length > 0 && !svcCreate.scopes.includes('Global')
      ? DEFAULT_SERVERS.filter((s) => svcCreate.scopes.includes(s))
      : DEFAULT_SERVERS;
  const serverChoices = allowedServers.length > 0 ? allowedServers : DEFAULT_SERVERS;

  const projectList =
    isClient
      ? state.projects.filter((p) => p.client === actor.id && p.status !== 'Completed')
      : state.projects.filter((p) => p.status !== 'Completed');

  function triggerUpload(category: string) {
    if (ro) return;
    setUploadCategory(category);
    fileRef.current?.click();
  }

  async function handleFileSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const sizeKb = `${Math.max(1, Math.round(file.size / 1024))} KB`;
    if (mode === 'create') {
      const next: TicketAttachment & { _file?: File } = {
        id: `ATT-${Date.now()}`,
        category: uploadCategory,
        fileName: file.name,
        size: sizeKb,
        uploadedBy: actor.name,
        uploadedAt: new Date().toISOString().slice(0, 10),
        _file: file,
      };
      onChange({ attachments: [...draft.attachments, next] });
    } else if (onAttachFile) {
      await onAttachFile(uploadCategory, file.name, sizeKb, file);
    }
  }

  const inputCls =
    'w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100 disabled:bg-ash-50 disabled:text-slate-500';
  const labelCls = 'mb-1 block text-[11px] font-bold uppercase tracking-wider text-brand-700';

  const attachmentsList = mode === 'create' ? draft.attachments : ticket?.attachments || draft.attachments;
  const remarksRows = ticket?.updateRemarks || [];

  return (
    <div className="space-y-4">
      <input ref={fileRef} type="file" className="hidden" onChange={handleFileSelected} />

      <div className="grid gap-4 xl:grid-cols-2">
        {/* LEFT PANEL: Issue Header + Issue Details */}
        <div className="space-y-4">
          {/* Issue Header */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-card">
            <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-2">
              <h4 className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-brand-700">
                <span className="h-3.5 w-1 rounded-full bg-brand-600" />
                Issue Header
              </h4>
              <span className="text-[11px] font-semibold text-ash-500">
                SLA Window: {SLA_MATRIX[draft.pri]}h
              </span>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-3">
              <div>
                <label className={labelCls}>Issue No</label>
                <input disabled value={ticket?.id || 'AUTO (On Submit)'} className={inputCls} />
              </div>
              <div>
                <label className={labelCls}>Issue Date</label>
                <input
                  disabled={ro}
                  type="date"
                  value={draft.issueDate}
                  onChange={(e) => onChange({ issueDate: e.target.value })}
                  className={inputCls}
                />
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <div>
                  <label className={labelCls}>Status</label>
                  <input disabled value={draft.status} className={inputCls} />
                </div>
                <div>
                  <label className={labelCls}>Code</label>
                  <input disabled value={draft.statusCode} className={inputCls} />
                </div>
              </div>

              <div>
                <label className={labelCls}>TCode</label>
                <input
                  disabled={ro}
                  value={draft.tcode}
                  placeholder="e.g. ZSR_GST_N"
                  onChange={(e) => onChange({ tcode: e.target.value.toUpperCase() })}
                  className={`${inputCls} font-mono uppercase`}
                />
              </div>
              <div>
                <label className={labelCls}>Nature of Ticket</label>
                <select
                  disabled={ro}
                  value={draft.natureOfTicket}
                  onChange={(e) => onChange({ natureOfTicket: e.target.value })}
                  className={inputCls}
                >
                  {NATURES.map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelCls}>Project *</label>
                <select
                  disabled={ro || mode !== 'create'}
                  value={draft.proj}
                  onChange={(e) => onChange({ proj: e.target.value })}
                  className={inputCls}
                >
                  {projectList.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.code})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className={labelCls}>Ref. Issue No</label>
                <input
                  disabled={ro}
                  value={draft.refIssueNo}
                  placeholder="External ref"
                  onChange={(e) => onChange({ refIssueNo: e.target.value })}
                  className={inputCls}
                />
              </div>
              <div>
                <label htmlFor="spoc-server-select" className={labelCls}>Server</label>
                <select
                  id="spoc-server-select"
                  disabled={ro || (isClient && mode !== 'create')}
                  value={serverChoices.includes(draft.server) ? draft.server : serverChoices[0]}
                  onChange={(e) => onChange({ server: e.target.value })}
                  className={inputCls}
                >
                  {serverChoices.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="spoc-priority-select" className={labelCls}>Priority</label>
                <select
                  id="spoc-priority-select"
                  disabled={ro || isEmployee || (isClient && mode !== 'create')}
                  value={draft.pri}
                  onChange={(e) => onChange({ pri: e.target.value as Priority })}
                  className={inputCls}
                >
                  <option value="Critical">CRITICAL</option>
                  <option value="High">HIGH</option>
                  <option value="Medium">MEDIUM</option>
                  <option value="Low">LOW</option>
                </select>
              </div>
            </div>

            <div className="mt-2.5">
              <label className={labelCls}>Short Description *</label>
              <input
                disabled={ro || (isClient && mode !== 'create')}
                value={draft.title}
                placeholder="Enter concise issue short description..."
                onChange={(e) => onChange({ title: e.target.value })}
                className={inputCls}
              />
            </div>
          </div>

          {/* Issue Details */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-card">
            <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-2">
              <h4 className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-brand-700">
                <span className="h-3.5 w-1 rounded-full bg-brand-600" />
                Issue Details
              </h4>
              <span className="text-[11px] font-semibold text-ash-500">
                {attachmentsList.length} document(s) attached
              </span>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-3">
              <div>
                <label htmlFor="spoc-raised-by" className={labelCls}>Raised By</label>
                <input
                  id="spoc-raised-by"
                  disabled
                  value={draft.raisedBy}
                  className={inputCls}
                />
              </div>
              <div>
                <label htmlFor="spoc-responsible-select" className={labelCls}>Responsible</label>
                <select
                  id="spoc-responsible-select"
                  disabled={ro || isClient || isEmployee}
                  value={draft.asg}
                  onChange={(e) => onChange({ asg: e.target.value })}
                  className={inputCls}
                >
                  <option value="">— Unassigned —</option>
                  {activeStaff.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name} ({u.role})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelCls}>Module Name</label>
                <select
                  disabled={ro}
                  value={draft.mod}
                  onChange={(e) => onChange({ mod: e.target.value })}
                  className={inputCls}
                >
                  {MODULES.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className={labelCls}>Department</label>
                <input
                  disabled={ro}
                  value={draft.department}
                  onChange={(e) => onChange({ department: e.target.value })}
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Closed By</label>
                <input disabled value={draft.closedBy || '—'} className={inputCls} />
              </div>
              <div>
                <label className={labelCls}>Closure Date</label>
                <input disabled value={draft.closureDate || '—'} className={inputCls} />
              </div>

              <div>
                <label className={labelCls}>Target FS DT</label>
                <input
                  disabled={ro || isClient}
                  type="date"
                  value={draft.targetFsDt}
                  onChange={(e) => onChange({ targetFsDt: e.target.value })}
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Target DEV DT</label>
                <input
                  disabled={ro || isClient}
                  type="date"
                  value={draft.targetDevDt}
                  onChange={(e) => onChange({ targetDevDt: e.target.value })}
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Target PRD Move</label>
                <input
                  disabled={ro || isClient}
                  type="date"
                  value={draft.targetPrdMove}
                  onChange={(e) => onChange({ targetPrdMove: e.target.value })}
                  className={inputCls}
                />
              </div>

              <div>
                <label className={labelCls}>Target FUT DT</label>
                <input
                  disabled={ro || isClient}
                  type="date"
                  value={draft.fut}
                  onChange={(e) => onChange({ fut: e.target.value })}
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>Target UAT DT</label>
                <input
                  disabled={ro || isClient}
                  type="date"
                  value={draft.uat}
                  onChange={(e) => onChange({ uat: e.target.value })}
                  className={inputCls}
                />
              </div>
              <div>
                <label className={labelCls}>UAT Confirmed By</label>
                <input
                  disabled={ro}
                  value={draft.uatConfirmedBy}
                  placeholder="Client sign-off"
                  onChange={(e) => onChange({ uatConfirmedBy: e.target.value })}
                  className={inputCls}
                />
              </div>
            </div>

            <div className="mt-2.5">
              <label className={labelCls}>Remarks</label>
              <textarea
                disabled={ro}
                rows={3}
                value={draft.description}
                placeholder="Detailed steps, error trace, deadline notes..."
                onChange={(e) => onChange({ description: e.target.value })}
                className={inputCls}
              />
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={ro}
                  onClick={() => triggerUpload('General')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-ash-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-brand-400 hover:text-brand-700 disabled:opacity-45"
                >
                  <Upload className="h-3.5 w-3.5" /> Upload Document
                </button>
                <button
                  type="button"
                  onClick={() => setShowAttachmentsModal(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-brand-400"
                >
                  <Eye className="h-3.5 w-3.5" /> Display ({attachmentsList.length})
                </button>
              </div>

              {!ro && (
                <div className="flex items-center gap-2">
                  {onCancel && (
                    <button
                      type="button"
                      onClick={onCancel}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                    >
                      Cancel
                    </button>
                  )}
                  {mode === 'create' && (
                    <button
                      type="button"
                      disabled={!draft.title.trim()}
                      onClick={() => onRaiseOrSave(true)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-ash-500/40 bg-ash-100 px-3.5 py-1.5 text-xs font-bold text-ash-800 hover:bg-ash-200 disabled:opacity-45"
                    >
                      <PauseCircle className="h-3.5 w-3.5" /> Park
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={!draft.title.trim()}
                    onClick={() => onRaiseOrSave(false)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-4 py-1.5 text-xs font-bold text-white shadow-sm hover:bg-brand-700 disabled:opacity-45"
                  >
                    <Send className="h-3.5 w-3.5" />
                    {mode === 'create' ? 'Raise Ticket' : 'Save Incident'}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* RIGHT PANEL: Transport Details + Update Remarks Table + Closure Remarks */}
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-card">
            <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-2">
              <h4 className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-brand-700">
                <span className="h-3.5 w-1 rounded-full bg-ash-500" />
                Transport Details & Deliverables
              </h4>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-2">
              <div>
                <label className={labelCls}>TR Client</label>
                <select
                  disabled={ro || isClient}
                  value={draft.trClient}
                  onChange={(e) => onChange({ trClient: e.target.value })}
                  className={inputCls}
                >
                  {TR_CLIENTS.map((c) => (
                    <option key={c} value={c}>
                      Client {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelCls}>Functional</label>
                <input
                  disabled={ro || isClient}
                  value={draft.functional}
                  placeholder="Functional consultant"
                  onChange={(e) => onChange({ functional: e.target.value })}
                  className={inputCls}
                />
              </div>

              <div>
                <label className={labelCls}>Issue Type</label>
                <select
                  disabled={ro || isClient}
                  value={draft.issueType}
                  onChange={(e) => onChange({ issueType: e.target.value })}
                  className={inputCls}
                >
                  {ISSUE_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelCls}>Developer</label>
                <input
                  disabled={ro || isClient}
                  value={draft.developer}
                  placeholder="ABAP / Technical dev"
                  onChange={(e) => onChange({ developer: e.target.value })}
                  className={inputCls}
                />
              </div>

              <div>
                <label className={labelCls}>Request Task</label>
                <input
                  disabled={ro || isClient}
                  value={draft.requestTask}
                  placeholder="e.g. S4DK900412"
                  onChange={(e) => onChange({ requestTask: e.target.value.toUpperCase() })}
                  className={`${inputCls} font-mono`}
                />
              </div>
              <div>
                <label className={labelCls}>Development Status</label>
                <select
                  disabled={ro || isClient}
                  value={draft.devStatus}
                  onChange={(e) => onChange({ devStatus: e.target.value })}
                  className={inputCls}
                >
                  {DEV_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="mt-2.5 grid gap-2.5 sm:grid-cols-2">
              <div>
                <label className={labelCls}>List Of TR</label>
                <textarea
                  disabled={ro || isClient}
                  rows={2}
                  value={draft.listOfTr}
                  placeholder="One TR per line..."
                  onChange={(e) => onChange({ listOfTr: e.target.value })}
                  className={`${inputCls} font-mono`}
                />
              </div>
              <div>
                <label className={labelCls}>General Notes</label>
                <textarea
                  disabled={ro || isClient}
                  rows={2}
                  value={draft.generalNotes}
                  placeholder="Technical or transport notes..."
                  onChange={(e) => onChange({ generalNotes: e.target.value })}
                  className={inputCls}
                />
              </div>
            </div>

            {/* Update Remarks Grid Table */}
            <div className="mt-3">
              <label className={labelCls}>Update Remarks History</label>
              <div className="max-h-40 overflow-y-auto rounded-xl border border-slate-200">
                <table className="w-full border-collapse text-left text-[11.5px]">
                  <thead className="sticky top-0 bg-ash-50 text-[10px] font-bold uppercase text-ash-500">
                    <tr className="border-b border-slate-200">
                      <th className="px-2.5 py-1.5">Serial No</th>
                      <th className="px-2.5 py-1.5">Date</th>
                      <th className="px-2.5 py-1.5">User Id</th>
                      <th className="px-2.5 py-1.5">Update Remarks</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {remarksRows.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="px-3 py-3 text-center text-slate-400">
                          No update remarks logged yet.
                        </td>
                      </tr>
                    ) : (
                      remarksRows.map((row) => (
                        <tr key={row.serialNo} className="hover:bg-slate-50">
                          <td className="px-2.5 py-1.5 font-bold text-brand-700">{row.serialNo}</td>
                          <td className="whitespace-nowrap px-2.5 py-1.5 text-slate-500">{row.date}</td>
                          <td className="whitespace-nowrap px-2.5 py-1.5 font-mono text-[10.5px] font-semibold text-slate-700">
                            {row.userId}
                          </td>
                          <td className="px-2.5 py-1.5 text-slate-700">{row.remark}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              {mode === 'edit' && !ro && onAppendRemark && (
                <div className="mt-2 flex gap-2">
                  <input
                    value={remarkDraft}
                    onChange={(e) => setRemarkDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && remarkDraft.trim()) {
                        e.preventDefault();
                        const val = remarkDraft.trim();
                        setRemarkDraft('');
                        onAppendRemark(val);
                      }
                    }}
                    placeholder="Add entry to Update Remarks table (Enter)..."
                    className={inputCls}
                  />
                  <button
                    type="button"
                    disabled={!remarkDraft.trim()}
                    onClick={() => {
                      const val = remarkDraft.trim();
                      setRemarkDraft('');
                      onAppendRemark(val);
                    }}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-ash-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-ash-900 disabled:opacity-40"
                  >
                    <Plus className="h-3.5 w-3.5" /> Log Remark
                  </button>
                </div>
              )}
            </div>

            <div className="mt-3">
              <label className={labelCls}>Closure Remarks</label>
              <textarea
                disabled={ro || isClient}
                rows={2}
                value={draft.closureRemarks}
                placeholder="Final resolution & PRD verification summary..."
                onChange={(e) => onChange({ closureRemarks: e.target.value })}
                className={inputCls}
              />
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
              {(['FUT', 'UAT', 'FS/TS'] as const).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  disabled={ro}
                  onClick={() => triggerUpload(cat)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-brand-50/70 px-2.5 py-1.5 text-[11px] font-bold text-brand-700 hover:bg-brand-100 disabled:opacity-45"
                >
                  <Upload className="h-3 w-3" /> Attach {cat}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setShowAttachmentsModal(true)}
                className="ml-auto inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-700 hover:border-brand-400"
              >
                <Eye className="h-3.5 w-3.5" /> Display ({attachmentsList.length})
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Attachment Display Modal */}
      <AnimatePresence>
        {showAttachmentsModal && (
          <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowAttachmentsModal(false)}
              className="fixed inset-0 bg-ash-950/50 backdrop-blur-[1px]"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="relative z-10 w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl"
            >
              <div className="mb-3 flex items-center justify-between">
                <h5 className="text-sm font-extrabold text-slate-900">
                  Attached Deliverables & Documents ({attachmentsList.length})
                </h5>
                <button
                  type="button"
                  onClick={() => setShowAttachmentsModal(false)}
                  className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              {attachmentsList.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-400">
                  No documents attached yet. Use Upload Document or Attach FUT / UAT / FS/TS.
                </p>
              ) : (
                <div className="space-y-2">
                  {attachmentsList.map((att) => (
                    <div
                      key={att.id}
                      className="flex items-center gap-3 rounded-xl border border-slate-200 bg-ash-50 px-3 py-2 text-xs"
                    >
                      <FileText className="h-4 w-4 shrink-0 text-brand-600" />
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-bold text-slate-900">{att.fileName}</div>
                        <div className="text-[10.5px] text-slate-500">
                          {att.uploadedBy} · {att.uploadedAt} · {att.size}
                        </div>
                      </div>
                      <span className="rounded-full bg-brand-100 px-2 py-0.5 text-[10px] font-bold text-brand-700">
                        {att.category}
                      </span>
                      {ticket && att.hasFile && (
                        <button
                          type="button"
                          onClick={() => api.downloadAttachment(ticket.id, att.id, att.fileName)}
                          className="inline-flex items-center gap-1 rounded-lg bg-brand-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-brand-700"
                        >
                          <Download className="h-3 w-3" /> Open / Save
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
