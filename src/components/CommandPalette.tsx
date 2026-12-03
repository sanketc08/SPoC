import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight, LogOut, Plus, Search, Ticket as TicketIcon } from 'lucide-react';
import { AppState, RoleType } from '../types';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  state: AppState;
  role: RoleType;
  onOpenTicket: (id: string) => void;
  onSwitchRole: (role: RoleType) => void;
  onNavigateTab: (tabIndex: number) => void;
  onQuickCreateTicket: () => void;
}

export const ROLE_TABS: Record<RoleType, string[]> = {
  Admin: ['Users & Roles', 'Clients', 'Services & Forms', 'Audit Log', 'Theme & Palette'],
  Director: ['Executive Overview', 'Project Costing', 'Employee Performance', 'Health & Drill-Down'],
  Manager: ['Dashboard', 'Tickets', 'Projects', 'Team Performance', 'Allocation Tree', 'Travel & SOS'],
  Employee: ['My Tickets', 'My Timesheet', 'Travel & SOS'],
  Client: ['My Projects', 'My Tickets', 'Raise Ticket'],
};

export function CommandPalette({
  open,
  onClose,
  state,
  role,
  onOpenTicket,
  onSwitchRole,
  onNavigateTab,
  onQuickCreateTicket,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [selectedIdx, setSelectedIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setSelectedIdx(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const matchingTickets = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? state.tickets.filter(
          (t) =>
            t.id.toLowerCase().includes(q) ||
            t.title.toLowerCase().includes(q) ||
            t.mod.toLowerCase().includes(q) ||
            t.status.toLowerCase().includes(q)
        )
      : state.tickets;
    return list.slice(0, 6);
  }, [query, state.tickets]);

  const matchingTabs = useMemo(() => {
    const q = query.trim().toLowerCase();
    return ROLE_TABS[role]
      .map((label, idx) => ({ label, idx }))
      .filter((t) => !q || t.label.toLowerCase().includes(q));
  }, [query, role]);

  const showCreateTicket = useMemo(() => {
    if (role !== 'Manager' && role !== 'Client') return false;
    const q = query.trim().toLowerCase();
    return !q || 'create new ticket raise incident'.includes(q);
  }, [query, role]);

  const prioritizeTickets = query.trim().length > 0 && matchingTickets.length > 0;

  const actions = useMemo(() => {
    const items: Array<{ key: string; run: () => void }> = [];
    if (!prioritizeTickets && showCreateTicket) {
      items.push({
        key: 'create-ticket',
        run: () => {
          onClose();
          onQuickCreateTicket();
        },
      });
    }
    matchingTickets.forEach((t) => {
      items.push({
        key: `ticket-${t.id}`,
        run: () => {
          onClose();
          onOpenTicket(t.id);
        },
      });
    });
    if (prioritizeTickets && showCreateTicket) {
      items.push({
        key: 'create-ticket',
        run: () => {
          onClose();
          onQuickCreateTicket();
        },
      });
    }
    matchingTabs.forEach((t) => {
      items.push({
        key: `tab-${t.idx}`,
        run: () => {
          onClose();
          onNavigateTab(t.idx);
        },
      });
    });
    return items;
  }, [prioritizeTickets, showCreateTicket, matchingTickets, matchingTabs, onClose, onQuickCreateTicket, onOpenTicket, onNavigateTab]);

  useEffect(() => {
    setSelectedIdx(0);
  }, [query]);

  function handleNavKey(e: { key: string; preventDefault: () => void }) {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIdx((prev) => (actions.length ? (prev + 1) % actions.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIdx((prev) => (actions.length ? (prev - 1 + actions.length) % actions.length : 0));
    } else if (e.key === 'Enter' && actions.length > 0) {
      e.preventDefault();
      const target = actions[Math.min(selectedIdx, actions.length - 1)];
      target?.run();
    }
  }

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => handleNavKey(e);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const actionIdxMap = useMemo(() => {
    const map = new Map<string, number>();
    actions.forEach((a, i) => map.set(a.key, i));
    return map;
  }, [actions]);

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh]">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-slate-950/40 backdrop-blur-[2px]"
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: -8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: -8 }}
            transition={{ duration: 0.15 }}
            className="relative z-10 w-full max-w-xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-elevated"
          >
            <div className="flex items-center gap-3 border-b border-slate-200 px-4 py-3">
              <Search className="h-4 w-4 text-slate-500" />
              <input
                ref={inputRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={handleNavKey}
                placeholder="Jump to ticket (T-1001), module, or action · ↑↓ + Enter..."
                className="w-full text-sm text-slate-900 placeholder:text-slate-500 focus:outline-none"
              />
              <kbd className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                ESC
              </kbd>
            </div>

            <div className="max-h-[60vh] overflow-y-auto p-2">
              {!prioritizeTickets && showCreateTicket && (() => {
                const idx = actionIdxMap.get('create-ticket') ?? -1;
                return (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onQuickCreateTicket();
                    }}
                    className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-semibold text-brand-700 transition ${
                      selectedIdx === idx ? 'bg-brand-50 ring-1 ring-brand-200' : 'hover:bg-brand-50'
                    }`}
                  >
                    <Plus className="h-4 w-4" />
                    Create New Ticket
                    <span className="ml-auto text-[11px] font-normal text-brand-600">Fast Action</span>
                  </button>
                );
              })()}

              <div className="mt-2 px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Scoped Tickets ({matchingTickets.length})
              </div>
              {matchingTickets.length === 0 ? (
                <div className="px-3 py-2 text-xs text-slate-500">No matching tickets in your scope.</div>
              ) : (
                matchingTickets.map((t) => {
                  const idx = actionIdxMap.get(`ticket-${t.id}`) ?? -1;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenTicket(t.id);
                      }}
                      className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs transition ${
                        selectedIdx === idx ? 'bg-brand-50 ring-1 ring-brand-200' : 'hover:bg-slate-100'
                      }`}
                    >
                      <TicketIcon className="h-3.5 w-3.5 shrink-0 text-brand-600" />
                      <span className="font-bold text-brand-700">{t.id}</span>
                      <span className="truncate font-medium text-slate-800">{t.title}</span>
                      <span className="ml-auto shrink-0 rounded bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                        {t.status}
                      </span>
                    </button>
                  );
                })
              )}

              {prioritizeTickets && showCreateTicket && (() => {
                const idx = actionIdxMap.get('create-ticket') ?? -1;
                return (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onQuickCreateTicket();
                    }}
                    className={`mt-2 flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-semibold text-brand-700 transition ${
                      selectedIdx === idx ? 'bg-brand-50 ring-1 ring-brand-200' : 'hover:bg-brand-50'
                    }`}
                  >
                    <Plus className="h-4 w-4" />
                    Create New Ticket
                    <span className="ml-auto text-[11px] font-normal text-brand-600">Fast Action</span>
                  </button>
                );
              })()}

              <div className="mt-2 px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Go to {role} Module
              </div>
              <div className="grid grid-cols-2 gap-1 px-1">
                {matchingTabs.map((mt) => {
                  const idx = actionIdxMap.get(`tab-${mt.idx}`) ?? -1;
                  return (
                    <button
                      key={mt.label}
                      type="button"
                      onClick={() => {
                        onClose();
                        onNavigateTab(mt.idx);
                      }}
                      className={`flex items-center justify-between rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-700 ${
                        selectedIdx === idx ? 'bg-brand-50 ring-1 ring-brand-200' : 'hover:bg-slate-100'
                      }`}
                    >
                      <span>{mt.label}</span>
                      <ArrowRight className="h-3 w-3 text-slate-500" />
                    </button>
                  );
                })}
              </div>

              <div className="mt-2 border-t border-slate-100 px-2 pt-2 pb-1">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onSwitchRole(role);
                  }}
                  className="flex w-full items-center justify-between rounded-xl bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-rose-50 hover:text-rose-700"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <LogOut className="h-3.5 w-3.5" />
                    Sign Out / Switch Account
                  </span>
                  <span className="text-[10.5px] text-slate-400">Ends current session</span>
                </button>
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
