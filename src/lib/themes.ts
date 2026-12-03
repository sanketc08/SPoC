import { ThemeId } from '../types';

export type { ThemeId };

export interface PortalTheme {
  id: ThemeId;
  name: string;
  tagline: string;
  swatchPrimary: string;
  swatchAsh: string;
  swatchAccent: string;
  vars: Record<string, string>;
}

export const PORTAL_THEMES: PortalTheme[] = [
  {
    id: 'sgn-royal',
    name: 'SGN Royal Blue & Ice White (Default)',
    tagline: 'Mirrors sgnsoftware.com — vibrant #2563EB royal blue paired with soft #EFF6FF ice surfaces & crisp white cards',
    swatchPrimary: '#2563EB',
    swatchAsh: '#1E3A8A',
    swatchAccent: '#15803D',
    vars: {
      '--brand-50': '239 246 255',
      '--brand-100': '219 234 254',
      '--brand-200': '191 219 254',
      '--brand-300': '147 197 253',
      '--brand-400': '96 165 250',
      '--brand-500': '59 130 246',
      '--brand-600': '37 99 235',
      '--brand-700': '29 78 216',
      '--brand-900': '30 58 138',
      '--ash-50': '249 250 251',
      '--ash-100': '229 231 235',
      '--ash-500': '107 114 128',
      '--ash-700': '55 65 81',
      '--ash-800': '31 41 55',
      '--ash-900': '17 24 39',
      '--ash-950': '10 10 10',
      '--page-bg': '#f8fafc',
    },
  },
  {
    id: 'blue-ash',
    name: 'Corporate Blue & Ash',
    tagline: 'Sapphire blue primary actions paired with cool corporate ash grey surfaces',
    swatchPrimary: '#005CB9',
    swatchAsh: '#22272E',
    swatchAccent: '#5A626D',
    vars: {
      '--brand-50': '235 243 252',
      '--brand-100': '210 229 249',
      '--brand-200': '169 205 243',
      '--brand-300': '116 173 233',
      '--brand-400': '42 132 217',
      '--brand-500': '10 116 218',
      '--brand-600': '0 92 185',
      '--brand-700': '0 73 148',
      '--brand-900': '15 41 72',
      '--ash-50': '243 245 247',
      '--ash-100': '229 233 238',
      '--ash-500': '90 98 109',
      '--ash-700': '63 70 79',
      '--ash-800': '45 51 59',
      '--ash-900': '34 39 46',
      '--ash-950': '26 30 36',
      '--page-bg': '#f2f4f7',
    },
  },
  {
    id: 'fiori-horizon',
    name: 'SAP Horizon Cobalt',
    tagline: 'Bright enterprise cobalt blue paired with cool slate chrome',
    swatchPrimary: '#0070F2',
    swatchAsh: '#1B2430',
    swatchAccent: '#38BDF8',
    vars: {
      '--brand-50': '235 245 255',
      '--brand-100': '209 231 255',
      '--brand-200': '163 207 255',
      '--brand-300': '102 175 255',
      '--brand-400': '40 140 250',
      '--brand-500': '11 118 244',
      '--brand-600': '0 112 242',
      '--brand-700': '0 87 194',
      '--brand-900': '12 45 94',
      '--ash-50': '244 246 250',
      '--ash-100': '229 234 241',
      '--ash-500': '86 98 115',
      '--ash-700': '53 65 82',
      '--ash-800': '37 47 61',
      '--ash-900': '27 36 48',
      '--ash-950': '19 26 36',
      '--page-bg': '#f3f6fa',
    },
  },
  {
    id: 'classic-indigo',
    name: 'Executive Indigo & Slate',
    tagline: 'Deep corporate indigo accents with midnight slate navigation',
    swatchPrimary: '#4F46E5',
    swatchAsh: '#0F172A',
    swatchAccent: '#8B5CF6',
    vars: {
      '--brand-50': '238 242 255',
      '--brand-100': '224 231 255',
      '--brand-200': '199 210 254',
      '--brand-300': '165 180 252',
      '--brand-400': '129 140 248',
      '--brand-500': '99 102 241',
      '--brand-600': '79 70 229',
      '--brand-700': '67 56 202',
      '--brand-900': '49 46 129',
      '--ash-50': '248 250 252',
      '--ash-100': '241 245 249',
      '--ash-500': '100 116 139',
      '--ash-700': '51 65 85',
      '--ash-800': '30 41 59',
      '--ash-900': '15 23 42',
      '--ash-950': '9 14 28',
      '--page-bg': '#f4f6fb',
    },
  },
  {
    id: 'ash-emerald',
    name: 'Ash Charcoal & Teal',
    tagline: 'Graphite ash surfaces paired with understated corporate teal',
    swatchPrimary: '#0F766E',
    swatchAsh: '#1F2429',
    swatchAccent: '#14B8A6',
    vars: {
      '--brand-50': '240 253 250',
      '--brand-100': '204 251 241',
      '--brand-200': '153 246 228',
      '--brand-300': '94 234 212',
      '--brand-400': '45 212 191',
      '--brand-500': '20 184 166',
      '--brand-600': '15 118 110',
      '--brand-700': '17 94 89',
      '--brand-900': '19 78 74',
      '--ash-50': '244 244 246',
      '--ash-100': '228 228 232',
      '--ash-500': '96 100 108',
      '--ash-700': '63 67 74',
      '--ash-800': '42 46 52',
      '--ash-900': '31 36 41',
      '--ash-950': '22 25 29',
      '--page-bg': '#f3f4f6',
    },
  },
];

export function applyPortalTheme(themeId: ThemeId | string | undefined) {
  const normalized = themeId === 'sgn-blue-ash' ? 'blue-ash' : themeId;
  const theme = PORTAL_THEMES.find((t) => t.id === normalized) || PORTAL_THEMES[0];
  const root = document.documentElement;
  for (const [key, value] of Object.entries(theme.vars)) {
    root.style.setProperty(key, value);
  }
  document.body.style.backgroundColor = theme.vars['--page-bg'];
  return theme;
}
