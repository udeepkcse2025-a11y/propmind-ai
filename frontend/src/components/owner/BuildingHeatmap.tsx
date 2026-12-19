import { useMemo, useState } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  GitBranch,
  Layers,
  Loader2,
  X,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import { formatCategory, formatDateTime, type OwnerComplaint } from '../../types/complaint.ts'
import {
  formatInfrastructureGroupType,
  formatVerificationStatus,
  type InfrastructureGroup,
  type RecurringIssueClusterSummary,
} from '../../types/insights.ts'
import type { ApartmentUnit, BuildingBlock } from '../../types/property.ts'

type UnitHeatmapState = 'normal' | 'individual' | 'possible_cluster' | 'confirmed_cluster'

interface BuildingHeatmapProps {
  blocks: BuildingBlock[]
  units: ApartmentUnit[]
  complaints: OwnerComplaint[]
  clusters: RecurringIssueClusterSummary[]
  infrastructureGroups: InfrastructureGroup[]
  isLoading: boolean
  onSelectCluster: (clusterId: string) => void
}

function getUnitStyle(state: UnitHeatmapState): string {
  switch (state) {
    case 'confirmed_cluster':
      return 'border-red-300 bg-red-50 text-red-950 hover:border-red-400 hover:bg-red-100/80'
    case 'possible_cluster':
      return 'border-amber-300 bg-amber-50 text-amber-950 hover:border-amber-400 hover:bg-amber-100/80'
    case 'individual':
      return 'border-blue-200 bg-blue-50/80 text-navy-900 hover:border-blue-400 hover:bg-blue-100/70'
    case 'normal':
      return 'border-slate-200 bg-slate-50/60 text-slate-700 hover:border-slate-300 hover:bg-slate-100/70'
  }
}

function getStateLabel(state: UnitHeatmapState): string {
  switch (state) {
    case 'confirmed_cluster':
      return 'Confirmed Shared Issue'
    case 'possible_cluster':
      return 'Possible Shared Issue'
    case 'individual':
      return 'Individual Complaint'
    case 'normal':
      return 'Normal'
  }
}

