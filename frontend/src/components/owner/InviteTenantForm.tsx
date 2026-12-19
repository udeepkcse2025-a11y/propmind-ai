import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { AlertCircle, Loader2, Send } from 'lucide-react'
import InvitationShareCard from './InvitationShareCard.tsx'
import { useAuth } from '../../context/AuthContext.tsx'
import { useOwnerApiError } from '../../hooks/useOwnerApiError.ts'
import { ApiError, invitationApi, propertyApi, tenantApi } from '../../lib/api.ts'
import {
  INVITATION_LANGUAGE_OPTIONS,
  normalizeIndianPhoneClient,
  type TenantInvitationCreatePayload,
  type TenantInvitationWithLink,
} from '../../types/invitation.ts'
import type { ApartmentUnit, BuildingBlock, Property } from '../../types/property.ts'

interface InviteTenantFormProps {
  isActiveTab: boolean
  properties: Property[]
  isLoadingProperties: boolean
  onCancel: () => void
  onInvited: (invitation: TenantInvitationWithLink) => void
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export default function InviteTenantForm({
  isActiveTab,
  properties,
  isLoadingProperties,
  onCancel,
  onInvited,
}: InviteTenantFormProps) {
  const { token } = useAuth()
  const handleApiError = useOwnerApiError()

  const [tenantName, setTenantName] = useState('')
  const [tenantPhone, setTenantPhone] = useState('')
  const [tenantEmail, setTenantEmail] = useState('')
  const [preferredLanguage, setPreferredLanguage] = useState('en')
  const [selectedPropertyId, setSelectedPropertyId] = useState('')
  const [selectedUnitId, setSelectedUnitId] = useState('')
  const [rentAmount, setRentAmount] = useState('')
  const [leaseStartDate, setLeaseStartDate] = useState('')
  const [leaseEndDate, setLeaseEndDate] = useState('')

  const [blocks, setBlocks] = useState<BuildingBlock[]>([])
  const [availableUnits, setAvailableUnits] = useState<ApartmentUnit[]>([])
  const [isLoadingUnits, setIsLoadingUnits] = useState(false)

  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [createdInvitation, setCreatedInvitation] =
    useState<TenantInvitationWithLink | null>(null)

  useEffect(() => {
    if (!selectedPropertyId && properties.length > 0) {
      setSelectedPropertyId(properties[0].id)
    }
  }, [properties, selectedPropertyId])

  useEffect(() => {
    if (!isActiveTab || !token || !selectedPropertyId) {
      setBlocks([])
      setAvailableUnits([])
      setSelectedUnitId('')
      return
    }

    let cancelled = false
    setIsLoadingUnits(true)
    setSelectedUnitId('')
    setErrorMessage(null)

    Promise.all([
      propertyApi.getDetail(token, selectedPropertyId),
      tenantApi.listTenants(token, {
        property_id: selectedPropertyId,
        active_only: true,
      }),
    ])
      .then(([detail, activeTenants]) => {
        if (cancelled) return
        const occupiedUnitIds = new Set(
          activeTenants.map((t) => t.assigned_unit.unit_id),
        )
        const freeUnits = detail.units.filter(
          (unit) => !occupiedUnitIds.has(unit.id),
        )
        setBlocks(detail.blocks)
        setAvailableUnits(freeUnits)
        if (freeUnits.length > 0) {
          setSelectedUnitId(freeUnits[0].id)
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setErrorMessage(
            handleApiError(error, 'Failed to load available units for this property.'),
          )
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoadingUnits(false)
      })

    return () => {
      cancelled = true
    }
  }, [handleApiError, isActiveTab, selectedPropertyId, token])

  const blockNameById = new Map(blocks.map((b) => [b.id, b.block_name]))

  function clearFieldError(field: string) {
    if (fieldErrors[field]) {
      setFieldErrors((prev) => ({ ...prev, [field]: '' }))
    }
  }

  function validate(): boolean {
    const errors: Record<string, string> = {}

    if (tenantName.trim().length < 2) {
      errors.tenant_name = 'Tenant name must be at least 2 characters.'
    }

    const normalized = normalizeIndianPhoneClient(tenantPhone)
    if (!normalized) {
      errors.tenant_phone =
        'Enter a valid 10-digit Indian mobile number (e.g., 9876543210 or +919876543210).'
    }

    const trimmedEmail = tenantEmail.trim()
    if (trimmedEmail && !EMAIL_PATTERN.test(trimmedEmail)) {
      errors.tenant_email = 'Enter a valid email address or leave blank.'
    }

    if (!selectedPropertyId) {
      errors.property_id = 'Select a property.'
    }

    if (!selectedUnitId) {
      errors.unit_id = 'Select an available apartment unit.'
    }

    if (rentAmount.trim()) {
      const parsedRent = Number(rentAmount)
      if (Number.isNaN(parsedRent) || parsedRent < 0) {
        errors.rent_amount = 'Rent amount must be a non-negative number.'
      }
    }

    if (leaseStartDate && leaseEndDate && leaseEndDate < leaseStartDate) {
      errors.lease_end_date = 'Lease end date cannot be earlier than lease start date.'
    }

    setFieldErrors(errors)
    return Object.keys(errors).length === 0
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!token || isSubmitting) return
    setErrorMessage(null)

    if (!validate()) return

    const normalizedPhone = normalizeIndianPhoneClient(tenantPhone)!
    const payload: TenantInvitationCreatePayload = {
      tenant_name: tenantName.trim(),
      tenant_phone: normalizedPhone,
      tenant_email: tenantEmail.trim().toLowerCase() || null,
      property_id: selectedPropertyId,
      unit_id: selectedUnitId,
      preferred_language: preferredLanguage,
      rent_amount: rentAmount.trim() ? Number(rentAmount) : null,
      lease_start_date: leaseStartDate || null,
      lease_end_date: leaseEndDate || null,
    }

    setIsSubmitting(true)
    try {
      const created = await invitationApi.create(token, payload)
      setCreatedInvitation(created)
      onInvited(created)
    } catch (error) {
      if (error instanceof ApiError) {
        setErrorMessage(handleApiError(error, error.message))
        if (error.fieldErrors) setFieldErrors(error.fieldErrors)
      } else {
        setErrorMessage('Could not create invitation. Please try again.')
      }
    } finally {
      setIsSubmitting(false)
    }
  }

  const inputClass = (field: string) =>
    `w-full rounded-xl border bg-slate-50/60 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:bg-white focus:outline-none focus:ring-2 ${
      fieldErrors[field]
        ? 'border-red-300 focus:border-red-500 focus:ring-red-500/20'
        : 'border-slate-300 focus:border-blue-600 focus:ring-blue-600/20'
    }`

  if (createdInvitation) {
    return (
      <div className="p-6">
        <InvitationShareCard
          invitation={createdInvitation}
          heading="Tenant Invitation Created"
          onDone={onCancel}
          doneLabel="Close"
        />
      </div>
    )
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4 p-6">
      {errorMessage && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-700"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
          <span>{errorMessage}</span>
        </div>
      )}

      <p className="rounded-xl border border-blue-100 bg-blue-50/70 px-3.5 py-2.5 text-xs leading-relaxed text-navy-900">
        Create a secure, 7-day single-use invitation link. The resident will
        verify their phone number via OTP and choose their own password — no
        passwords are ever generated or exposed to you.
      </p>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label
            htmlFor="invite-tenant-name"
            className="mb-1.5 block text-sm font-medium text-navy-900"
          >
            Tenant name
          </label>
          <input
            id="invite-tenant-name"
            type="text"
            value={tenantName}
            onChange={(e) => {
              setTenantName(e.target.value)
              clearFieldError('tenant_name')
            }}
            placeholder="Karthik Raj"
            className={inputClass('tenant_name')}
          />
          {fieldErrors.tenant_name && (
            <p className="mt-1 text-xs font-medium text-red-600">
              {fieldErrors.tenant_name}
            </p>
          )}
        </div>

        <div>
          <label
            htmlFor="invite-tenant-phone"
            className="mb-1.5 block text-sm font-medium text-navy-900"
          >
            Indian mobile number
          </label>
          <input
            id="invite-tenant-phone"
            type="tel"
            value={tenantPhone}
            onChange={(e) => {
              setTenantPhone(e.target.value)
              clearFieldError('tenant_phone')
            }}
            placeholder="+91 98765 43210"
            className={inputClass('tenant_phone')}
          />
          {fieldErrors.tenant_phone && (
            <p className="mt-1 text-xs font-medium text-red-600">
              {fieldErrors.tenant_phone}
            </p>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label
            htmlFor="invite-tenant-email"
            className="mb-1.5 block text-sm font-medium text-navy-900"
          >
            Email address{' '}
            <span className="text-xs font-normal text-slate-400">(optional)</span>
          </label>
          <input
            id="invite-tenant-email"
            type="email"
            value={tenantEmail}
            onChange={(e) => {
              setTenantEmail(e.target.value)
              clearFieldError('tenant_email')
            }}
            placeholder="resident@example.com"
            className={inputClass('tenant_email')}
          />
          {fieldErrors.tenant_email && (
            <p className="mt-1 text-xs font-medium text-red-600">
              {fieldErrors.tenant_email}
            </p>
          )}
        </div>

        <div>
          <label
            htmlFor="invite-language"
            className="mb-1.5 block text-sm font-medium text-navy-900"
          >
            Preferred language
          </label>
          <select
            id="invite-language"
            value={preferredLanguage}
            onChange={(e) => setPreferredLanguage(e.target.value)}
            className={inputClass('preferred_language')}
          >
            {INVITATION_LANGUAGE_OPTIONS.map((lang) => (
              <option key={lang.code} value={lang.code}>
                {lang.label} ({lang.nativeLabel})
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label
            htmlFor="invite-property"
            className="mb-1.5 block text-sm font-medium text-navy-900"
          >
            Property
          </label>
          <select
            id="invite-property"
            value={selectedPropertyId}
            disabled={isLoadingProperties || properties.length === 0}
            onChange={(e) => {
              setSelectedPropertyId(e.target.value)
              clearFieldError('property_id')
              clearFieldError('unit_id')
            }}
            className={inputClass('property_id')}
          >
            {properties.length === 0 ? (
              <option value="">
                {isLoadingProperties ? 'Loading properties…' : 'No properties available'}
              </option>
            ) : (
              properties.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.property_name} — {p.city}
                </option>
              ))
            )}
          </select>
          {fieldErrors.property_id && (
            <p className="mt-1 text-xs font-medium text-red-600">
              {fieldErrors.property_id}
            </p>
          )}
        </div>

        <div>
          <label
            htmlFor="invite-unit"
            className="mb-1.5 block text-sm font-medium text-navy-900"
          >
            Available apartment unit
          </label>
          <select
            id="invite-unit"
            value={selectedUnitId}
            disabled={isLoadingUnits || availableUnits.length === 0}
            onChange={(e) => {
              setSelectedUnitId(e.target.value)
              clearFieldError('unit_id')
            }}
            className={inputClass('unit_id')}
          >
            {isLoadingUnits ? (
              <option value="">Loading available units…</option>
            ) : availableUnits.length === 0 ? (
              <option value="">No available units in this property</option>
            ) : (
              availableUnits.map((unit) => {
                const blockLabel = unit.block_id
                  ? blockNameById.get(unit.block_id)
                  : null
                return (
                  <option key={unit.id} value={unit.id}>
                    {blockLabel ? `${blockLabel} · ` : ''}Unit {unit.unit_number} (Floor{' '}
                    {unit.floor_number})
                  </option>
                )
              })
            )}
          </select>
          {fieldErrors.unit_id && (
            <p className="mt-1 text-xs font-medium text-red-600">
              {fieldErrors.unit_id}
            </p>
          )}
        </div>
      </div>

      {/* Optional Rent & Lease Dates */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div>
          <label
            htmlFor="invite-rent"
            className="mb-1.5 block text-sm font-medium text-navy-900"
          >
            Monthly rent{' '}
            <span className="text-xs font-normal text-slate-400">(optional)</span>
          </label>
          <input
            id="invite-rent"
            type="number"
            min="0"
            step="0.01"
            value={rentAmount}
            onChange={(e) => {
              setRentAmount(e.target.value)
              clearFieldError('rent_amount')
            }}
            placeholder="18500"
            className={inputClass('rent_amount')}
          />
          {fieldErrors.rent_amount && (
            <p className="mt-1 text-xs font-medium text-red-600">
              {fieldErrors.rent_amount}
            </p>
          )}
        </div>

        <div>
          <label
            htmlFor="invite-lease-start"
            className="mb-1.5 block text-sm font-medium text-navy-900"
          >
            Lease start{' '}
            <span className="text-xs font-normal text-slate-400">(optional)</span>
          </label>
          <input
            id="invite-lease-start"
            type="date"
            value={leaseStartDate}
            onChange={(e) => {
              setLeaseStartDate(e.target.value)
              clearFieldError('lease_end_date')
            }}
            className={inputClass('lease_start_date')}
          />
        </div>

        <div>
          <label
            htmlFor="invite-lease-end"
            className="mb-1.5 block text-sm font-medium text-navy-900"
          >
            Lease end{' '}
            <span className="text-xs font-normal text-slate-400">(optional)</span>
          </label>
          <input
            id="invite-lease-end"
            type="date"
            min={leaseStartDate || undefined}
            value={leaseEndDate}
            onChange={(e) => {
              setLeaseEndDate(e.target.value)
              clearFieldError('lease_end_date')
            }}
            className={inputClass('lease_end_date')}
          />
          {fieldErrors.lease_end_date && (
            <p className="mt-1 text-xs font-medium text-red-600">
              {fieldErrors.lease_end_date}
            </p>
          )}
        </div>
      </div>

      <div className="flex flex-col-reverse gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:items-center sm:justify-end sm:gap-3">
        <button
          type="button"
          onClick={onCancel}
          disabled={isSubmitting}
          className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-navy-900 hover:bg-slate-50"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={
            isSubmitting ||
            isLoadingProperties ||
            isLoadingUnits ||
            availableUnits.length === 0
          }
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-navy-900 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-navy-800 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isSubmitting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Creating Invitation…
            </>
          ) : (
            <>
              <Send className="h-4 w-4" />
              Create Invitation
            </>
          )}
        </button>
      </div>
    </form>
  )
}
