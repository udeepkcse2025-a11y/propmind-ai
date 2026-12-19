import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  GitBranch,
  Loader2,
  Pencil,
  Plus,
  Save,
  Trash2,
  X,
} from 'lucide-react'
import { useAuth } from '../../context/AuthContext.tsx'
import { useOwnerApiError } from '../../hooks/useOwnerApiError.ts'
import { infrastructureApi } from '../../lib/api.ts'
import {
  formatInfrastructureGroupType,
  INFRASTRUCTURE_GROUP_TYPE_OPTIONS,
  type InfrastructureGroup,
  type InfrastructureGroupType,
} from '../../types/insights.ts'
import type { ApartmentUnit, BuildingBlock } from '../../types/property.ts'

interface InfrastructureTopologySectionProps {
  propertyId: string
  blocks: BuildingBlock[]
  units: ApartmentUnit[]
}

export default function InfrastructureTopologySection({
  propertyId,
  blocks,
  units,
}: InfrastructureTopologySectionProps) {
  const { token } = useAuth()
  const handleApiError = useOwnerApiError()

  const [groups, setGroups] = useState<InfrastructureGroup[]>([])
  const [isLoading, setIsLoading] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [successMessage, setSuccessMessage] = useState<string | null>(null)

  // Create form state
  const [name, setName] = useState('')
  const [groupType, setGroupType] = useState<InfrastructureGroupType>('DRAINAGE_STACK')
  const [blockId, setBlockId] = useState('')
  const [notes, setNotes] = useState('')
  const [isCreating, setIsCreating] = useState(false)

  // Edit unit links state
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null)
  const [selectedUnitIds, setSelectedUnitIds] = useState<Set<string>>(new Set())
  const [isSavingLinks, setIsSavingLinks] = useState(false)

  // Delete confirmation state
  const [pendingDelete, setPendingDelete] = useState<InfrastructureGroup | null>(null)
  const [isDeleting, setIsDeleting] = useState(false)

  const loadGroups = useCallback(async () => {
    if (!token || !propertyId) {
      setGroups([])
      return
    }
    setIsLoading(true)
    setErrorMessage(null)
    try {
      const list = await infrastructureApi.list(token, propertyId)
      setGroups(list)
    } catch (error) {
      setErrorMessage(handleApiError(error, 'Failed to load infrastructure groups.'))
    } finally {
      setIsLoading(false)
    }
  }, [handleApiError, propertyId, token])

  useEffect(() => {
    setEditingGroupId(null)
    setPendingDelete(null)
    setBlockId('')
    setSuccessMessage(null)
    loadGroups()
  }, [loadGroups])

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!token || !propertyId) return
    setErrorMessage(null)
    setSuccessMessage(null)

    const trimmedName = name.trim()
    if (!trimmedName) {
      setErrorMessage('Infrastructure group name is required.')
      return
    }

    setIsCreating(true)
    try {
      const created = await infrastructureApi.create(token, propertyId, {
        name: trimmedName,
        group_type: groupType,
        block_id: blockId || null,
        notes: notes.trim() || null,
      })
      setGroups((prev) =>
        [...prev, created].sort((a, b) => a.name.localeCompare(b.name)),
      )
      setName('')
      setNotes('')
      setSuccessMessage(`Infrastructure group "${created.name}" created.`)
    } catch (error) {
      setErrorMessage(handleApiError(error, 'Unable to create infrastructure group.'))
    } finally {
      setIsCreating(false)
    }
  }

  function startEditingLinks(group: InfrastructureGroup) {
    setEditingGroupId(group.id)
    setSelectedUnitIds(new Set(group.unit_ids))
    setErrorMessage(null)
    setSuccessMessage(null)
  }

  function toggleUnitSelection(unitId: string) {
    setSelectedUnitIds((prev) => {
      const next = new Set(prev)
      if (next.has(unitId)) next.delete(unitId)
      else next.add(unitId)
      return next
    })
  }

  async function handleSaveLinks(groupId: string) {
    if (!token || !propertyId) return
    setIsSavingLinks(true)
    setErrorMessage(null)
    setSuccessMessage(null)
    try {
      const updated = await infrastructureApi.replaceUnits(
        token,
        propertyId,
        groupId,
        Array.from(selectedUnitIds),
      )
      setGroups((prev) => prev.map((g) => (g.id === updated.id ? updated : g)))
      setEditingGroupId(null)
      setSuccessMessage(`Updated unit links for "${updated.name}".`)
    } catch (error) {
      setErrorMessage(handleApiError(error, 'Unable to save unit links.'))
    } finally {
      setIsSavingLinks(false)
    }
  }

  async function handleConfirmDelete() {
    if (!token || !propertyId || !pendingDelete) return
    setIsDeleting(true)
    setErrorMessage(null)
    setSuccessMessage(null)
    try {
      await infrastructureApi.remove(token, propertyId, pendingDelete.id)
      const deletedName = pendingDelete.name
      setGroups((prev) => prev.filter((g) => g.id !== pendingDelete.id))
      if (editingGroupId === pendingDelete.id) setEditingGroupId(null)
      setPendingDelete(null)
      setSuccessMessage(
        `Deleted "${deletedName}". Apartment units and complaints were preserved.`,
      )
    } catch (error) {
      setErrorMessage(handleApiError(error, 'Unable to delete infrastructure group.'))
    } finally {
      setIsDeleting(false)
    }
  }

  const unitLabelMap = new Map(units.map((u) => [u.id, `${u.unit_number} (F${u.floor_number})`]))
  const inputClass =
    'w-full rounded-xl border border-slate-300 bg-slate-50/60 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20'

  return (
    <section className="space-y-4">
      <div>
        <h2 className="flex items-center gap-2 text-base font-bold text-navy-900">
          <GitBranch className="h-4 w-4 text-blue-600" />
          Shared Infrastructure Topology
        </h2>
        <p className="mt-0.5 text-xs text-slate-500">
          Explicitly map drainage stacks, water risers, and shafts to apartment units. Vertically aligned units are never assumed to share a pipe.
        </p>
      </div>

      {successMessage && (
        <div
          role="status"
          className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800"
        >
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            {successMessage}
          </span>
          <button
            type="button"
            onClick={() => setSuccessMessage(null)}
            className="font-semibold hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-700"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Create Form */}
      <form
        onSubmit={handleCreate}
        noValidate
        className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs"
      >
        <h3 className="text-sm font-semibold text-navy-900">Add Infrastructure Group</h3>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label htmlFor="infra-name" className="mb-1 block text-xs font-semibold text-navy-900">
              Group name
            </label>
            <input
              id="infra-name"
              type="text"
              maxLength={100}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Stack D-1"
              className={inputClass}
            />
          </div>

          <div>
            <label htmlFor="infra-type" className="mb-1 block text-xs font-semibold text-navy-900">
              Type
            </label>
            <select
              id="infra-type"
              value={groupType}
              onChange={(e) => setGroupType(e.target.value as InfrastructureGroupType)}
              className={inputClass}
            >
              {INFRASTRUCTURE_GROUP_TYPE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="infra-block" className="mb-1 block text-xs font-semibold text-navy-900">
              Block <span className="font-normal text-slate-400">(optional)</span>
            </label>
            <select
              id="infra-block"
              value={blockId}
              onChange={(e) => setBlockId(e.target.value)}
              className={inputClass}
            >
              <option value="">All / No specific block</option>
              {blocks.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.block_name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="infra-notes" className="mb-1 block text-xs font-semibold text-navy-900">
              Notes <span className="font-normal text-slate-400">(optional)</span>
            </label>
            <input
              id="infra-notes"
              type="text"
              maxLength={2000}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Master bath vertical line"
              className={inputClass}
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={isCreating}
          className="mt-4 inline-flex items-center gap-2 rounded-xl bg-navy-900 px-4 py-2 text-xs font-semibold text-white hover:bg-navy-800 disabled:opacity-60"
        >
          {isCreating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
          Create Infrastructure Group
        </button>
      </form>

      {/* Group List */}
      {isLoading ? (
        <div className="flex items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white py-10 text-xs text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
          Loading infrastructure groups…
        </div>
      ) : groups.length === 0 ? (
        <div className="rounded-2xl border border-slate-200/90 bg-white px-6 py-10 text-center text-xs text-slate-500 shadow-xs">
          No shared infrastructure groups configured for this property yet.
        </div>
      ) : (
        <div className="space-y-3">
          {groups.map((group) => {
            const isEditing = editingGroupId === group.id
            return (
              <div
                key={group.id}
                className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-bold text-navy-900">{group.name}</h3>
                      <span className="rounded-full bg-blue-50 px-2.5 py-0.5 text-[11px] font-semibold text-blue-700 ring-1 ring-blue-100">
                        {formatInfrastructureGroupType(group.group_type)}
                      </span>
                      {group.block_name && (
                        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-600">
                          {group.block_name}
                        </span>
                      )}
                    </div>
                    {group.notes && (
                      <p className="mt-1 text-xs text-slate-500">{group.notes}</p>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        isEditing ? setEditingGroupId(null) : startEditingLinks(group)
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-navy-900 hover:bg-slate-50"
                    >
                      {isEditing ? <X className="h-3.5 w-3.5" /> : <Pencil className="h-3.5 w-3.5" />}
                      {isEditing ? 'Cancel' : 'Edit Units'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingDelete(group)}
                      className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete
                    </button>
                  </div>
                </div>

                {/* Linked Units Display or Editor */}
                {isEditing ? (
                  <div className="mt-4 rounded-xl border border-blue-200 bg-blue-50/40 p-4">
                    <p className="text-xs font-semibold text-navy-900">
                      Select apartment units connected to {group.name}
                    </p>
                    {units.length === 0 ? (
                      <p className="mt-2 text-xs text-slate-500">
                        Add apartment units above before linking them here.
                      </p>
                    ) : (
                      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
                        {units.map((unit) => {
                          const checked = selectedUnitIds.has(unit.id)
                          return (
                            <label
                              key={unit.id}
                              className={`flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-2 text-xs font-medium transition-colors ${
                                checked
                                  ? 'border-blue-500 bg-blue-100/70 text-navy-900'
                                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleUnitSelection(unit.id)}
                                className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                              />
                              <span className="truncate">
                                {unit.unit_number} (F{unit.floor_number})
                              </span>
                            </label>
                          )
                        })}
                      </div>
                    )}
                    <button
                      type="button"
                      disabled={isSavingLinks}
                      onClick={() => handleSaveLinks(group.id)}
                      className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
                    >
                      {isSavingLinks ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Save className="h-3.5 w-3.5" />
                      )}
                      Save Unit Links
                    </button>
                  </div>
                ) : (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {group.unit_ids.length === 0 ? (
                      <span className="text-xs italic text-slate-400">
                        No units linked yet — click Edit Units to assign flats.
                      </span>
                    ) : (
                      group.unit_ids.map((uid) => (
                        <span
                          key={uid}
                          className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700"
                        >
                          {unitLabelMap.get(uid) ?? uid}
                        </span>
                      ))
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      {/* Safe Delete Confirmation Modal */}
      {pendingDelete && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
            <h3 className="text-base font-bold text-navy-900">
              Delete &ldquo;{pendingDelete.name}&rdquo;?
            </h3>
            <p className="mt-2 text-sm text-slate-600">
              This removes the infrastructure group and its unit links. Apartment units, tenant complaints, and recurring issue clusters will <strong>not</strong> be deleted.
            </p>
            <div className="mt-5 flex justify-end gap-2.5">
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setPendingDelete(null)}
                className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={handleConfirmDelete}
                className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
              >
                {isDeleting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Delete Group
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
