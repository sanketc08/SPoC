import { lazy, Suspense, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, Command, LogOut, Menu, Palette, Radio, ShieldCheck, Users, X } from 'lucide-react';
import sgnLogo from './assets/sgn-logo.jpg';
import { api, getAuthToken, setAuthToken } from './lib/api';
import { applyPortalTheme, PORTAL_THEMES } from './lib/themes';
import { usePortalStore } from './hooks/usePortalStore';
import { ActorIdentity, ThemeId, Ticket, TicketStatus } from './types';
import { Avatar } from './components/ui';
import { LoginScreen } from './components/LoginScreen';
import { CommandPalette, ROLE_TABS } from './components/CommandPalette';
import { SpocTileGrid } from './components/SpocTileGrid';

const TicketDrawer = lazy(() =>
  import('./components/TicketDrawer').then((m) => ({ default: m.TicketDrawer }))
);
const AdminPortal = lazy(() =>
  import('./components/AdminPortal').then((m) => ({ default: m.AdminPortal }))
);
const DirectorPortal = lazy(() =>
  import('./components/DirectorPortal').then((m) => ({ default: m.DirectorPortal }))
);
const ManagerPortal = lazy(() =>
  import('./components/ManagerPortal').then((m) => ({ default: m.ManagerPortal }))
);
const EmployeePortal = lazy(() =>
  import('./components/EmployeePortal').then((m) => ({ default: m.EmployeePortal }))
);
const ClientPortal = lazy(() =>
  import('./components/ClientPortal').then((m) => ({ default: m.ClientPortal }))
);

const SESSION_KEY = 'projecthub_actor_session';

function loadSessionActor(): ActorIdentity | null {
  try {
    const token = getAuthToken();
    const raw = sessionStorage.getItem(SESSION_KEY);
    return token && raw ? (JSON.parse(raw) as ActorIdentity) : null;
  } catch {
    return null;
  }
}

