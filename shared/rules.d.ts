import { Priority, TicketStatus } from '../src/types';

export declare const SLA_MATRIX: Record<Priority, number>;
export declare const STATUS_CODES: Record<TicketStatus, string>;
export declare const ALLOWED_TRANSITIONS: Record<TicketStatus, TicketStatus[]>;
export declare const ALLOWED_PRIORITIES: Priority[];
export declare const ALLOWED_SERVERS: string[];
export declare const ALLOWED_MODULES: string[];
export declare const ALLOWED_NATURES: string[];
export declare const ALLOWED_IMPACTS: string[];
export declare const ALLOWED_DEV_STATUSES: string[];
export declare const ALLOWED_PROJECT_STATUSES: string[];
export declare const ALLOWED_PROJECT_TYPES: string[];
export declare const ALLOWED_THEMES: string[];
export declare const ALLOWED_CURRENCIES: string[];
export declare const ALLOWED_TRAVEL_MODES: string[];
export declare const ALLOWED_SOS_CATEGORIES: string[];
export declare const ALLOWED_ISSUE_TYPES: string[];
export declare function isValidIsoDate(val: string): boolean;
