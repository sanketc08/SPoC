import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Eye, Pencil, Plus, X } from 'lucide-react';
import { getInitials, getLiveSlaHrsLeft, isTicketSlaBreached, isTicketSlaWarning } from '../lib/metrics';
import { Priority, Ticket, TicketStatus } from '../types';

export function Avatar({
  name,
  color = 'rgb(var(--brand-600))',
  size = 28,
  online,
}: {
  name: string;
  color?: string;
  size?: number;
  online?: boolean;
}) {
  return (
    <span
      className="relative inline-flex shrink-0 items-center justify-center rounded-full font-bold text-white shadow-sm ring-2 ring-white"
      style={{
        backgroundColor: color,
        width: size,
        height: size,
        fontSize: Math.max(9, Math.round(size * 0.37)),
      }}
      title={name}
    >
      {getInitials(name)}
      {online && (
        <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-emerald-500 ring-2 ring-white" />
      )}
    </span>
  );
}

const STATUS_CLASSES: Record<TicketStatus, string> = {
  Parked: 'bg-slate-100 text-slate-700 ring-slate-300 border-dashed',
  Open: 'bg-brand-50 text-brand-700 ring-brand-200/80',
  'In Progress': 'bg-amber-50 text-amber-800 ring-amber-200/80',
  Escalated: 'bg-rose-50 text-rose-700 ring-rose-200',
  Resolved: 'bg-emerald-50 text-emerald-700 ring-emerald-200/80',
  'Awaiting Confirmation': 'bg-sky-50 text-sky-800 ring-sky-200/80',
  Closed: 'bg-slate-100 text-slate-600 ring-slate-200',
  Reopened: 'bg-rose-50 text-rose-800 ring-rose-300',
};

export function StatusBadge({ status }: { status: TicketStatus }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${
        STATUS_CLASSES[status] || STATUS_CLASSES.Open
      }`}
    >
      <span
        className={`h-1.5 w-1.5 rounded-full ${
          status === 'Escalated' || status === 'Reopened'
            ? 'animate-pulse bg-rose-600'
            : status === 'In Progress'
              ? 'bg-amber-500'
              : status === 'Resolved'
                ? 'bg-emerald-500'
                : status === 'Awaiting Confirmation'
                  ? 'bg-sky-600'
                  : status === 'Closed' || status === 'Parked'
                    ? 'bg-slate-400'
                    : 'bg-brand-600'
        }`}
      />
      {status}
    </span>
  );
}

const PRIORITY_CLASSES: Record<Priority, string> = {
  Critical: 'bg-rose-600 text-white ring-rose-700',
  High: 'bg-rose-50 text-rose-700 ring-rose-200',
  Medium: 'bg-amber-50 text-amber-700 ring-amber-200',
  Low: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
};

export function PriorityBadge({ priority }: { priority: Priority }) {
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-bold ring-1 ring-inset ${
        PRIORITY_CLASSES[priority]
      }`}
    >
      {priority}
    </span>
  );
}

export function SlaIndicator({ ticket }: { ticket: Ticket }) {
  if (ticket.status === 'Parked') {
    return <span className="text-xs font-medium text-slate-400">Draft / Parked</span>;
  }
  if (['Closed', 'Resolved', 'Awaiting Confirmation'].includes(ticket.status)) {
    return <span className="text-xs font-medium text-emerald-700">SLA met</span>;
  }
  const left = getLiveSlaHrsLeft(ticket);
  if (isTicketSlaBreached(ticket)) {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-bold text-rose-600">
        Breached {Math.abs(left)}h
      </span>
    );
  }
  if (isTicketSlaWarning(ticket)) {
    return <span className="text-xs font-bold text-amber-600">{left}h left</span>;
  }
  return <span className="text-xs font-medium text-slate-500">{left}h left</span>;
}

export function ProgressBar({
  pct,
  color = 'bg-brand-600',
  height = 'h-2',
}: {
  pct: number;
  color?: string;
  height?: string;
}) {
  const clamped = Math.max(0, Math.min(100, pct));
  return (
    <div className={`w-full overflow-hidden rounded-full bg-slate-200/80 ${height}`}>
      <motion.div
        initial={{ width: 0 }}
        animate={{ width: `${clamped}%` }}
        transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
        className={`h-full rounded-full ${color}`}
      />
    </div>
  );
}

