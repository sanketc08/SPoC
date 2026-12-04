import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowLeft, ArrowRight, Eye, EyeOff, KeyRound, Lock, MailCheck, ShieldCheck } from 'lucide-react';
import sgnLogo from '../assets/sgn-logo.jpg';
import penguinsMarch from '../assets/penguins-march.png';
import { api } from '../lib/api';
import { ActorIdentity } from '../types';

interface LoginScreenProps {
  connection: string;
  onLogin: (identifier: string, password: string) => Promise<ActorIdentity | null>;
}

export function LoginScreen({ onLogin }: LoginScreenProps) {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [forgotMode, setForgotMode] = useState(false);
  const [resetIdentifier, setResetIdentifier] = useState('');
  const [resetMessage, setResetMessage] = useState('');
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

  async function handleForgotSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setResetMessage('');
    setLoading(true);
    try {
      const res = await api.forgotPassword(resetIdentifier.trim());
      setResetMessage(
        res.message ||
          'If an active account matches that identifier, your SPoC Administrator has been notified.'
      );
    } catch (err) {
      setError((err as Error).message || 'Unable to submit reset request.');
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
          <div className="flex items-center gap-3.5">
            <img
              src={sgnLogo}
              alt="SGN Logo"
              className="h-10 w-auto shrink-0 rounded-md object-contain sm:h-11"
            />
            <div>
              <div className="text-2xl font-black tracking-tight text-slate-900 sm:text-3xl">
                <span className="text-brand-600">SPoC</span>
              </div>
              <div className="text-[11px] font-medium text-slate-500">
                Advanced Technology Consulting · SAP Delivery Platform
              </div>
            </div>
          </div>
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
            <h1 className="text-3xl font-extrabold leading-tight tracking-tight text-slate-950 sm:text-4xl lg:text-5xl lg:leading-[1.18]">
              Unified Delivery &amp;{' '}
              <span className="text-brand-600">Intelligent SAP</span>{' '}
              Operations
            </h1>
            <p className="max-w-xl text-sm leading-relaxed text-slate-600 sm:text-base">
              Centralize SAP incident tracking, real-time SLA governance, transport &amp; TR logs,
              resource bandwidth allocation, timesheet effort logging, travel &amp; SOS workflows,
              and complete compliance auditing in one workspace.
            </p>

            <div className="pt-2">
              <img
                src={penguinsMarch}
                alt="Four penguins walking in line"
                className="h-44 w-auto select-none object-contain sm:h-52"
                draggable={false}
              />
            </div>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 18, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.4, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
            className="flex min-h-[480px] flex-col justify-between rounded-3xl border border-blue-100 bg-white px-8 py-10 text-slate-900 shadow-2xl sm:px-9 sm:py-11"
          >
            <div>
              <div className="mb-7 flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
                  <ShieldCheck className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-xl font-extrabold tracking-tight text-slate-900">
                    {forgotMode ? 'Reset Password' : 'Sign In'}
                  </h2>
                  <p className="text-xs text-slate-500">
                    {forgotMode
                      ? 'Notify your SPoC Administrator for a one-time password'
                      : 'Sign in with your unique Email, Employee ID, or Client Code'}
                  </p>
                </div>
              </div>

              {!forgotMode ? (
                <form onSubmit={handleForm} className="space-y-5">
                  <div>
                    <label
                      htmlFor="spoc-login-id"
                      className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-brand-700"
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
                        className="w-full rounded-xl border border-slate-200 bg-ash-50 py-3 pl-10 pr-3 text-sm font-medium text-slate-900 transition focus:border-brand-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-100"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <label
                        htmlFor="spoc-login-password"
                        className="block text-[11px] font-bold uppercase tracking-wider text-brand-700"
                      >
                        Password
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setError('');
                          setResetMessage('');
                          setResetIdentifier(identifier);
                          setForgotMode(true);
                        }}
                        className="text-[11px] font-bold text-brand-600 transition hover:text-brand-700 hover:underline"
                      >
                        Forgot Password?
                      </button>
                    </div>
                    <div className="relative">
                      <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <input
                        id="spoc-login-password"
                        required
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Enter password"
                        className="w-full rounded-xl border border-slate-200 bg-ash-50 py-3 pl-10 pr-10 text-sm font-medium text-slate-900 transition focus:border-brand-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-100"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        title={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-3 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 transition hover:bg-slate-100 hover:text-brand-700"
                      >
                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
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
                    className="mt-1 flex w-full items-center justify-center gap-2 rounded-xl bg-brand-600 py-3.5 text-sm font-bold text-white shadow-sm transition hover:bg-brand-700 disabled:opacity-60"
                  >
                    {loading ? 'Authenticating...' : 'Sign In to SPoC'}
                    <ArrowRight className="h-4 w-4" />
                  </motion.button>
                </form>
              ) : (
                <form onSubmit={handleForgotSubmit} className="space-y-5">
                  <div>
                    <label
                      htmlFor="spoc-reset-id"
                      className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-brand-700"
                    >
                      Registered Email, User ID, or Client Code
                    </label>
                    <div className="relative">
                      <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <input
                        id="spoc-reset-id"
                        required
                        value={resetIdentifier}
                        onChange={(e) => setResetIdentifier(e.target.value)}
                        placeholder="e.g. rohan@spoc.local or APEX01"
                        className="w-full rounded-xl border border-slate-200 bg-ash-50 py-3 pl-10 pr-3 text-sm font-medium text-slate-900 transition focus:border-brand-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-100"
                      />
                    </div>
                  </div>

                  {error && (
                    <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
                      {error}
                    </div>
                  )}

                  {resetMessage && (
                    <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs font-medium text-emerald-800">
                      <MailCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                      <span>{resetMessage}</span>
                    </div>
                  )}

                  <div className="flex flex-col gap-2.5">
                    <button
                      type="submit"
                      disabled={loading}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand-600 py-3.5 text-sm font-bold text-white shadow-sm transition hover:bg-brand-700 disabled:opacity-60"
                    >
                      {loading ? 'Submitting Request...' : 'Request Password Reset'}
                      <ArrowRight className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setError('');
                        setResetMessage('');
                        setForgotMode(false);
                      }}
                      className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white py-2.5 text-xs font-bold text-slate-700 transition hover:bg-slate-50"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" /> Back to Sign In
                    </button>
                  </div>
                </form>
              )}
            </div>

            <div className="mt-7 border-t border-slate-100 pt-4 text-[11px] leading-relaxed text-slate-500">
              Access is role-scoped and audited. Need urgent help? Contact{' '}
              <span className="font-semibold text-brand-700">spoc@sgnsoftware.com</span> or ask your
              SPoC Administrator for a one-time reset password.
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
