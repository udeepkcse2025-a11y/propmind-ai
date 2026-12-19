import { useEffect, useState } from 'react'
import { UserPlus, Users, X } from 'lucide-react'
import ExistingTenantReassignForm from './ExistingTenantReassignForm.tsx'
import InviteTenantForm from './InviteTenantForm.tsx'
import { useAuth } from '../../context/AuthContext.tsx'
import { useOwnerApiError } from '../../hooks/useOwnerApiError.ts'
import { propertyApi } from '../../lib/api.ts'
import type { TenantInvitationWithLink } from '../../types/invitation.ts'
import type { Property } from '../../types/property.ts'
import type { TenantReassignResponse } from '../../types/tenant.ts'

type ModalMode = 'invite' | 'existing'

interface AddTenantModalProps {
  isOpen: boolean
  initialMode?: ModalMode
  initialTenantId?: string
  onClose: () => void
  onInvited?: (invitation: TenantInvitationWithLink) => void
  onReassigned?: (response: TenantReassignResponse) => void
}

export default function AddTenantModal({
  isOpen,
  initialMode = 'invite',
  initialTenantId,
  onClose,
  onInvited,
  onReassigned,
}: AddTenantModalProps) {
  const { token } = useAuth()
  const handleApiError = useOwnerApiError()

  const [mode, setMode] = useState<ModalMode>(initialMode)
  const [properties, setProperties] = useState<Property[]>([])
  const [isLoadingProperties, setIsLoadingProperties] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)

  useEffect(() => {
    if (!isOpen) return
    setMode(initialMode)
    if (!token) return

    let cancelled = false
    setIsLoadingProperties(true)
    setLoadError(null)

    propertyApi
      .list(token)
      .then((list) => {
        if (!cancelled) setProperties(list)
      })
      .catch((error) => {
        if (!cancelled) {
          setLoadError(handleApiError(error, 'Failed to load properties.'))
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoadingProperties(false)
      })

    return () => {
      cancelled = true
    }
  }, [handleApiError, initialMode, isOpen, token])

  if (!isOpen) return null

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-tenant-modal-title"
    >
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-white px-6 py-4">
          <div>
            <h2
              id="add-tenant-modal-title"
              className="text-lg font-bold tracking-tight text-navy-900"
            >
              {mode === 'existing'
                ? 'Existing Tenant / Transfer Unit'
                : 'Invite New Tenant'}
            </h2>
            <p className="text-xs text-slate-500">
              {mode === 'existing'
                ? 'Reassign a moved-out resident or transfer an active tenant without creating a duplicate account.'
                : 'Send a secure 7-day WhatsApp invitation link with phone OTP verification.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-navy-900"
            aria-label="Close modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Mode Switcher */}
        <div className="border-b border-slate-100 bg-slate-50/70 px-6 py-3">
          <div
            role="tablist"
            aria-label="Tenant onboarding mode"
            className="grid grid-cols-1 gap-1.5 rounded-xl bg-slate-200/70 p-1 sm:grid-cols-2"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'invite'}
              onClick={() => setMode('invite')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-all ${
                mode === 'invite'
                  ? 'bg-white text-navy-900 shadow-xs'
                  : 'text-slate-600 hover:text-navy-900'
              }`}
            >
              <UserPlus className="h-3.5 w-3.5" />
              Invite New Tenant
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'existing'}
              onClick={() => setMode('existing')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-all ${
                mode === 'existing'
                  ? 'bg-white text-navy-900 shadow-xs'
                  : 'text-slate-600 hover:text-navy-900'
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              Existing Tenant / Transfer Unit
            </button>
          </div>
        </div>

        {loadError && (
          <div
            role="alert"
            className="mx-6 mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-700"
          >
            {loadError}
          </div>
        )}

        {mode === 'invite' ? (
          <InviteTenantForm
            isActiveTab={isOpen && mode === 'invite'}
            properties={properties}
            isLoadingProperties={isLoadingProperties}
            onCancel={onClose}
            onInvited={(invitation) => onInvited?.(invitation)}
          />
        ) : (
          <ExistingTenantReassignForm
            isActiveTab={isOpen && mode === 'existing'}
            properties={properties}
            isLoadingProperties={isLoadingProperties}
            initialTenantId={initialTenantId}
            onCancel={onClose}
            onReassigned={(response) => {
              if (onReassigned) {
                onReassigned(response)
              } else {
                onClose()
              }
            }}
          />
        )}
      </div>
    </div>
  )
}
