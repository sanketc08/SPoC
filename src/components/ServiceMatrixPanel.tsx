import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ChevronDown,
  ChevronRight,
  Clock,
  FolderKanban,
  Plus,
  Search,
  ShieldCheck,
  Ticket,
  Trophy,
  X,
} from 'lucide-react';
import { ServiceChildItem, ServiceGroup } from '../types';

interface ServiceMatrixPanelProps {
  groups: ServiceGroup[];
  onUpdateService: (id: string, patch: Partial<ServiceChildItem>) => Promise<void>;
  headerLabel?: string;
}

function GroupIcon({ iconKey, tintColor }: { iconKey: string; tintColor: string }) {
  const props = { className: 'h-4 w-4', style: { color: tintColor }, strokeWidth: 1.9 };
  if (iconKey === 'ticket') return <Ticket {...props} />;
  if (iconKey === 'folder') return <FolderKanban {...props} />;
  if (iconKey === 'trophy') return <Trophy {...props} />;
  if (iconKey === 'clock') return <Clock {...props} />;
  return <ShieldCheck {...props} />;
}

function BlueToggle({
  enabled,
  onToggle,
  label,
}: {
  enabled: boolean;
  onToggle: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={enabled}
      aria-label={label}
      onClick={onToggle}
      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full p-0.5 transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-brand-200 ${
        enabled ? 'bg-brand-600' : 'bg-slate-200'
      }`}
    >
      <motion.span
        layout
        transition={{ type: 'spring', stiffness: 520, damping: 34 }}
        className={`h-5 w-5 rounded-full bg-white shadow-sm ${enabled ? 'ml-auto' : 'mr-auto'}`}
      />
    </button>
  );
}

export function ServiceMatrixPanel({
  groups,
  onUpdateService,
  headerLabel = 'Module / Permission',
}: ServiceMatrixPanelProps) {
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState<Record<string, boolean>>(() => {
    const init: Record<string, boolean> = {};
    groups.forEach((g, idx) => {
      init[g.id] = idx < 2;
    });
    return init;
  });
  const [addingScopeFor, setAddingScopeFor] = useState<string | null>(null);
  const [newScopeValue, setNewScopeValue] = useState('');

  const filteredGroups = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return groups;
    return groups
      .map((g) => ({
        ...g,
        children: g.children.filter(
          (c) =>
            c.name.toLowerCase().includes(q) ||
            g.name.toLowerCase().includes(q) ||
            c.scopes.some((s) => s.toLowerCase().includes(q))
        ),
      }))
      .filter((g) => g.children.length > 0 || g.name.toLowerCase().includes(q));
  }, [groups, search]);

  function toggleGroup(id: string) {
    setExpanded((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  async function addScope(item: ServiceChildItem) {
    const val = newScopeValue.trim();
    if (!val) return;
    setNewScopeValue('');
    setAddingScopeFor(null);
    if (item.scopes.includes(val)) return;
    await onUpdateService(item.id, { scopes: [...item.scopes, val] });
  }

  return (
    <div className="overflow-x-auto rounded-2xl border border-slate-200/90 bg-white shadow-card">
      <div className="min-w-[680px]">
      {/* Matrix Header */}
      <div className="grid grid-cols-[1.7fr_0.7fr_0.8fr_1.4fr] items-center border-b border-slate-200 bg-ash-50/90 text-xs font-semibold text-ash-700">
        <div className="flex items-center gap-2 border-r border-slate-200/80 px-4 py-2.5">
          <span className="font-bold text-brand-700">{headerLabel}</span>
          <div className="relative ml-auto w-44">
            <Search className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search module..."
              className="w-full rounded-lg border border-transparent bg-transparent py-0.5 pl-2 pr-7 text-xs text-slate-800 placeholder:text-slate-400 focus:border-brand-300 focus:bg-white focus:outline-none"
            />
          </div>
        </div>
        <div className="border-r border-slate-200/80 px-4 py-2.5 text-center font-bold text-brand-700">
          Settings
        </div>
        <div className="border-r border-slate-200/80 px-4 py-2.5 text-center font-bold text-brand-700">
          Data/Operation
        </div>
        <div className="px-4 py-2.5 font-bold text-brand-700">Locations / Scope (Data)</div>
      </div>

      {/* Expandable Service Rows */}
      <div className="divide-y divide-slate-200/80">
        {filteredGroups.map((group) => {
          const isOpen = search.trim() ? true : Boolean(expanded[group.id]);
          return (
            <div key={group.id}>
              <button
                type="button"
                onClick={() => toggleGroup(group.id)}
                className="flex w-full items-center gap-3.5 px-4 py-3 text-left transition hover:bg-ash-50/70"
              >
                {isOpen ? (
                  <ChevronDown className="h-4 w-4 text-slate-500" />
                ) : (
                  <ChevronRight className="h-4 w-4 text-slate-500" />
                )}
                <span
                  className="flex h-9 w-9 items-center justify-center rounded-xl"
                  style={{ backgroundColor: group.tintBg }}
                >
                  <GroupIcon iconKey={group.iconKey} tintColor={group.tintColor} />
                </span>
                <span className="text-sm font-semibold text-slate-800">{group.name}</span>
                <span className="ml-auto text-[11px] font-medium text-slate-400">
                  {group.children.length} module(s)
                </span>
              </button>

              <AnimatePresence initial={false}>
                {isOpen && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={{ duration: 0.2 }}
                    className="overflow-hidden border-t border-slate-100 bg-slate-50/35"
                  >
                    {group.children.map((item) => (
                      <div
                        key={item.id}
                        className="grid grid-cols-[1.7fr_0.7fr_0.8fr_1.4fr] items-center border-b border-slate-100 last:border-b-0 hover:bg-ash-50/60"
                      >
                        <div className="border-r border-slate-100 py-3 pl-16 pr-4 text-[13px] font-medium text-slate-800">
                          {item.name}
                        </div>

                        <div className="flex justify-center border-r border-slate-100 py-3">
                          <BlueToggle
                            enabled={item.settingsEnabled}
                            label={`${item.name} Settings`}
                            onToggle={() =>
                              onUpdateService(item.id, { settingsEnabled: !item.settingsEnabled })
                            }
                          />
                        </div>

                        <div className="flex justify-center border-r border-slate-100 py-3">
                          <BlueToggle
                            enabled={item.operateEnabled}
                            label={`${item.name} Data/Operation`}
                            onToggle={() =>
                              onUpdateService(item.id, { operateEnabled: !item.operateEnabled })
                            }
                          />
                        </div>

                        <div className="px-4 py-2.5">
                          <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5">
                            {item.scopes.map((scope) => (
                              <span
                                key={scope}
                                className="inline-flex items-center gap-1 rounded-md bg-ash-100 px-2 py-0.5 text-xs font-medium text-slate-700"
                              >
                                {scope}
                                <button
                                  type="button"
                                  onClick={() =>
                                    onUpdateService(item.id, {
                                      scopes: item.scopes.filter((s) => s !== scope),
                                    })
                                  }
                                  className="text-slate-400 transition hover:text-rose-600"
                                  title={`Remove ${scope}`}
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              </span>
                            ))}

                            {addingScopeFor === item.id ? (
                              <input
                                autoFocus
                                value={newScopeValue}
                                onChange={(e) => setNewScopeValue(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    addScope(item);
                                  } else if (e.key === 'Escape') {
                                    setAddingScopeFor(null);
                                  }
                                }}
                                onBlur={() => addScope(item)}
                                placeholder="Add scope..."
                                className="w-24 rounded border border-brand-300 px-1.5 py-0.5 text-xs focus:outline-none"
                              />
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setAddingScopeFor(item.id);
                                  setNewScopeValue('');
                                }}
                                className="inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[11px] font-semibold text-brand-700 hover:bg-brand-50"
                              >
                                <Plus className="h-3 w-3" /> Add
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          );
        })}
      </div>
      </div>
    </div>
  );
}
