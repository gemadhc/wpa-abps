'use client'
// -------------------------------------------------------
// Shared UI building blocks, so every screen looks and behaves the same.
//
// Palette (see app/globals.css):
//   primary  slate-800   main actions, active tabs, headers
//   success  green-700   done / pass / complete
//   warning  amber-500   needs attention, offline, not ready
//   danger   red-600     destructive actions, fail, errors
// Touch targets are at least 44px tall (48px for main actions).
// -------------------------------------------------------
import { Dialog } from '@headlessui/react'
import { Loader2, X } from 'lucide-react'
import type { ButtonHTMLAttributes, ReactNode } from 'react'

export type ButtonVariant = 'primary' | 'success' | 'danger' | 'warning' | 'secondary' | 'ghost'

const VARIANTS: Record<ButtonVariant, string> = {
  primary: 'bg-slate-800 text-white active:bg-slate-900 disabled:bg-slate-300 disabled:text-slate-600',
  success: 'bg-green-700 text-white active:bg-green-800 disabled:bg-slate-300 disabled:text-slate-600',
  danger: 'bg-red-600 text-white active:bg-red-700 disabled:bg-slate-300 disabled:text-slate-600',
  warning: 'bg-amber-500 text-black active:bg-amber-600 disabled:bg-slate-300 disabled:text-slate-600',
  secondary: 'border border-slate-300 bg-white text-slate-800 active:bg-slate-100 disabled:text-slate-400',
  ghost: 'bg-transparent text-slate-800 active:bg-slate-100 disabled:text-slate-400',
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant
  size?: 'md' | 'lg'
  loading?: boolean
  block?: boolean
}

export function Button({ variant = 'primary', size = 'md', loading = false, block = false, className = '', children, disabled, type = 'button', ...rest }: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 font-semibold transition disabled:cursor-not-allowed ${
        size === 'lg' ? 'min-h-12 text-base' : 'min-h-11 text-sm'
      } ${block ? 'w-full' : ''} ${VARIANTS[variant]} ${className}`}
      {...rest}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
      {children}
    </button>
  )
}

/** Icon-only button: always 44x44 and always labelled for screen readers. */
export function IconButton({ label, className = '', children, type = 'button', ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl transition active:bg-black/10 disabled:opacity-40 ${className}`}
      {...rest}
    >
      {children}
    </button>
  )
}

type ConfirmDialogProps = {
  open: boolean
  title: string
  children?: ReactNode
  confirmLabel?: string
  cancelLabel?: string
  tone?: 'primary' | 'danger' | 'success' | 'warning'
  busy?: boolean
  confirmDisabled?: boolean
  onConfirm: () => void
  onCancel: () => void
  /** optional third action, e.g. "Save" next to "Discard" */
  extraAction?: { label: string; onClick: () => void; variant?: ButtonVariant }
}

/** The one confirmation dialog used across the app. */
export function ConfirmDialog({
  open, title, children, confirmLabel = 'Confirm', cancelLabel = 'Cancel', tone = 'primary',
  busy = false, confirmDisabled = false, onConfirm, onCancel, extraAction,
}: ConfirmDialogProps) {
  return (
    <Dialog open={open} onClose={() => !busy && onCancel()} className="relative z-[90]">
      <div className="fixed inset-0 bg-black/40" aria-hidden />
      <div className="fixed inset-0 flex items-end justify-center p-3 sm:items-center">
        <Dialog.Panel className="w-full max-w-sm rounded-2xl bg-white p-5 text-slate-900 shadow-xl">
          <div className="mb-2 flex items-start justify-between gap-2">
            <Dialog.Title className="text-lg font-semibold">{title}</Dialog.Title>
            <IconButton label="Close" onClick={onCancel} disabled={busy} className="-mr-2 -mt-2">
              <X className="h-5 w-5" />
            </IconButton>
          </div>
          {children && <div className="text-sm text-slate-700">{children}</div>}
          <div className="mt-5 flex flex-col gap-2">
            <Button variant={tone} size="lg" block loading={busy} disabled={confirmDisabled} onClick={onConfirm}>
              {confirmLabel}
            </Button>
            {extraAction && (
              <Button variant={extraAction.variant || 'secondary'} size="lg" block disabled={busy} onClick={extraAction.onClick}>
                {extraAction.label}
              </Button>
            )}
            <Button variant="ghost" size="lg" block disabled={busy} onClick={onCancel}>
              {cancelLabel}
            </Button>
          </div>
        </Dialog.Panel>
      </div>
    </Dialog>
  )
}

/** Grey placeholder blocks shown while data loads, instead of a blank screen. */
export function SkeletonCards({ count = 3, className = '' }: { count?: number; className?: string }) {
  return (
    <div className={`space-y-3 ${className}`} aria-busy="true" aria-label="Loading">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="animate-pulse rounded-2xl border border-slate-200 bg-white p-4">
          <div className="mb-3 h-3 w-1/3 rounded bg-slate-200" />
          <div className="mb-2 h-4 w-2/3 rounded bg-slate-200" />
          <div className="h-3 w-1/2 rounded bg-slate-200" />
        </div>
      ))}
    </div>
  )
}

/** Small inline "updating" hint while fresh data comes in behind saved data. */
export function UpdatingHint({ show, label = 'Updating…' }: { show: boolean; label?: string }) {
  if (!show) return null
  return (
    <span className="inline-flex items-center gap-1 text-xs text-slate-500" role="status">
      <Loader2 className="h-3 w-3 animate-spin" aria-hidden /> {label}
    </span>
  )
}

/** Full-screen placeholder while a test report opens (header bar + cards). */
export function ReportLoading({ onBack }: { onBack?: () => void }) {
  return (
    <div className="min-h-[100dvh] bg-slate-100 text-slate-900" aria-busy="true">
      <div className="bg-slate-800 pt-safe text-white">
        <div className="flex min-h-12 items-center justify-between px-3">
          {onBack ? (
            <button type="button" onClick={onBack} className="min-h-12 font-semibold">&lsaquo; Back</button>
          ) : <span />}
          <span className="flex items-center gap-2 text-sm text-slate-200" role="status">
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-slate-400 border-t-white" aria-hidden />
            Opening report...
          </span>
        </div>
      </div>
      <SkeletonCards count={4} className="p-4" />
    </div>
  )
}
