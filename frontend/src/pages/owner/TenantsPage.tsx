import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AlertCircle,
  ArrowRight,
  Building2,
  CheckCircle2,
  Globe2,
  Loader2,
  Search,
  UserPlus,
  Users,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import AddTenantModal from '../../components/owner/AddTenantModal.tsx'
import InvitationsSection from '../../components/owner/InvitationsSection.tsx'
import { useAuth } from '../../context/AuthContext.tsx'
import { useOwnerApiError } from '../../hooks/useOwnerApiError.ts'
import { propertyApi, tenantApi } from '../../lib/api.ts'
import type { Property } from '../../types/property.ts'
import type { TenantSummary } from '../../types/tenant.ts'

export default function TenantsPage() {
  const { token } = useAuth()
  const handleApiError = useOwnerApiError()

  const [tenants, setTenants] = useState<TenantSummary[]>([])
  const [properties, setProperties] = useState<Property[]>([])
  const [selectedPropertyFilter, setSelectedPropertyFilter] = useState('')
  const [activeOnly, setActiveOnly] = useState(true)
  const [searchQuery, setSearchQuery] = useState('')

  const [isLoading, setIsLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [successMessage, setSuccessMessage] = useState<string | null>(null)
  const [isAddModalOpen, setIsAddModalOpen] = useState(false)
  const [invitationsRefreshSignal, setInvitationsRefreshSignal] = useState(0)

  const loadProperties = useCallback(async () => {
    if (!token) return
    try {
      const list = await propertyApi.list(token)
      setProperties(list)
    } catch (error) {
      setErrorMessage(handleApiError(error, 'Failed to load properties filter.'))
    }
  }, [handleApiError, token])

  const loadTenants = useCallback(async () => {
    if (!token) return
    setIsLoading(true)
    setErrorMessage(null)
    try {
      const list = await tenantApi.listTenants(token, {
        property_id: selectedPropertyFilter || undefined,
        active_only: activeOnly,
      })
      setTenants(list)
    } catch (error) {
      setErrorMessage(handleApiError(error, 'Failed to load tenants.'))
    } finally {
      setIsLoading(false)
    }
  }, [activeOnly, handleApiError, selectedPropertyFilter, token])

  useEffect(() => {
    loadProperties()
  }, [loadProperties])

  useEffect(() => {
    loadTenants()
  }, [loadTenants])

  const filteredTenants = useMemo(() => {
    const query = searchQuery.trim().toLowerCase()
    if (!query) return tenants
    return tenants.filter(
      (tenant) =>
        tenant.full_name.toLowerCase().includes(query) ||
        (tenant.email ?? '').toLowerCase().includes(query) ||
        (tenant.phone_number ?? '').toLowerCase().includes(query) ||
        tenant.assigned_unit.unit_number.toLowerCase().includes(query),
    )
  }, [searchQuery, tenants])

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-1 flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search name, email, or unit…"
              className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pl-10 pr-4 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
          </div>

          <select
            aria-label="Filter by property"
            value={selectedPropertyFilter}
            onChange={(e) => setSelectedPropertyFilter(e.target.value)}
            className="rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-700 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
          >
            <option value="">All properties</option>
            {properties.map((p) => (
              <option key={p.id} value={p.id}>
                {p.property_name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by assignment status"
            value={activeOnly ? 'active' : 'all'}
            onChange={(e) => setActiveOnly(e.target.value === 'active')}
            className="rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-700 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
          >
            <option value="active">Active assignments</option>
            <option value="all">Include inactive</option>
          </select>
        </div>

        <button
          type="button"
          onClick={() => {
            setSuccessMessage(null)
            setIsAddModalOpen(true)
          }}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-navy-900 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-navy-800"
        >
          <UserPlus className="h-4 w-4" />
          Add Tenant
        </button>
      </div>

      {/* Feedback Banners */}
      {successMessage && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
        >
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            {successMessage}
          </span>
          <button
            type="button"
            onClick={() => setSuccessMessage(null)}
            className="text-xs font-semibold text-emerald-700 hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
          <span className="flex-1">{errorMessage}</span>
          <button
            type="button"
            onClick={loadTenants}
            className="text-xs font-semibold underline hover:text-red-900"
          >
            Retry
          </button>
        </div>
      )}

      {/* Tenant List */}
      <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs">
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-3.5">
          <p className="text-xs font-semibold text-slate-600">
            {isLoading
              ? 'Loading tenant records…'
              : activeOnly
                ? `${filteredTenants.length} active ${filteredTenants.length === 1 ? 'tenant' : 'tenants'}`
                : `${filteredTenants.length} assignment ${filteredTenants.length === 1 ? 'record' : 'records'} (active & moved out)`}
          </p>
        </div>
        {isLoading ? (
          <div className="flex items-center justify-center gap-2 px-6 py-20 text-sm text-slate-500">
            <Loader2 className="h-5 w-5 animate-spin text-blue-600" />
            Loading tenants…
          </div>
        ) : filteredTenants.length === 0 ? (
          <div className="px-6 py-16 text-center">
            <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-50 text-blue-600 ring-1 ring-blue-100">
              <Users className="h-7 w-7" strokeWidth={1.8} />
            </span>
            <h2 className="mt-5 text-lg font-semibold text-navy-900">
              {tenants.length === 0 ? 'No tenants onboarded yet' : 'No matching tenants'}
            </h2>
            <p className="mx-auto mt-2 max-w-md text-sm text-slate-500">
              {tenants.length === 0
                ? 'Onboard your first resident into an available apartment unit under one of your properties.'
                : 'Try adjusting your search query or filters.'}
            </p>
            {tenants.length === 0 && (
              <button
                type="button"
                onClick={() => setIsAddModalOpen(true)}
                className="mt-6 inline-flex items-center gap-2 rounded-xl bg-navy-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-navy-800"
              >
                <UserPlus className="h-4 w-4" />
                Onboard First Tenant
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px] text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-6 py-3">Tenant</th>
                  <th className="px-6 py-3">Contact</th>
                  <th className="px-6 py-3">Language</th>
                  <th className="px-6 py-3">Assigned Unit</th>
                  <th className="px-6 py-3">Status</th>
                  <th className="px-6 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredTenants.map((tenant) => (
                  <tr
                    key={tenant.assigned_unit.assignment_id}
                    className="transition-colors hover:bg-slate-50/70"
                  >
                    <td className="px-6 py-4">
                      <p className="font-semibold text-navy-900">
                        {tenant.full_name}
                      </p>
                      <p className="text-xs text-slate-500">
                        {tenant.email || tenant.phone_number || 'Phone-only account'}
                      </p>
                    </td>
                    <td className="px-6 py-4 text-xs text-slate-600">
                      {tenant.phone_number || 'Not provided'}
                    </td>
                    <td className="px-6 py-4">
                      <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-xs font-semibold uppercase text-slate-700">
                        <Globe2 className="h-3 w-3 text-blue-600" />
                        {tenant.preferred_language}
                      </span>
                    </td>
                    <td className="px-6 py-4">
                      <p className="flex items-center gap-1.5 font-medium text-navy-900">
                        <Building2 className="h-3.5 w-3.5 text-slate-400" />
                        {tenant.assigned_unit.property_name}
                      </p>
                      <p className="text-xs text-slate-500">
                        {tenant.assigned_unit.block_name
                          ? `${tenant.assigned_unit.block_name} · `
                          : ''}
                        Unit {tenant.assigned_unit.unit_number}
                      </p>
                    </td>
                    <td className="px-6 py-4">
                      <span
                        className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                          tenant.assigned_unit.assignment_active
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                            : 'border-slate-300 bg-slate-100 text-slate-700'
                        }`}
                      >
                        {tenant.assigned_unit.assignment_active
                          ? 'Active'
                          : 'Moved Out'}
                      </span>
                      {!tenant.assigned_unit.assignment_active &&
                        tenant.assigned_unit.move_out_date && (
                          <p className="mt-1 text-[11px] text-slate-500">
                            {tenant.assigned_unit.move_out_date}
                          </p>
                        )}
                    </td>
                    <td className="px-6 py-4 text-right">
                      <Link
                        to={`/owner/tenants/${tenant.id}`}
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

      {/* Invitations Management Section */}
      <InvitationsSection
        properties={properties}
        refreshSignal={invitationsRefreshSignal}
        onChanged={loadTenants}
      />

      <AddTenantModal
        isOpen={isAddModalOpen}
        onClose={() => setIsAddModalOpen(false)}
        onInvited={(invitation) => {
          setSuccessMessage(
            `Invitation created for "${invitation.tenant_name}" (Unit ${invitation.unit_number}). Share the link via WhatsApp from the dialog or resend anytime below.`,
          )
          setInvitationsRefreshSignal((prev) => prev + 1)
        }}
        onReassigned={(response) => {
          setIsAddModalOpen(false)
          setSuccessMessage(response.message)
          loadTenants()
        }}
      />
    </div>
  )
}
