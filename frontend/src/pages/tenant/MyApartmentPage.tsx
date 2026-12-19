import {
  AlertCircle,
  Bath,
  BedDouble,
  Building2,
  Calendar,
  DoorOpen,
  Home,
  Layers,
  Loader2,
  MapPin,
  Maximize2,
  RefreshCw,
} from 'lucide-react'
import { useTenantProfile } from '../../context/TenantProfileContext.tsx'
import { formatPropertyType } from '../../types/property.ts'

export default function MyApartmentPage() {
  const { profile, isLoading, errorMessage, refreshProfile } = useTenantProfile()

  if (isLoading) {
    return (
      <div className="flex items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white py-20 text-sm text-slate-500">
        <Loader2 className="h-5 w-5 animate-spin text-blue-600" />
        Loading your apartment details…
      </div>
    )
  }

  if (errorMessage || !profile) {
    return (
      <div
        role="alert"
        className="flex items-start gap-3 rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-700"
      >
        <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
        <span className="flex-1">
          {errorMessage || 'Unable to load apartment details.'}
        </span>
        <button
          type="button"
          onClick={refreshProfile}
          className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Retry
        </button>
      </div>
    )
  }

  const unit = profile.assigned_unit

  if (!unit) {
    return (
      <div className="mx-auto max-w-2xl rounded-2xl border border-slate-200/90 bg-white px-6 py-16 text-center shadow-xs">
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
          <Home className="h-7 w-7" />
        </span>
        <h2 className="mt-5 text-lg font-bold text-navy-900">
          No Active Apartment Assignment
        </h2>
        <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-slate-600">
          Your tenant account is not currently linked to an active apartment
          unit. Reach out to your property owner to verify your unit assignment.
        </p>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* Property Header Card */}
      <section className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-xs sm:p-8">
        <div className="flex flex-col gap-4 border-b border-slate-100 pb-6 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-4">
            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-blue-600 text-white shadow-sm">
              <Building2 className="h-7 w-7" strokeWidth={1.85} />
            </span>
            <div>
              <span className="inline-flex rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-xs font-semibold text-blue-700">
                {formatPropertyType(unit.property_type)}
              </span>
              <h2 className="mt-2 text-2xl font-bold tracking-tight text-navy-900">
                {unit.property_name}
              </h2>
              <p className="mt-1.5 flex items-start gap-1.5 text-sm text-slate-600">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                <span>
                  {unit.address}, {unit.city}, {unit.state} {unit.postal_code}
                </span>
              </p>
            </div>
          </div>

          <span
            className={`inline-flex w-fit rounded-full border px-3 py-1 text-xs font-semibold ${
              unit.assignment_active
                ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                : 'border-slate-200 bg-slate-100 text-slate-600'
            }`}
          >
            {unit.assignment_active ? 'Active Assignment' : 'Inactive Assignment'}
          </span>
        </div>

        {/* Unit Specifications */}
        <dl className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4">
            <dt className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
              <Layers className="h-3.5 w-3.5 text-blue-600" />
              Building / Block
            </dt>
            <dd className="mt-1.5 text-base font-bold text-navy-900">
              {unit.block_name || 'Direct property unit'}
            </dd>
          </div>

          <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4">
            <dt className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
              <DoorOpen className="h-3.5 w-3.5 text-blue-600" />
              Unit Number
            </dt>
            <dd className="mt-1.5 text-base font-bold text-navy-900">
              Unit {unit.unit_number}
            </dd>
          </div>

          <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4">
            <dt className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Floor
            </dt>
            <dd className="mt-1.5 text-base font-bold text-navy-900">
              {unit.floor_number === 0
                ? 'Ground Floor (0)'
                : `Floor ${unit.floor_number}`}
            </dd>
          </div>

          <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4">
            <dt className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
              <BedDouble className="h-3.5 w-3.5 text-blue-600" />
              Bedrooms
            </dt>
            <dd className="mt-1.5 text-base font-bold text-navy-900">
              {unit.bedrooms}
            </dd>
          </div>

          <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4">
            <dt className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
              <Bath className="h-3.5 w-3.5 text-blue-600" />
              Bathrooms
            </dt>
            <dd className="mt-1.5 text-base font-bold text-navy-900">
              {unit.bathrooms}
            </dd>
          </div>

          <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4">
            <dt className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
              <Maximize2 className="h-3.5 w-3.5 text-blue-600" />
              Area
            </dt>
            <dd className="mt-1.5 text-base font-bold text-navy-900">
              {unit.area_sqft.toLocaleString()} sq ft
            </dd>
          </div>
        </dl>
      </section>

      {/* Tenancy Dates Card */}
      <section className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-xs">
        <h3 className="flex items-center gap-2 text-base font-bold text-navy-900">
          <Calendar className="h-4 w-4 text-blue-600" />
          Assignment Details
        </h3>

        <dl className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-4">
            <dt className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Move-in Date
            </dt>
            <dd className="mt-1.5 text-sm font-semibold text-navy-900">
              {unit.move_in_date || 'Not specified'}
            </dd>
          </div>

          <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-4">
            <dt className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Assignment Status
            </dt>
            <dd className="mt-1.5 text-sm font-semibold text-navy-900">
              {unit.assignment_active ? 'Active' : 'Inactive'}
            </dd>
          </div>
        </dl>
      </section>
    </div>
  )
}