export default function App() {
  const [sessionActor, setSessionActor] = useState<ActorIdentity | null>(() => loadSessionActor());
  const {
    state,
    setState,
    publicThemeId,
    presence,
    connection,
    sessionId,
    lastSyncedTicketId,
    toasts,
    pushToast,
    sendPresence,
    runAction,
  } = usePortalStore(sessionActor?.id ?? null);

  const [tab, setTab] = useState(0);
  const [openTicketId, setOpenTicketId] = useState<string | null>(null);
  const [ticketReadOnly, setTicketReadOnly] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [quickCreateSignal, setQuickCreateSignal] = useState(0);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [paletteMenuOpen, setPaletteMenuOpen] = useState(false);

  // Sync theme globally for both login screen & workspace
  useEffect(() => {
    applyPortalTheme(state?.settings?.themeId || publicThemeId);
  }, [state?.settings?.themeId, publicThemeId]);

  // Immediately clear session whenever backend returns 401 (deactivated/suspended/revoked token)
  useEffect(() => {
    const onUnauth = (ev: Event) => {
      const detail = (ev as CustomEvent<string>).detail;
      sessionStorage.removeItem(SESSION_KEY);
      setSessionActor(null);
      setOpenTicketId(null);
      if (detail) pushToast(detail, 'error');
    };
    window.addEventListener('spoc:unauthorized', onUnauth);
    return () => window.removeEventListener('spoc:unauthorized', onUnauth);
  }, [pushToast]);

  // Keep actor info fresh if Admin edits their name/role, or force logout if deactivated
  useEffect(() => {
    if (!state || !sessionActor) return;
    if (sessionActor.role === 'Client') {
      const cli = state.clients.find((c) => c.id === sessionActor.id);
      if (cli && !cli.active) {
        setAuthToken(null);
        sessionStorage.removeItem(SESSION_KEY);
        setSessionActor(null);
        pushToast('Your client organization has been suspended.', 'error');
      }
    } else {
      const usr = state.users.find((u) => u.id === sessionActor.id);
      if (usr && !usr.active) {
        setAuthToken(null);
        sessionStorage.removeItem(SESSION_KEY);
        setSessionActor(null);
        pushToast('Your account has been deactivated by an Administrator.', 'error');
      }
    }
  }, [state, sessionActor, pushToast]);

  const role = sessionActor?.role || 'Manager';
  const currentTabName = ROLE_TABS[role][tab] || ROLE_TABS[role][0];

  // Broadcast live presence whenever authenticated actor, tab, or open ticket changes
  useEffect(() => {
    if (!sessionActor || sessionActor.mustChangePassword) return;
    sendPresence(sessionActor, openTicketId, `${sessionActor.role} · ${currentTabName}`);
  }, [sessionActor, openTicketId, currentTabName, sendPresence]);

  // Global Ctrl+K / Cmd+K shortcut
  useEffect(() => {
    if (!sessionActor || sessionActor.mustChangePassword) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sessionActor]);

  async function handleLogin(identifier: string, password: string): Promise<ActorIdentity | null> {
    const res = await api.login(identifier, password);
    if (res.actor) {
      sessionStorage.setItem(SESSION_KEY, JSON.stringify(res.actor));
      setSessionActor(res.actor);
      if (res.state) setState(res.state);
      setTab(0);
      setOpenTicketId(null);
      setTicketReadOnly(false);
      pushToast(`Signed in as ${res.actor.name} (${res.actor.role})`, 'success');
      return res.actor;
    }
    return null;
  }

  function handleLogout() {
    setAuthToken(null);
    sessionStorage.removeItem(SESSION_KEY);
    setSessionActor(null);
    setOpenTicketId(null);
    setTab(0);
  }

  function switchTab(nextTab: number) {
    setTab(nextTab);
    setOpenTicketId(null);
    setTicketReadOnly(false);
  }

  function handleOpenTicket(id: string, readOnly: boolean) {
    setOpenTicketId(id);
    setTicketReadOnly(readOnly || role === 'Admin' || role === 'Director');
  }

  if (!sessionActor) {
    return (
      <>
        <LoginScreen connection={connection} onLogin={handleLogin} />
        <div className="pointer-events-none fixed right-5 top-20 z-[70] flex flex-col gap-2">
          <AnimatePresence>
            {toasts.map((t) => (
              <motion.div
                key={t.id}
                initial={{ opacity: 0, y: -12, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -8, scale: 0.96 }}
                className={`rounded-xl px-4 py-2.5 text-xs font-semibold text-white shadow-elevated ${
                  t.tone === 'error'
                    ? 'bg-rose-600'
                    : t.tone === 'success'
                      ? 'bg-ash-900'
                      : 'bg-brand-700'
                }`}
              >
                {t.message}
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      </>
    );
  }

  if (sessionActor.mustChangePassword) {
    return (
      <ForcePasswordChangeModal
        actor={sessionActor}
        onComplete={async (curPwd, newPwd) => {
          const res = await api.changePassword(curPwd, newPwd);
          sessionStorage.setItem(SESSION_KEY, JSON.stringify(res.actor));
          setSessionActor(res.actor);
          const fresh = await api.getState();
          if (fresh.state) setState(fresh.state);
          pushToast('Password updated. Welcome to SPoC.', 'success');
        }}
        onLogout={handleLogout}
      />
    );
  }

  if (!state) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gradient-to-r from-blue-50 to-blue-100 text-slate-900">
        <div className="flex items-center gap-3 rounded-2xl border border-blue-200 bg-white px-6 py-4 shadow-xl">
          <div className="h-4 w-4 animate-spin rounded-full border-2 border-brand-600 border-t-transparent" />
          <span className="text-sm font-semibold tracking-tight">
            Loading Scoped SPoC Workspace...
          </span>
        </div>
      </div>
    );
  }

  const activeTicket = openTicketId
    ? state.tickets.find((t) => t.id === openTicketId) || null
    : null;

  const onlineOthers = presence.filter((p) => p.sessionId !== sessionId);

  return (
    <div className="min-h-screen overflow-x-hidden bg-[#f8fafc] text-slate-900">
      {/* Dual-Tier SGN Software Sticky Header (Mirrors sgnsoftware.com) */}
      <header className="sticky top-0 z-40 w-full border-b border-slate-200 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.05)] transition-colors">
        {/* Tier 1: SGN Royal Blue Utility Bar */}
        <div className="hidden bg-brand-600 text-[11px] font-medium text-white sm:block">
          <div className="mx-auto flex max-w-[1440px] items-center justify-between px-4 py-1.5 sm:px-6">
            <div className="flex items-center gap-3 text-blue-50">
              <span className="font-semibold text-white">SGN Software · SAP Gold Partner</span>
              <span className="opacity-50">|</span>
              <span>SPoC Enterprise Delivery & Resource Platform</span>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setPaletteOpen(true)}
                className="inline-flex items-center gap-1.5 rounded bg-white/15 px-2 py-0.5 text-[10.5px] font-semibold text-white transition hover:bg-white/25"
              >
                <Command className="h-3 w-3" />
                <span>Quick Jump</span>
                <kbd className="rounded bg-brand-900/60 px-1 py-0.2 text-[9.5px] font-bold">
                  Ctrl+K
                </kbd>
              </button>
              <span className="opacity-50">|</span>
              <span
                className="inline-flex items-center gap-1.5"
                title={
                  onlineOthers.length > 0
                    ? `Active peers: ${onlineOthers.map((o) => `${o.actorName} (${o.activeView})`).join(', ')}`
                    : 'Real-time WebSocket connected'
                }
              >
                <Radio
                  className={`h-3 w-3 ${
                    connection === 'connected'
                      ? 'animate-pulse text-emerald-300'
                      : 'text-amber-300'
                  }`}
                />
                <span>{connection === 'connected' ? 'Live Sync' : 'Reconnecting'}</span>
                <span className="rounded-full bg-white/20 px-1.5 py-0.5 text-[10px] font-bold">
                  <Users className="mr-0.5 inline h-2.5 w-2.5" />
                  {Math.max(1, presence.length)}
                </span>
              </span>
            </div>
          </div>
        </div>

        {/* Tier 2: Crisp White Primary Nav Bar (Responsive at 390px, 1024px & Desktop) */}
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center gap-2 px-3 py-2 sm:gap-3 sm:px-6 lg:flex-nowrap">
          <div className="flex min-w-0 items-center gap-3">
            <img
              src={sgnLogo}
              alt="SGN Logo"
              className="h-9 w-auto shrink-0 rounded-md object-contain sm:h-10"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-2 tracking-tight text-slate-900">
                <span className="truncate text-xl font-black text-brand-600 sm:text-2xl">SPoC</span>
                <span className="shrink-0 rounded-full border border-brand-200 bg-brand-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-brand-700">
                  {sessionActor.role}
                </span>
              </div>
              <div className="hidden text-[10.5px] font-medium text-slate-600 sm:block">
                Advanced SAP Technology Consulting
              </div>
            </div>
          </div>

          {/* Inline Module Navigation at md+ with compact wrapping fit for 1024px */}
          <nav className="hidden min-w-0 flex-1 flex-wrap items-center justify-center gap-0.5 px-1 md:flex">
            {ROLE_TABS[role].map((label, idx) => (
              <button
                key={label}
                type="button"
                onClick={() => switchTab(idx)}
                className={`relative whitespace-nowrap px-2.5 py-1.5 text-[11.5px] font-semibold transition lg:px-3.5 lg:py-2 lg:text-xs ${
                  tab === idx
                    ? 'text-brand-600'
                    : 'text-slate-600 hover:text-brand-600'
                }`}
              >
                <span className="relative z-10">{label}</span>
                {tab === idx && (
                  <motion.span
                    layoutId="module-tab-pill"
                    transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                    className="absolute bottom-0 left-2 right-2 h-0.5 rounded-full bg-brand-600"
                  />
                )}
              </button>
            ))}
          </nav>

          {/* Right Profile & Mobile Menu Toggle */}
          <div className="ml-auto flex shrink-0 items-center gap-2">
            <button
              type="button"
              aria-label="Toggle workspace navigation menu"
              onClick={() => setMobileNavOpen((o) => !o)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-[11px] font-semibold text-slate-700 md:hidden"
            >
              {mobileNavOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
              <span>{currentTabName}</span>
            </button>

            <div className="hidden items-center gap-1.5 text-[11px] font-medium text-slate-600 xl:flex">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
              <span>Rev #{state.meta.revision}</span>
            </div>

            {role === 'Admin' && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setPaletteMenuOpen((v) => !v)}
                  title="Portal Theme & Currency Palette"
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-bold transition ${
                    paletteMenuOpen
                      ? 'border-brand-600 bg-brand-50 text-brand-700'
                      : 'border-slate-200 bg-white text-brand-700 hover:border-brand-300 hover:bg-brand-50/50'
                  }`}
                >
                  <Palette className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Palette</span>
                </button>
                {paletteMenuOpen && (
                  <div className="absolute right-0 top-full z-50 mt-2 w-72 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xl">
                    <div className="mb-2 flex items-center justify-between border-b border-slate-100 pb-2">
                      <span className="text-[11px] font-extrabold uppercase tracking-wider text-brand-700">
                        Color Palette &amp; Currency
                      </span>
                      <button
                        type="button"
                        onClick={() => setPaletteMenuOpen(false)}
                        className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="space-y-1.5">
                      {PORTAL_THEMES.map((theme) => {
                        const isActive = (state.settings?.themeId || 'sgn-royal') === theme.id;
                        return (
                          <button
                            key={theme.id}
                            type="button"
                            onClick={async () => {
                              await runAction(
                                () => api.updateSettings({ themeId: theme.id as ThemeId }, sessionActor),
                                `Theme switched to ${theme.name}`
                              );
                            }}
                            className={`flex w-full items-center gap-2.5 rounded-xl border px-2.5 py-2 text-left transition ${
                              isActive
                                ? 'border-brand-600 bg-brand-50/60'
                                : 'border-slate-200 hover:border-brand-300 hover:bg-slate-50'
                            }`}
                          >
                            <span
                              className="h-5 w-5 shrink-0 rounded-full border border-white shadow-sm"
                              style={{ backgroundColor: theme.swatchPrimary }}
                            />
                            <span
                              className="h-3.5 w-3.5 shrink-0 rounded-full border border-white shadow-sm"
                              style={{ backgroundColor: theme.swatchAccent }}
                            />
                            <span className="flex-1 truncate text-xs font-bold text-slate-800">
                              {theme.name}
                            </span>
                            {isActive && <Check className="h-3.5 w-3.5 text-brand-600" />}
                          </button>
                        );
                      })}
                    </div>
                    <div className="mt-3 border-t border-slate-100 pt-2.5">
                      <label className="mb-1 block text-[10.5px] font-bold uppercase tracking-wider text-brand-700">
                        Costing Currency
                      </label>
                      <select
                        value={state.settings?.currency || 'INR'}
                        onChange={async (e) => {
                          const nextCurrency = e.target.value as 'INR' | 'USD' | 'EUR';
                          await runAction(
                            () => api.updateSettings({ currency: nextCurrency }, sessionActor),
                            `Currency updated to ${nextCurrency}`
                          );
                        }}
                        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-800 focus:border-brand-500 focus:outline-none"
                      >
                        <option value="INR">INR (₹)</option>
                        <option value="USD">USD ($)</option>
                        <option value="EUR">EUR (€)</option>
                      </select>
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/80 px-2 py-1">
              <Avatar name={sessionActor.name} color={sessionActor.color} size={26} online />
              <div className="hidden text-left sm:block">
                <div className="text-xs font-bold leading-tight text-slate-900">{sessionActor.name}</div>
                <div className="text-[10px] text-slate-600">
                  {sessionActor.subtitle || sessionActor.role}
                </div>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                title="Sign out / switch account"
                className="ml-1 inline-flex items-center gap-1 rounded-lg bg-brand-600 px-2.5 py-1 text-[11px] font-semibold text-white shadow-sm transition hover:bg-brand-700"
              >
                <LogOut className="h-3 w-3" />
                <span className="hidden lg:inline">Sign Out</span>
              </button>
            </div>
          </div>
        </div>

        {/* Mobile Drawer Navigation (< md, 390px support for N-12) */}
        {mobileNavOpen && (
          <nav className="border-t border-slate-200 bg-slate-50/90 px-3 py-2 md:hidden">
            <div className="flex flex-wrap gap-1.5">
              {ROLE_TABS[role].map((label, idx) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => {
                    switchTab(idx);
                    setMobileNavOpen(false);
                  }}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                    tab === idx
                      ? 'bg-brand-600 text-white shadow-sm'
                      : 'bg-white text-slate-700 ring-1 ring-slate-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </nav>
        )}
      </header>

      {/* Main Content Area */}
      <main className="mx-auto max-w-[1440px] px-4 py-5 pb-16 sm:px-6">
        {tab === 0 && (
          <SpocTileGrid
            role={role}
            state={state}
            actorId={sessionActor.id}
            onSelectTile={(nextTab, action) => {
              switchTab(nextTab);
              if (action === 'create_ticket') {
                setQuickCreateSignal((n) => n + 1);
              }
            }}
          />
        )}
        <AnimatePresence mode="wait">
          <Suspense
            fallback={
              <div className="flex items-center justify-center rounded-2xl border border-slate-200 bg-white p-10 text-xs font-semibold text-slate-600 shadow-card">
                Loading {role} Workspace module...
              </div>
            }
          >
            <motion.div
              key={`${role}-${tab}`}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            >
              {role === 'Admin' && (
                <AdminPortal
                  tab={tab}
                  state={state}
                  actor={sessionActor}
                  presence={presence}
                  onCreateUser={async (payload) => {
                    const res = await runAction(
                      () => api.createUser(payload, sessionActor),
                      'User created with one-time temporary password'
                    );
                    return res?.temporaryPassword || null;
                  }}
                  onUpdateUser={async (id, payload) =>
                    Boolean(
                      await runAction(
                        () => api.updateUser(id, payload, sessionActor),
                        'User updated'
                      )
                    )
                  }
                  onResetUserPassword={async (id) => {
                    const res = await runAction(
                      () => api.resetUserPassword(id, sessionActor),
                      'One-time temporary password generated (forced change on next login)'
                    );
                    return res?.temporaryPassword || null;
                  }}
                  onCreateClient={async (payload) => {
                    const res = await runAction(
                      () => api.createClient(payload, sessionActor),
                      'Client onboarded with one-time temporary password'
                    );
                    return res?.temporaryPassword || null;
                  }}
                  onUpdateClient={async (id, payload) =>
                    Boolean(
                      await runAction(
                        () => api.updateClient(id, payload, sessionActor),
                        'Client updated'
                      )
                    )
                  }
                  onResetClientPassword={async (id) => {
                    const res = await runAction(
                      () => api.resetClientPassword(id, sessionActor),
                      'One-time temporary password generated (forced change on next login)'
                    );
                    return res?.temporaryPassword || null;
                  }}
                  onCreateRole={async (payload) =>
                    Boolean(
                      await runAction(
                        () => api.createRole(payload, sessionActor),
                        `Role "${payload.name}" created`
                      )
                    )
                  }
                  onUpdateRole={async (id, payload) => {
                    await runAction(
                      () => api.updateRole(id, payload, sessionActor),
                      'Role permissions updated'
                    );
                  }}
                  onResetDemo={async (confirmText) => {
                    return Boolean(
                      await runAction(
                        () => api.resetDemo(sessionActor, confirmText),
                        'Operational data cleared (users, clients, projects, audit & backup preserved)'
                      )
                    );
                  }}
                />
              )}

            {role === 'Director' && (
              <DirectorPortal
                tab={tab}
                state={state}
                onNavigateTab={switchTab}
                onOpenTicket={handleOpenTicket}
              />
            )}

            {role === 'Manager' && (
              <ManagerPortal
                tab={tab}
                state={state}
                actor={sessionActor}
                presence={presence}
                lastSyncedTicketId={lastSyncedTicketId}
                quickCreateSignal={quickCreateSignal}
                onNavigateTab={switchTab}
                onOpenTicket={handleOpenTicket}
                onQuickAssign={async (id, asg) => {
                  const t = state.tickets.find((x) => x.id === id);
                  await runAction(
                    () =>
                      api.updateTicket(
                        id,
                        { asg, expectedVersion: t?.version ?? 1 },
                        sessionActor
                      ),
                    asg ? `${id} assigned` : `${id} moved to unassigned`
                  );
                }}
                onQuickStatus={async (id, status: TicketStatus) => {
                  const t = state.tickets.find((x) => x.id === id);
                  await runAction(
                    () =>
                      api.updateTicket(
                        id,
                        { status, expectedVersion: t?.version ?? 1 },
                        sessionActor
                      ),
                    `${id} → ${status}`
                  );
                }}
                onCreateTicket={async (payload) => {
                  const rawAtts = Array.isArray(payload.attachments)
                    ? (payload.attachments as Array<{ category?: string; _file?: File }>)
                    : [];
                  const res = await runAction(
                    () => api.createTicket({ ...payload, attachments: [] }, sessionActor),
                    payload.parked ? 'Incident parked as draft' : 'Incident raised'
                  );
                  if (res?.ticket && rawAtts.length > 0) {
                    for (const att of rawAtts) {
                      if (att._file) {
                        await runAction(
                          () =>
                            api.addAttachment(
                              res.ticket.id,
                              { category: att.category || 'General', file: att._file },
                              sessionActor
                            )
                        );
                      }
                    }
                  }
                  return Boolean(res);
                }}
                onCreateProject={async (payload) =>
                  Boolean(
                    await runAction(
                      () => api.createProject(payload, sessionActor),
                      'Project created'
                    )
                  )
                }
                onUpdateProject={async (id, payload) =>
                  Boolean(
                    await runAction(
                      () => api.updateProject(id, payload, sessionActor),
                      'Project saved'
                    )
                  )
                }
                onRequestAllocation={async (payload) =>
                  Boolean(
                    await runAction(
                      () => api.createAllocationRequest(payload, sessionActor),
                      'Consultant bandwidth request sent'
                    )
                  )
                }
                onResolveAllocation={async (id, status) => {
                  await runAction(
                    () => api.resolveAllocationRequest(id, status, sessionActor),
                    `Allocation request ${status.toLowerCase()}`
                  );
                }}
                onResolveTravel={async (id, status) => {
                  await runAction(
                    () => api.resolveTravelRequest(id, status, sessionActor),
                    `Travel request ${status.toLowerCase()}`
                  );
                }}
                onResolveSos={async (id, payload) => {
                  await runAction(
                    () => api.resolveSosRequest(id, payload, sessionActor),
                    `SOS marked ${payload.status}`
                  );
                }}
              />
            )}

            {role === 'Employee' && (
              <EmployeePortal
                tab={tab}
                state={state}
                actor={sessionActor}
                presence={presence}
                lastSyncedTicketId={lastSyncedTicketId}
                onOpenTicket={handleOpenTicket}
                onQuickStatus={async (id, status) => {
                  const t = state.tickets.find((x) => x.id === id);
                  await runAction(
                    () =>
                      api.updateTicket(
                        id,
                        { status, expectedVersion: t?.version ?? 1 },
                        sessionActor
                      ),
                    `${id} → ${status}`
                  );
                }}
                onLogHours={async (id, hours) => {
                  await runAction(
                    () => api.logHours(id, hours, sessionActor),
                    `Logged +${hours}h on ${id}`
                  );
                }}
                onCreateTravel={async (payload) =>
                  Boolean(
                    await runAction(
                      () => api.createTravelRequest(payload, sessionActor),
                      'Travel request submitted for approval'
                    )
                  )
                }
                onCreateSos={async (payload) =>
                  Boolean(
                    await runAction(
                      () => api.createSosRequest(payload, sessionActor),
                      'SOS alert raised — Management notified'
                    )
                  )
                }
              />
            )}

            {role === 'Client' && (
              <ClientPortal
                tab={tab}
                state={state}
                actor={sessionActor}
                presence={presence}
                lastSyncedTicketId={lastSyncedTicketId}
                onNavigateTab={switchTab}
                onOpenTicket={handleOpenTicket}
                onQuickStatus={async (id, status) => {
                  const t = state.tickets.find((x) => x.id === id);
                  await runAction(
                    () =>
                      api.updateTicket(
                        id,
                        { status, expectedVersion: t?.version ?? 1 },
                        sessionActor
                      ),
                    `${id} → ${status}`
                  );
                }}
                onRateConsultant={async (id, rating, comment) => {
                  await runAction(
                    () => api.rateConsultant(id, rating, comment, sessionActor),
                    `Rated consultant ${rating}/5 ★`
                  );
                }}
                onCreateTicket={async (payload) => {
                  const rawAtts = Array.isArray(payload.attachments)
                    ? (payload.attachments as Array<{ category?: string; _file?: File }>)
                    : [];
                  const res = await runAction(
                    () => api.createTicket({ ...payload, attachments: [] }, sessionActor),
                    payload.parked
                      ? 'Incident parked as draft'
                      : 'Incident raised & sent to manager triage'
                  );
                  if (res?.ticket && rawAtts.length > 0) {
                    for (const att of rawAtts) {
                      if (att._file) {
                        await runAction(
                          () =>
                            api.addAttachment(
                              res.ticket.id,
                              { category: att.category || 'General', file: att._file },
                              sessionActor
                            )
                        );
                      }
                    }
                  }
                  return Boolean(res);
                }}
              />
            )}
            </motion.div>
          </Suspense>
        </AnimatePresence>
      </main>

      {/* Slide-over Ticket Workspace */}
      <Suspense fallback={null}>
        <TicketDrawer
          ticket={activeTicket}
          readOnly={ticketReadOnly || role === 'Admin' || role === 'Director'}
          onSwitchToEdit={() => setTicketReadOnly(false)}
          onClose={() => {
            setOpenTicketId(null);
            setTicketReadOnly(false);
          }}
          state={state}
          actor={sessionActor}
          presence={presence}
          sessionId={sessionId}
          onUpdateTicket={async (
            id,
            patch: Partial<Ticket> & { expectedVersion: number; newRemark?: string }
          ) => {
            const res = await runAction(() => api.updateTicket(id, patch, sessionActor), `${id} updated`);
            return Boolean(res);
          }}
          onAddComment={async (id, text, internal) => {
            await runAction(
              () => api.addComment(id, text, internal, sessionActor),
              internal ? 'Internal note saved' : 'Comment sent'
            );
          }}
          onAddAttachment={async (id, payload) => {
            await runAction(
              () => api.addAttachment(id, payload, sessionActor),
              `Attached ${payload.category} document`
            );
          }}
          onLogHours={async (id, hours) => {
            await runAction(
              () => api.logHours(id, hours, sessionActor),
              `Logged +${hours}h on ${id}`
            );
          }}
          onRateConsultant={async (id, rating, comment) => {
            await runAction(
              () => api.rateConsultant(id, rating, comment, sessionActor),
              `Submitted ${rating}/5 ★ consultant rating`
            );
          }}
        />
      </Suspense>

      {/* Ctrl+K Command Palette */}
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        state={state}
        role={role}
        onOpenTicket={(id) => handleOpenTicket(id, false)}
        onSwitchRole={() => {
          handleLogout();
        }}
        onNavigateTab={switchTab}
        onQuickCreateTicket={() => {
          if (role === 'Client') {
            switchTab(2);
          } else if (role === 'Manager') {
            switchTab(1);
            setQuickCreateSignal((n) => n + 1);
          }
        }}
      />

      {/* Toast Notifications (Top-Center so header Sign Out and workspace controls remain unobstructed - UI-08) */}
      <div className="pointer-events-none fixed left-1/2 top-3 z-[70] flex -translate-x-1/2 flex-col items-center gap-2">
        <AnimatePresence>
          {toasts.map((t) => (
            <motion.div
              key={t.id}
              initial={{ opacity: 0, y: -12, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -8, scale: 0.96 }}
              className={`rounded-xl px-4 py-2.5 text-xs font-semibold text-white shadow-elevated ${
                t.tone === 'error'
                  ? 'bg-rose-600'
                  : t.tone === 'success'
                    ? 'bg-ash-900'
                    : 'bg-brand-700'
              }`}
            >
              {t.message}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </div>
  );
}

function ForcePasswordChangeModal({
  actor,
  onComplete,
  onLogout,
}: {
  actor: ActorIdentity;
  onComplete: (currentPassword: string, newPassword: string) => Promise<void>;
  onLogout: () => void;
}) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr('');
    if (newPassword.length < 8) {
      setErr('New password must be at least 8 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setErr('New password and confirmation do not match.');
      return;
    }
    setSaving(true);
    try {
      await onComplete(currentPassword, newPassword);
    } catch (error) {
      setErr((error as Error).message || 'Could not update password.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-r from-blue-50 to-blue-100 p-4">
      <div className="w-full max-w-md rounded-3xl border border-blue-200 bg-white p-7 shadow-2xl">
        <h2 className="text-lg font-extrabold text-slate-900">Set Your Personal Password</h2>
        <p className="mt-1 text-xs text-slate-500">
          Signed in as <b>{actor.name}</b> with a one-time temporary password. Choose a permanent
          password (minimum 8 characters) to unlock your workspace.
        </p>
        <form onSubmit={submit} className="mt-4 space-y-3">
          <div>
            <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-brand-700">
              Temporary / Current Password
            </label>
            <input
              required
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs focus:border-brand-600 focus:bg-white focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-brand-700">
              New Password (min 8 chars)
            </label>
            <input
              required
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs focus:border-brand-600 focus:bg-white focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-brand-700">
              Confirm New Password
            </label>
            <input
              required
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs focus:border-brand-600 focus:bg-white focus:outline-none"
            />
          </div>
          {err && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
              {err}
            </div>
          )}
          <div className="flex justify-between gap-2 pt-2">
            <button
              type="button"
              onClick={onLogout}
              className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600"
            >
              Sign Out
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-brand-600 px-4 py-2 text-xs font-bold text-white hover:bg-brand-700 disabled:opacity-50"
            >
              {saving ? 'Updating...' : 'Save Password & Continue'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
