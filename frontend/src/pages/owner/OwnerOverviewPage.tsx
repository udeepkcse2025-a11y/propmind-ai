import { useCallback, useEffect, useState } from 'react'
import {
  AlertCircle,
  ArrowRight,
  Building2,
  DoorOpen,
  Layers,
  Loader2,
  MapPin,
  Plus,
  Users,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext.tsx'
import { useOwnerApiError } from '../../hooks/useOwnerApiError.ts'
import { propertyApi, tenantApi } from '../../lib/api.ts'
import {
  formatPropertyType,
  type PropertyDetail,
} from '../../types/property.ts'

export default function OwnerOverviewPage() {
  const { token, user } = useAuth()
  const handleApiError = useOwnerApiError()

  const [details, setDetails] = useState<PropertyDetail[]>([])
  const [totalTenants, setTotalTenants] = useState<number>(0)
  const [isLoading, setIsLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const loadOverview = useCallback(async () => {
    if (!token) return
    setIsLoading(true)
    setErrorMessage(null)
    try {
      const [properties, activeTenants] = await Promise.all([
        propertyApi.list(token),
        tenantApi.listTenants(token, { active_only: true }),
      ])
      const fullDetails = await Promise.all(
        properties.map((prop) => propertyApi.getDetail(token, prop.id)),
      )
      setDetails(fullDetails)
      setTotalTenants(activeTenants.length)
    } catch (error) {
      setErrorMessage(
        handleApiError(error, 'Unable to load dashboard overview from the server.'),
      )
    } finally {
      setIsLoading(false)
    }
  }, [handleApiError, token])

  useEffect(() => {
    loadOverview()
  }, [loadOverview])

  const totalProperties = details.length
  const totalBlocks = details.reduce((sum, p) => sum + p.blocks.length, 0)
  const totalUnits = details.reduce((sum, p) => sum + p.units.length, 0)
  const recentProperties = details.slice(0, 5)

  return (
    <div className="space-y-8">
      {/* Welcome Banner */}
      <div className="flex flex-col items-start justify-between gap-4 rounded-2xl border border-slate-200/90 bg-white p-6 shadow-xs sm:flex-row sm:items-center sm:p-7">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-navy-900 sm:text-2xl">
            Welcome back, {user?.full_name?.split(' ')[0] || 'Owner'}
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Live portfolio summary retrieved directly from your PropMind AI PostgreSQL database.
          </p>
        </div>

        <div className="flex flex-wrap gap-2.5">
          <Link
            to="/owner/properties"
            className="inline-flex items-center gap-2 rounded-xl bg-navy-900 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-navy-800"
          >
            <Plus className="h-4 w-4" />
            Manage Properties
          </Link>
          <Link
            to="/owner/buildings"
            className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-navy-900 transition-colors hover:border-blue-300 hover:bg-blue-50/40"
          >
            <Layers className="h-4 w-4 text-blue-600" />
            Building &amp; Flats
          </Link>
        </div>
      </div>

      {errorMessage && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
          <div className="flex-1">
            <span>{errorMessage}</span>
          </div>
          <button
            type="button"
            onClick={loadOverview}
            className="text-xs font-semibold underline hover:text-red-900"
          >
            Retry
          </button>
        </div>
      )}

      {/* Real Database-Backed Summary Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-xs">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Total Properties
            </p>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-navy-900 text-blue-400">
              <Building2 className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-4 text-3xl font-bold tracking-tight text-navy-900">
            {isLoading ? '—' : totalProperties}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Registered under your account
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-xs">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Building Blocks
            </p>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50 text-blue-600 ring-1 ring-blue-100">
              <Layers className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-4 text-3xl font-bold tracking-tight text-navy-900">
            {isLoading ? '—' : totalBlocks}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Towers and wings configured
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-xs">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Apartment Units
            </p>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50 text-blue-600 ring-1 ring-blue-100">
              <DoorOpen className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-4 text-3xl font-bold tracking-tight text-navy-900">
            {isLoading ? '—' : totalUnits}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Flats across all properties
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-xs">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Total Tenants
            </p>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50 text-blue-600 ring-1 ring-blue-100">
              <Users className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-4 text-3xl font-bold tracking-tight text-navy-900">
            {isLoading ? '—' : totalTenants}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Active residents assigned
          </p>
        </div>
      </div>

      {/* Recent Properties */}
      <section className="rounded-2xl border border-slate-200/90 bg-white shadow-xs">
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
          <div>
            <h3 className="text-base font-semibold text-navy-900">
              Recent Properties
            </h3>
            <p className="text-xs text-slate-500">
              Latest residential properties saved to your portfolio
            </p>
          </div>
          <Link
            to="/owner/properties"
            className="inline-flex items-center gap-1 text-sm font-semibold text-blue-600 hover:text-blue-700"
          >
            View all
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        {isLoading ? (
          <div className="flex items-center justify-center gap-2 px-6 py-14 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
            Loading properties…
          </div>
        ) : recentProperties.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
              <Building2 className="h-6 w-6" />
            </span>
            <h4 className="mt-4 text-sm font-semibold text-navy-900">
              No properties added yet
            </h4>
            <p className="mt-1 text-sm text-slate-500">
              Add your first residential property to begin configuring blocks and units.
            </p>
            <Link
              to="/owner/properties"
              className="mt-5 inline-flex items-center gap-2 rounded-xl bg-navy-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-navy-800"
            >
              <Plus className="h-4 w-4" />
              Add First Property
            </Link>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-6 py-3">Property</th>
                  <th className="px-6 py-3">Type</th>
                  <th className="px-6 py-3">Location</th>
                  <th className="px-6 py-3 text-center">Blocks</th>
                  <th className="px-6 py-3 text-center">Units</th>
                  <th className="px-6 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {recentProperties.map((prop) => (
                  <tr key={prop.id} className="transition-colors hover:bg-slate-50/70">
                    <td className="px-6 py-4 font-semibold text-navy-900">
                      {prop.property_name}
                    </td>
                    <td className="px-6 py-4">
                      <span className="inline-flex rounded-full border border-blue-200/80 bg-blue-50 px-2.5 py-0.5 text-xs font-medium text-blue-700">
                        {formatPropertyType(prop.property_type)}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-slate-600">
                      <span className="inline-flex items-center gap-1.5">
                        <MapPin className="h-3.5 w-3.5 text-slate-400" />
                        {prop.city}, {prop.state}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-center font-medium text-slate-700">
                      {prop.blocks.length}
                    </td>
                    <td className="px-6 py-4 text-center font-medium text-slate-700">
                      {prop.units.length}
                    </td>
                    <td className="px-6 py-4 text-right">
                      <Link
                        to={`/owner/properties/${prop.id}`}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-700"
                      >
                        Details
                        <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}
