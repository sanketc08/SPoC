import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { Check, KeyRound, Palette, Plus, RotateCcw, Search, Trash2, UserCheck, UserX } from 'lucide-react';
import { getCurrencySymbol } from '../lib/metrics';
import { PORTAL_THEMES } from '../lib/themes';
import { ActorIdentity, AppState, Client, ClientContact, PortalSettings, ServiceChildItem, ThemeId, User, UserRole } from '../types';
import { Avatar, Card, CrudToolbar, KpiCard } from './ui';
import { ServiceMatrixPanel } from './ServiceMatrixPanel';

interface AdminPortalProps {
  tab: number;
  state: AppState;
  actor: ActorIdentity;
  onCreateUser: (payload: Partial<User>) => Promise<string | null>;
  onUpdateUser: (id: string, payload: Partial<User>) => Promise<boolean>;
  onCreateClient: (payload: Partial<Client>) => Promise<string | null>;
  onUpdateClient: (id: string, payload: Partial<Client>) => Promise<boolean>;
  onResetClientPassword: (id: string) => Promise<string | null>;
  onUpdateService: (id: string, payload: Partial<ServiceChildItem>) => Promise<void>;
  onUpdateSettings: (payload: Partial<PortalSettings>) => Promise<void>;
  onResetDemo: (confirmText: string) => Promise<boolean>;
}

