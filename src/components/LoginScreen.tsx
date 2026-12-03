import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowRight, KeyRound, LayoutGrid, Lock, Radio, ShieldCheck } from 'lucide-react';
import { ActorIdentity } from '../types';

interface LoginScreenProps {
  connection: string;
  onLogin: (identifier: string, password: string) => Promise<ActorIdentity | null>;
}

const PORTAL_CAPABILITIES = [
  {
    role: 'Director',
    title: 'Executive Resource & Costing',
    desc: 'Consultant capacity insights, 1.7× project margins & KPI drill-downs',
  },
  {
    role: 'Manager',
    title: 'Delivery & Control Tower',
    desc: 'Incident triage, allocation tree, travel approvals & SLA oversight',
  },
  {
    role: 'Consultant',
    title: 'Execution & Timesheets',
    desc: 'Assigned SAP incidents, FUT/UAT evidence, daily effort & SOS alerts',
  },
  {
    role: 'Client',
    title: 'Organization Workspace',
    desc: 'Raise incidents, download deliverables, confirm UAT & rate consultants',
  },
];

export function LoginScreen({ connection, onLogin }: LoginScreenProps) {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleForm(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const actor = await onLogin(identifier.trim(), password);
      if (!actor) {
        setError('Invalid credentials.');
      }
    } catch (err) {
      setError((err as Error).message || 'Authentication failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="relative flex min-h-screen flex-col bg-gradient-to-r from-blue-50 via-[#eaf2ff] to-blue-100 text-slate-900">
      {/* SGN Dual-Tier Public Header */}
      <div className="hidden bg-brand-600 text-[11px] font-medium text-white sm:block">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-1.5">
          <span>SGN Software Private Limited · SAP Gold Partner</span>
          <div className="flex items-center gap-4 text-blue-100">
            <span>spoc@sgnsoftware.com</span>
            <span>|</span>
            <span>Enterprise Helpdesk &amp; Delivery Portal</span>
          </div>
        </div>
      </div>
      <header className="border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-3.5">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-brand-600 to-brand-900 text-white shadow-sm">
              <LayoutGrid className="h-4.5 w-4.5" />
            </span>
            <div>
              <div className="text-base font-extrabold tracking-tight text-slate-900">
                SGN <span className="text-brand-600">SPoC</span>
              </div>
              <div className="text-[10.5px] font-medium text-slate-500">
                Advanced Technology Consulting · SAP Delivery Platform
              </div>
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
            <Radio className="h-3.5 w-3.5 animate-pulse" />
            {connection === 'connected' ? 'Real-Time Portal Ready' : 'Authenticated Sync Ready'}
          </span>
        </div>
      </header>

      {/* Main SGN Ice-Blue Gradient Hero Section */}
      <div className="sgn-dot-grid relative flex flex-1 items-center justify-center px-4 py-10">
        <div className="relative z-10 grid w-full max-w-6xl items-center gap-10 lg:grid-cols-[1.15fr_1fr]">
          <motion.div
            initial={{ opacity: 0, x: -20 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
            className="space-y-6"
          >
            <div className="inline-flex items-center gap-2 rounded-full border border-blue-200 bg-white/90 px-3.5 py-1.5 text-xs font-semibold text-brand-700 shadow-sm">
              <span className="h-2 w-2 rounded-full bg-brand-600" />
              SAP Gold Partner · Single Point of Contact Workspace
            </div>

            <h1 className="text-3xl font-extrabold leading-tight tracking-tight text-slate-950 sm:text-4xl lg:text-5xl lg:leading-[1.18]">
              Unified Delivery &amp;{' '}
              <span className="text-brand-600">Intelligent SAP</span>{' '}
              Operations
            </h1>
            <p className="max-w-xl text-sm leading-relaxed text-slate-600 sm:text-base">
              Manage consultants, monitor real-time capacity, track 1.7× project margins, and run
              end-to-end SLA governance across Directors, Managers, Consultants, Clients &amp; Admins.
            </p>

            <div className="grid gap-3 pt-2 sm:grid-cols-2">
              {PORTAL_CAPABILITIES.map((cap, i) => (
                <motion.div
                  key={cap.role}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.28, delay: 0.08 + i * 0.05 }}
                  className="rounded-xl border border-blue-100 bg-white/95 p-3.5 shadow-sm"
                >
                  <span className="rounded-md bg-brand-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-brand-700">
                    {cap.role}
                  </span>
                  <div className="mt-1.5 text-xs font-bold text-slate-900">{cap.title}</div>
                  <div className="mt-0.5 text-[11px] text-slate-500">{cap.desc}</div>
                </motion.div>
              ))}
            </div>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 18, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.4, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
            className="rounded-3xl border border-blue-100 bg-white p-8 text-slate-900 shadow-2xl"
          >
            <div className="mb-6 flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-lg font-extrabold tracking-tight text-slate-900">
                  Operator Sign In
                </h2>
                <p className="text-xs text-slate-500">
                  Sign in with your unique Email, Employee ID, or Client Code
                </p>
              </div>
            </div>

            <form onSubmit={handleForm} className="space-y-4">
              <div>
                <label
                  htmlFor="spoc-login-id"
                  className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-slate-500"
                >
                  Email, User ID, or Client Code
                </label>
                <div className="relative">
                  <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="spoc-login-id"
                    required
                    autoComplete="username"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="Enter corporate email or code"
                    className="w-full rounded-xl border border-slate-200 bg-ash-50 py-2.5 pl-10 pr-3 text-sm font-medium text-slate-900 transition focus:border-brand-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-100"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="spoc-login-password"
                  className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-slate-500"
                >
                  Password
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="spoc-login-password"
                    required
                    type="password"
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter password"
                    className="w-full rounded-xl border border-slate-200 bg-ash-50 py-2.5 pl-10 pr-3 text-sm font-medium text-slate-900 transition focus:border-brand-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-100"
                  />
                </div>
              </div>

              {error && (
                <motion.div
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700"
                >
                  {error}
                </motion.div>
              )}

              <motion.button
                whileHover={{ scale: 1.01 }}
                whileTap={{ scale: 0.985 }}
                type="submit"
                disabled={loading}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand-600 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-brand-700 disabled:opacity-60"
              >
                {loading ? 'Authenticating...' : 'Sign In to SPoC'}
                <ArrowRight className="h-4 w-4" />
              </motion.button>
            </form>

            <div className="mt-5 border-t border-slate-100 pt-4 text-[11px] leading-relaxed text-slate-500">
              Access is role-scoped and audited. Contact your SPoC Administrator for onboarding or a
              one-time password reset.
            </div>
          </motion.div>
        </div>
      </div>

      <footer className="border-t border-slate-200 bg-gray-50 px-6 py-3 text-center text-[11px] text-slate-500">
        SGN Software · SAP Gold Partner · SPoC Real-Time Incident, Costing &amp; Resource Management Platform
      </footer>
    </div>
  );
}