export default function BuildingHeatmap({
  blocks,
  units,
  complaints,
  clusters,
  infrastructureGroups,
  isLoading,
  onSelectCluster,
}: BuildingHeatmapProps) {
  const [selectedUnitId, setSelectedUnitId] = useState<string | null>(null)
  const [highlightGroupId, setHighlightGroupId] = useState<string>('')

  const activeGroupUnitIds = useMemo(() => {
    if (!highlightGroupId) return new Set<string>()
    const group = infrastructureGroups.find((g) => g.id === highlightGroupId)
    return new Set(group?.unit_ids ?? [])
  }, [highlightGroupId, infrastructureGroups])

  const complaintsByUnit = useMemo(() => {
    const map = new Map<string, OwnerComplaint[]>()
    for (const complaint of complaints) {
      const list = map.get(complaint.unit_id) ?? []
      list.push(complaint)
      map.set(complaint.unit_id, list)
    }
    return map
  }, [complaints])

  const activeComplaintsByUnit = useMemo(() => {
    const map = new Map<string, OwnerComplaint[]>()
    for (const complaint of complaints) {
      if (complaint.status === 'RESOLVED' || complaint.status === 'CLOSED') continue
      const list = map.get(complaint.unit_id) ?? []
      list.push(complaint)
      map.set(complaint.unit_id, list)
    }
    return map
  }, [complaints])

  const clustersByUnit = useMemo(() => {
    const map = new Map<string, RecurringIssueClusterSummary[]>()
    for (const cluster of clusters) {
      if (
        cluster.verification_status === 'DISMISSED' ||
        cluster.verification_status === 'RESOLVED'
      ) {
        continue
      }
      for (const unitId of cluster.affected_unit_ids) {
        const list = map.get(unitId) ?? []
        list.push(cluster)
        map.set(unitId, list)
      }
    }
    return map
  }, [clusters])

  const unitStateMap = useMemo(() => {
    const map = new Map<string, UnitHeatmapState>()
    for (const unit of units) {
      const unitClusters = clustersByUnit.get(unit.id) ?? []
      const hasConfirmed = unitClusters.some((c) => c.verification_status === 'CONFIRMED')
      const hasPossible = unitClusters.some(
        (c) => c.verification_status === 'POSSIBLE_SHARED_ISSUE',
      )
      const hasActiveComplaint = (activeComplaintsByUnit.get(unit.id)?.length ?? 0) > 0

      if (hasConfirmed) {
        map.set(unit.id, 'confirmed_cluster')
      } else if (hasPossible) {
        map.set(unit.id, 'possible_cluster')
      } else if (hasActiveComplaint) {
        map.set(unit.id, 'individual')
      } else {
        map.set(unit.id, 'normal')
      }
    }
    return map
  }, [activeComplaintsByUnit, clustersByUnit, units])

  const groupedByBlock = useMemo(() => {
    const groupFloors = (blockUnits: ApartmentUnit[]) => {
      const floorMap = new Map<number, ApartmentUnit[]>()
      for (const unit of blockUnits) {
        const list = floorMap.get(unit.floor_number) ?? []
        list.push(unit)
        floorMap.set(unit.floor_number, list)
      }
      // Show top floor first like a real building elevation
      return Array.from(floorMap.entries())
        .sort(([a], [b]) => b - a)
        .map(([floor, list]) => ({
          floor,
          units: list.sort((a, b) => a.unit_number.localeCompare(b.unit_number)),
        }))
    }

    const result: Array<{
      key: string
      title: string
      subtitle: string
      floors: Array<{ floor: number; units: ApartmentUnit[] }>
    }> = []

    for (const block of blocks) {
      const blockUnits = units.filter((u) => u.block_id === block.id)
      result.push({
        key: block.id,
        title: block.block_name,
        subtitle: `${block.total_floors} ${block.total_floors === 1 ? 'floor' : 'floors'} · ${blockUnits.length} ${blockUnits.length === 1 ? 'unit' : 'units'}`,
        floors: groupFloors(blockUnits),
      })
    }

    const directUnits = units.filter((u) => !u.block_id)
    if (directUnits.length > 0) {
      result.push({
        key: 'direct-units',
        title: 'Direct Property Units',
        subtitle: `${directUnits.length} ${directUnits.length === 1 ? 'unit' : 'units'}`,
        floors: groupFloors(directUnits),
      })
    }

    return result
  }, [blocks, units])

  const selectedUnit = units.find((u) => u.id === selectedUnitId) ?? null
  const selectedUnitComplaints = selectedUnit ? complaintsByUnit.get(selectedUnit.id) ?? [] : []
  const selectedUnitClusters = selectedUnit ? clustersByUnit.get(selectedUnit.id) ?? [] : []

  if (isLoading) {
    return (
      <div className="flex items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white py-16 text-sm text-slate-500">
        <Loader2 className="h-5 w-5 animate-spin text-blue-600" />
        Loading building heatmap…
      </div>
    )
  }

  if (units.length === 0) {
    return (
      <div className="rounded-2xl border border-slate-200/90 bg-white px-6 py-12 text-center shadow-xs">
        <Layers className="mx-auto h-9 w-9 text-slate-300" />
        <h3 className="mt-3 text-sm font-semibold text-navy-900">
          No apartment units configured yet
        </h3>
        <p className="mt-1 text-xs text-slate-500">
          Add building blocks and apartment units in Building &amp; Flats to view the dynamic floor heatmap.
        </p>
        <Link
          to="/owner/buildings"
          className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-navy-900 px-4 py-2 text-xs font-semibold text-white hover:bg-navy-800"
        >
          Manage Building &amp; Flats
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {/* Legend + Stack Filter */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs font-medium text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-3 w-3 rounded border border-slate-300 bg-slate-100" />
            Normal
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-3 w-3 rounded border border-blue-300 bg-blue-100" />
            Individual Complaint
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-3 w-3 rounded border border-amber-400 bg-amber-100" />
            Possible Shared Issue
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-3 w-3 rounded border border-red-400 bg-red-100" />
            Confirmed Shared Issue
          </span>
        </div>

        {infrastructureGroups.length > 0 && (
          <div className="flex items-center gap-2">
            <GitBranch className="h-4 w-4 shrink-0 text-slate-400" />
            <select
              aria-label="Highlight infrastructure group"
              value={highlightGroupId}
              onChange={(e) => setHighlightGroupId(e.target.value)}
              className="rounded-xl border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-medium text-navy-900 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            >
              <option value="">All infrastructure stacks</option>
              {infrastructureGroups.map((group) => (
                <option key={group.id} value={group.id}>
                  {group.name} ({formatInfrastructureGroupType(group.group_type)})
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Block -> Floor -> Unit Grids */}
      <div className="space-y-4">
        {groupedByBlock.map((group) => (
          <section
            key={group.key}
            className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs"
          >
            <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/70 px-5 py-3.5">
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-navy-900 text-blue-400">
                  <Layers className="h-4 w-4" />
                </span>
                <div>
                  <h3 className="text-sm font-bold text-navy-900">{group.title}</h3>
                  <p className="text-xs text-slate-500">{group.subtitle}</p>
                </div>
              </div>
            </div>

            {group.floors.length === 0 ? (
              <p className="px-5 py-6 text-xs text-slate-500">No units in this block yet.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {group.floors.map((floorGroup) => (
                  <div
                    key={floorGroup.floor}
                    className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:px-5"
                  >
                    <div className="w-24 shrink-0">
                      <span className="inline-flex rounded-md bg-slate-100 px-2 py-1 text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                        {floorGroup.floor === 0 ? 'Ground' : `Floor ${floorGroup.floor}`}
                      </span>
                    </div>

                    <div className="grid flex-1 grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                      {floorGroup.units.map((unit) => {
                        const state = unitStateMap.get(unit.id) ?? 'normal'
                        const activeCount = activeComplaintsByUnit.get(unit.id)?.length ?? 0
                        const isSelected = selectedUnitId === unit.id
                        const isHighlighted =
                          Boolean(highlightGroupId) && activeGroupUnitIds.has(unit.id)
                        const isDimmed =
                          Boolean(highlightGroupId) && !activeGroupUnitIds.has(unit.id)

                        return (
                          <button
                            key={unit.id}
                            type="button"
                            onClick={() =>
                              setSelectedUnitId((prev) => (prev === unit.id ? null : unit.id))
                            }
                            className={`rounded-xl border p-3 text-left transition-all ${getUnitStyle(state)} ${
                              isSelected ? 'ring-2 ring-blue-600 ring-offset-1' : ''
                            } ${isHighlighted ? 'ring-2 ring-indigo-500' : ''} ${
                              isDimmed ? 'opacity-40' : ''
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="truncate text-xs font-bold">{unit.unit_number}</span>
                              {state === 'confirmed_cluster' && (
                                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-red-600" />
                              )}
                              {state === 'possible_cluster' && (
                                <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                              )}
                            </div>
                            <p className="mt-1 text-[11px] opacity-80">
                              {activeCount === 0
                                ? 'No active complaints'
                                : `${activeCount} active`}
                            </p>
                          </button>
                        )
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        ))}
      </div>

      {/* Selected Unit Drill-down Drawer */}
      {selectedUnit && (
        <section className="rounded-2xl border border-blue-200 bg-white p-5 shadow-sm">
          <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h4 className="text-base font-bold text-navy-900">
                  Unit {selectedUnit.unit_number}
                </h4>
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600">
                  {selectedUnit.floor_number === 0
                    ? 'Ground Floor'
                    : `Floor ${selectedUnit.floor_number}`}
                </span>
                <span className="rounded-full border border-slate-200 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
                  {getStateLabel(unitStateMap.get(selectedUnit.id) ?? 'normal')}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                Click any complaint or shared issue below to inspect full evidence.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedUnitId(null)}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-navy-900"
              aria-label="Close unit details"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {selectedUnitClusters.length > 0 && (
            <div className="mt-4 space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Linked Shared Issues
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                {selectedUnitClusters.map((cluster) => (
                  <button
                    key={cluster.id}
                    type="button"
                    onClick={() => onSelectCluster(cluster.id)}
                    className="flex items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-left text-xs transition-colors hover:bg-amber-100/70"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-navy-900">{cluster.title}</p>
                      <p className="text-[11px] text-slate-600">
                        {formatVerificationStatus(cluster.verification_status)} ·{' '}
                        {cluster.affected_unit_numbers.length} flats
                      </p>
                    </div>
                    <ArrowRight className="h-3.5 w-3.5 shrink-0 text-amber-700" />
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="mt-4 space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Complaints ({selectedUnitComplaints.length})
            </p>
            {selectedUnitComplaints.length === 0 ? (
              <p className="rounded-xl bg-slate-50 px-3.5 py-3 text-xs text-slate-500">
                No complaints recorded for this unit.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                {selectedUnitComplaints.map((c) => (
                  <li key={c.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-navy-900">{c.title}</p>
                      <p className="text-[11px] text-slate-500">
                        {formatCategory(c.category)} · {c.status} · {formatDateTime(c.created_at)}
                      </p>
                    </div>
                    <Link
                      to={`/owner/complaints/${c.id}`}
                      className="shrink-0 text-xs font-semibold text-blue-600 hover:text-blue-700"
                    >
                      View →
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      )}
    </div>
  )
}
