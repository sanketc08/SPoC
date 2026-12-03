import { Priority, Project, Ticket, TicketStatus, User } from '../types';
import {
  SLA_MATRIX as SHARED_SLA_MATRIX,
  ALLOWED_TRANSITIONS as SHARED_ALLOWED_TRANSITIONS,
} from '../../shared/rules.js';

export const SLA_MATRIX = SHARED_SLA_MATRIX as Record<Priority, number>;
export const ALLOWED_TRANSITIONS = SHARED_ALLOWED_TRANSITIONS as Record<TicketStatus, TicketStatus[]>;

export const DONE_STATUSES: TicketStatus[] = ['Resolved', 'Awaiting Confirmation', 'Closed'];
export const ACTIVE_STATUSES: TicketStatus[] = ['Open', 'In Progress', 'Escalated', 'Reopened'];

export function getCurrencySymbol(currency: string = 'INR'): string {
  return currency === 'USD' ? '$' : currency === 'EUR' ? '€' : '₹';
}

export function todayIstDate(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${map.year}-${map.month}-${map.day}`;
}

export function fmtCurrency(amount: number, currency: string = 'INR'): string {
  const n = Number(amount) || 0;
  const sign = n < 0 ? '-' : '';
  const sym = getCurrencySymbol(currency);
  return `${sign}${sym}${Math.round(Math.abs(n)).toLocaleString(currency === 'INR' ? 'en-IN' : 'en-US')}`;
}

export function getLiveSlaHrsLeft(t: Ticket): number {
  if (t.slaPaused || t.status === 'Parked' || DONE_STATUSES.includes(t.status)) {
    return Number(t.slaHrsLeft) || 0;
  }
  if (t.slaDueAt) {
    const dueMs = Date.parse(t.slaDueAt);
    if (!Number.isNaN(dueMs)) {
      return Math.round(((dueMs - Date.now()) / 3600000) * 10) / 10;
    }
  }
  return Number(t.slaHrsLeft) || 0;
}

/** Single source of truth for SLA breach across tables, KPIs, and Team Performance */
export function isTicketSlaBreached(t: Ticket): boolean {
  if (t.status === 'Parked' || DONE_STATUSES.includes(t.status)) return false;
  return getLiveSlaHrsLeft(t) < 0;
}

export function isTicketSlaWarning(t: Ticket): boolean {
  if (t.status === 'Parked' || DONE_STATUSES.includes(t.status)) return false;
  const hrsLeft = getLiveSlaHrsLeft(t);
  return hrsLeft >= 0 && hrsLeft < 8;
}

export interface EmployeeMetrics {
  total: number;
  open: number;
  done: number;
  hrs: number;
  activeHrs: number;
  allocatedHrs: number;
  freeHrs: number;
  util: number;
  slaMet: number;
  breach: number;
  eng: number;
}

export function computeEmployeeMetrics(
  user: User,
  tickets: Ticket[],
  projFilter?: string | null,
  projects?: Project[]
): EmployeeMetrics {
  const mine = tickets.filter(
    (t) => t.asg === user.id && t.status !== 'Parked' && (!projFilter || t.proj === projFilter)
  );
  const open = mine.filter((t) => ACTIVE_STATUSES.includes(t.status));
  const done = mine.filter((t) => DONE_STATUSES.includes(t.status));
  const hrs = Math.round(mine.reduce((sum, t) => sum + (Number(t.hrs) || 0), 0) * 10) / 10;
  const activeHrs =
    user.weeklyLoggedHrs !== undefined && !projFilter
      ? user.weeklyLoggedHrs
      : Math.round(
          mine
            .filter((t) => t.status !== 'Closed')
            .reduce((sum, t) => sum + (Number(t.hrs) || 0), 0) * 10
        ) / 10;

  const cap = user.cap > 0 ? user.cap : 40;
  // Approved project_members allocated_hours + weekly time logs (SLA-02 fix)
  const activeProjects = projects
    ? projects.filter(
        (p) =>
          p.status !== 'Completed' &&
          p.team.includes(user.id) &&
          (!projFilter || p.id === projFilter)
      )
    : [];
  const sumMemberAlloc = activeProjects.reduce(
    (sum, p) => sum + (p.memberAllocations?.[user.id] ?? 8),
    0
  );
  const allocatedHrs = Math.round(Math.max(sumMemberAlloc, activeHrs) * 10) / 10;
  const freeHrs = Math.max(0, Math.round((cap - allocatedHrs) * 10) / 10);

  const breach = mine.filter((t) => isTicketSlaBreached(t)).length;
  const slaMet = mine.length ? Math.round(((mine.length - breach) / mine.length) * 100) : 100;
  // Report true uncapped utilization percentage (N-13)
  const util = Math.round((allocatedHrs / cap) * 100);

  const acts = mine.reduce(
    (sum, t) => sum + t.comments.filter((c) => c.who === user.name).length,
    0
  );
  const eng = mine.length
    ? Math.min(100, Math.round(acts * 12 + done.length * 16 + (open.length ? 22 : 6)))
    : 0;

  return {
    total: mine.length,
    open: open.length,
    done: done.length,
    hrs,
    activeHrs,
    allocatedHrs,
    freeHrs,
    util,
    slaMet,
    breach,
    eng,
  };
}

export interface ProjectMetrics {
  total: number;
  open: number;
  closed: number;
  breach: number;
  unassigned: number;
  hrs: number;
  prog: number;
}

export function computeProjectMetrics(projId: string, tickets: Ticket[]): ProjectMetrics {
  const tks = tickets.filter((t) => t.proj === projId && t.status !== 'Parked');
  const open = tks.filter((t) => t.status !== 'Closed').length;
  const closed = tks.filter((t) => t.status === 'Closed').length;
  const unassigned = tks.filter((t) => !t.asg && t.status !== 'Closed').length;
  const breach = tks.filter((t) => isTicketSlaBreached(t)).length;
  const hrs = Math.round(tks.reduce((sum, t) => sum + (Number(t.hrs) || 0), 0) * 10) / 10;
  const prog = tks.length ? Math.round((closed / tks.length) * 100) : 0;
  return { total: tks.length, open, closed, breach, unassigned, hrs, prog };
}

export function getInitials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
}
