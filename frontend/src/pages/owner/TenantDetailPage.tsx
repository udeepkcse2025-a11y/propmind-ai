import { useCallback, useEffect, useState } from 'react'
import {
  AlertCircle,
  ArrowLeft,
  ArrowRightLeft,
  Building2,
  Calendar,
  CheckCircle2,
  DoorOpen,
  Globe2,
  History,
  Layers,
  Loader2,
  LogOut,
  Mail,
  MapPin,
  MessageSquareWarning,
  Phone,
  ShieldCheck,
  User as UserIcon,
} from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import AddTenantModal from '../../components/owner/AddTenantModal.tsx'
import ConfirmMoveOutModal from '../../components/owner/ConfirmMoveOutModal.tsx'
import { useAuth } from '../../context/AuthContext.tsx'
import { useOwnerApiError } from '../../hooks/useOwnerApiError.ts'
import { ApiError, tenantApi } from '../../lib/api.ts'
import { formatPropertyType } from '../../types/property.ts'
import type { TenantDetail } from '../../types/tenant.ts'

export default function TenantDetailPage() {
  const { tenantId } = useParams<{ tenantId: string }>()
  const { token } = useAuth()
  const handleApiError = useOwnerApiError()

  const [tenant, setTenant] = useState<TenantDetail | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const [isMoveOutModalOpen, setIsMoveOutModalOpen] = useState(false)
  const [isMovingOut, setIsMovingOut] = useState(false)
  const [moveOutError, setMoveOutError] = useState<string | null>(null)
  const [isReassignModalOpen, setIsReassignModalOpen] = useState(false)
  const [successMessage, setSuccessMessage] = useState<string | null>(null)

  const loadTenant = useCallback(async () => {
    if (!token || !tenantId) return
    setIsLoading(true)
    setErrorMessage(null)
    try {
      const detail = await tenantApi.getTenantDetails(token, tenantId)
      setTenant(detail)
    } catch (error) {
      setErrorMessage(handleApiError(error, 'Unable to load tenant details.'))
    } finally {
      setIsLoading(false)
    }
  }, [handleApiError, tenantId, token])

  useEffect(() => {
    loadTenant()
  }, [loadTenant])

  async function handleConfirmMoveOut(moveOutDate?: string) {
    if (!token || !tenantId || isMovingOut) return
    setIsMovingOut(true)
    setMoveOutError(null)
    setSuccessMessage(null)

    try {
      const result = await tenantApi.moveOutTenant(
        token,
        tenantId,
        moveOutDate ? { move_out_date: moveOutDate } : undefined,
      )
      setIsMoveOutModalOpen(false)
      setTenant(result)
      setSuccessMessage(result.message)
      // Re-fetch authoritative tenant detail from the backend
      await loadTenant()
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.status === 401 || error.status === 403) {
          handleApiError(error, error.message)
          return
        }
        if (error.status === 400) {
          setMoveOutError(
            error.message || 'Please enter a valid move-out date.',
          )
          return
        }
        if (error.status === 404) {
          setMoveOutError(
            'This tenant could not be found under your managed properties.',
          )
          return
        }
        if (error.status === 409) {
          setMoveOutError(
            'This tenant has already moved out and has no active unit assignment.',
          )
          await loadTenant()
          return
        }
        if (error.status === 0) {
          setMoveOutError(
            'Unable to reach the server. Please check your connection and try again.',
          )
          return
        }
        setMoveOutError(
          'Unable to complete the move-out right now. Please try again later.',
        )
      } else {
        setMoveOutError(
          'An unexpected error occurred while moving out the tenant.',
        )
      }
    } finally {
      setIsMovingOut(false)
    }
  }

  if (isLoading) {
    return (
      <div className="flex items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white py-20 text-sm text-slate-500">
        <Loader2 className="h-5 w-5 animate-spin text-blue-600" />
        Loading tenant details…
      </div>
    )
  }

  if (errorMessage || !tenant) {
    return (
      <div className="space-y-4">
        <Link
          to="/owner/tenants"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-navy-900"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Tenants
        </Link>
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-700"
        >
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
          <span>{errorMessage || 'Tenant not found.'}</span>
        </div>
      </div>
    )
  }

  const unit = tenant.assigned_unit
  const isActiveAssignment = unit.assignment_active

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to="/owner/tenants"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-navy-900"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Tenants
        </Link>

        <Link
          to="/owner/complaints"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 hover:text-blue-700"
        >
          <MessageSquareWarning className="h-3.5 w-3.5" />
          View Complaints
        </Link>
      </div>

      {/* Success Notification */}
      {successMessage && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
        >
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            {successMessage}
          </span>
          <div className="flex items-center gap-3">
            <Link
              to="/owner/tenants"
              className="text-xs font-semibold text-emerald-800 underline hover:text-emerald-950"
            >
              Back to Tenants
            </Link>
            <button
              type="button"
              onClick={() => setSuccessMessage(null)}
              className="text-xs font-semibold text-emerald-700 hover:underline"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Tenant Profile Card */}
      <section className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-xs sm:p-8">
        <div className="flex flex-col gap-4 border-b border-slate-100 pb-6 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-navy-900 text-blue-400">
              <UserIcon className="h-7 w-7" strokeWidth={1.85} />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-xs font-semibold text-blue-700">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  {tenant.role}
                </span>
                <span
                  className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                    isActiveAssignment
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                      : 'border-slate-300 bg-slate-100 text-slate-700'
                  }`}
                >
                  {isActiveAssignment ? 'Active Assignment' : 'Inactive / Moved Out'}
                </span>
              </div>
              <h2 className="mt-2 text-2xl font-bold tracking-tight text-navy-900">
                {tenant.full_name}
              </h2>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                setSuccessMessage(null)
                setIsReassignModalOpen(true)
              }}
              className="inline-flex w-fit items-center justify-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5 text-sm font-semibold text-blue-700 transition-colors hover:bg-blue-100"
            >
              <ArrowRightLeft className="h-4 w-4" aria-hidden="true" />
              {isActiveAssignment ? 'Transfer Unit' : 'Reassign Unit'}
            </button>

            {isActiveAssignment && (
              <button
                type="button"
                onClick={() => {
                  setMoveOutError(null)
                  setIsMoveOutModalOpen(true)
                }}
                className="inline-flex w-fit items-center justify-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm font-semibold text-amber-800 transition-colors hover:bg-amber-100"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                Move Out
              </button>
            )}
          </div>
        </div>

        <dl className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-4">
            <dt className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
              <Mail className="h-3.5 w-3.5" />
              Email
            </dt>
            <dd className="mt-1.5 break-all text-sm font-semibold text-navy-900">
              {tenant.email || 'Not provided (phone login)'}
            </dd>
          </div>

          <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-4">
            <dt className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
              <Phone className="h-3.5 w-3.5" />
              Phone
            </dt>
            <dd className="mt-1.5 text-sm font-semibold text-navy-900">
              {tenant.phone_number || 'Not provided'}
            </dd>
          </div>

          <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-4">
            <dt className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
              <Globe2 className="h-3.5 w-3.5" />
              Preferred Language
            </dt>
            <dd className="mt-1.5 text-sm font-semibold uppercase text-navy-900">
              {tenant.preferred_language}
            </dd>
          </div>

          <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-4">
            <dt className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
              <Calendar className="h-3.5 w-3.5" />
              Account Status
            </dt>
            <dd className="mt-1.5 text-sm font-semibold text-navy-900">
              {tenant.is_active ? 'Account Active' : 'Account Inactive'}
            </dd>
          </div>
        </dl>
      </section>

      {/* Assigned / Previous Unit & Assignment History Card */}
      <section className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-xs sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="flex flex-wrap items-center gap-2.5">
            <h3 className="flex items-center gap-2 text-base font-bold text-navy-900">
              {isActiveAssignment ? (
                <DoorOpen className="h-4 w-4 text-blue-600" />
              ) : (
                <History className="h-4 w-4 text-slate-500" />
              )}
              {isActiveAssignment
                ? 'Assigned Apartment Unit'
                : 'Previous Apartment Unit (Assignment History)'}
            </h3>
            {!isActiveAssignment && (
              <span className="inline-flex rounded-full border border-slate-300 bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
                Inactive / Moved Out
              </span>
            )}
          </div>
          <Link
            to={`/owner/properties/${unit.property_id}`}
            className="text-xs font-semibold text-blue-600 hover:text-blue-700"
          >
            View Property →
          </Link>
        </div>

        <dl className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-4">
            <dt className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
              <Building2 className="h-3.5 w-3.5" />
              {isActiveAssignment ? 'Property' : 'Previous Property'}
            </dt>
            <dd className="mt-1.5 text-sm font-semibold text-navy-900">
              {unit.property_name}
            </dd>
            <dd className="mt-0.5 text-xs text-slate-500">
              {formatPropertyType(unit.property_type)}
            </dd>
          </div>

          <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-4">
            <dt className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
              <Layers className="h-3.5 w-3.5" />
              Building Block
            </dt>
            <dd className="mt-1.5 text-sm font-semibold text-navy-900">
              {unit.block_name || 'Direct property unit'}
            </dd>
          </div>

          <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-4">
            <dt className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
              <DoorOpen className="h-3.5 w-3.5" />
              {isActiveAssignment ? 'Unit & Floor' : 'Previous Unit & Floor'}
            </dt>
            <dd className="mt-1.5 text-sm font-semibold text-navy-900">
              Unit {unit.unit_number} ·{' '}
              {unit.floor_number === 0
                ? 'Ground Floor'
                : `Floor ${unit.floor_number}`}
            </dd>
            <dd className="mt-0.5 text-xs text-slate-500">
              {unit.bedrooms} BD · {unit.bathrooms} BA ·{' '}
              {unit.area_sqft.toLocaleString()} sq ft
            </dd>
          </div>
        </dl>

        {/* Dates & Status Row */}
        <dl className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-4">
            <dt className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
              <Calendar className="h-3.5 w-3.5" />
              Move-in Date
            </dt>
            <dd className="mt-1.5 text-sm font-semibold text-navy-900">
              {unit.move_in_date || 'Not specified'}
            </dd>
          </div>

          <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-4">
            <dt className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
              <Calendar className="h-3.5 w-3.5" />
              Move-out Date
            </dt>
            <dd className="mt-1.5 text-sm font-semibold text-navy-900">
              {unit.move_out_date || (isActiveAssignment ? '—' : 'Not recorded')}
            </dd>
          </div>

          <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-4">
            <dt className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
              <History className="h-3.5 w-3.5" />
              Assignment Status
            </dt>
            <dd className="mt-1.5 text-sm font-semibold text-navy-900">
              {isActiveAssignment ? 'Active' : 'Inactive / Moved Out'}
            </dd>
          </div>
        </dl>

        <div className="mt-4 flex items-center gap-2 rounded-xl border border-slate-200/70 bg-slate-50/50 px-4 py-3 text-xs text-slate-600">
          <MapPin className="h-4 w-4 shrink-0 text-slate-400" />
          <span>
            {unit.address}, {unit.city}, {unit.state} {unit.postal_code}
          </span>
        </div>

        {!isActiveAssignment && (
          <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs leading-relaxed text-slate-600">
            <p className="font-semibold text-navy-900">
              Historical record preserved
            </p>
            <p className="mt-0.5">
              This tenant has moved out. Their account and all previous
              complaints and attachments remain preserved in your records, and
              Unit {unit.unit_number} is free for a new active assignment. Note:
              the current tenant detail API returns the single most-recent
              assignment record rather than a list of multiple past
              assignments.
            </p>
          </div>
        )}
      </section>

      {isActiveAssignment && (
        <ConfirmMoveOutModal
          isOpen={isMoveOutModalOpen}
          tenant={tenant}
          isSubmitting={isMovingOut}
          errorMessage={moveOutError}
          onCancel={() => {
            if (!isMovingOut) {
              setIsMoveOutModalOpen(false)
              setMoveOutError(null)
            }
          }}
          onConfirm={handleConfirmMoveOut}
        />
      )}

      <AddTenantModal
        isOpen={isReassignModalOpen}
        initialMode="existing"
        initialTenantId={tenant.id}
        onClose={() => setIsReassignModalOpen(false)}
        onReassigned={async (response) => {
          setIsReassignModalOpen(false)
          setTenant(response)
          setSuccessMessage(response.message)
          await loadTenant()
        }}
      />
    </div>
  )
}