export function AnimatedValue({ value }: { value: string | number }) {
  const numeric = typeof value === 'number' ? value : Number.NaN;
  const [display, setDisplay] = useState<number>(Number.isFinite(numeric) ? 0 : 0);

  useEffect(() => {
    if (!Number.isFinite(numeric)) return;
    let frame = 0;
    const start = display;
    const diff = numeric - start;
    const duration = 420;
    const t0 = performance.now();

    function step(now: number) {
      const p = Math.min(1, (now - t0) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      setDisplay(Math.round((start + diff * eased) * 10) / 10);
      if (p < 1) frame = requestAnimationFrame(step);
    }
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [numeric]);

  if (!Number.isFinite(numeric)) return <>{value}</>;
  return <>{Number.isInteger(numeric) ? Math.round(display) : display}</>;
}

export function KpiCard({
  label,
  value,
  sub,
  tone = 'default',
  delay = 0,
  onClick,
  className = '',
}: {
  label: string;
  value: string | number;
  sub?: string;
  tone?: 'default' | 'brand' | 'warn' | 'danger' | 'success';
  delay?: number;
  onClick?: () => void;
  className?: string;
}) {
  const toneColor =
    tone === 'brand'
      ? 'text-brand-600'
      : tone === 'warn'
        ? 'text-amber-600'
        : tone === 'danger'
          ? 'text-rose-600'
          : tone === 'success'
            ? 'text-emerald-600'
            : 'text-slate-900';

  const topBar =
    tone === 'brand'
      ? 'bg-brand-600'
      : tone === 'warn'
        ? 'bg-amber-500'
        : tone === 'danger'
          ? 'bg-rose-600'
          : tone === 'success'
            ? 'bg-emerald-600'
            : 'bg-ash-500';

  return (
    <motion.div
      initial={{ opacity: 0, y: 14, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.35, delay, ease: [0.22, 1, 0.36, 1] }}
      whileHover={{ y: -3, transition: { duration: 0.16 } }}
      whileTap={onClick ? { scale: 0.985 } : undefined}
      onClick={onClick}
      className={`group relative flex aspect-square max-h-[145px] w-full flex-col items-center justify-center overflow-hidden rounded-2xl border border-slate-200/90 bg-white p-3 text-center shadow-card transition-shadow hover:shadow-elevated ${
        onClick ? 'cursor-pointer hover:border-brand-300' : ''
      } ${className}`}
    >
      <span
        className={`absolute left-0 right-0 top-0 h-1 opacity-75 transition-opacity group-hover:opacity-100 ${topBar}`}
      />
      <div className={`text-xl font-extrabold tracking-tight sm:text-2xl ${toneColor}`}>
        <AnimatedValue value={value} />
      </div>
      <div className="mt-1 text-[10.5px] font-bold uppercase tracking-wider text-brand-700 leading-tight">
        {label}
      </div>
      {sub && <div className="mt-0.5 text-[10px] font-medium text-slate-500 leading-tight">{sub}</div>}
    </motion.div>
  );
}

export function Card({
  title,
  subtitle,
  actions,
  children,
  className = '',
  delay = 0,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  delay?: number;
}) {
  return (
    <motion.section
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.32, delay, ease: [0.22, 1, 0.36, 1] }}
      className={`min-w-0 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-card sm:p-5 ${className}`}
    >
      <div className="mb-4 flex flex-wrap items-center gap-2.5">
        <span className="h-4 w-1 rounded-full bg-brand-600" />
        <h2 className="text-sm font-bold tracking-tight text-slate-900">{title}</h2>
        {subtitle && <span className="text-xs text-slate-600">{subtitle}</span>}
        {actions && <div className="ml-auto flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {children}
    </motion.section>
  );
}

export function CrudToolbar({
  canCreate = true,
  hasSelection,
  mode,
  createLabel = 'Create',
  onCreate,
  onChange,
  onDisplay,
  extra,
}: {
  canCreate?: boolean;
  hasSelection: boolean;
  mode?: 'create' | 'change' | 'display' | null;
  createLabel?: string;
  onCreate?: () => void;
  onChange: () => void;
  onDisplay: () => void;
  extra?: React.ReactNode;
}) {
  return (
    <div className="mb-3 flex flex-wrap items-center gap-2">
      {canCreate && onCreate && (
        <motion.button
          whileHover={{ scale: 1.02 }}
          whileTap={{ scale: 0.97 }}
          type="button"
          onClick={onCreate}
          className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-brand-700"
        >
          <Plus className="h-3.5 w-3.5" />
          {createLabel}
        </motion.button>
      )}
      <motion.button
        whileTap={{ scale: 0.97 }}
        type="button"
        disabled={!hasSelection}
        onClick={onChange}
        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-brand-300 hover:text-brand-700 disabled:cursor-not-allowed disabled:opacity-45"
      >
        <Pencil className="h-3.5 w-3.5" />
        Change
      </motion.button>
      <motion.button
        whileTap={{ scale: 0.97 }}
        type="button"
        disabled={!hasSelection}
        onClick={onDisplay}
        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-slate-300 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-45"
      >
        <Eye className="h-3.5 w-3.5" />
        Display
      </motion.button>
      {extra}
      {mode && (
        <span
          className={`ml-auto rounded-full px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wider ${
            mode === 'create'
              ? 'bg-emerald-50 text-emerald-700'
              : mode === 'change'
                ? 'bg-amber-50 text-amber-700'
                : 'bg-slate-100 text-slate-600'
          }`}
        >
          {mode} mode
        </span>
      )}
    </div>
  );
}

export function SlideOverDrawer({
  open,
  onClose,
  title,
  subtitle,
  badge,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  badge?: React.ReactNode;
  children: React.ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={onClose}
            className="fixed inset-0 bg-ash-950/45 backdrop-blur-[2px]"
          />
          <motion.aside
            initial={{ x: '100%', opacity: 0.8 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: '100%', opacity: 0.8 }}
            transition={{ type: 'spring', stiffness: 320, damping: 32 }}
            className="relative z-10 flex h-full w-full max-w-6xl flex-col bg-ash-50 shadow-2xl"
          >
            <header className="flex items-start gap-3 border-b border-slate-200 bg-white px-6 py-4">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="truncate text-base font-bold text-slate-900">{title}</h3>
                  {badge}
                </div>
                {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
              </div>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                title="Close (Esc)"
              >
                <X className="h-5 w-5" />
              </button>
            </header>
            <div className="flex-1 overflow-y-auto p-5">{children}</div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}
