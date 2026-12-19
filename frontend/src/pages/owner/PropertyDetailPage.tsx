import { useCallback, useEffect, useState } from 'react'
import {
  AlertCircle,
  ArrowLeft,
  Building2,
  DoorOpen,
  Layers,
  Loader2,
  MapPin,
  Pencil,
  Trash2,
} from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import ConfirmDeleteModal from '../../components/owner/ConfirmDeleteModal.tsx'
import PropertyFormModal from '../../components/owner/PropertyFormModal.tsx'
import { useAuth } from '../../context/AuthContext.tsx'
import { useOwnerApiError } from '../../hooks/useOwnerApiError.ts'
import { propertyApi } from '../../lib/api.ts'
import {
  formatPropertyType,
  type PropertyCreatePayload,
  type PropertyDetail,
} from '../../types/property.ts'

export default function PropertyDetailPage() {
  const { propertyId } = useParams<{ propertyId: string }>()
  const { token } = useAuth()
  const navigate = useNavigate()
  const handleApiError = useOwnerApiError()

  const [property, setProperty] = useState<PropertyDetail | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [isEditOpen, setIsEditOpen] = useState(false)
  const [isDeleteOpen, setIsDeleteOpen] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)

  const loadDetail = useCallback(async () => {
    if (!token || !propertyId) return
    setIsLoading(true)
    setErrorMessage(null)
    try {
      const detail = await propertyApi.getDetail(token, propertyId)
      setProperty(detail)
    } catch (error) {
      setErrorMessage(handleApiError(error, 'Unable to load property details.'))
    } finally {
      setIsLoading(false)
    }
  }, [handleApiError, propertyId, token])

  useEffect(() => {
    loadDetail()
  }, [loadDetail])

  async function handleUpdate(payload: PropertyCreatePayload) {
    if (!token || !property) return
    const updated = await propertyApi.update(token, property.id, payload)
    setProperty({ ...property, ...updated })
  }

  async function handleDelete() {
    if (!token || !property) return
    setIsDeleting(true)
    setDeleteError(null)
    try {
      await propertyApi.remove(token, property.id)
      navigate('/owner/properties', { replace: true })
    } catch (error) {
      setDeleteError(handleApiError(error, 'Unable to delete property.'))
    } finally {
      setIsDeleting(false)
    }
  }

  if (isLoading) {
    return (
      <div className="flex items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white py-20 text-sm text-slate-500">
        <Loader2 className="h-5 w-5 animate-spin text-blue-600" />
        Loading property details…
      </div>
    )
  }

  if (errorMessage || !property) {
    return (
      <div className="space-y-4">
        <Link
          to="/owner/properties"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-navy-900"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to My Properties
        </Link>
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-700"
        >
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
          <span>{errorMessage || 'Property not found.'}</span>
        </div>
      </div>
    )
  }

  const blockNameById = new Map(property.blocks.map((b) => [b.id, b.block_name]))

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to="/owner/properties"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-navy-900"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to My Properties
        </Link>

        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            to={`/owner/buildings?property=${encodeURIComponent(property.id)}`}
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-blue-700"
          >
            <Layers className="h-4 w-4" />
            Manage Blocks &amp; Units
          </Link>
          <button
            type="button"
            onClick={() => setIsEditOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-navy-900 hover:bg-slate-50"
          >
            <Pencil className="h-4 w-4" />
            Edit
          </button>
          <button
            type="button"
            onClick={() => setIsDeleteOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-white px-4 py-2 text-sm font-semibold text-red-600 hover:bg-red-50"
          >
            <Trash2 className="h-4 w-4" />
            Delete
          </button>
        </div>
      </div>

      {/* Property Info Card */}
      <section className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-xs sm:p-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-4">
            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-navy-900 text-blue-400">
              <Building2 className="h-7 w-7" strokeWidth={1.85} />
            </span>
            <div>
              <span className="inline-flex rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-xs font-semibold text-blue-700">
                {formatPropertyType(property.property_type)}
              </span>
              <h2 className="mt-2 text-2xl font-bold tracking-tight text-navy-900">
                {property.property_name}
              </h2>
              <p className="mt-1.5 flex items-center gap-1.5 text-sm text-slate-600">
                <MapPin className="h-4 w-4 shrink-0 text-slate-400" />
                {property.address}, {property.city}, {property.state}{' '}
                {property.postal_code}
              </p>
            </div>
          </div>

          <div className="flex gap-3">
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-center">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Floors
              </p>
              <p className="mt-0.5 text-xl font-bold text-navy-900">
                {property.total_floors}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-center">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Blocks
              </p>
              <p className="mt-0.5 text-xl font-bold text-navy-900">
                {property.blocks.length}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-center">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Units
              </p>
              <p className="mt-0.5 text-xl font-bold text-navy-900">
                {property.units.length}
              </p>
            </div>
          </div>
        </div>

        {property.description && (
          <div className="mt-6 border-t border-slate-100 pt-5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Description
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-700">
              {property.description}
            </p>
          </div>
        )}
      </section>

      {/* Blocks & Units Summary */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <section className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-xs">
          <h3 className="flex items-center gap-2 text-base font-semibold text-navy-900">
            <Layers className="h-4 w-4 text-blue-600" />
            Building Blocks ({property.blocks.length})
          </h3>

          {property.blocks.length === 0 ? (
            <p className="mt-4 text-sm text-slate-500">
              No building blocks configured yet.
            </p>
          ) : (
            <ul className="mt-4 space-y-2.5">
              {property.blocks.map((block) => (
                <li
                  key={block.id}
                  className="flex items-center justify-between rounded-xl border border-slate-200/80 bg-slate-50/70 px-4 py-3 text-sm"
                >
                  <span className="font-semibold text-navy-900">
                    {block.block_name}
                  </span>
                  <span className="text-xs font-medium text-slate-500">
                    {block.total_floors} floors
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-xs lg:col-span-2">
          <h3 className="flex items-center gap-2 text-base font-semibold text-navy-900">
            <DoorOpen className="h-4 w-4 text-blue-600" />
            Apartment Units ({property.units.length})
          </h3>

          {property.units.length === 0 ? (
            <p className="mt-4 text-sm text-slate-500">
              No apartment units added yet.
            </p>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[480px] text-left text-sm">
                <thead className="border-b border-slate-100 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="py-2.5 pr-4">Unit</th>
                    <th className="py-2.5 pr-4">Block</th>
                    <th className="py-2.5 pr-4">Floor</th>
                    <th className="py-2.5 pr-4">Beds / Baths</th>
                    <th className="py-2.5 text-right">Area (sq ft)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {property.units.map((unit) => (
                    <tr key={unit.id}>
                      <td className="py-3 pr-4 font-semibold text-navy-900">
                        {unit.unit_number}
                      </td>
                      <td className="py-3 pr-4 text-slate-600">
                        {unit.block_id
                          ? blockNameById.get(unit.block_id) || '—'
                          : 'Unassigned'}
                      </td>
                      <td className="py-3 pr-4 text-slate-600">
                        {unit.floor_number}
                      </td>
                      <td className="py-3 pr-4 text-slate-600">
                        {unit.bedrooms} BD · {unit.bathrooms} BA
                      </td>
                      <td className="py-3 text-right font-medium text-slate-700">
                        {unit.area_sqft.toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      <PropertyFormModal
        isOpen={isEditOpen}
        mode="edit"
        initialProperty={property}
        onClose={() => setIsEditOpen(false)}
        onSubmit={handleUpdate}
      />

      <ConfirmDeleteModal
        isOpen={isDeleteOpen}
        title={`Delete "${property.property_name}"?`}
        description="This permanently removes the property and all associated building blocks and apartment units."
        isDeleting={isDeleting}
        errorMessage={deleteError}
        onCancel={() => {
          setIsDeleteOpen(false)
          setDeleteError(null)
        }}
        onConfirm={handleDelete}
      />
    </div>
  )
}