export function AdminPortal({
  tab,
  state,
  actor,
  onCreateUser,
  onUpdateUser,
  onCreateClient,
  onUpdateClient,
  onResetClientPassword,
  onUpdateService,
  onUpdateSettings,
  onResetDemo,
}: AdminPortalProps) {
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [userFormMode, setUserFormMode] = useState<'create' | 'change' | 'display' | null>(null);
  const [userDraft, setUserDraft] = useState<Partial<User>>({});
  const [issuedUserPwd, setIssuedUserPwd] = useState<{ name: string; email: string; tempPwd: string } | null>(null);

  const [selectedClientId, setSelectedClientId] = useState<string | null>(null);
  const [clientFormMode, setClientFormMode] = useState<'create' | 'change' | 'display' | null>(null);
  const [clientDraft, setClientDraft] = useState<Partial<Client>>({});
  const [issuedReset, setIssuedReset] = useState<{ company: string; code: string; tempPwd: string } | null>(null);
  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [resetPhrase, setResetPhrase] = useState('');

  const [auditQuery, setAuditQuery] = useState('');
  const [auditCategory, setAuditCategory] = useState('All');

  const counts = useMemo(() => {
    const admins = state.users.filter((u) => u.role === 'Admin' && u.active).length;
    const mgrs = state.users.filter((u) => u.role === 'Manager' && u.active).length;
    const emps = state.users.filter((u) => u.role === 'Employee' && u.active).length;
    const activeClients = state.clients.filter((c) => c.active).length;
    return {
      totalAccounts: state.users.length + state.clients.length,
      admins,
      mgrs,
      emps,
      activeClients,
    };
  }, [state.users, state.clients]);

  const filteredAudit = useMemo(() => {
    const q = auditQuery.trim().toLowerCase();
    return state.auditLog.filter((entry) => {
      if (auditCategory !== 'All' && entry.category !== auditCategory) return false;
      if (!q) return true;
      return (
        entry.actor.toLowerCase().includes(q) ||
        entry.action.toLowerCase().includes(q) ||
        entry.category.toLowerCase().includes(q) ||
        entry.targetId.toLowerCase().includes(q)
      );
    });
  }, [state.auditLog, auditQuery, auditCategory]);

  function openUserForm(mode: 'create' | 'change' | 'display') {
    if (mode === 'create') {
      setUserDraft({
        name: '',
        email: '',
        role: 'Employee',
        cap: 40,
        hourlyCost: 65,
        employeeCode: '',
        designation: '',
        primaryModule: 'ABAP',
        cloudType: 'N/A',
        sapExperience: 'L3',
        primarySkillset: '',
        secondarySkillset: '',
        location: 'Delhi',
        deliveryMode: 'Offshore',
        reportingToId: '',
        dateOfJoining: new Date().toISOString().slice(0, 10),
        active: true,
      });
      setUserFormMode('create');
      return;
    }
    const target = state.users.find((u) => u.id === selectedUserId);
    if (!target) return;
    setUserDraft({ ...target });
    setUserFormMode(mode);
  }

  async function saveUserForm() {
    if (userFormMode === 'display') {
      setUserFormMode(null);
      return;
    }
    if (userFormMode === 'create') {
      const tempPwd = await onCreateUser(userDraft);
      if (tempPwd) {
        setIssuedUserPwd({
          name: userDraft.name || 'New User',
          email: userDraft.email || '',
          tempPwd,
        });
        setUserFormMode(null);
        setSelectedUserId(null);
      }
      return;
    }
    const ok = userDraft.id ? await onUpdateUser(userDraft.id, userDraft) : false;
    if (ok) {
      setUserFormMode(null);
      setSelectedUserId(null);
    }
  }

  function openClientForm(mode: 'create' | 'change' | 'display') {
    if (mode === 'create') {
      setClientDraft({
        name: '',
        company: '',
        code: '',
        email: '',
        active: true,
        contacts: [{ id: `CC-${Date.now()}`, name: '', email: '', role: 'Process Owner', isPrimary: true }],
      });
      setClientFormMode('create');
      return;
    }
    const target = state.clients.find((c) => c.id === selectedClientId);
    if (!target) return;
    setClientDraft({
      ...target,
      contacts: target.contacts.map((c) => ({ ...c })),
    });
    setClientFormMode(mode);
  }

  async function saveClientForm() {
    if (clientFormMode === 'display') {
      setClientFormMode(null);
      return;
    }
    if (clientFormMode === 'create') {
      const tempPwd = await onCreateClient(clientDraft);
      if (tempPwd) {
        setIssuedReset({
          company: clientDraft.company || 'New Client',
          code: clientDraft.code || 'NEW',
          tempPwd,
        });
        setClientFormMode(null);
        setSelectedClientId(null);
      }
      return;
    }
    const ok = clientDraft.id ? await onUpdateClient(clientDraft.id, clientDraft) : false;
    if (ok) {
      setClientFormMode(null);
      setSelectedClientId(null);
    }
  }

  function updateContactRow(idx: number, patch: Partial<ClientContact>) {
    setClientDraft((prev) => {
      const next = [...(prev.contacts || [])];
      next[idx] = { ...next[idx], ...patch };
      return { ...prev, contacts: next };
    });
  }

  if (tab === 0) {
    const ro = userFormMode === 'display';
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <KpiCard label="Total Accounts" value={counts.totalAccounts} sub="Users + Clients (live)" />
          <KpiCard label="Active Managers" value={counts.mgrs} tone="brand" />
          <KpiCard label="Active Employees" value={counts.emps} tone="brand" />
          <KpiCard label="Active Clients" value={counts.activeClients} tone="success" />
        </div>

        <Card
          title="Users & Roles"
          subtitle="Select a row, then Change / Display · Soft deactivation preserves audit & ticket history"
        >
          <CrudToolbar
            hasSelection={Boolean(selectedUserId)}
            mode={userFormMode}
            createLabel="Create User"
            onCreate={() => openUserForm('create')}
            onChange={() => openUserForm('change')}
            onDisplay={() => openUserForm('display')}
          />

          {issuedUserPwd && (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950">
              <div>
                <b>One-Time Password Issued for {issuedUserPwd.name}:</b>{' '}
                <code className="rounded bg-white px-2 py-0.5 font-mono text-sm font-extrabold text-brand-700">
                  {issuedUserPwd.tempPwd}
                </code>{' '}
                <span className="text-amber-800">
                  — Share securely; user must set a personal password on first sign-in.
                </span>
              </div>
              <button
                type="button"
                onClick={() => setIssuedUserPwd(null)}
                className="rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-bold"
              >
                Dismiss
              </button>
            </div>
          )}

          {userFormMode && (
            <motion.div
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              className="mb-4 rounded-xl border-2 border-brand-600 bg-brand-50/30 p-4"
            >
              <div className="mb-3 flex items-center justify-between">
                <h4 className="text-xs font-extrabold uppercase tracking-wider text-brand-900">
                  {userFormMode === 'create'
                    ? 'Create User Account'
                    : userFormMode === 'change'
                      ? `Edit User — ${userDraft.name}`
                      : `User Details — ${userDraft.name}`}
                </h4>
              </div>
              <div className="grid gap-3 sm:grid-cols-4">
                <div>
                  <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500">
                    Full Name *
                  </label>
                  <input
                    disabled={ro}
                    value={userDraft.name || ''}
                    onChange={(e) => setUserDraft({ ...userDraft, name: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs disabled:bg-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500">
                    Email
                  </label>
                  <input
                    disabled={ro}
                    type="email"
                    value={userDraft.email || ''}
                    onChange={(e) => setUserDraft({ ...userDraft, email: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs disabled:bg-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500">
                    Role
                  </label>
                  <select
                    disabled={ro}
                    value={userDraft.role || 'Employee'}
                    onChange={(e) => setUserDraft({ ...userDraft, role: e.target.value as UserRole })}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs disabled:bg-slate-100"
                  >
                    <option value="Employee">Employee</option>
                    <option value="Manager">Manager</option>
                    <option value="Director">Director</option>
                    <option value="Admin">Admin</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500">
                    Weekly Cap (h) / Cost ({getCurrencySymbol(state.settings?.currency)}/h)
                  </label>
                  <div className="grid grid-cols-2 gap-1.5">
                    <input
                      disabled={ro}
                      type="number"
                      value={userDraft.cap ?? 40}
                      onChange={(e) => setUserDraft({ ...userDraft, cap: Number(e.target.value) })}
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-100"
                      title="Weekly Capacity (5-80h)"
                    />
                    <input
                      disabled={ro}
                      type="number"
                      value={userDraft.hourlyCost ?? 65}
                      onChange={(e) =>
                        setUserDraft({ ...userDraft, hourlyCost: Number(e.target.value) })
                      }
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-100"
                      title={`Hourly Cost (${getCurrencySymbol(state.settings?.currency)}/h)`}
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500">
                    Employee ID (Auto if blank)
                  </label>
                  <input
                    disabled={ro}
                    placeholder="#SGN_471"
                    value={userDraft.employeeCode || ''}
                    onChange={(e) => setUserDraft({ ...userDraft, employeeCode: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs disabled:bg-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500">
                    Designation
                  </label>
                  <input
                    disabled={ro}
                    placeholder="e.g. Senior SAP FI Consultant"
                    value={userDraft.designation || ''}
                    onChange={(e) => setUserDraft({ ...userDraft, designation: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs disabled:bg-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500">
                    SAP Module / Cloud
                  </label>
                  <div className="grid grid-cols-2 gap-1.5">
                    <select
                      disabled={ro}
                      value={userDraft.primaryModule || 'ABAP'}
                      onChange={(e) => setUserDraft({ ...userDraft, primaryModule: e.target.value })}
                      className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs disabled:bg-slate-100"
                    >
                      {['ABAP', 'FI', 'MM', 'SD', 'PP/QM', 'Basis', 'Ariba', 'EWM', 'BTP', 'TRM', 'S/4HANA'].map(
                        (m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        )
                      )}
                    </select>
                    <select
                      disabled={ro}
                      value={userDraft.cloudType || 'N/A'}
                      onChange={(e) => setUserDraft({ ...userDraft, cloudType: e.target.value })}
                      className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs disabled:bg-slate-100"
                    >
                      {['N/A', 'Public', 'Private', 'RISE', 'BTP'].map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500">
                    Experience / Mode
                  </label>
                  <div className="grid grid-cols-2 gap-1.5">
                    <select
                      disabled={ro}
                      value={userDraft.sapExperience || 'L3'}
                      onChange={(e) => setUserDraft({ ...userDraft, sapExperience: e.target.value })}
                      className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs disabled:bg-slate-100"
                    >
                      {['L1', 'L2', 'L3', 'L4', 'L5'].map((lvl) => (
                        <option key={lvl} value={lvl}>
                          {lvl}
                        </option>
                      ))}
                    </select>
                    <select
                      disabled={ro}
                      value={userDraft.deliveryMode || 'Offshore'}
                      onChange={(e) =>
                        setUserDraft({
                          ...userDraft,
                          deliveryMode: e.target.value as 'Onshore' | 'Offshore',
                        })
                      }
                      className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs disabled:bg-slate-100"
                    >
                      <option value="Offshore">Offshore</option>
                      <option value="Onshore">Onshore</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500">
                    Location
                  </label>
                  <input
                    disabled={ro}
                    placeholder="Delhi / Bengaluru / Austin"
                    value={userDraft.location || ''}
                    onChange={(e) => setUserDraft({ ...userDraft, location: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs disabled:bg-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500">
                    Reporting To (Manager)
                  </label>
                  <select
                    disabled={ro}
                    value={userDraft.reportingToId || ''}
                    onChange={(e) => setUserDraft({ ...userDraft, reportingToId: e.target.value || null })}
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-100"
                  >
                    <option value="">None / Top Level</option>
                    {state.users
                      .filter((u) => u.active && (u.role === 'Manager' || u.role === 'Director'))
                      .map((mgr) => (
                        <option key={mgr.id} value={mgr.id}>
                          {mgr.name} ({mgr.employeeCode || mgr.id})
                        </option>
                      ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500">
                    Primary Skillset
                  </label>
                  <input
                    disabled={ro}
                    placeholder="e.g. Ariba SLP, Sourcing, Contracts"
                    value={userDraft.primarySkillset || ''}
                    onChange={(e) => setUserDraft({ ...userDraft, primarySkillset: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs disabled:bg-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500">
                    Secondary Skillset / DOJ
                  </label>
                  <div className="grid grid-cols-2 gap-1.5">
                    <input
                      disabled={ro}
                      placeholder="e.g. Fiori, BTP"
                      value={userDraft.secondarySkillset || ''}
                      onChange={(e) =>
                        setUserDraft({ ...userDraft, secondarySkillset: e.target.value })
                      }
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-100"
                    />
                    <input
                      disabled={ro}
                      type="date"
                      value={userDraft.dateOfJoining || ''}
                      onChange={(e) => setUserDraft({ ...userDraft, dateOfJoining: e.target.value })}
                      className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs disabled:bg-slate-100"
                      title="Date Of Joining"
                    />
                  </div>
                </div>
              </div>
              <div className="mt-3 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setUserFormMode(null)}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600"
                >
                  Cancel
                </button>
                {ro ? (
                  <button
                    type="button"
                    onClick={() => setUserFormMode('change')}
                    className="rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    Switch to Change
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={saveUserForm}
                    className="rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-700"
                  >
                    {userFormMode === 'create' ? 'Create User' : 'Save Changes'}
                  </button>
                )}
              </div>
            </motion.div>
          )}

          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[10.5px] font-bold uppercase tracking-wider text-slate-500">
                  <th className="px-3 py-2.5">User</th>
                  <th className="px-3 py-2.5">Email</th>
                  <th className="px-3 py-2.5">Role</th>
                  <th className="px-3 py-2.5">Weekly Cap</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5 text-right">Governance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {state.users.map((u) => {
                  const selected = selectedUserId === u.id;
                  return (
                    <tr
                      key={u.id}
                      onClick={() => {
                        setSelectedUserId(selected ? null : u.id);
                        setUserFormMode(null);
                      }}
                      className={`cursor-pointer transition-colors ${
                        selected
                          ? 'bg-brand-50/80 shadow-[inset_3px_0_0_rgb(var(--brand-600))]'
                          : 'hover:bg-slate-50'
                      } ${!u.active ? 'opacity-60' : ''}`}
                    >
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-2">
                          <Avatar name={u.name} color={u.color} size={26} />
                          <div>
                            <div className="font-bold text-slate-900">{u.name}</div>
                            <div className="text-[10.5px] text-slate-400">
                              {u.employeeCode || u.id} · {u.primaryModule || 'ABAP'} ·{' '}
                              {u.deliveryMode || 'Offshore'}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-slate-500">{u.email}</td>
                      <td className="px-3 py-2.5">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-bold ${
                            u.role === 'Admin'
                              ? 'bg-violet-100 text-violet-700'
                              : u.role === 'Director'
                                ? 'bg-ash-900 text-white'
                                : u.role === 'Manager'
                                  ? 'bg-brand-100 text-brand-700'
                                  : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {u.role}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 font-semibold text-slate-700">{u.cap}h</td>
                      <td className="px-3 py-2.5">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-bold ${
                            u.active
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-slate-200 text-slate-600'
                          }`}
                        >
                          {u.active ? 'Active' : 'Deactivated'}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right" onClick={(e) => e.stopPropagation()}>
                        {(() => {
                          const isSelf = u.id === actor.id;
                          const isLastAdmin =
                            u.role === 'Admin' &&
                            u.active &&
                            state.users.filter((x) => x.role === 'Admin' && x.active).length <= 1;
                          if (u.active && (isSelf || isLastAdmin)) {
                            return (
                              <span className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[10.5px] font-semibold text-slate-400">
                                {isSelf ? 'Current Admin' : 'Protected Admin'}
                              </span>
                            );
                          }
                          return (
                            <button
                              type="button"
                              onClick={() => onUpdateUser(u.id, { active: !u.active })}
                              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                                u.active
                                  ? 'border-slate-200 bg-white text-slate-700 hover:border-rose-300 hover:text-rose-700'
                                  : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                              }`}
                            >
                              {u.active ? (
                                <>
                                  <UserX className="h-3 w-3" /> Deactivate
                                </>
                              ) : (
                                <>
                                  <UserCheck className="h-3 w-3" /> Reactivate
                                </>
                              )}
                            </button>
                          );
                        })()}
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

  if (tab === 1) {
    const ro = clientFormMode === 'display';
    return (
      <Card
        title="Client Organizations & Contacts"
        subtitle="Passwords are never displayed — issue reset links & manage real contact records"
      >
        <CrudToolbar
          hasSelection={Boolean(selectedClientId)}
          mode={clientFormMode}
          createLabel="Create Client"
          onCreate={() => openClientForm('create')}
          onChange={() => openClientForm('change')}
          onDisplay={() => openClientForm('display')}
        />

        {issuedReset && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950">
            <div>
              <b>One-Time Password Issued for {issuedReset.company} ({issuedReset.code}):</b>{' '}
              <code className="rounded bg-white px-2 py-0.5 font-mono text-sm font-extrabold text-brand-700">
                {issuedReset.tempPwd}
              </code>{' '}
              <span className="text-amber-800">
                — Share securely; user must change this password upon next login.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setIssuedReset(null)}
              className="rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-bold"
            >
              Dismiss
            </button>
          </div>
        )}

        {clientFormMode && (
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            className="mb-4 rounded-xl border-2 border-brand-600 bg-brand-50/30 p-4"
          >
            <h4 className="mb-3 text-xs font-extrabold uppercase tracking-wider text-brand-900">
              {clientFormMode === 'create'
                ? 'Onboard Client Organization'
                : `${clientFormMode === 'change' ? 'Edit' : 'View'} Client — ${clientDraft.company}`}
            </h4>
            <div className="grid gap-3 sm:grid-cols-5">
              <div>
                <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500">
                  Primary Contact *
                </label>
                <input
                  disabled={ro}
                  value={clientDraft.name || ''}
                  onChange={(e) => setClientDraft({ ...clientDraft, name: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs disabled:bg-slate-100"
                />
              </div>
              <div>
                <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500">
                  Company Name *
                </label>
                <input
                  disabled={ro}
                  value={clientDraft.company || ''}
                  onChange={(e) => setClientDraft({ ...clientDraft, company: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs disabled:bg-slate-100"
                />
              </div>
              <div>
                <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500">
                  Code *
                </label>
                <input
                  disabled={ro}
                  value={clientDraft.code || ''}
                  onChange={(e) =>
                    setClientDraft({ ...clientDraft, code: e.target.value.toUpperCase() })
                  }
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs uppercase disabled:bg-slate-100"
                />
              </div>
              <div>
                <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500">
                  Primary Email *
                </label>
                <input
                  disabled={ro}
                  type="email"
                  value={clientDraft.email || ''}
                  onChange={(e) => setClientDraft({ ...clientDraft, email: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs disabled:bg-slate-100"
                />
              </div>
              <div>
                <label className="mb-1 block text-[10px] font-bold uppercase text-slate-500">
                  Account Status
                </label>
                <select
                  disabled={ro}
                  value={clientDraft.active === false ? 'suspended' : 'active'}
                  onChange={(e) =>
                    setClientDraft({ ...clientDraft, active: e.target.value === 'active' })
                  }
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs disabled:bg-slate-100"
                >
                  <option value="active">Active</option>
                  <option value="suspended">Suspended</option>
                </select>
              </div>
            </div>

            {/* Real multi-contact directory */}
            <div className="mt-4 rounded-xl border border-slate-200 bg-white p-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Client Contact Directory ({clientDraft.contacts?.length || 0})
                </span>
                {!ro && (
                  <button
                    type="button"
                    onClick={() =>
                      setClientDraft((prev) => ({
                        ...prev,
                        contacts: [
                          ...(prev.contacts || []),
                          {
                            id: `CC-${Date.now()}`,
                            name: '',
                            email: '',
                            role: 'Contact User',
                            isPrimary: false,
                          },
                        ],
                      }))
                    }
                    className="inline-flex items-center gap-1 rounded-md bg-brand-50 px-2 py-1 text-[11px] font-semibold text-brand-700 hover:bg-brand-100"
                  >
                    <Plus className="h-3 w-3" /> Add Contact
                  </button>
                )}
              </div>
              <div className="space-y-2">
                {(clientDraft.contacts || []).map((contact, idx) => (
                  <div key={contact.id} className="grid items-center gap-2 sm:grid-cols-4">
                    <input
                      disabled={ro}
                      placeholder="Contact Name"
                      value={contact.name}
                      onChange={(e) => updateContactRow(idx, { name: e.target.value })}
                      className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs disabled:bg-slate-100"
                    />
                    <input
                      disabled={ro}
                      placeholder="Email"
                      value={contact.email}
                      onChange={(e) => updateContactRow(idx, { email: e.target.value })}
                      className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs disabled:bg-slate-100"
                    />
                    <input
                      disabled={ro}
                      placeholder="Role (e.g. Process Owner)"
                      value={contact.role}
                      onChange={(e) => updateContactRow(idx, { role: e.target.value })}
                      className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs disabled:bg-slate-100"
                    />
                    <div className="flex items-center justify-between gap-2">
                      <label className="flex items-center gap-1 text-[11px] text-slate-600">
                        <input
                          disabled={ro}
                          type="checkbox"
                          checked={contact.isPrimary}
                          onChange={(e) => updateContactRow(idx, { isPrimary: e.target.checked })}
                        />
                        Primary
                      </label>
                      {!ro && (clientDraft.contacts?.length || 0) > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setClientDraft((prev) => ({
                              ...prev,
                              contacts: (prev.contacts || []).filter((_, i) => i !== idx),
                            }))
                          }
                          className="rounded p-1 text-rose-500 hover:bg-rose-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="mt-3 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setClientFormMode(null)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600"
              >
                Cancel
              </button>
              {ro ? (
                <button
                  type="button"
                  onClick={() => setClientFormMode('change')}
                  className="rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white"
                >
                  Switch to Change
                </button>
              ) : (
                <button
                  type="button"
                  onClick={saveClientForm}
                  className="rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-700"
                >
                  {clientFormMode === 'create' ? 'Create Client' : 'Save Changes'}
                </button>
              )}
            </div>
          </motion.div>
        )}

        <div className="overflow-x-auto rounded-xl border border-slate-200">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[10.5px] font-bold uppercase tracking-wider text-slate-500">
                <th className="px-3 py-2.5">Lead</th>
                <th className="px-3 py-2.5">Company</th>
                <th className="px-3 py-2.5">Code</th>
                <th className="px-3 py-2.5">Contacts</th>
                <th className="px-3 py-2.5">Projects</th>
                <th className="px-3 py-2.5">Credentials</th>
                <th className="px-3 py-2.5">Status</th>
                <th className="px-3 py-2.5 text-right">Access</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {state.clients.map((cl) => {
                const projs = state.projects.filter((p) => p.client === cl.id);
                const selected = selectedClientId === cl.id;
                return (
                  <tr
                    key={cl.id}
                    onClick={() => {
                      setSelectedClientId(selected ? null : cl.id);
                      setClientFormMode(null);
                    }}
                    className={`cursor-pointer transition-colors ${
                      selected
                        ? 'bg-brand-50/80 shadow-[inset_3px_0_0_rgb(var(--brand-600))]'
                        : 'hover:bg-slate-50'
                    }`}
                  >
                    <td className="px-3 py-2.5 font-bold text-slate-900">{cl.name}</td>
                    <td className="px-3 py-2.5">
                      <div className="font-semibold text-slate-800">{cl.company}</div>
                      <div className="text-[11px] text-slate-400">{cl.email}</div>
                    </td>
                    <td className="px-3 py-2.5">
                      <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700">
                        {cl.code}
                      </span>
                    </td>
                    <td className="px-3 py-2.5">
                      <span className="font-semibold text-slate-700">{cl.contacts.length}</span>{' '}
                      <span className="text-slate-400">
                        ({cl.contacts.find((c) => c.isPrimary)?.role || 'Contact'})
                      </span>
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex flex-wrap gap-1">
                        {projs.length > 0
                          ? projs.map((p) => (
                              <span
                                key={p.id}
                                className="rounded bg-brand-50 px-2 py-0.5 text-[10.5px] font-semibold text-brand-700"
                              >
                                {p.name}
                              </span>
                            ))
                          : '—'}
                      </div>
                    </td>
                    <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={async () => {
                          const tempPwd = await onResetClientPassword(cl.id);
                          if (tempPwd) {
                            setIssuedReset({ company: cl.company, code: cl.code, tempPwd });
                          }
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:border-brand-300 hover:text-brand-700"
                      >
                        <KeyRound className="h-3 w-3" /> Issue Reset
                      </button>
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-bold ${
                          cl.active
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-slate-200 text-slate-600'
                        }`}
                      >
                        {cl.active ? 'Active' : 'Suspended'}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={() => onUpdateClient(cl.id, { active: !cl.active })}
                        className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        {cl.active ? 'Suspend' : 'Activate'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
    );
  }

  // Tab 2: Services / Forms Access & Scope Matrix
  if (tab === 2) {
    return (
      <div className="space-y-4">
        <Card
          title="Services / Forms Configuration"
          subtitle="Toggle module settings, operational access & project/location scope chips in real time"
        >
          <ServiceMatrixPanel
            groups={state.serviceMatrix || []}
            onUpdateService={onUpdateService}
          />
        </Card>
      </div>
    );
  }

  // Tab 3: Live Audit Log
  if (tab === 3) {
    const categories = ['All', 'Ticket', 'Assignment', 'Allocation', 'Rating', 'Travel', 'SOS', 'SLA', 'Comment', 'Timesheet', 'User', 'Client', 'Project', 'Security', 'Branding'];
    return (
      <Card
        title="Live Audit Log"
        subtitle="Every creation, role change, assignment, SLA escalation, password reset & closure is recorded live"
        actions={
          <button
            type="button"
            onClick={() => {
              setResetPhrase('');
              setResetModalOpen(true);
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
          >
            <RotateCcw className="h-3 w-3" /> Clear Operational Data (Admin Only)
          </button>
        }
      >
        {resetModalOpen && (
          <div className="mb-4 rounded-xl border-2 border-rose-300 bg-rose-50/70 p-4 text-xs text-rose-950">
            <div className="font-extrabold">Confirm Operational Data Clear (Users, Clients, Projects &amp; Audit Preserved)</div>
            <p className="mt-1 text-rose-800">
              A verified database backup is taken first (aborts if backup fails). Only operational tickets, attachments,
              allocations, travel, and SOS records are cleared; accounts, clients, projects, service matrix, and audit log remain intact.
              Type <code className="rounded bg-white px-1.5 py-0.5 font-mono font-bold">RESET SPOC</code> below to confirm:
            </p>
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <input
                value={resetPhrase}
                onChange={(e) => setResetPhrase(e.target.value)}
                placeholder="Type RESET SPOC"
                className="rounded-lg border border-rose-300 bg-white px-3 py-1.5 font-mono text-xs uppercase focus:outline-none"
              />
              <button
                type="button"
                disabled={resetPhrase.trim().toUpperCase() !== 'RESET SPOC'}
                onClick={async () => {
                  const ok = await onResetDemo(resetPhrase);
                  if (ok) {
                    setResetModalOpen(false);
                    setResetPhrase('');
                  }
                }}
                className="rounded-lg bg-rose-600 px-3 py-1.5 font-bold text-white hover:bg-rose-700 disabled:opacity-45"
              >
                Confirm Reset
              </button>
              <button
                type="button"
                onClick={() => setResetModalOpen(false)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-600"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              value={auditQuery}
              onChange={(e) => setAuditQuery(e.target.value)}
              placeholder="Search audit events by actor, ticket ID, or action..."
              className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs focus:border-brand-500 focus:bg-white focus:outline-none"
            />
          </div>
          <div className="flex flex-wrap gap-1">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setAuditCategory(cat)}
                className={`rounded-lg px-2 py-1 text-[11px] font-semibold transition ${
                  auditCategory === cat
                    ? 'bg-brand-600 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto rounded-xl border border-slate-200">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[10.5px] font-bold uppercase tracking-wider text-slate-500">
                <th className="px-3 py-2.5">When</th>
                <th className="px-3 py-2.5">Actor</th>
                <th className="px-3 py-2.5">Category</th>
                <th className="px-3 py-2.5">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {filteredAudit.map((row) => (
                <tr key={row.id} className="hover:bg-slate-50">
                  <td className="whitespace-nowrap px-3 py-2.5 text-slate-400">{row.at}</td>
                  <td className="whitespace-nowrap px-3 py-2.5">
                    <span className="font-bold text-slate-900">{row.actor}</span>{' '}
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500">
                      {row.actorRole}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5">
                    <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[10.5px] font-semibold text-brand-700">
                      {row.category}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-slate-700">{row.action}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    );
  }

  // Tab 3: Theme & Branding
  const activeThemeId = state.settings?.themeId || 'blue-ash';

  return (
    <div className="space-y-4">
      <Card
        title="Corporate Theme & Appearance"
        subtitle="Changes apply instantly across all connected operators via live sync"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={state.settings?.currency || 'INR'}
              onChange={(e) =>
                onUpdateSettings({ currency: e.target.value as 'INR' | 'USD' | 'EUR' })
              }
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700"
              title="Portal Costing Currency"
            >
              <option value="INR">Currency: INR (₹)</option>
              <option value="USD">Currency: USD ($)</option>
              <option value="EUR">Currency: EUR (€)</option>
            </select>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-50 px-3 py-1 text-[11px] font-bold text-brand-700">
              <Palette className="h-3.5 w-3.5" />
              Synced Workspace Theme
            </span>
          </div>
        }
      >
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {PORTAL_THEMES.map((theme) => {
            const isActive = activeThemeId === theme.id;
            return (
              <motion.button
                key={theme.id}
                type="button"
                whileHover={{ y: -2 }}
                onClick={() => onUpdateSettings({ themeId: theme.id as ThemeId })}
                className={`flex flex-col rounded-2xl border-2 p-4 text-left transition ${
                  isActive
                    ? 'border-brand-600 bg-brand-50/40 shadow-card'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                {/* Mini corporate header preview */}
                <div
                  className="mb-3 flex items-center gap-2 rounded-xl px-3 py-2"
                  style={{ backgroundColor: theme.swatchAsh }}
                >
                  <span
                    className="h-3 w-8 rounded-md"
                    style={{ backgroundColor: theme.swatchPrimary }}
                  />
                  <span className="h-2 w-10 rounded bg-white/30" />
                  <span
                    className="ml-auto h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: theme.swatchAccent }}
                  />
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-slate-900">{theme.name}</span>
                  {isActive && (
                    <span className="inline-flex items-center gap-0.5 rounded-full bg-brand-600 px-2 py-0.5 text-[10px] font-bold text-white">
                      <Check className="h-3 w-3" /> Active
                    </span>
                  )}
                </div>

                <p className="mt-1 flex-1 text-[11px] leading-relaxed text-slate-500">
                  {theme.tagline}
                </p>

                <div className="mt-3 flex items-center gap-2 border-t border-slate-100 pt-2.5">
                  <span
                    className="h-4 w-4 rounded-full ring-1 ring-black/10"
                    style={{ backgroundColor: theme.swatchPrimary }}
                    title="Primary Blue / Brand"
                  />
                  <span
                    className="h-4 w-4 rounded-full ring-1 ring-black/10"
                    style={{ backgroundColor: theme.swatchAsh }}
                    title="Corporate Ash Header"
                  />
                  <span
                    className="h-4 w-4 rounded-full ring-1 ring-black/10"
                    style={{ backgroundColor: theme.swatchAccent }}
                    title="Accent"
                  />
                  <span className="ml-auto font-mono text-[10px] text-slate-400">
                    {theme.swatchPrimary}
                  </span>
                </div>
              </motion.button>
            );
          })}
        </div>
      </Card>
    </div>
  );
}
