import { useCallback, useEffect, useState } from 'react'
import {
  AlertCircle,
  Ban,
  Building2,
  Globe2,
  Loader2,
  MailCheck,
  RefreshCw,
  X,
} from 'lucide-react'
import InvitationShareCard from './InvitationShareCard.tsx'
import { useAuth } from '../../context/AuthContext.tsx'
import { useOwnerApiError } from '../../hooks/useOwnerApiError.ts'
import { ApiError, invitationApi } from '../../lib/api.ts'
import {
  INVITATION_STATUS_OPTIONS,
  maskPhoneForDisplay,
  type InvitationStatus,
  type TenantInvitation,
  type TenantInvitationWithLink,
} from '../../types/invitation.ts'
import type { Property } from '../../types/property.ts'

interface InvitationsSectionProps {
  properties: Property[]
  refreshSignal: number
  onChanged?: () => void
}

function formatDateShort(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  })
}

function statusBadgeClass(status: InvitationStatus): string {
  switch (status) {
    case 'INVITED':
      return 'border-blue-200 bg-blue-50 text-blue-700'
    case 'ACTIVE':
      return 'border-emerald-200 bg-emerald-50 text-emerald-700'
    case 'EXPIRED':
      return 'border-amber-200 bg-amber-50 text-amber-800'
    case 'REVOKED':
    case 'CANCELLED':
      return 'border-slate-300 bg-slate-100 text-slate-600'
  }
}

