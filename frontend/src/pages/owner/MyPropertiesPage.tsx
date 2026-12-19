import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Eye,
  Layers,
  Loader2,
  MapPin,
  Pencil,
  Plus,
  Search,
  Trash2,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import ConfirmDeleteModal from '../../components/owner/ConfirmDeleteModal.tsx'
import PropertyFormModal from '../../components/owner/PropertyFormModal.tsx'
import { useAuth } from '../../context/AuthContext.tsx'
import { useOwnerApiError } from '../../hooks/useOwnerApiError.ts'
import { propertyApi } from '../../lib/api.ts'
import {
  formatPropertyType,
  type Property,
  type PropertyCreatePayload,
} from '../../types/property.ts'

export default function MyPropertiesPage() {
  const { token } = useAuth()
  const handleApiError = useOwnerApiError()

  const [properties, setProperties] = useState<Property[]>([])
  const [searchQuery, setSearchQuery] = useState('')
  const [isLoading, setIsLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [successMessage, setSuccessMessage] = useState<string | null>(null)

  const [modalMode, setModalMode] = useState<'create' | 'edit'>('create')
  const [isFormOpen, setIsFormOpen] = useState(false)
  const [editingProperty, setEditingProperty] = useState<Property | null>(null)

  const [deleteTarget, setDeleteTarget] = useState<Property | null>(null)
  const [isDeleting, setIsDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)

  const loadProperties = useCallback(async () => {
    if (!token) return
    setIsLoading(true)
    setErrorMessage(null)
    try {
      const list = await propertyApi.list(token)
      setProperties(list)
    } catch (error) {
      setErrorMessage(handleApiError(error, 'Failed to load properties.'))
    } finally {
      setIsLoading(false)
    }
  }, [handleApiError, token])

  useEffect(() => {
    loadProperties()
  }, [loadProperties])

  const filteredProperties = useMemo(() => {
    const query = searchQuery.trim().toLowerCase()
    if (!query) return properties
    return properties.filter(
      (p) =>
        p.property_name.toLowerCase().includes(query) ||
        p.city.toLowerCase().includes(query) ||
        p.state.toLowerCase().includes(query) ||
        p.address.toLowerCase().includes(query),
    )
  }, [properties, searchQuery])

  function openCreateModal() {
    setSuccessMessage(null)
    setEditingProperty(null)
    setModalMode('create')
    setIsFormOpen(true)
  }

  function openEditModal(property: Property) {
    setSuccessMessage(null)
    setEditingProperty(property)
    setModalMode('edit')
    setIsFormOpen(true)
  }

  async function handleFormSubmit(payload: PropertyCreatePayload) {
    if (!token) return
    if (modalMode === 'create') {
      const created = await propertyApi.create(token, payload)
      setProperties((prev) => [created, ...prev])
      setSuccessMessage(`"${created.property_name}" was added successfully.`)
    } else if (editingProperty) {
      const updated = await propertyApi.update(token, editingProperty.id, payload)
      setProperties((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item)),
      )
      setSuccessMessage(`"${updated.property_name}" was updated successfully.`)
    }
  }

  async function handleConfirmDelete() {
    if (!token || !deleteTarget) return
    setIsDeleting(true)
    setDeleteError(null)
    try {
      await propertyApi.remove(token, deleteTarget.id)
      const removedName = deleteTarget.property_name
      setProperties((prev) => prev.filter((item) => item.id !== deleteTarget.id))
      setDeleteTarget(null)
      setSuccessMessage(`"${removedName}" was deleted along with its blocks and units.`)
    } catch (error) {
      setDeleteError(handleApiError(error, 'Failed to delete property.'))
    } finally {
      setIsDeleting(false)
    }
  }

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="flex flex-col items-stretch justify-between gap-4 sm:flex-row sm:items-center">
        <div className="relative flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by name, city, or address…"
            className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pl-10 pr-4 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
          />
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-navy-900 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-navy-800"
        >
          <Plus className="h-4 w-4" />
          Add Property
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
            onClick={loadProperties}
            className="text-xs font-semibold underline hover:text-red-900"
          >
            Retry
          </button>
        </div>
      )}

      {/* Content */}
      {isLoading ? (
        <div className="flex items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white py-20 text-sm text-slate-500">
          <Loader2 className="h-5 w-5 animate-spin text-blue-600" />
          Loading your properties…
        </div>
      ) : filteredProperties.length === 0 ? (
        <div className="rounded-2xl border border-slate-200/90 bg-white px-6 py-16 text-center shadow-xs">
          <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-50 text-blue-600 ring-1 ring-blue-100">
            <Building2 className="h-7 w-7" strokeWidth={1.8} />
          </span>
          <h2 className="mt-5 text-lg font-semibold text-navy-900">
            {properties.length === 0
              ? 'No properties yet'
              : 'No matching properties'}
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-slate-500">
            {properties.length === 0
              ? 'Create your first property record to manage building blocks, floors, and apartment units.'
              : 'Try adjusting your search query or clear the filter.'}
          </p>
          {properties.length === 0 && (
            <button
              type="button"
              onClick={openCreateModal}
              className="mt-6 inline-flex items-center gap-2 rounded-xl bg-navy-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-navy-800"
            >
              <Plus className="h-4 w-4" />
              Add Your First Property
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
          {filteredProperties.map((property) => (
            <article
              key={property.id}
              className="flex flex-col justify-between rounded-2xl border border-slate-200/90 bg-white p-6 shadow-xs transition-all hover:border-blue-300/80 hover:shadow-md hover:shadow-navy-900/[0.05]"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-navy-900 text-blue-400">
                    <Building2 className="h-5 w-5" strokeWidth={1.85} />
                  </span>
                  <span className="rounded-full border border-blue-200/80 bg-blue-50 px-2.5 py-0.5 text-xs font-semibold text-blue-700">
                    {formatPropertyType(property.property_type)}
                  </span>
                </div>

                <h2 className="mt-4 text-lg font-bold tracking-tight text-navy-900">
                  {property.property_name}
                </h2>
                <p className="mt-1.5 flex items-start gap-1.5 text-sm text-slate-600">
                  <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                  <span>
                    {property.address}, {property.city}, {property.state}{' '}
                    {property.postal_code}
                  </span>
                </p>

                {property.description && (
                  <p className="mt-3 line-clamp-2 text-xs leading-relaxed text-slate-500">
                    {property.description}
                  </p>
                )}

                <div className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">
                  <Layers className="h-3.5 w-3.5 text-blue-600" />
                  {property.total_floors}{' '}
                  {property.total_floors === 1 ? 'floor' : 'floors'}
                </div>
              </div>

              <div className="mt-6 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4">
                <Link
                  to={`/owner/properties/${property.id}`}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-navy-900 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-navy-800"
                >
                  <Eye className="h-3.5 w-3.5" />
                  Details
                </Link>
                <button
                  type="button"
                  onClick={() => openEditModal(property)}
                  className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-navy-900 transition-colors hover:border-blue-300 hover:bg-blue-50/50"
                  aria-label={`Edit ${property.property_name}`}
                >
                  <Pencil className="h-3.5 w-3.5" />
                  Edit
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDeleteError(null)
                    setDeleteTarget(property)
                  }}
                  className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white p-2 text-slate-500 transition-colors hover:border-red-300 hover:bg-red-50 hover:text-red-600"
                  aria-label={`Delete ${property.property_name}`}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Modals */}
      <PropertyFormModal
        isOpen={isFormOpen}
        mode={modalMode}
        initialProperty={editingProperty}
        onClose={() => setIsFormOpen(false)}
        onSubmit={handleFormSubmit}
      />

      <ConfirmDeleteModal
        isOpen={Boolean(deleteTarget)}
        title={`Delete "${deleteTarget?.property_name || 'property'}"?`}
        description="This permanently removes the property along with all of its building blocks and apartment units from PostgreSQL. This action cannot be undone."
        isDeleting={isDeleting}
        errorMessage={deleteError}
        onCancel={() => {
          setDeleteTarget(null)
          setDeleteError(null)
        }}
        onConfirm={handleConfirmDelete}
      />
    </div>
  )
}
