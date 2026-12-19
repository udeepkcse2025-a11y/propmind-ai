import { useEffect, useState } from 'react'
import {
  AlertCircle,
  AlertTriangle,
  Building2,
  Calendar,
  DoorOpen,
  Loader2,
  LogOut,
  X,
} from 'lucide-react'
import type { TenantDetail } from '../../types/tenant.ts'

interface ConfirmMoveOutModalProps {
  isOpen: boolean
  tenant: TenantDetail
  isSubmitting: boolean
  errorMessage: string | null
  onCancel: () => void
  onConfirm: (moveOutDate?: string) => void
}

function getTodayIsoDate(): string {
  const now = new Date()
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export default function ConfirmMoveOutModal({
  isOpen,
  tenant,
  isSubmitting,
  errorMessage,
  onCancel,
  onConfirm,
}: ConfirmMoveOutModalProps) {
  const [moveOutDate, setMoveOutDate] = useState('')
  const [validationError, setValidationError] = useState<string | null>(null)

  useEffect(() => {
    if (isOpen) {
      setMoveOutDate('')
      setValidationError(null)
    }
  }, [isOpen])

  if (!isOpen) return null

  const unit = tenant.assigned_unit
  const moveInDate = unit.move_in_date
  const todayIso = getTodayIsoDate()

  function handleConfirm() {
    if (isSubmitting) return
    setValidationError(null)

    const trimmed = moveOutDate.trim()
    if (trimmed) {
      if (moveInDate && trimmed < moveInDate) {
        setValidationError(
          `Move-out date cannot be earlier than the move-in date (${moveInDate}).`,
        )
        return
      }
      onConfirm(trimmed)
      return
    }

    if (moveInDate && todayIso < moveInDate) {
      setValidationError(
        `This tenant has a future move-in date (${moveInDate}). Please specify a move-out date on or after ${moveInDate}.`,
      )
      return
    }

    onConfirm(undefined)
  }

  const displayedError = validationError || errorMessage

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-move-out-title"
    >
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-6 py-4">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600 ring-1 ring-amber-200">
              <AlertTriangle className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h2
                id="confirm-move-out-title"
                className="text-base font-bold text-navy-900"
              >
                Move Out Tenant
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Confirm ending this tenant&apos;s active apartment assignment.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onCancel}
            disabled={isSubmitting}
            aria-label="Close move-out dialog"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-navy-900 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4 p-6">
          {/* Summary of tenant & unit */}
          <div className="space-y-2.5 rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 text-sm">
            <div className="flex items-start justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Tenant
              </span>
              <span className="text-right font-semibold text-navy-900">
                {tenant.full_name}
              </span>
            </div>

            <div className="flex items-start justify-between gap-2">
              <span className="flex items-center gap-1 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <Building2 className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                Property
              </span>
              <span className="text-right font-medium text-navy-900">
                {unit.property_name}
              </span>
            </div>

            <div className="flex items-start justify-between gap-2">
              <span className="flex items-center gap-1 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <DoorOpen className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                Block &amp; Unit
              </span>
              <span className="text-right font-medium text-navy-900">
                {unit.block_name ? `${unit.block_name} · ` : ''}Unit{' '}
                {unit.unit_number} (
                {unit.floor_number === 0
                  ? 'Ground Floor'
                  : `Floor ${unit.floor_number}`}
                )
              </span>
            </div>

            {moveInDate && (
              <div className="flex items-start justify-between gap-2">
                <span className="flex items-center gap-1 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  <Calendar className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                  Move-in Date
                </span>
                <span className="text-right font-medium text-slate-700">
                  {moveInDate}
                </span>
              </div>
            )}
          </div>

          {/* Preservation & impact explanation */}
          <ul className="space-y-2 rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-xs leading-relaxed text-amber-900">
            <li>
              • The tenant&apos;s active assignment will end and{' '}
              <span className="font-semibold">Unit {unit.unit_number}</span>{' '}
              will become available for a new tenant.
            </li>
            <li>
              • The tenant&apos;s account, assignment record, historical
              complaints, and attachments will be{' '}
              <span className="font-semibold">preserved</span> and will remain
              accessible to you.
            </li>
            <li>
              • The tenant will no longer be able to submit new complaints or
              run Vision AI analysis without an active assignment.
            </li>
          </ul>

          {/* Optional move-out date */}
          <div>
            <label
              htmlFor="move-out-date-input"
              className="mb-1.5 block text-sm font-medium text-navy-900"
            >
              Move-out date{' '}
              <span className="text-xs font-normal text-slate-400">
                (optional · defaults to today)
              </span>
            </label>
            <input
              id="move-out-date-input"
              type="date"
              min={moveInDate ?? undefined}
              disabled={isSubmitting}
              value={moveOutDate}
              onChange={(e) => {
                setMoveOutDate(e.target.value)
                if (validationError) setValidationError(null)
              }}
              className={`w-full rounded-xl border bg-slate-50/60 px-3.5 py-2.5 text-sm text-slate-900 transition-colors focus:bg-white focus:outline-none focus:ring-2 disabled:cursor-not-allowed disabled:opacity-60 ${
                validationError
                  ? 'border-red-300 focus:border-red-500 focus:ring-red-500/20'
                  : 'border-slate-300 focus:border-blue-600 focus:ring-blue-600/20'
              }`}
            />
            {moveInDate && (
              <p className="mt-1 text-[11px] text-slate-500">
                Must be on or after the move-in date ({moveInDate}).
              </p>
            )}
          </div>

          {displayedError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700"
            >
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0 text-red-600"
                aria-hidden="true"
              />
              <span>{displayedError}</span>
            </div>
          )}

          {/* Actions */}
          <div className="flex flex-col-reverse gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:items-center sm:justify-end sm:gap-3">
            <button
              type="button"
              onClick={onCancel}
              disabled={isSubmitting}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-navy-900 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              disabled={isSubmitting}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-amber-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-amber-700 disabled:cursor-not-allowed disabled:opacity-65"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Moving Out…
                </>
              ) : (
                <>
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                  Confirm Move Out
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
