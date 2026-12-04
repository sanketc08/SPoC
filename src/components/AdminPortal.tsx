import { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { Activity, KeyRound, Plus, Radio, RotateCcw, Search, ShieldCheck, Trash2, UserCheck, UserX } from 'lucide-react';
import { getCurrencySymbol } from '../lib/metrics';
import {
  ActorIdentity,
  AppState,
  Client,
  ClientContact,
  PresenceUser,
  RoleDefinition,
  RolePermissionItem,
  ServiceChildItem,
  User,
  UserRole,
} from '../types';
import { Avatar, Card, CrudToolbar, KpiCard } from './ui';
import { ServiceMatrixPanel } from './ServiceMatrixPanel';

interface AdminPortalProps {
  tab: number;
  state: AppState;
  actor: ActorIdentity;
  presence: PresenceUser[];
  onCreateUser: (payload: Partial<User>) => Promise<string | null>;
  onUpdateUser: (id: string, payload: Partial<User>) => Promise<boolean>;
  onResetUserPassword: (id: string) => Promise<string | null>;
  onCreateClient: (payload: Partial<Client>) => Promise<string | null>;
  onUpdateClient: (id: string, payload: Partial<Client>) => Promise<boolean>;
  onResetClientPassword: (id: string) => Promise<string | null>;
  onCreateRole: (payload: { name: string; baseRole: string; permissions?: RolePermissionItem[] }) => Promise<boolean>;
  onUpdateRole: (
    id: string,
    payload: {
      name?: string;
      baseRole?: string;
      serviceId?: string;
      settingsEnabled?: boolean;
      operateEnabled?: boolean;
      scopes?: string[];
    }
  ) => Promise<void>;
  onResetDemo: (confirmText: string) => Promise<boolean>;
}

const DEFAULT_ROLE_FALLBACKS: RoleDefinition[] = [
  { id: 'ROLE-ADMIN', name: 'Admin', baseRole: 'Admin', isSystem: true, permissions: [] },
  { id: 'ROLE-DIRECTOR', name: 'Director', baseRole: 'Director', isSystem: true, permissions: [] },
  { id: 'ROLE-MANAGER', name: 'Manager', baseRole: 'Manager', isSystem: true, permissions: [] },
  { id: 'ROLE-EMPLOYEE', name: 'Employee', baseRole: 'Employee', isSystem: true, permissions: [] },
];

export function AdminPortal({
  tab,
  state,
  actor,
  presence,
  onCreateUser,
  onUpdateUser,
  onResetUserPassword,
  onCreateClient,
  onUpdateClient,
  onResetClientPassword,
  onCreateRole,
  onUpdateRole,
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

  const roleList = useMemo(
    () => (state.roleDefinitions && state.roleDefinitions.length > 0 ? state.roleDefinitions : DEFAULT_ROLE_FALLBACKS),
    [state.roleDefinitions]
  );
  const [selectedRoleId, setSelectedRoleId] = useState<string>('ROLE-EMPLOYEE');
  const [newRoleName, setNewRoleName] = useState('');
  const [newRoleBase, setNewRoleBase] = useState<UserRole>('Employee');

  useEffect(() => {
    if (!roleList.some((r) => r.id === selectedRoleId) && roleList[0]) {
      setSelectedRoleId(roleList[0].id);
    }
  }, [roleList, selectedRoleId]);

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
      const defaultRole = roleList.find((r) => r.baseRole === 'Employee') || roleList[0];
      setUserDraft({
        name: '',
        email: '',
        role: defaultRole?.baseRole || 'Employee',
        roleId: defaultRole?.id || 'ROLE-EMPLOYEE',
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
        <div className="flex flex-col gap-4 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-card lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1.5">
            <div className="text-xs font-extrabold uppercase tracking-wider text-brand-700">
              Workspace Directory Summary
            </div>
            <p className="max-w-md text-xs leading-relaxed text-slate-500">
              Manage active internal SAP operators, custom role assignments, and external client organizations from one directory.
            </p>
            <div className="flex flex-wrap gap-2 pt-1 text-[11px] font-semibold">
              <span className="rounded-lg bg-brand-50 px-2.5 py-1 text-brand-700">
                {counts.admins} Admin(s)
              </span>
              <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-slate-700">
                {roleList.length} Configured Role(s)
              </span>
              <span className="rounded-lg bg-emerald-50 px-2.5 py-1 text-emerald-700">
                {state.users.filter((u) => !u.active).length} Inactive
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:w-[540px] shrink-0">
            <KpiCard label="Total Accounts" value={counts.totalAccounts} sub="Users + Clients" />
            <KpiCard label="Managers" value={counts.mgrs} tone="brand" sub="Active" />
            <KpiCard label="Employees" value={counts.emps} tone="brand" sub="Active" />
            <KpiCard label="Clients" value={counts.activeClients} tone="success" sub="Active" />
          </div>
        </div>

        <Card
          title="Users & Directory"
          subtitle="Select a row, then Change / Display · New users receive a generated dummy password & support Reset Password"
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
                  <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-brand-700">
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
                  <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-brand-700">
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
                  <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-brand-700">
                    User Role
                  </label>
                  <select
                    disabled={ro}
                    value={
                      userDraft.roleId || `ROLE-${String(userDraft.role || 'Employee').toUpperCase()}`
                    }
                    onChange={(e) => {
                      const picked = roleList.find((r) => r.id === e.target.value);
                      if (picked) {
                        setUserDraft({
                          ...userDraft,
                          roleId: picked.id,
                          role: picked.baseRole,
                        });
                      }
                    }}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 disabled:bg-slate-100"
                  >
                    {roleList.map((rd) => (
                      <option key={rd.id} value={rd.id}>
                        {rd.name}
                        {!rd.isSystem ? ` (${rd.baseRole})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-brand-700">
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
                  <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-brand-700">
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
                  <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-brand-700">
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
                  <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-brand-700">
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
                  <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-brand-700">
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
                  <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-brand-700">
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
                  <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-brand-700">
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
                  <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-brand-700">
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
                  <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-brand-700">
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
                        <div className="flex flex-wrap items-center gap-1">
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
                            {u.roleName || u.role}
                          </span>
                          {u.roleName && u.roleName !== u.role && (
                            <span className="text-[10px] font-semibold text-slate-400">
                              ({u.role})
                            </span>
                          )}
                        </div>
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
                          return (
                            <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                              {!isSelf && (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    const tempPwd = await onResetUserPassword(u.id);
                                    if (tempPwd) {
                                      setIssuedUserPwd({
                                        name: u.name,
                                        email: u.email,
                                        tempPwd,
                                      });
                                    }
                                  }}
                                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-brand-700 transition hover:border-brand-300 hover:bg-brand-50"
                                >
                                  <KeyRound className="h-3 w-3" /> Reset Password
                                </button>
                              )}
                              {u.active && (isSelf || isLastAdmin) ? (
                                <span className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[10.5px] font-semibold text-slate-400">
                                  {isSelf ? 'Current Admin' : 'Protected Admin'}
                                </span>
                              ) : (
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
                              )}
                            </div>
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
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-brand-700">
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
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-brand-700">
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
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-brand-700">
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
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-brand-700">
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
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-brand-700">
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

  // Tab 2: Roles & Permissions Matrix
  if (tab === 2) {
    const activeRole = roleList.find((r) => r.id === selectedRoleId) || roleList[0];
    const permByService = new Map((activeRole?.permissions || []).map((p) => [p.serviceId, p]));
    const roleGroups = (state.serviceMatrix || []).map((g) => ({
      ...g,
      children: g.children.map((c) => {
        const p = permByService.get(c.id);
        return p
          ? {
              ...c,
              settingsEnabled: p.settingsEnabled,
              operateEnabled: p.operateEnabled,
              scopes: p.scopes,
            }
          : c;
      }),
    }));

    return (
      <div className="space-y-4">
        <Card
          title="Roles & Module Permissions"
          subtitle="Create custom roles and configure each role's module permissions before assigning them to users"
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const trimmed = newRoleName.trim();
              if (!trimmed) return;
              const ok = await onCreateRole({ name: trimmed, baseRole: newRoleBase });
              if (ok) {
                setNewRoleName('');
              }
            }}
            className="mb-5 grid items-end gap-3 rounded-xl border border-brand-200 bg-brand-50/35 p-4 sm:grid-cols-[1.5fr_1fr_auto]"
          >
            <div>
              <label
                htmlFor="spoc-role-name"
                className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-brand-700"
              >
                Create Role Name *
              </label>
              <input
                id="spoc-role-name"
                required
                value={newRoleName}
                onChange={(e) => setNewRoleName(e.target.value)}
                placeholder="e.g. L2 Basis Lead, Senior Triage Lead"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-900 focus:border-brand-500 focus:outline-none"
              />
            </div>
            <div>
              <label
                htmlFor="spoc-role-base"
                className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-brand-700"
              >
                Portal Workspace View
              </label>
              <select
                id="spoc-role-base"
                value={newRoleBase}
                onChange={(e) => setNewRoleBase(e.target.value as UserRole)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 focus:border-brand-500 focus:outline-none"
              >
                <option value="Employee">Employee Workspace</option>
                <option value="Manager">Manager Workspace</option>
                <option value="Director">Director Workspace</option>
                <option value="Admin">Admin Workspace</option>
              </select>
            </div>
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-brand-600 px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-brand-700"
            >
              <Plus className="h-3.5 w-3.5" /> Create Role
            </button>
          </form>

          <div className="mb-4">
            <div className="mb-2 text-[11px] font-bold uppercase tracking-wider text-brand-700">
              Select Role to Configure Permissions ({roleList.length})
            </div>
            <div className="flex flex-wrap gap-2">
              {roleList.map((rd) => {
                const isSelected = rd.id === activeRole?.id;
                const assignedCount = state.users.filter(
                  (u) => (u.roleId || `ROLE-${u.role.toUpperCase()}`) === rd.id
                ).length;
                return (
                  <button
                    key={rd.id}
                    type="button"
                    onClick={() => setSelectedRoleId(rd.id)}
                    className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-bold transition ${
                      isSelected
                        ? 'border-brand-600 bg-brand-600 text-white shadow-sm'
                        : 'border-slate-200 bg-white text-slate-700 hover:border-brand-300 hover:bg-brand-50/40'
                    }`}
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    <span>{rd.name}</span>
                    <span
                      className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                        isSelected ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      {rd.baseRole} · {assignedCount}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {activeRole && (
            <ServiceMatrixPanel
              groups={roleGroups}
              headerLabel={`${activeRole.name} · Modules & Operations`}
              onUpdateService={async (serviceId, patch: Partial<ServiceChildItem>) => {
                await onUpdateRole(activeRole.id, {
                  serviceId,
                  settingsEnabled: patch.settingsEnabled,
                  operateEnabled: patch.operateEnabled,
                  scopes: patch.scopes,
                });
              }}
            />
          )}
        </Card>
      </div>
    );
  }

  // Tab 3: Live Audit Log & Live Traffic KPI Board
  const categories = ['All', 'Ticket', 'Assignment', 'Allocation', 'Rating', 'Travel', 'SOS', 'SLA', 'Comment', 'Timesheet', 'User', 'Client', 'Project', 'Security', 'Branding'];
  const onlineUniqueIds = new Set(presence.map((p) => p.actorId).filter(Boolean));
  if (actor?.id) onlineUniqueIds.add(actor.id);
  const onlineCount = onlineUniqueIds.size;
  const totalActiveAccounts =
    state.users.filter((u) => u.active).length + state.clients.filter((c) => c.active).length;
  const offlineCount = Math.max(0, totalActiveAccounts - onlineCount);
  const activeTaskLoads = state.tickets.filter((t) =>
    ['Open', 'In Progress', 'Escalated', 'Reopened'].includes(t.status)
  ).length;
  const pendingApprovals =
    (state.allocationRequests || []).filter((a) => a.status === 'Pending').length +
    (state.travelRequests || []).filter((t) => t.status === 'Pending').length +
    (state.sosRequests || []).filter((s) => s.status !== 'Resolved').length;

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-4 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-card lg:flex-row lg:items-center lg:justify-between">
        <div className="flex-1 space-y-2.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
              <Activity className="h-4 w-4" />
            </span>
            <div>
              <div className="text-xs font-extrabold uppercase tracking-wider text-brand-700">
                Live Traffic KPI Board
              </div>
              <div className="text-[11px] font-medium text-slate-500">
                Real-time online presence, offline account pool &amp; active task workload
              </div>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-700">
              <Radio className="h-3 w-3 animate-pulse" />
              {Math.max(1, presence.length)} Live Socket Session(s)
            </span>
          </div>

          {presence.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              <span className="text-[10.5px] font-bold uppercase tracking-wider text-brand-700">
                Live Connected:
              </span>
              {presence.map((p) => (
                <span
                  key={p.sessionId}
                  className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50/70 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800"
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  {p.actorName} ({p.actorRole}) · {p.activeView}
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:w-[540px] shrink-0">
          <KpiCard
            label="Online Users"
            value={onlineCount}
            sub={`${Math.max(1, presence.length)} session(s)`}
            tone="success"
          />
          <KpiCard
            label="Offline Users"
            value={offlineCount}
            sub={`of ${totalActiveAccounts} active`}
            tone="default"
          />
          <KpiCard
            label="Task Loads"
            value={activeTaskLoads}
            sub={`${pendingApprovals} pending`}
            tone="brand"
          />
          <KpiCard
            label="Audit Events"
            value={state.auditLog.length}
            sub="Logged"
            tone="warn"
          />
        </div>
      </div>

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
              allocations, travel, and SOS records are cleared; accounts, clients, projects, roles, and audit log remain intact.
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
    </div>
  );
}