export default function InvitationsSection({
  properties,
  refreshSignal,
  onChanged,
}: InvitationsSectionProps) {
  const { token } = useAuth()
  const handleApiError = useOwnerApiError()

  const [invitations, setInvitations] = useState<TenantInvitation[]>([])
  const [statusFilter, setStatusFilter] = useState<'' | InvitationStatus>('')
  const [propertyFilter, setPropertyFilter] = useState('')
  const [isLoading, setIsLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  // Newly generated one-time link from Resend (never stored persistently)
  const [resentInvitation, setResentInvitation] =
    useState<TenantInvitationWithLink | null>(null)
  const [cancelTarget, setCancelTarget] = useState<TenantInvitation | null>(null)

  const loadInvitations = useCallback(async () => {
    if (!token) return
    setIsLoading(true)
    setErrorMessage(null)
    try {
      const list = await invitationApi.list(token, {
        status: statusFilter || undefined,
        property_id: propertyFilter || undefined,
      })
      setInvitations(list)
    } catch (error) {
      setErrorMessage(
        handleApiError(error, 'Failed to load tenant invitations.'),
      )
    } finally {
      setIsLoading(false)
    }
  }, [handleApiError, propertyFilter, statusFilter, token])

  useEffect(() => {
    loadInvitations()
  }, [loadInvitations, refreshSignal])

  async function handleResend(invitation: TenantInvitation) {
    if (!token || busyId) return
    setBusyId(invitation.id)
    setErrorMessage(null)
    try {
      const result = await invitationApi.resend(token, invitation.id)
      setResentInvitation(result)
      await loadInvitations()
      onChanged?.()
    } catch (error) {
      if (error instanceof ApiError) {
        setErrorMessage(handleApiError(error, error.message))
      } else {
        setErrorMessage('Could not resend invitation. Please try again.')
      }
    } finally {
      setBusyId(null)
    }
  }

  async function handleConfirmCancel() {
    if (!token || !cancelTarget || busyId) return
    setBusyId(cancelTarget.id)
    setErrorMessage(null)
    try {
      await invitationApi.cancel(token, cancelTarget.id)
      setCancelTarget(null)
      await loadInvitations()
      onChanged?.()
    } catch (error) {
      if (error instanceof ApiError) {
        setErrorMessage(handleApiError(error, error.message))
      } else {
        setErrorMessage('Could not cancel invitation. Please try again.')
      }
    } finally {
      setBusyId(null)
    }
  }

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs">
      <div className="flex flex-col gap-3 border-b border-slate-100 px-6 py-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-base font-bold text-navy-900">
            <MailCheck className="h-4 w-4 text-blue-600" />
            Pending &amp; Past Invitations
          </h2>
          <p className="text-xs text-slate-500">
            Track 7-day WhatsApp invitation links. Resending invalidates the
            previous link immediately.
          </p>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <select
            aria-label="Filter invitations by property"
            value={propertyFilter}
            onChange={(e) => setPropertyFilter(e.target.value)}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
          >
            <option value="">All properties</option>
            {properties.map((p) => (
              <option key={p.id} value={p.id}>
                {p.property_name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter invitations by status"
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as '' | InvitationStatus)
            }
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
          >
            {INVITATION_STATUS_OPTIONS.map((opt) => (
              <option key={opt.value || 'all'} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {errorMessage && (
        <div
          role="alert"
          className="m-5 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
          <span className="flex-1">{errorMessage}</span>
          <button
            type="button"
            onClick={loadInvitations}
            className="text-xs font-semibold underline hover:text-red-900"
          >
            Retry
          </button>
        </div>
      )}

      {isLoading ? (
        <div className="flex items-center justify-center gap-2 px-6 py-14 text-sm text-slate-500">
          <Loader2 className="h-5 w-5 animate-spin text-blue-600" />
          Loading invitations…
        </div>
      ) : invitations.length === 0 ? (
        <div className="px-6 py-12 text-center text-sm text-slate-500">
          No invitations found matching the current filter.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[780px] text-left text-sm">
            <thead className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-6 py-3">Invited Tenant</th>
                <th className="px-6 py-3">Property &amp; Unit</th>
                <th className="px-6 py-3">Lang</th>
                <th className="px-6 py-3">Status</th>
                <th className="px-6 py-3">Created / Expires</th>
                <th className="px-6 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {invitations.map((inv) => {
                const canResend =
                  inv.invitation_status === 'INVITED' ||
                  inv.invitation_status === 'EXPIRED' ||
                  inv.invitation_status === 'REVOKED'
                const canCancel =
                  inv.invitation_status === 'INVITED' ||
                  inv.invitation_status === 'EXPIRED' ||
                  inv.invitation_status === 'REVOKED'
                const isRowBusy = busyId === inv.id

                return (
                  <tr
                    key={inv.id}
                    className="transition-colors hover:bg-slate-50/70"
                  >
                    <td className="px-6 py-4">
                      <p className="font-semibold text-navy-900">
                        {inv.tenant_name}
                      </p>
                      <p className="font-mono text-xs text-slate-500">
                        {maskPhoneForDisplay(inv.tenant_phone)}
                      </p>
                    </td>
                    <td className="px-6 py-4">
                      <p className="flex items-center gap-1.5 font-medium text-navy-900">
                        <Building2 className="h-3.5 w-3.5 text-slate-400" />
                        {inv.property_name}
                      </p>
                      <p className="text-xs text-slate-500">
                        {inv.block_name ? `${inv.block_name} · ` : ''}Unit{' '}
                        {inv.unit_number}
                      </p>
                    </td>
                    <td className="px-6 py-4">
                      <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-xs font-semibold uppercase text-slate-700">
                        <Globe2 className="h-3 w-3 text-blue-600" />
                        {inv.preferred_language}
                      </span>
                    </td>
                    <td className="px-6 py-4">
                      <span
                        className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold ${statusBadgeClass(inv.invitation_status)}`}
                      >
                        {inv.invitation_status}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-xs text-slate-600">
                      <p>Created: {formatDateShort(inv.created_at)}</p>
                      <p className="text-slate-500">
                        Expires: {formatDateShort(inv.expires_at)}
                      </p>
                    </td>
                    <td className="px-6 py-4 text-right">
                      <div className="inline-flex items-center gap-2">
                        {canResend && (
                          <button
                            type="button"
                            disabled={Boolean(busyId)}
                            onClick={() => handleResend(inv)}
                            className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {isRowBusy ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <RefreshCw className="h-3.5 w-3.5" />
                            )}
                            {inv.invitation_status === 'INVITED'
                              ? 'Resend / Share'
                              : 'Resend'}
                          </button>
                        )}
                        {canCancel && (
                          <button
                            type="button"
                            disabled={Boolean(busyId)}
                            onClick={() => setCancelTarget(inv)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:border-red-200 hover:bg-red-50 hover:text-red-700 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <Ban className="h-3.5 w-3.5" />
                            Cancel
                          </button>
                        )}
                        {!canResend && !canCancel && (
                          <span className="text-xs text-slate-400">—</span>
                        )}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Resend Share Modal (one-time new link) */}
      {resentInvitation && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="resent-invite-modal-title"
        >
          <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
              <h3
                id="resent-invite-modal-title"
                className="text-base font-bold text-navy-900"
              >
                New Invitation Link Ready
              </h3>
              <button
                type="button"
                onClick={() => setResentInvitation(null)}
                aria-label="Close share dialog"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-navy-900"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="p-6">
              <InvitationShareCard
                invitation={resentInvitation}
                heading="Previous link revoked — new 7-day link issued"
                onDone={() => setResentInvitation(null)}
                doneLabel="Done"
              />
            </div>
          </div>
        </div>
      )}

      {/* Cancel Confirmation Modal */}
      {cancelTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="cancel-invite-modal-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
            <h3
              id="cancel-invite-modal-title"
              className="text-base font-bold text-navy-900"
            >
              Cancel Invitation?
            </h3>
            <p className="mt-2 text-sm text-slate-600">
              Cancel the invitation for{' '}
              <span className="font-semibold text-navy-900">
                {cancelTarget.tenant_name}
              </span>{' '}
              (Unit {cancelTarget.unit_number})? The invitation link will be
              invalidated immediately.
            </p>
            <div className="mt-6 flex items-center justify-end gap-3">
              <button
                type="button"
                disabled={Boolean(busyId)}
                onClick={() => setCancelTarget(null)}
                className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-navy-900 hover:bg-slate-50"
              >
                Keep
              </button>
              <button
                type="button"
                disabled={Boolean(busyId)}
                onClick={handleConfirmCancel}
                className="inline-flex items-center gap-2 rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {busyId === cancelTarget.id && (
                  <Loader2 className="h-4 w-4 animate-spin" />
                )}
                Cancel Invitation
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
