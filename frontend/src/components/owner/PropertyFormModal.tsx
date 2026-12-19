import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { AlertCircle, Loader2, X } from 'lucide-react'
import { ApiError } from '../../lib/api.ts'
import {
  PROPERTY_TYPE_OPTIONS,
  type Property,
  type PropertyCreatePayload,
  type PropertyType,
} from '../../types/property.ts'

interface PropertyFormModalProps {
  isOpen: boolean
  mode: 'create' | 'edit'
  initialProperty?: Property | null
  onClose: () => void
  onSubmit: (payload: PropertyCreatePayload) => Promise<void>
}

export default function PropertyFormModal({
  isOpen,
  mode,
  initialProperty,
  onClose,
  onSubmit,
}: PropertyFormModalProps) {
  const [propertyName, setPropertyName] = useState('')
  const [propertyType, setPropertyType] = useState<PropertyType>('APARTMENT')
  const [address, setAddress] = useState('')
  const [city, setCity] = useState('')
  const [state, setState] = useState('')
  const [postalCode, setPostalCode] = useState('')
  const [totalFloors, setTotalFloors] = useState('1')
  const [description, setDescription] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})

  useEffect(() => {
    if (!isOpen) return
    if (mode === 'edit' && initialProperty) {
      setPropertyName(initialProperty.property_name)
      setPropertyType(initialProperty.property_type)
      setAddress(initialProperty.address)
      setCity(initialProperty.city)
      setState(initialProperty.state)
      setPostalCode(initialProperty.postal_code)
      setTotalFloors(String(initialProperty.total_floors))
      setDescription(initialProperty.description ?? '')
    } else {
      setPropertyName('')
      setPropertyType('APARTMENT')
      setAddress('')
      setCity('')
      setState('')
      setPostalCode('')
      setTotalFloors('1')
      setDescription('')
    }
    setErrorMessage(null)
    setFieldErrors({})
  }, [isOpen, mode, initialProperty])

  if (!isOpen) return null

  function clearError(field: string) {
    if (fieldErrors[field]) {
      setFieldErrors((prev) => ({ ...prev, [field]: '' }))
    }
  }

  function validate(): boolean {
    const errors: Record<string, string> = {}
    if (!propertyName.trim()) errors.property_name = 'Property name is required.'
    if (!address.trim()) errors.address = 'Address is required.'
    if (!city.trim()) errors.city = 'City is required.'
    if (!state.trim()) errors.state = 'State is required.'
    if (!postalCode.trim()) errors.postal_code = 'Postal code is required.'

    const floorsNum = Number(totalFloors)
    if (!Number.isInteger(floorsNum) || floorsNum < 1 || floorsNum > 200) {
      errors.total_floors = 'Total floors must be a whole number between 1 and 200.'
    }

    setFieldErrors(errors)
    return Object.keys(errors).length === 0
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setErrorMessage(null)

    if (!validate()) return

    setIsSubmitting(true)
    try {
      await onSubmit({
        property_name: propertyName.trim(),
        property_type: propertyType,
        address: address.trim(),
        city: city.trim(),
        state: state.trim(),
        postal_code: postalCode.trim(),
        total_floors: Number(totalFloors),
        description: description.trim() || null,
      })
      onClose()
    } catch (error) {
      if (error instanceof ApiError) {
        setErrorMessage(error.message)
        if (error.fieldErrors) setFieldErrors(error.fieldErrors)
      } else {
        setErrorMessage('Could not save property. Please try again.')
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

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="property-modal-title"
    >
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="sticky top-0 flex items-center justify-between border-b border-slate-200 bg-white px-6 py-4">
          <div>
            <h2
              id="property-modal-title"
              className="text-lg font-bold tracking-tight text-navy-900"
            >
              {mode === 'create' ? 'Add New Property' : 'Edit Property'}
            </h2>
            <p className="text-xs text-slate-500">
              {mode === 'create'
                ? 'Register a residential property under your owner account.'
                : 'Update property details saved in PostgreSQL.'}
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

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="prop-name" className="mb-1.5 block text-sm font-medium text-navy-900">
                Property name
              </label>
              <input
                id="prop-name"
                type="text"
                value={propertyName}
                onChange={(e) => {
                  setPropertyName(e.target.value)
                  clearError('property_name')
                }}
                placeholder="Harbor View Residency"
                className={inputClass('property_name')}
              />
              {fieldErrors.property_name && (
                <p className="mt-1 text-xs font-medium text-red-600">{fieldErrors.property_name}</p>
              )}
            </div>

            <div>
              <label htmlFor="prop-type" className="mb-1.5 block text-sm font-medium text-navy-900">
                Property type
              </label>
              <select
                id="prop-type"
                value={propertyType}
                onChange={(e) => setPropertyType(e.target.value as PropertyType)}
                className={inputClass('property_type')}
              >
                {PROPERTY_TYPE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="prop-address" className="mb-1.5 block text-sm font-medium text-navy-900">
              Street address
            </label>
            <input
              id="prop-address"
              type="text"
              value={address}
              onChange={(e) => {
                setAddress(e.target.value)
                clearError('address')
              }}
              placeholder="42 Marina Boulevard"
              className={inputClass('address')}
            />
            {fieldErrors.address && (
              <p className="mt-1 text-xs font-medium text-red-600">{fieldErrors.address}</p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor="prop-city" className="mb-1.5 block text-sm font-medium text-navy-900">
                City
              </label>
              <input
                id="prop-city"
                type="text"
                value={city}
                onChange={(e) => {
                  setCity(e.target.value)
                  clearError('city')
                }}
                placeholder="Bengaluru"
                className={inputClass('city')}
              />
              {fieldErrors.city && (
                <p className="mt-1 text-xs font-medium text-red-600">{fieldErrors.city}</p>
              )}
            </div>

            <div>
              <label htmlFor="prop-state" className="mb-1.5 block text-sm font-medium text-navy-900">
                State
              </label>
              <input
                id="prop-state"
                type="text"
                value={state}
                onChange={(e) => {
                  setState(e.target.value)
                  clearError('state')
                }}
                placeholder="Karnataka"
                className={inputClass('state')}
              />
              {fieldErrors.state && (
                <p className="mt-1 text-xs font-medium text-red-600">{fieldErrors.state}</p>
              )}
            </div>

            <div>
              <label htmlFor="prop-postal" className="mb-1.5 block text-sm font-medium text-navy-900">
                Postal code
              </label>
              <input
                id="prop-postal"
                type="text"
                value={postalCode}
                onChange={(e) => {
                  setPostalCode(e.target.value)
                  clearError('postal_code')
                }}
                placeholder="560001"
                className={inputClass('postal_code')}
              />
              {fieldErrors.postal_code && (
                <p className="mt-1 text-xs font-medium text-red-600">{fieldErrors.postal_code}</p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor="prop-floors" className="mb-1.5 block text-sm font-medium text-navy-900">
                Total floors
              </label>
              <input
                id="prop-floors"
                type="number"
                min={1}
                max={200}
                step={1}
                value={totalFloors}
                onChange={(e) => {
                  setTotalFloors(e.target.value)
                  clearError('total_floors')
                }}
                className={inputClass('total_floors')}
              />
              {fieldErrors.total_floors && (
                <p className="mt-1 text-xs font-medium text-red-600">{fieldErrors.total_floors}</p>
              )}
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="prop-description" className="mb-1.5 block text-sm font-medium text-navy-900">
                Description <span className="text-xs font-normal text-slate-400">(optional)</span>
              </label>
              <textarea
                id="prop-description"
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Notes about amenities, wings, or building structure"
                className={inputClass('description')}
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-navy-900 transition-colors hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex items-center gap-2 rounded-xl bg-navy-900 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-navy-800 disabled:cursor-not-allowed disabled:opacity-65"
            >
              {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
              {mode === 'create' ? 'Create Property' : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
