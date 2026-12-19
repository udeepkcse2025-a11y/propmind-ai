import {
  AlertCircle,
  ArrowRight,
  Building2,
  Calendar,
  DoorOpen,
  Globe2,
  Home,
  Layers,
  Loader2,
  Mail,
  MapPin,
  Phone,
  RefreshCw,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import { useTenantProfile } from '../../context/TenantProfileContext.tsx'
import { formatPropertyType } from '../../types/property.ts'

export default function TenantOverviewPage() {
  const { profile, isLoading, errorMessage, refreshProfile } = useTenantProfile()

  if (isLoading) {
    return (
      <div className="flex items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white py-20 text-sm text-slate-500">
        <Loader2 className="h-5 w-5 animate-spin text-blue-600" />
        Loading your resident dashboard…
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
        <div className="flex-1">
          <p>{errorMessage || 'Unable to load your resident profile.'}</p>
        </div>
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

  return (
    <div className="space-y-6">
      {/* Resident Hero Banner */}
      <section className="relative overflow-hidden rounded-3xl bg-navy-900 px-7 py-8 text-white shadow-lg shadow-navy-900/10 sm:px-9">
        <div
          className="pointer-events-none absolute -right-16 -top-16 h-60 w-60 rounded-full bg-blue-500/25 blur-3xl"
          aria-hidden="true"
        />
        <div className="relative flex flex-col justify-between gap-5 sm:flex-row sm:items-center">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-blue-400/30 bg-blue-500/15 px-3 py-1 text-xs font-semibold text-blue-200">
              <Home className="h-3.5 w-3.5" />
              PropMind AI Resident Portal
            </span>
            <h2 className="mt-3 text-2xl font-bold tracking-tight sm:text-3xl">
              Welcome home, {profile.full_name}
            </h2>
            <p className="mt-2 text-sm text-slate-300">
              {unit
                ? `${unit.property_name} · Unit ${unit.unit_number}`
                : 'No active apartment assignment found for your account.'}
            </p>
          </div>

          {unit && (
            <Link
              to="/tenant/apartment"
              className="inline-flex w-fit items-center gap-2 rounded-xl bg-blue-600 px-5 py-3 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-blue-500"
            >
              My Apartment
              <ArrowRight className="h-4 w-4" />
            </Link>
          )}
        </div>
      </section>

      {/* Assigned Apartment Snapshot */}
      {unit ? (
        <section className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-xs sm:p-7">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-600 ring-1 ring-blue-100">
                <Building2 className="h-5 w-5" />
              </span>
              <div>
                <h3 className="text-base font-bold text-navy-900">
                  {unit.property_name}
                </h3>
                <p className="text-xs text-slate-500">
                  {formatPropertyType(unit.property_type)}
                </p>
              </div>
            </div>

            <span
              className={`inline-flex rounded-full border px-3 py-1 text-xs font-semibold ${
                unit.assignment_active
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                  : 'border-slate-200 bg-slate-100 text-slate-600'
              }`}
            >
              {unit.assignment_active ? 'Active Assignment' : 'Inactive Assignment'}
            </span>
          </div>

          <p className="mt-4 flex items-start gap-2 text-sm text-slate-600">
            <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
            <span>
              {unit.address}, {unit.city}, {unit.state} {unit.postal_code}
            </span>
          </p>

          <dl className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4">
              <dt className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <Layers className="h-3.5 w-3.5 text-blue-600" />
                Block / Wing
              </dt>
              <dd className="mt-1.5 text-sm font-bold text-navy-900">
                {unit.block_name || 'Direct unit'}
              </dd>
            </div>

            <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4">
              <dt className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <DoorOpen className="h-3.5 w-3.5 text-blue-600" />
                Unit &amp; Floor
              </dt>
              <dd className="mt-1.5 text-sm font-bold text-navy-900">
                Unit {unit.unit_number} ·{' '}
                {unit.floor_number === 0
                  ? 'Ground Floor'
                  : `Floor ${unit.floor_number}`}
              </dd>
            </div>

            <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4">
              <dt className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Layout &amp; Area
              </dt>
              <dd className="mt-1.5 text-sm font-bold text-navy-900">
                {unit.bedrooms} BD · {unit.bathrooms} BA ·{' '}
                {unit.area_sqft.toLocaleString()} sq ft
              </dd>
            </div>

            <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4">
              <dt className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <Calendar className="h-3.5 w-3.5 text-blue-600" />
                Move-in Date
              </dt>
              <dd className="mt-1.5 text-sm font-bold text-navy-900">
                {unit.move_in_date || 'Not specified'}
              </dd>
            </div>
          </dl>
        </section>
      ) : (
        <section className="rounded-2xl border border-slate-200/90 bg-white px-6 py-12 text-center shadow-xs">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
            <Home className="h-6 w-6" />
          </span>
          <h3 className="mt-4 text-base font-semibold text-navy-900">
            No Active Apartment Assigned
          </h3>
          <p className="mx-auto mt-1.5 max-w-md text-sm text-slate-500">
            Your account does not currently have an active apartment unit
            assignment. Please contact your property owner for assistance.
          </p>
        </section>
      )}

      {/* Tenant Contact Profile */}
      <section className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-xs">
        <div className="flex items-center justify-between border-b border-slate-100 pb-4">
          <h3 className="text-base font-bold text-navy-900">
            Your Resident Profile
          </h3>
          <Link
            to="/tenant/settings"
            className="text-xs font-semibold text-blue-600 hover:text-blue-700"
          >
            View Settings →
          </Link>
        </div>

        <dl className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-4">
            <dt className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
              <Mail className="h-3.5 w-3.5" />
              Email
            </dt>
            <dd className="mt-1.5 break-all text-sm font-semibold text-navy-900">
              {profile.email || 'Not provided'}
            </dd>
          </div>

          <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-4">
            <dt className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
              <Phone className="h-3.5 w-3.5" />
              Phone
            </dt>
            <dd className="mt-1.5 text-sm font-semibold text-navy-900">
              {profile.phone_number || 'Not provided'}
            </dd>
          </div>

          <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-4">
            <dt className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
              <Globe2 className="h-3.5 w-3.5" />
              Preferred Language
            </dt>
            <dd className="mt-1.5 text-sm font-semibold uppercase text-navy-900">
              {profile.preferred_language}
            </dd>
          </div>
        </dl>
      </section>
    </div>
  )
}
