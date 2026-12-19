import { useEffect, useMemo, useState } from 'react'
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Building2,
  Calendar,
  Check,
  DoorOpen,
  Globe2,
  Loader2,
  Search,
} from 'lucide-react'
import { useAuth } from '../../context/AuthContext.tsx'
import { useOwnerApiError } from '../../hooks/useOwnerApiError.ts'
import { ApiError, propertyApi, tenantApi } from '../../lib/api.ts'
import type { ApartmentUnit, BuildingBlock, Property } from '../../types/property.ts'
import type {
  TenantReassignResponse,
  TenantSummary,
} from '../../types/tenant.ts'

interface ExistingTenantReassignFormProps {
  isActiveTab: boolean
  properties: Property[]
  isLoadingProperties: boolean
  initialTenantId?: string
  onCancel: () => void
  onReassigned: (response: TenantReassignResponse) => void
}

function getTodayIsoDate(): string {
  const now = new Date()
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

/** Deduplicate assignment rows returned by GET /api/tenants?active_only=false.
 *
 * Prefers the tenant's active assignment if one exists; otherwise picks the
 * most recent inactive assignment (move_out_date desc, then created_at order).
 */
function deduplicateTenants(rows: TenantSummary[]): TenantSummary[] {
  const byId = new Map<string, TenantSummary>()

  for (const row of rows) {
    const existing = byId.get(row.id)
    if (!existing) {
      byId.set(row.id, row)
      continue
    }
    if (row.assigned_unit.assignment_active && !existing.assigned_unit.assignment_active) {
      byId.set(row.id, row)
      continue
    }
    if (
      !row.assigned_unit.assignment_active &&
      !existing.assigned_unit.assignment_active
    ) {
      const rowOut = row.assigned_unit.move_out_date ?? ''
      const exOut = existing.assigned_unit.move_out_date ?? ''
      if (rowOut > exOut) {
        byId.set(row.id, row)
      }
    }
  }

  return Array.from(byId.values()).sort((a, b) =>
    a.full_name.localeCompare(b.full_name),
  )
}

export default function ExistingTenantReassignForm({
  isActiveTab,
  properties,
  isLoadingProperties,
  initialTenantId,
  onCancel,
  onReassigned,
}: ExistingTenantReassignFormProps) {
  const { token } = useAuth()
  const handleApiError = useOwnerApiError()

  const [knownTenants, setKnownTenants] = useState<TenantSummary[]>([])
  const [isLoadingTenants, setIsLoadingTenants] = useState(false)
  const [tenantLoadError, setTenantLoadError] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedTenantId, setSelectedTenantId] = useState(initialTenantId ?? '')

  // Target property / unit selection
  const [targetPropertyId, setTargetPropertyId] = useState('')
  const [blocks, setBlocks] = useState<BuildingBlock[]>([])
  const [availableUnits, setAvailableUnits] = useState<ApartmentUnit[]>([])
  const [targetUnitId, setTargetUnitId] = useState('')
  const [isLoadingUnits, setIsLoadingUnits] = useState(false)
  const [unitLoadError, setUnitLoadError] = useState<string | null>(null)
  const [moveInDate, setMoveInDate] = useState('')

  // Two-step confirmation & submission
  const [isConfirmStep, setIsConfirmStep] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})

  // Load owner-authorized tenant history once when tab opens
  useEffect(() => {
    if (!isActiveTab || !token) return
    let cancelled = false
    setIsLoadingTenants(true)
    setTenantLoadError(null)

    tenantApi
      .listTenants(token, { active_only: false })
      .then((rows) => {
        if (cancelled) return
        const unique = deduplicateTenants(rows)
        setKnownTenants(unique)
        if (initialTenantId && unique.some((t) => t.id === initialTenantId)) {
          setSelectedTenantId(initialTenantId)
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setTenantLoadError(
            handleApiError(error, 'Failed to load existing tenant records.'),
          )
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoadingTenants(false)
      })

    return () => {
      cancelled = true
    }
  }, [handleApiError, initialTenantId, isActiveTab, token])

  // Default target property when properties load
  useEffect(() => {
    if (!targetPropertyId && properties.length > 0) {
      setTargetPropertyId(properties[0].id)
    }
  }, [properties, targetPropertyId])

  const selectedTenant = useMemo(
    () => knownTenants.find((t) => t.id === selectedTenantId) ?? null,
    [knownTenants, selectedTenantId],
  )

  const currentUnitIdIfActive = selectedTenant?.assigned_unit.assignment_active
    ? selectedTenant.assigned_unit.unit_id
    : null

  // Refresh available units whenever target property or selected tenant changes
  useEffect(() => {
    if (!isActiveTab || !token || !targetPropertyId) {
      setBlocks([])
      setAvailableUnits([])
      setTargetUnitId('')
      return
    }

    let cancelled = false
    setIsLoadingUnits(true)
    setUnitLoadError(null)
    setTargetUnitId('')

    Promise.all([
      propertyApi.getDetail(token, targetPropertyId),
      tenantApi.listTenants(token, {
        property_id: targetPropertyId,
        active_only: true,
      }),
    ])
      .then(([detail, activeTenants]) => {
        if (cancelled) return
        const occupiedIds = new Set(
          activeTenants.map((tenant) => tenant.assigned_unit.unit_id),
        )
        const eligibleUnits = detail.units.filter(
          (unit) =>
            !occupiedIds.has(unit.id) && unit.id !== currentUnitIdIfActive,
        )
        setBlocks(detail.blocks)
        setAvailableUnits(eligibleUnits)
        if (eligibleUnits.length > 0) {
          setTargetUnitId(eligibleUnits[0].id)
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setUnitLoadError(
            handleApiError(
              error,
              'Failed to load available units for the selected property.',
            ),
          )
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoadingUnits(false)
      })

    return () => {
      cancelled = true
    }
  }, [currentUnitIdIfActive, handleApiError, isActiveTab, targetPropertyId, token])

  const filteredTenants = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    if (!q) return knownTenants
    return knownTenants.filter(
      (t) =>
        t.full_name.toLowerCase().includes(q) ||
        (t.email ?? '').toLowerCase().includes(q) ||
        (t.phone_number ?? '').toLowerCase().includes(q),
    )
  }, [knownTenants, searchQuery])

  const blockNameById = useMemo(
    () => new Map(blocks.map((b) => [b.id, b.block_name])),
    [blocks],
  )

  const targetProperty = properties.find((p) => p.id === targetPropertyId) ?? null
  const targetUnit = availableUnits.find((u) => u.id === targetUnitId) ?? null

  const isTransfer = Boolean(selectedTenant?.assigned_unit.assignment_active)
  const minMoveInDate = selectedTenant
    ? isTransfer
      ? selectedTenant.assigned_unit.move_in_date
      : selectedTenant.assigned_unit.move_out_date
    : null

  function handleSelectTenant(id: string) {
    setSelectedTenantId(id)
    setIsConfirmStep(false)
    setFormError(null)
    setFieldErrors({})
  }

  function validateForm(): boolean {
    const errors: Record<string, string> = {}

    if (!selectedTenant) {
      errors.tenant = 'Please select an existing tenant.'
    }
    if (!targetPropertyId) {
      errors.property_id = 'Please select a target property.'
    }
    if (!targetUnitId) {
      errors.unit_id = 'Please select an available destination unit.'
    } else if (currentUnitIdIfActive && targetUnitId === currentUnitIdIfActive) {
      errors.unit_id =
        'Destination unit cannot be the same as the tenant’s current unit.'
    }

    const effectiveDate = moveInDate.trim() || getTodayIsoDate()
    if (minMoveInDate && effectiveDate < minMoveInDate) {
      errors.move_in_date = isTransfer
        ? `Move-in date cannot be earlier than the current assignment’s move-in date (${minMoveInDate}).`
        : `Move-in date cannot be earlier than the previous move-out date (${minMoveInDate}).`
    }

    setFieldErrors(errors)
    return Object.keys(errors).length === 0
  }

  function handleProceedToConfirm() {
    setFormError(null)
    if (!validateForm()) return
    setIsConfirmStep(true)
  }

  async function handleConfirmSubmit() {
    if (!token || !selectedTenant || !targetPropertyId || !targetUnitId || isSubmitting) {
      return
    }

    setIsSubmitting(true)
    setFormError(null)

    try {
      const response = await tenantApi.reassignTenant(token, selectedTenant.id, {
        property_id: targetPropertyId,
        unit_id: targetUnitId,
        move_in_date: moveInDate.trim() || undefined,
      })
      onReassigned(response)
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.status === 401 || error.status === 403) {
          handleApiError(error, error.message)
          return
        }
        if (error.status === 400) {
          setFormError(error.message || 'Please check the selected move-in date.')
          return
        }
        if (error.status === 404) {
          setFormError(
            'The selected tenant, property, or unit could not be found under your ownership.',
          )
          return
        }
        if (error.status === 409) {
          setFormError(
            error.message ||
              'This reassignment conflicts with an active assignment or occupied unit.',
          )
          return
        }
        if (error.status === 0) {
          setFormError(
            'Unable to reach the server. Please check your connection and try again.',
          )
          return
        }
        setFormError(
          'Unable to complete the reassignment right now. Please try again later.',
        )
      } else {
        setFormError(
          'An unexpected error occurred while reassigning the tenant.',
        )
      }
    } finally {
      setIsSubmitting(false)
    }
  }

  const inputClass = (field: string) =>
    `w-full rounded-xl border bg-slate-50/60 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:bg-white focus:outline-none focus:ring-2 disabled:cursor-not-allowed disabled:opacity-60 ${
      fieldErrors[field]
        ? 'border-red-300 focus:border-red-500 focus:ring-red-500/20'
        : 'border-slate-300 focus:border-blue-600 focus:ring-blue-600/20'
    }`

  // Step 2: Explicit confirmation view before calling POST /api/tenants/{tenant_id}/reassign
  if (isConfirmStep && selectedTenant && targetProperty && targetUnit) {
    const destBlock = targetUnit.block_id
      ? blockNameById.get(targetUnit.block_id)
      : null
    const srcUnit = selectedTenant.assigned_unit

    return (
      <div className="space-y-4 p-6">
        <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50/80 p-4 text-sm text-amber-900">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
          <div>
            <p className="font-semibold">
              {isTransfer
                ? 'Confirm Active Tenant Unit Transfer'
                : 'Confirm Existing Tenant Reassignment'}
            </p>
            <p className="mt-1 text-xs leading-relaxed text-amber-800">
              {isTransfer
                ? `Ending ${selectedTenant.full_name}'s active assignment in Unit ${srcUnit.unit_number} and moving them to Unit ${targetUnit.unit_number}. Unit ${srcUnit.unit_number} will become available for a new tenant.`
                : `Creating a new active assignment in Unit ${targetUnit.unit_number} using ${selectedTenant.full_name}'s existing account. No duplicate account will be created.`}
            </p>
          </div>
        </div>

        <div className="space-y-2.5 rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 text-sm">
          <div className="flex items-start justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Tenant
            </span>
            <span className="text-right font-semibold text-navy-900">
              {selectedTenant.full_name}
              <span className="block text-xs font-normal text-slate-500">
                {selectedTenant.email || selectedTenant.phone_number || '—'}
              </span>
            </span>
          </div>

          <div className="flex items-start justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              {isTransfer ? 'Current Unit (Will End)' : 'Previous Unit'}
            </span>
            <span className="text-right text-xs font-medium text-slate-700">
              {srcUnit.property_name} ·{' '}
              {srcUnit.block_name ? `${srcUnit.block_name} · ` : ''}Unit{' '}
              {srcUnit.unit_number}
            </span>
          </div>

          <div className="flex items-start justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Destination Unit
            </span>
            <span className="text-right text-xs font-semibold text-blue-700">
              {targetProperty.property_name} ·{' '}
              {destBlock ? `${destBlock} · ` : ''}Unit {targetUnit.unit_number}{' '}
              (Floor {targetUnit.floor_number})
            </span>
          </div>

          <div className="flex items-start justify-between gap-2">
            <span className="flex items-center gap-1 text-xs font-semibold uppercase tracking-wider text-slate-500">
              <Calendar className="h-3.5 w-3.5 text-slate-400" />
              Move-in Date
            </span>
            <span className="text-right text-xs font-medium text-slate-700">
              {moveInDate.trim() || `Today (${getTodayIsoDate()})`}
            </span>
          </div>
        </div>

        <p className="text-xs text-slate-500">
          All previous assignments, complaints, and photo attachments will be
          preserved. Preferred language ({selectedTenant.preferred_language.toUpperCase()})
          and login credentials remain unchanged.
        </p>

        {formError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-700"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
            <span>{formError}</span>
          </div>
        )}

        <div className="flex flex-col-reverse gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:items-center sm:justify-between">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => {
              setIsConfirmStep(false)
              setFormError(null)
            }}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-navy-900 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <ArrowLeft className="h-4 w-4" />
            Back
          </button>

          <button
            type="button"
            disabled={isSubmitting}
            onClick={handleConfirmSubmit}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-65"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                {isTransfer ? 'Transferring…' : 'Reassigning…'}
              </>
            ) : (
              <>
                <Check className="h-4 w-4" />
                {isTransfer ? 'Confirm Transfer' : 'Confirm Reassignment'}
              </>
            )}
          </button>
        </div>
      </div>
    )
  }

  // Step 1: Search/select existing tenant and choose destination unit
  return (
    <div className="space-y-4 p-6">
      {(tenantLoadError || unitLoadError || formError) && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-700"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
          <span>{tenantLoadError || unitLoadError || formError}</span>
        </div>
      )}

      {/* Search & Select Existing Tenant */}
      <div>
        <label
          htmlFor="existing-tenant-search"
          className="mb-1.5 block text-sm font-medium text-navy-900"
        >
          Select an existing tenant
        </label>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            id="existing-tenant-search"
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by tenant name or email…"
            className="w-full rounded-xl border border-slate-300 bg-slate-50/60 py-2.5 pl-10 pr-4 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20"
          />
        </div>

        <div className="mt-2.5 max-h-48 overflow-y-auto rounded-xl border border-slate-200 bg-white">
          {isLoadingTenants ? (
            <div className="flex items-center justify-center gap-2 py-8 text-xs text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
              Loading your tenant records…
            </div>
          ) : filteredTenants.length === 0 ? (
            <p className="px-4 py-6 text-center text-xs text-slate-500">
              {knownTenants.length === 0
                ? 'No existing tenants found under your properties.'
                : 'No tenants match your search.'}
            </p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {filteredTenants.map((tenant) => {
                const active = tenant.assigned_unit.assignment_active
                const isSelected = tenant.id === selectedTenantId
                return (
                  <li key={tenant.id}>
                    <button
                      type="button"
                      onClick={() => handleSelectTenant(tenant.id)}
                      className={`flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors ${
                        isSelected
                          ? 'bg-blue-50/90 ring-1 ring-inset ring-blue-300'
                          : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-navy-900">
                          {tenant.full_name}
                        </p>
                        <p className="truncate text-xs text-slate-500">
                          {tenant.email || tenant.phone_number || 'No email'}
                        </p>
                        <p className="mt-0.5 truncate text-[11px] text-slate-600">
                          {tenant.assigned_unit.property_name} · Unit{' '}
                          {tenant.assigned_unit.unit_number}
                          {!active && tenant.assigned_unit.move_out_date
                            ? ` (Moved out ${tenant.assigned_unit.move_out_date})`
                            : ''}
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <span
                          className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                            active
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                              : 'border-slate-300 bg-slate-100 text-slate-700'
                          }`}
                        >
                          {active ? 'Active' : 'Moved Out'}
                        </span>
                        {isSelected && (
                          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-blue-600 text-white">
                            <Check className="h-3 w-3" />
                          </span>
                        )}
                      </div>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
        {fieldErrors.tenant && (
          <p className="mt-1 text-xs font-medium text-red-600">
            {fieldErrors.tenant}
          </p>
        )}
      </div>

      {/* Reassignment Form (shown once a tenant is selected) */}
      {selectedTenant && (
        <div className="space-y-4 rounded-xl border border-slate-200/90 bg-slate-50/60 p-4">
          {/* Selected tenant summary */}
          <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-200/80 pb-3">
            <div>
              <p className="text-sm font-bold text-navy-900">
                {selectedTenant.full_name}
              </p>
              <p className="text-xs text-slate-600">
                {selectedTenant.email || selectedTenant.phone_number || 'No email'}
              </p>
            </div>
            <span className="inline-flex items-center gap-1 rounded-md bg-white px-2 py-0.5 text-[11px] font-semibold uppercase text-slate-700 ring-1 ring-slate-200">
              <Globe2 className="h-3 w-3 text-blue-600" />
              {selectedTenant.preferred_language}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
            <span className="flex items-center gap-1 font-semibold text-navy-900">
              <Building2 className="h-3.5 w-3.5 text-slate-400" />
              {isTransfer ? 'Current:' : 'Previous:'}
            </span>
            <span>
              {selectedTenant.assigned_unit.property_name}
              {selectedTenant.assigned_unit.block_name
                ? ` · ${selectedTenant.assigned_unit.block_name}`
                : ''}{' '}
              · Unit {selectedTenant.assigned_unit.unit_number}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="reassign-property"
                className="mb-1.5 block text-sm font-medium text-navy-900"
              >
                Target property
              </label>
              <select
                id="reassign-property"
                value={targetPropertyId}
                disabled={isLoadingProperties || properties.length === 0}
                onChange={(e) => {
                  setTargetPropertyId(e.target.value)
                  setFieldErrors((prev) => ({
                    ...prev,
                    property_id: '',
                    unit_id: '',
                  }))
                }}
                className={inputClass('property_id')}
              >
                {properties.length === 0 ? (
                  <option value="">
                    {isLoadingProperties
                      ? 'Loading properties…'
                      : 'No properties available'}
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
                htmlFor="reassign-unit"
                className="mb-1.5 block text-sm font-medium text-navy-900"
              >
                Available destination unit
              </label>
              <select
                id="reassign-unit"
                value={targetUnitId}
                disabled={isLoadingUnits || availableUnits.length === 0}
                onChange={(e) => {
                  setTargetUnitId(e.target.value)
                  setFieldErrors((prev) => ({ ...prev, unit_id: '' }))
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
                        {blockLabel ? `${blockLabel} · ` : ''}Unit{' '}
                        {unit.unit_number} (Floor {unit.floor_number})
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

          <div>
            <label
              htmlFor="reassign-move-in"
              className="mb-1.5 block text-sm font-medium text-navy-900"
            >
              Move-in date{' '}
              <span className="text-xs font-normal text-slate-400">
                (optional · defaults to today)
              </span>
            </label>
            <input
              id="reassign-move-in"
              type="date"
              min={minMoveInDate ?? undefined}
              value={moveInDate}
              onChange={(e) => {
                setMoveInDate(e.target.value)
                setFieldErrors((prev) => ({ ...prev, move_in_date: '' }))
              }}
              className={inputClass('move_in_date')}
            />
            {minMoveInDate && (
              <p className="mt-1 text-[11px] text-slate-500">
                {isTransfer
                  ? `Must be on or after current move-in date (${minMoveInDate}).`
                  : `Must be on or after previous move-out date (${minMoveInDate}).`}
              </p>
            )}
            {fieldErrors.move_in_date && (
              <p className="mt-1 text-xs font-medium text-red-600">
                {fieldErrors.move_in_date}
              </p>
            )}
          </div>

          <div className="flex items-start gap-2 rounded-lg border border-blue-100 bg-blue-50/70 px-3 py-2.5 text-xs text-navy-900">
            <DoorOpen className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />
            <span>
              {isTransfer
                ? 'This tenant currently has an active assignment. Their current assignment will end and the old unit will become available once you confirm the transfer.'
                : 'This tenant has previously moved out. Confirming will create a new active assignment using their existing account — no duplicate account will be created.'}
            </span>
          </div>
        </div>
      )}

      <div className="flex flex-col-reverse gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:items-center sm:justify-end sm:gap-3">
        <button
          type="button"
          onClick={onCancel}
          className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-navy-900 hover:bg-slate-50"
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={
            !selectedTenant ||
            isLoadingUnits ||
            isLoadingProperties ||
            availableUnits.length === 0
          }
          onClick={handleProceedToConfirm}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-navy-900 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-navy-800 disabled:cursor-not-allowed disabled:opacity-55"
        >
          {isTransfer ? 'Review Transfer' : 'Review Reassignment'}
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  )
}
