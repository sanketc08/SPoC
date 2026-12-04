export type RoleType = 'Admin' | 'Director' | 'Manager' | 'Employee' | 'Client';
export type UserRole = 'Admin' | 'Director' | 'Manager' | 'Employee';
export type Priority = 'Critical' | 'High' | 'Medium' | 'Low';
export type TicketStatus =
  | 'Parked'
  | 'Open'
  | 'In Progress'
  | 'Escalated'
  | 'Resolved'
  | 'Awaiting Confirmation'
  | 'Closed'
  | 'Reopened';

export type ProjectStatus = 'Active' | 'On Hold' | 'Completed';
export type ProjectType = 'Implementation' | 'CR' | 'AMC' | 'Demo' | 'Rollout';
export type ThemeId = 'sgn-royal' | 'blue-ash' | 'fiori-horizon' | 'classic-indigo' | 'ash-emerald';

export interface User {
  id: string;
  name: string;
  email: string;
  department?: string;
  role: UserRole;
  roleId?: string;
  roleName?: string;
  color: string;
  cap: number;
  hourlyCost?: number;
  employeeCode?: string;
  designation?: string;
  primaryModule?: string;
  cloudType?: string;
  sapExperience?: string;
  primarySkillset?: string;
  secondarySkillset?: string;
  location?: string;
  deliveryMode?: 'Onshore' | 'Offshore';
  reportingToId?: string | null;
  dateOfJoining?: string;
  weeklyLoggedHrs?: number;
  active: boolean;
}

export interface ClientContact {
  id: string;
  name: string;
  email: string;
  role: string;
  isPrimary: boolean;
}

export interface Client {
  id: string;
  name: string;
  company: string;
  code: string;
  email: string;
  active: boolean;
  passwordLastReset: string;
  contacts: ClientContact[];
}

export interface Project {
  id: string;
  name: string;
  code: string;
  client: string;
  mgr: string;
  team: string[];
  memberAllocations?: Record<string, number>;
  status: ProjectStatus;
  type: ProjectType;
  budget?: number;
  hourlyRate?: number;
  overheadMult?: number;
}

export interface TicketComment {
  id: string;
  role: 'client' | 'mgr' | 'emp' | 'internal';
  who: string;
  text: string;
  at: string;
}

export interface UpdateRemarkRow {
  serialNo: number;
  date: string;
  userId: string;
  remark: string;
}

export interface TicketAttachment {
  id: string;
  category: 'General' | 'FUT' | 'UAT' | 'FS/TS' | string;
  fileName: string;
  size: string;
  hasFile?: boolean;
  uploadedBy: string;
  uploadedAt: string;
}

export interface Ticket {
  id: string;
  issueDate: string;
  status: TicketStatus;
  statusCode: string;
  tcode: string;
  natureOfTicket: string;
  refIssueNo: string;
  server: string;
  pri: Priority;
  title: string;
  description: string;
  proj: string;
  asg: string | null;
  mod: string;
  raisedBy: string;
  department: string;
  closedBy: string;
  closureDate: string;
  targetFsDt: string;
  targetDevDt: string;
  targetPrdMove: string;
  fut: string;
  uat: string;
  uatConfirmedBy: string;
  trClient: string;
  issueType: string;
  requestTask: string;
  functional: string;
  developer: string;
  devStatus: string;
  listOfTr: string;
  generalNotes: string;
  closureRemarks: string;
  updateRemarks: UpdateRemarkRow[];
  attachments: TicketAttachment[];
  impact: string;
  affectedUsers: number;
  hrs: number;
  slaHrsLeft: number;
  slaDueAt?: string;
  slaPaused?: boolean;
  consultantRating?: number | null;
  ratingComment?: string;
  ratedBy?: string;
  ratedAt?: string;
  version: number;
  createdAt: string;
  updatedAt: string;
  comments: TicketComment[];
}

export interface AllocationRequest {
  id: string;
  projectId: string;
  consultantId: string;
  requestedById: string;
  requestedByName: string;
  hours: number;
  reason: string;
  status: 'Pending' | 'Approved' | 'Declined';
  createdAt: string;
  resolvedBy: string | null;
}

export interface AuditEntry {
  id: string;
  at: string;
  actor: string;
  actorRole: string;
  category: string;
  targetId: string;
  action: string;
}

export interface ServiceChildItem {
  id: string;
  name: string;
  settingsEnabled: boolean;
  operateEnabled: boolean;
  scopes: string[];
}

export interface ServiceGroup {
  id: string;
  name: string;
  iconKey: string;
  tintBg: string;
  tintColor: string;
  children: ServiceChildItem[];
}

export interface RolePermissionItem {
  serviceId: string;
  settingsEnabled: boolean;
  operateEnabled: boolean;
  scopes: string[];
}

export interface RoleDefinition {
  id: string;
  name: string;
  baseRole: UserRole;
  isSystem: boolean;
  permissions: RolePermissionItem[];
  createdAt?: string;
}

export interface PortalSettings {
  themeId: ThemeId;
  currency?: 'INR' | 'USD' | 'EUR';
  overheadMultiplier?: number;
}

export interface TravelRequest {
  id: string;
  employeeId: string;
  employeeName: string;
  projectId: string | null;
  fromLocation: string;
  toLocation: string;
  departureDate: string;
  returnDate: string;
  travelMode: 'Flight' | 'Train' | 'Cab' | 'Car';
  estimatedCost: number;
  accommodationNeeded: boolean;
  purpose: string;
  status: 'Pending' | 'Approved' | 'Declined';
  reviewedBy: string | null;
  createdAt: string;
}

export type SosCategory =
  | 'Accommodation'
  | 'Hardware'
  | 'IT Access / VPN'
  | 'Medical / Safety'
  | 'Travel Emergency'
  | 'Other';

export interface SosRequest {
  id: string;
  employeeId: string;
  employeeName: string;
  projectId: string | null;
  category: SosCategory;
  urgency: 'Critical' | 'High' | 'Medium';
  location: string;
  subject: string;
  details: string;
  status: 'Open' | 'Acknowledged' | 'Resolved';
  handledBy: string | null;
  resolutionNote: string;
  createdAt: string;
}

export interface AppState {
  meta: {
    tkSeq: number;
    userSeq: number;
    clientSeq: number;
    projSeq: number;
    auditSeq: number;
    allocSeq?: number;
    travelSeq?: number;
    sosSeq?: number;
    revision: number;
    totalTickets?: number;
    ticketsTruncated?: boolean;
  };
  settings?: PortalSettings;
  users: User[];
  clients: Client[];
  projects: Project[];
  tickets: Ticket[];
  allocationRequests?: AllocationRequest[];
  travelRequests?: TravelRequest[];
  sosRequests?: SosRequest[];
  serviceMatrix?: ServiceGroup[];
  roleDefinitions?: RoleDefinition[];
  auditLog: AuditEntry[];
}

export interface PresenceUser {
  sessionId: string;
  actorId: string;
  actorName: string;
  actorRole: string;
  activeTicketId: string | null;
  activeView: string;
  updatedAt: number;
}

export interface ActorIdentity {
  id: string;
  name: string;
  role: RoleType;
  color: string;
  subtitle?: string;
  mustChangePassword?: boolean;
}
