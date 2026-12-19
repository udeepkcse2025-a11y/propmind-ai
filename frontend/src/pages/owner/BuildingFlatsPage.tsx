import { useCallback, useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  DoorOpen,
  Layers,
  Loader2,
  Plus,
} from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import InfrastructureTopologySection from '../../components/owner/InfrastructureTopologySection.tsx'
import { useAuth } from '../../context/AuthContext.tsx'
import { useOwnerApiError } from '../../hooks/useOwnerApiError.ts'
import { ApiError, propertyApi } from '../../lib/api.ts'
import type {
  ApartmentUnit,
  BuildingBlock,
  Property,
} from '../../types/property.ts'

export default function BuildingFlatsPage() {
  const { token } = useAuth()
  const handleApiError = useOwnerApiError()
  const [searchParams, setSearchParams] = useSearchParams()

  const [properties, setProperties] = useState<Property[]>([])
  const [selectedPropertyId, setSelectedPropertyId] = useState<string>('')
  const [blocks, setBlocks] = useState<BuildingBlock[]>([])
  const [units, setUnits] = useState<ApartmentUnit[]>([])

  const [isLoadingProperties, setIsLoadingProperties] = useState(true)
  const [isLoadingStructure, setIsLoadingStructure] = useState(false)
  const [pageError, setPageError] = useState<string | null>(null)
  const [successMessage, setSuccessMessage] = useState<string | null>(null)

  // Block form state
  const [blockName, setBlockName] = useState('')
  const [blockFloors, setBlockFloors] = useState('1')
  const [isAddingBlock, setIsAddingBlock] = useState(false)
  const [blockError, setBlockError] = useState<string | null>(null)

  // Unit form state
  const [unitBlockId, setUnitBlockId] = useState('')
  const [unitNumber, setUnitNumber] = useState('')
  const [floorNumber, setFloorNumber] = useState('1')
  const [bedrooms, setBedrooms] = useState('2')
  const [bathrooms, setBathrooms] = useState('2')
  const [areaSqft, setAreaSqft] = useState('1000')
  const [isAddingUnit, setIsAddingUnit] = useState(false)
  const [unitError, setUnitError] = useState<string | null>(null)

  const loadProperties = useCallback(async () => {
    if (!token) return
    setIsLoadingProperties(true)
    setPageError(null)
    try {
      const list = await propertyApi.list(token)
      setProperties(list)
      const requestedId = searchParams.get('property')
      if (requestedId && list.some((p) => p.id === requestedId)) {
        setSelectedPropertyId(requestedId)
      } else if (list.length > 0) {
        setSelectedPropertyId(list[0].id)
      } else {
        setSelectedPropertyId('')
      }
    } catch (error) {
      setPageError(handleApiError(error, 'Failed to load properties.'))
    } finally {
      setIsLoadingProperties(false)
    }
  }, [handleApiError, searchParams, token])

  useEffect(() => {
    loadProperties()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token])

  const loadStructure = useCallback(
    async (propertyId: string) => {
      if (!token || !propertyId) {
        setBlocks([])
        setUnits([])
        return
      }
      setIsLoadingStructure(true)
      setPageError(null)
      try {
        const [loadedBlocks, loadedUnits] = await Promise.all([
          propertyApi.listBlocks(token, propertyId),
          propertyApi.listUnits(token, propertyId),
        ])
        setBlocks(loadedBlocks)
        setUnits(loadedUnits)
      } catch (error) {
        setPageError(
          handleApiError(error, 'Failed to load blocks and apartment units.'),
        )
      } finally {
        setIsLoadingStructure(false)
      }
    },
    [handleApiError, token],
  )

  useEffect(() => {
    if (selectedPropertyId) {
      loadStructure(selectedPropertyId)
      setUnitBlockId('')
      setBlockError(null)
      setUnitError(null)
    }
  }, [loadStructure, selectedPropertyId])

  function handleSelectProperty(propertyId: string) {
    setSelectedPropertyId(propertyId)
    setSuccessMessage(null)
    setSearchParams(propertyId ? { property: propertyId } : {}, { replace: true })
  }

  async function handleAddBlock(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!token || !selectedPropertyId) return
    setBlockError(null)
    setSuccessMessage(null)

    const trimmedName = blockName.trim()
    const floors = Number(blockFloors)
    if (!trimmedName) {
      setBlockError('Block name is required.')
      return
    }
    if (!Number.isInteger(floors) || floors < 1 || floors > 200) {
      setBlockError('Total floors must be a whole number between 1 and 200.')
      return
    }

    setIsAddingBlock(true)
    try {
      const created = await propertyApi.createBlock(token, selectedPropertyId, {
        block_name: trimmedName,
        total_floors: floors,
      })
      setBlocks((prev) =>
        [...prev, created].sort((a, b) => a.block_name.localeCompare(b.block_name)),
      )
      setBlockName('')
      setBlockFloors('1')
      setSuccessMessage(`Building block "${created.block_name}" created.`)
    } catch (error) {
      if (error instanceof ApiError) {
        setBlockError(handleApiError(error, error.message))
      } else {
        setBlockError('Unable to create building block.')
      }
    } finally {
      setIsAddingBlock(false)
    }
  }

  async function handleAddUnit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!token || !selectedPropertyId) return
    setUnitError(null)
    setSuccessMessage(null)

    const trimmedUnit = unitNumber.trim()
    const floorNum = Number(floorNumber)
    const bedNum = Number(bedrooms)
    const bathNum = Number(bathrooms)
    const areaNum = Number(areaSqft)

    if (!trimmedUnit) {
      setUnitError('Unit number is required.')
      return
    }
    if (!Number.isInteger(floorNum) || floorNum < 0) {
      setUnitError('Floor number must be 0 or greater.')
      return
    }
    if (!Number.isInteger(bedNum) || bedNum < 0) {
      setUnitError('Bedrooms must be 0 or greater.')
      return
    }
    if (Number.isNaN(bathNum) || bathNum <= 0) {
      setUnitError('Bathrooms must be greater than 0.')
      return
    }
    if (Number.isNaN(areaNum) || areaNum <= 0) {
      setUnitError('Area (sq ft) must be greater than 0.')
      return
    }

    setIsAddingUnit(true)
    try {
      const created = await propertyApi.createUnit(token, selectedPropertyId, {
        block_id: unitBlockId || null,
        unit_number: trimmedUnit,
        floor_number: floorNum,
        bedrooms: bedNum,
        bathrooms: bathNum,
        area_sqft: areaNum,
      })
      setUnits((prev) =>
        [...prev, created].sort(
          (a, b) =>
            a.floor_number - b.floor_number ||
            a.unit_number.localeCompare(b.unit_number),
        ),
      )
      setUnitNumber('')
      setSuccessMessage(`Apartment unit "${created.unit_number}" created.`)
    } catch (error) {
      if (error instanceof ApiError) {
        setUnitError(handleApiError(error, error.message))
      } else {
        setUnitError('Unable to create apartment unit.')
      }
    } finally {
      setIsAddingUnit(false)
    }
  }

  // Group units by Block → Floor
  const groupedByBlock = useMemo(() => {
    const groups: Array<{
      key: string
      title: string
      subtitle: string
      floors: Array<{ floor: number; units: ApartmentUnit[] }>
    }> = []

    const groupUnitsByFloor = (blockUnits: ApartmentUnit[]) => {
      const floorMap = new Map<number, ApartmentUnit[]>()
      for (const unit of blockUnits) {
        const list = floorMap.get(unit.floor_number) ?? []
        list.push(unit)
        floorMap.set(unit.floor_number, list)
      }
      return Array.from(floorMap.entries())
        .sort(([a], [b]) => a - b)
        .map(([floor, list]) => ({
          floor,
          units: list.sort((a, b) => a.unit_number.localeCompare(b.unit_number)),
        }))
    }

    for (const block of blocks) {
      const blockUnits = units.filter((u) => u.block_id === block.id)
      groups.push({
        key: block.id,
        title: block.block_name,
        subtitle: `${block.total_floors} ${block.total_floors === 1 ? 'floor' : 'floors'} · ${blockUnits.length} ${blockUnits.length === 1 ? 'unit' : 'units'}`,
        floors: groupUnitsByFloor(blockUnits),
      })
    }

    const unassigned = units.filter((u) => !u.block_id)
    if (unassigned.length > 0) {
      groups.push({
        key: 'unassigned',
        title: 'Direct Property Units (No Block)',
        subtitle: `${unassigned.length} ${unassigned.length === 1 ? 'unit' : 'units'}`,
        floors: groupUnitsByFloor(unassigned),
      })
    }

    return groups
  }, [blocks, units])

  const inputClass =
    'w-full rounded-xl border border-slate-300 bg-slate-50/60 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20'

  if (isLoadingProperties) {
    return (
      <div className="flex items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white py-20 text-sm text-slate-500">
        <Loader2 className="h-5 w-5 animate-spin text-blue-600" />
        Loading properties…
      </div>
    )
  }

  if (properties.length === 0) {
    return (
      <div className="rounded-2xl border border-slate-200/90 bg-white px-6 py-16 text-center shadow-xs">
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-50 text-blue-600 ring-1 ring-blue-100">
          <Building2 className="h-7 w-7" />
        </span>
        <h2 className="mt-5 text-lg font-semibold text-navy-900">
          Add a property first
        </h2>
        <p className="mx-auto mt-2 max-w-md text-sm text-slate-500">
          Building blocks and apartment units belong to a property. Create your first
          property to organize towers, floors, and flats.
        </p>
        <Link
          to="/owner/properties"
          className="mt-6 inline-flex items-center gap-2 rounded-xl bg-navy-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-navy-800"
        >
          <Plus className="h-4 w-4" />
          Go to My Properties
        </Link>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* Property Selector Bar */}
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs sm:flex-row sm:items-center">
        <div>
          <label
            htmlFor="select-property"
            className="text-xs font-semibold uppercase tracking-wider text-slate-500"
          >
            Selected Property
          </label>
          <p className="mt-0.5 text-sm text-slate-600">
            Manage blocks, floors, and apartment units for this property.
          </p>
        </div>

        <select
          id="select-property"
          value={selectedPropertyId}
          onChange={(e) => handleSelectProperty(e.target.value)}
          className="w-full rounded-xl border border-slate-300 bg-slate-50 px-4 py-2.5 text-sm font-semibold text-navy-900 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20 sm:w-80"
        >
          {properties.map((p) => (
            <option key={p.id} value={p.id}>
              {p.property_name} — {p.city}
            </option>
          ))}
        </select>
      </div>

      {/* Global Alerts */}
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

      {pageError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
          <span>{pageError}</span>
        </div>
      )}

      {/* Creation Forms */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
        {/* Add Building Block Form */}
        <section className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-xs lg:col-span-2">
          <h2 className="flex items-center gap-2 text-base font-semibold text-navy-900">
            <Layers className="h-4 w-4 text-blue-600" />
            Add Building Block
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Optional tower, wing, or block inside the selected property.
          </p>

          {blockError && (
            <div
              role="alert"
              className="mt-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-700"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <span>{blockError}</span>
            </div>
          )}

          <form onSubmit={handleAddBlock} noValidate className="mt-4 space-y-3.5">
            <div>
              <label htmlFor="block-name" className="mb-1 block text-xs font-semibold text-navy-900">
                Block name
              </label>
              <input
                id="block-name"
                type="text"
                value={blockName}
                onChange={(e) => setBlockName(e.target.value)}
                placeholder="Tower A"
                className={inputClass}
              />
            </div>

            <div>
              <label htmlFor="block-floors" className="mb-1 block text-xs font-semibold text-navy-900">
                Total floors
              </label>
              <input
                id="block-floors"
                type="number"
                min={1}
                max={200}
                value={blockFloors}
                onChange={(e) => setBlockFloors(e.target.value)}
                className={inputClass}
              />
            </div>

            <button
              type="submit"
              disabled={isAddingBlock}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-navy-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-navy-800 disabled:cursor-not-allowed disabled:opacity-65"
            >
              {isAddingBlock ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Plus className="h-4 w-4" />
              )}
              Add Block
            </button>
          </form>
        </section>

        {/* Add Apartment Unit Form */}
        <section className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-xs lg:col-span-3">
          <h2 className="flex items-center gap-2 text-base font-semibold text-navy-900">
            <DoorOpen className="h-4 w-4 text-blue-600" />
            Add Apartment Unit
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Unit numbers must be unique within the selected property.
          </p>

          {unitError && (
            <div
              role="alert"
              className="mt-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-700"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <span>{unitError}</span>
            </div>
          )}

          <form onSubmit={handleAddUnit} noValidate className="mt-4 space-y-3.5">
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <div>
                <label htmlFor="unit-block" className="mb-1 block text-xs font-semibold text-navy-900">
                  Block <span className="font-normal text-slate-400">(optional)</span>
                </label>
                <select
                  id="unit-block"
                  value={unitBlockId}
                  onChange={(e) => setUnitBlockId(e.target.value)}
                  className={inputClass}
                >
                  <option value="">No specific block</option>
                  {blocks.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.block_name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="unit-number" className="mb-1 block text-xs font-semibold text-navy-900">
                  Unit number
                </label>
                <input
                  id="unit-number"
                  type="text"
                  value={unitNumber}
                  onChange={(e) => setUnitNumber(e.target.value)}
                  placeholder="A-101"
                  className={inputClass}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-4">
              <div>
                <label htmlFor="unit-floor" className="mb-1 block text-xs font-semibold text-navy-900">
                  Floor
                </label>
                <input
                  id="unit-floor"
                  type="number"
                  min={0}
                  max={200}
                  value={floorNumber}
                  onChange={(e) => setFloorNumber(e.target.value)}
                  className={inputClass}
                />
              </div>

              <div>
                <label htmlFor="unit-bedrooms" className="mb-1 block text-xs font-semibold text-navy-900">
                  Bedrooms
                </label>
                <input
                  id="unit-bedrooms"
                  type="number"
                  min={0}
                  max={50}
                  value={bedrooms}
                  onChange={(e) => setBedrooms(e.target.value)}
                  className={inputClass}
                />
              </div>

              <div>
                <label htmlFor="unit-bathrooms" className="mb-1 block text-xs font-semibold text-navy-900">
                  Bathrooms
                </label>
                <input
                  id="unit-bathrooms"
                  type="number"
                  min={0.5}
                  max={50}
                  step={0.5}
                  value={bathrooms}
                  onChange={(e) => setBathrooms(e.target.value)}
                  className={inputClass}
                />
              </div>

              <div>
                <label htmlFor="unit-area" className="mb-1 block text-xs font-semibold text-navy-900">
                  Area (sq ft)
                </label>
                <input
                  id="unit-area"
                  type="number"
                  min={1}
                  step="any"
                  value={areaSqft}
                  onChange={(e) => setAreaSqft(e.target.value)}
                  className={inputClass}
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={isAddingUnit}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-65 sm:w-auto"
            >
              {isAddingUnit ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Plus className="h-4 w-4" />
              )}
              Add Apartment Unit
            </button>
          </form>
        </section>
      </div>

      {/* Grouped View by Block & Floor */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-navy-900">
            Units by Block &amp; Floor
          </h2>
          <span className="text-xs font-medium text-slate-500">
            {blocks.length} {blocks.length === 1 ? 'block' : 'blocks'} ·{' '}
            {units.length} {units.length === 1 ? 'unit' : 'units'}
          </span>
        </div>

        {isLoadingStructure ? (
          <div className="flex items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white py-14 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
            Loading building structure…
          </div>
        ) : groupedByBlock.length === 0 ? (
          <div className="rounded-2xl border border-slate-200/90 bg-white px-6 py-12 text-center text-sm text-slate-500 shadow-xs">
            No building blocks or apartment units have been added to this property yet.
          </div>
        ) : (
          <div className="space-y-5">
            {groupedByBlock.map((group) => (
              <div
                key={group.key}
                className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs"
              >
                <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/70 px-6 py-4">
                  <div className="flex items-center gap-3">
                    <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-navy-900 text-blue-400">
                      <Layers className="h-4 w-4" />
                    </span>
                    <div>
                      <h3 className="text-sm font-bold text-navy-900">
                        {group.title}
                      </h3>
                      <p className="text-xs text-slate-500">{group.subtitle}</p>
                    </div>
                  </div>
                </div>

                {group.floors.length === 0 ? (
                  <p className="px-6 py-6 text-sm text-slate-500">
                    No units assigned to this block yet.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {group.floors.map((floorGroup) => (
                      <div key={floorGroup.floor} className="p-5 sm:px-6">
                        <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">
                          {floorGroup.floor === 0
                            ? 'Ground Floor (0)'
                            : `Floor ${floorGroup.floor}`}
                        </p>
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                          {floorGroup.units.map((unit) => (
                            <div
                              key={unit.id}
                              className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-4"
                            >
                              <div className="flex items-center justify-between">
                                <span className="text-sm font-bold text-navy-900">
                                  Unit {unit.unit_number}
                                </span>
                                <span className="rounded-md bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700">
                                  {unit.area_sqft.toLocaleString()} sq ft
                                </span>
                              </div>
                              <p className="mt-2 text-xs text-slate-600">
                                {unit.bedrooms}{' '}
                                {unit.bedrooms === 1 ? 'Bedroom' : 'Bedrooms'} ·{' '}
                                {unit.bathrooms}{' '}
                                {unit.bathrooms === 1 ? 'Bath' : 'Baths'}
                              </p>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {selectedPropertyId && (
        <InfrastructureTopologySection
          propertyId={selectedPropertyId}
          blocks={blocks}
          units={units}
        />
      )}
    </div>
  )
}
