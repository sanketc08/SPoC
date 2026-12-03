import { motion } from 'framer-motion';
import {
  Activity,
  Briefcase,
  Building2,
  ClipboardCheck,
  Clock,
  DollarSign,
  FilePlus2,
  GitBranch,
  Palette,
  Plane,
  ShieldCheck,
  Sliders,
  Ticket,
  TrendingUp,
  Users,
} from 'lucide-react';
import { AppState, RoleType } from '../types';

export interface SpocTile {
  id: string;
  label: string;
  tabIndex: number;
  icon: React.ReactNode;
  badge?: string;
  action?: 'create_ticket';
}

export function SpocTileGrid({
  role,
  state,
  actorId,
  onSelectTile,
}: {
  role: RoleType;
  state: AppState;
  actorId: string;
  onSelectTile: (tabIndex: number, action?: 'create_ticket') => void;
}) {
  const openCount = state.tickets.filter((t) => t.status === 'Open' || t.status === 'Escalated').length;
  const pendingAlloc = (state.allocationRequests || []).filter((a) => a.status === 'Pending').length;
  const pendingTravel = (state.travelRequests || []).filter((t) => t.status === 'Pending').length;
  const openSos = (state.sosRequests || []).filter((s) => s.status !== 'Resolved').length;
  const welfareCount = pendingTravel + openSos;
  const myTicketsCount = state.tickets.filter((t) => t.asg === actorId && t.status !== 'Closed').length;

  const tilesByRole: Record<RoleType, SpocTile[]> = {
    Director: [
      {
        id: 'dir-exec',
        label: 'Executive Overview',
        tabIndex: 0,
        icon: <TrendingUp className="h-8 w-8 text-brand-600" strokeWidth={1.65} />,
      },
      {
        id: 'dir-cost',
        label: 'Project Costing',
        tabIndex: 1,
        icon: <DollarSign className="h-8 w-8 text-emerald-600" strokeWidth={1.65} />,
      },
      {
        id: 'dir-emp',
        label: 'Employee Performance',
        tabIndex: 2,
        icon: <ClipboardCheck className="h-8 w-8 text-sky-600" strokeWidth={1.65} />,
      },
      {
        id: 'dir-health',
        label: 'Health & Drill-Down',
        tabIndex: 3,
        badge: openSos ? `${openSos} SOS` : undefined,
        icon: <Activity className="h-8 w-8 text-rose-500" strokeWidth={1.65} />,
      },
    ],
    Manager: [
      {
        id: 'mgr-dash',
        label: 'Control Tower',
        tabIndex: 0,
        icon: <Activity className="h-8 w-8 text-amber-500" strokeWidth={1.65} />,
      },
      {
        id: 'mgr-tickets',
        label: 'Incident Desk',
        tabIndex: 1,
        badge: openCount ? `${openCount} active` : undefined,
        icon: <Ticket className="h-8 w-8 text-brand-600" strokeWidth={1.65} />,
      },
      {
        id: 'mgr-create',
        label: 'Create Incident',
        tabIndex: 1,
        action: 'create_ticket',
        icon: <FilePlus2 className="h-8 w-8 text-orange-500" strokeWidth={1.65} />,
      },
      {
        id: 'mgr-projects',
        label: 'Project Staffing',
        tabIndex: 2,
        icon: <Briefcase className="h-8 w-8 text-sky-500" strokeWidth={1.65} />,
      },
      {
        id: 'mgr-alloc',
        label: 'Allocation Tree',
        tabIndex: 4,
        badge: pendingAlloc ? `${pendingAlloc} req` : undefined,
        icon: <GitBranch className="h-8 w-8 text-teal-600" strokeWidth={1.65} />,
      },
      {
        id: 'mgr-welfare',
        label: 'Travel & SOS',
        tabIndex: 5,
        badge: welfareCount ? `${welfareCount} open` : undefined,
        icon: <Plane className="h-8 w-8 text-rose-500" strokeWidth={1.65} />,
      },
    ],
    Admin: [
      {
        id: 'adm-users',
        label: 'Users & Roles',
        tabIndex: 0,
        icon: <Users className="h-8 w-8 text-amber-500" strokeWidth={1.65} />,
      },
      {
        id: 'adm-clients',
        label: 'Client Directory',
        tabIndex: 1,
        icon: <Building2 className="h-8 w-8 text-sky-500" strokeWidth={1.65} />,
      },
      {
        id: 'adm-services',
        label: 'Services / Forms',
        tabIndex: 2,
        icon: <Sliders className="h-8 w-8 text-brand-600" strokeWidth={1.65} />,
      },
      {
        id: 'adm-audit',
        label: 'Audit Log',
        tabIndex: 3,
        icon: <ShieldCheck className="h-8 w-8 text-rose-500" strokeWidth={1.65} />,
      },
      {
        id: 'adm-theme',
        label: 'Theme & Palette',
        tabIndex: 4,
        icon: <Palette className="h-8 w-8 text-teal-600" strokeWidth={1.65} />,
      },
    ],
    Employee: [
      {
        id: 'emp-tickets',
        label: 'My Incidents',
        tabIndex: 0,
        badge: myTicketsCount ? `${myTicketsCount} open` : undefined,
        icon: <ClipboardCheck className="h-8 w-8 text-brand-600" strokeWidth={1.65} />,
      },
      {
        id: 'emp-time',
        label: 'My Timesheet',
        tabIndex: 1,
        icon: <Clock className="h-8 w-8 text-sky-500" strokeWidth={1.65} />,
      },
      {
        id: 'emp-travel',
        label: 'Travel & SOS',
        tabIndex: 2,
        icon: <Plane className="h-8 w-8 text-rose-500" strokeWidth={1.65} />,
      },
    ],
    Client: [
      {
        id: 'cli-proj',
        label: 'My Projects',
        tabIndex: 0,
        icon: <Briefcase className="h-8 w-8 text-sky-500" strokeWidth={1.65} />,
      },
      {
        id: 'cli-tickets',
        label: 'My Incidents',
        tabIndex: 1,
        icon: <Ticket className="h-8 w-8 text-brand-600" strokeWidth={1.65} />,
      },
      {
        id: 'cli-raise',
        label: 'Create Incident',
        tabIndex: 2,
        icon: <FilePlus2 className="h-8 w-8 text-orange-500" strokeWidth={1.65} />,
      },
    ],
  };

  const tiles = tilesByRole[role];

  return (
    <div className="mb-5">
      <div className="mb-2.5 flex items-center justify-between">
        <span className="text-[11px] font-bold uppercase tracking-wider text-ash-500">
          SPoC Quick Modules
        </span>
      </div>
      <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 md:grid-cols-6">
        {tiles.map((tile, idx) => (
          <motion.button
            key={tile.id}
            type="button"
            initial={{ opacity: 0, y: 12, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.28, delay: idx * 0.04 }}
            whileHover={{ y: -4, boxShadow: '0 10px 24px rgba(15, 23, 42, 0.09)' }}
            whileTap={{ scale: 0.97 }}
            onClick={() => onSelectTile(tile.tabIndex, tile.action)}
            className="group relative flex flex-col items-center justify-center rounded-2xl border border-slate-200/80 bg-white px-3 py-5 text-center shadow-sm transition-colors hover:border-brand-300"
          >
            {tile.badge && (
              <span className="absolute right-2.5 top-2.5 rounded-full bg-brand-50 px-2 py-0.5 text-[9.5px] font-bold text-brand-700">
                {tile.badge}
              </span>
            )}
            <div className="mb-2.5 flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-50/80 transition-transform duration-200 group-hover:scale-110 group-hover:bg-brand-100/80">
              {tile.icon}
            </div>
            <span className="text-xs font-semibold leading-tight text-slate-800 group-hover:text-brand-700">
              {tile.label}
            </span>
          </motion.button>
        ))}
      </div>
    </div>
  );
}
