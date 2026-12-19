import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  GitBranch,
  Loader2,
  Minus,
  Play,
  ShieldCheck,
  Sparkles,
  XCircle,
} from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import BuildingHeatmap from '../../components/owner/BuildingHeatmap.tsx'
import ClusterEvidenceModal from '../../components/owner/ClusterEvidenceModal.tsx'
import { useAuth } from '../../context/AuthContext.tsx'
import { useOwnerApiError } from '../../hooks/useOwnerApiError.ts'
import {
  complaintApi,
  infrastructureApi,
  insightsApi,
  propertyApi,
} from '../../lib/api.ts'
import { formatCategory, formatDateTime, type OwnerComplaint } from '../../types/complaint.ts'
import {
  formatVerificationStatus,
  type ClusterVerificationStatus,
  type DetectIssuesResponse,
  type InfrastructureGroup,
  type RecurringIssueClusterDetail,
  type RecurringIssueClusterSummary,
} from '../../types/insights.ts'
import type { ApartmentUnit, BuildingBlock, Property } from '../../types/property.ts'

const WINDOW_OPTIONS = [7, 14, 30, 60, 90]

function clusterBadgeClass(status: ClusterVerificationStatus): string {
  switch (status) {
    case 'CONFIRMED':
      return 'border-red-200 bg-red-50 text-red-700'
    case 'RESOLVED':
      return 'border-emerald-200 bg-emerald-50 text-emerald-700'
    case 'DISMISSED':
      return 'border-slate-200 bg-slate-100 text-slate-600'
    case 'POSSIBLE_SHARED_ISSUE':
      return 'border-amber-200 bg-amber-50 text-amber-800'
  }
}

function formatClusterCardTitle(cluster: RecurringIssueClusterSummary): string {
  const category = formatCategory(cluster.category).toLowerCase()
  const units = cluster.affected_unit_numbers.join(', ')
  return units ? `Possible shared ${category} issue: ${units}` : `Possible shared ${category} issue`
}

function formatTimeSpan(firstIso: string, lastIso: string, count: number): string {
  const first = new Date(firstIso).getTime()
  const last = new Date(lastIso).getTime()
  const noun = count === 1 ? 'complaint' : 'complaints'
  if (Number.isNaN(first) || Number.isNaN(last)) {
    return `${count} ${noun}`
  }
  const diffMinutes = Math.max(Math.round(Math.abs(last - first) / 60000), 1)
  if (diffMinutes < 60) {
    return `${count} ${noun} within ${diffMinutes} ${diffMinutes === 1 ? 'minute' : 'minutes'}`
  }
  const diffHours = Math.round(diffMinutes / 60)
  if (diffHours < 48) {
    return `${count} ${noun} within ${diffHours} ${diffHours === 1 ? 'hour' : 'hours'}`
  }
  const diffDays = Math.round(diffHours / 24)
  return `${count} ${noun} within ${diffDays} ${diffDays === 1 ? 'day' : 'days'}`
}

function formatAttentionLabel(level: string | undefined): 'High' | 'Medium' | 'Low' {
  if (level === 'HIGH') return 'High'
  if (level === 'MEDIUM') return 'Medium'
  return 'Low'
}

function levelBadgeClass(level: 'High' | 'Medium' | 'Low'): string {
  switch (level) {
    case 'High':
      return 'border-red-200 bg-red-50 text-red-700'
    case 'Medium':
      return 'border-amber-200 bg-amber-50 text-amber-800'
    case 'Low':
      return 'border-slate-200 bg-slate-100 text-slate-700'
  }
}

export default function OwnerInsightsPage() {
  const { token } = useAuth()
  const handleApiError = useOwnerApiError()
  const [searchParams, setSearchParams] = useSearchParams()

  const [properties, setProperties] = useState<Property[]>([])
  const [selectedPropertyId, setSelectedPropertyId] = useState('')
  const [windowDays, setWindowDays] = useState(30)

  const [blocks, setBlocks] = useState<BuildingBlock[]>([])
  const [units, setUnits] = useState<ApartmentUnit[]>([])
  const [complaints, setComplaints] = useState<OwnerComplaint[]>([])
  const [infrastructureGroups, setInfrastructureGroups] = useState<InfrastructureGroup[]>([])
  const [clusters, setClusters] = useState<RecurringIssueClusterSummary[]>([])

  const [isLoadingProperties, setIsLoadingProperties] = useState(true)
  const [isLoadingData, setIsLoadingData] = useState(false)
  const [isDetecting, setIsDetecting] = useState(false)
  const [pageError, setPageError] = useState<string | null>(null)
  const [detectBanner, setDetectBanner] = useState<DetectIssuesResponse | null>(null)
  const [successToast, setSuccessToast] = useState<string | null>(null)

  const [activeClusterId, setActiveClusterId] = useState<string | null>(null)
  const [activeCluster, setActiveCluster] = useState<RecurringIssueClusterDetail | null>(null)
  const [isLoadingDetail, setIsLoadingDetail] = useState(false)
  const [detailError, setDetailError] = useState<string | null>(null)
  const [isVerifying, setIsVerifying] = useState(false)

  const loadSeqRef = useRef(0)

  const loadProperties = useCallback(async () => {
    if (!token) return
    setIsLoadingProperties(true)
    setPageError(null)
    try {
      const list = await propertyApi.list(token)
      setProperties(list)
      const requested = searchParams.get('property')
      if (requested && list.some((p) => p.id === requested)) {
        setSelectedPropertyId(requested)
      } else if (list.length > 0) {
        setSelectedPropertyId(list[0].id)
      } else {
        setSelectedPropertyId('')
      }
    } catch (error) {
      setPageError(handleApiError(error, 'Unable to load properties.'))
    } finally {
      setIsLoadingProperties(false)
    }
  }, [handleApiError, searchParams, token])

  useEffect(() => {
    loadProperties()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token])

  const loadPropertyInsightsData = useCallback(
    async (propertyId: string) => {
      if (!token || !propertyId) {
        setBlocks([])
        setUnits([])
        setComplaints([])
        setInfrastructureGroups([])
        setClusters([])
        return
      }
      const seq = ++loadSeqRef.current
      setIsLoadingData(true)
      setPageError(null)
      try {
        const [propDetail, propertyComplaints, infraGroups, clusterList] =
          await Promise.all([
            propertyApi.getDetail(token, propertyId),
            complaintApi.listOwnerComplaints(token, { property_id: propertyId }),
            infrastructureApi.list(token, propertyId),
            insightsApi.listClusters(token, { property_id: propertyId }),
          ])
        if (seq !== loadSeqRef.current) return
        setBlocks(propDetail.blocks)
        setUnits(propDetail.units)
        setComplaints(propertyComplaints)
        setInfrastructureGroups(infraGroups)
        setClusters(clusterList)
      } catch (error) {
        if (seq !== loadSeqRef.current) return
        setPageError(
          handleApiError(error, 'Unable to load infrastructure insights data.'),
        )
      } finally {
        if (seq === loadSeqRef.current) {
          setIsLoadingData(false)
        }
      }
    },
    [handleApiError, token],
  )

  useEffect(() => {
    if (selectedPropertyId) {
      setDetectBanner(null)
      setSuccessToast(null)
      loadPropertyInsightsData(selectedPropertyId)
    }
  }, [loadPropertyInsightsData, selectedPropertyId])

  function handleSelectProperty(propertyId: string) {
    setSelectedPropertyId(propertyId)
    setActiveClusterId(null)
    setActiveCluster(null)
    setSearchParams(propertyId ? { property: propertyId } : {}, { replace: true })
  }

  async function handleRunDetection() {
    if (!token || !selectedPropertyId || isDetecting) return
    setIsDetecting(true)
    setPageError(null)
    setSuccessToast(null)
    setDetectBanner(null)
    try {
      const result = await insightsApi.detect(token, selectedPropertyId, windowDays)
      setDetectBanner(result)
      await loadPropertyInsightsData(selectedPropertyId)
    } catch (error) {
      setPageError(handleApiError(error, 'Failed to run recurring issue detection.'))
    } finally {
      setIsDetecting(false)
    }
  }

  async function handleOpenCluster(clusterId: string) {
    if (!token) return
    setActiveClusterId(clusterId)
    setActiveCluster(null)
    setDetailError(null)
    setIsLoadingDetail(true)
    try {
      const detail = await insightsApi.getClusterDetail(token, clusterId)
      setActiveCluster(detail)
    } catch (error) {
      setDetailError(handleApiError(error, 'Unable to load cluster evidence.'))
    } finally {
      setIsLoadingDetail(false)
    }
  }

  async function handleVerifyCluster(
    clusterId: string,
    status: ClusterVerificationStatus,
    notes: string,
  ) {
    if (!token || isVerifying) return
    setIsVerifying(true)
    setDetailError(null)
    try {
      const updated = await insightsApi.verifyCluster(token, clusterId, {
        verification_status: status,
        owner_notes: notes.trim() || null,
      })
      setActiveCluster(updated)
      setClusters((prev) =>
        prev.map((item) => (item.id === updated.id ? { ...item, ...updated } : item)),
      )
      setSuccessToast(
        `Cluster marked as ${formatVerificationStatus(updated.verification_status)}.`,
      )
    } catch (error) {
      setDetailError(handleApiError(error, 'Unable to save verification decision.'))
    } finally {
      setIsVerifying(false)
    }
  }

  const counts = useMemo(() => {
    const summary = {
      possible: 0,
      confirmed: 0,
      dismissed: 0,
      resolved: 0,
    }
    for (const c of clusters) {
      if (c.verification_status === 'POSSIBLE_SHARED_ISSUE') summary.possible += 1
      else if (c.verification_status === 'CONFIRMED') summary.confirmed += 1
      else if (c.verification_status === 'DISMISSED') summary.dismissed += 1
      else if (c.verification_status === 'RESOLVED') summary.resolved += 1
    }
    return summary
  }, [clusters])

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
        <h2 className="mt-5 text-lg font-semibold text-navy-900">Add a property first</h2>
        <p className="mx-auto mt-2 max-w-md text-sm text-slate-500">
          Recurring infrastructure issue detection runs per property across your blocks, floors, and units.
        </p>
        <Link
          to="/owner/properties"
          className="mt-6 inline-flex items-center gap-2 rounded-xl bg-navy-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-navy-800"
        >
          Go to My Properties
          <ArrowRight className="h-4 w-4" />
        </Link>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* Header Controls */}
      <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-blue-600">
              <Sparkles className="h-3.5 w-3.5" />
              Recurring Infrastructure Intelligence
            </p>
            <h2 className="mt-1 text-xl font-bold tracking-tight text-navy-900">
              Find the problem behind complaints
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              All groupings are evidence-based and flagged as possible shared issues pending your verification.
            </p>
          </div>

          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
            <select
              aria-label="Select property"
              value={selectedPropertyId}
              onChange={(e) => handleSelectProperty(e.target.value)}
              className="rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm font-semibold text-navy-900 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            >
              {properties.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.property_name} — {p.city}
                </option>
              ))}
            </select>

            <select
              aria-label="Detection window"
              value={windowDays}
              onChange={(e) => setWindowDays(Number(e.target.value))}
              className="rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm font-medium text-navy-900 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            >
              {WINDOW_OPTIONS.map((days) => (
                <option key={days} value={days}>
                  Last {days} days
                </option>
              ))}
            </select>

            <button
              type="button"
              disabled={isDetecting || !selectedPropertyId}
              onClick={handleRunDetection}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isDetecting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Play className="h-4 w-4" />
              )}
              {isDetecting ? 'Detecting…' : 'Re-run detection'}
            </button>
          </div>
        </div>
      </section>

      {/* Alerts */}
      {pageError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span className="flex-1">{pageError}</span>
          <button
            type="button"
            onClick={() => loadPropertyInsightsData(selectedPropertyId)}
            className="text-xs font-semibold underline"
          >
            Retry
          </button>
        </div>
      )}

      {detectBanner && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-xs text-blue-900"
        >
          <span className="flex items-center gap-2 font-medium">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-blue-600" />
            Detection complete ({detectBanner.window_days}-day window):{' '}
            <strong>{detectBanner.complaints_evaluated}</strong> complaints evaluated ·{' '}
            <strong>{detectBanner.clusters_created}</strong> created ·{' '}
            <strong>{detectBanner.clusters_updated}</strong> updated ·{' '}
            AI normalized: {detectBanner.normalized_count} (skipped:{' '}
            {detectBanner.normalization_skipped_count}, failed:{' '}
            {detectBanner.normalization_failed_count}).
          </span>
          <button
            type="button"
            onClick={() => setDetectBanner(null)}
            className="font-semibold text-blue-700 hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {successToast && (
        <div
          role="status"
          className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800"
        >
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            {successToast}
          </span>
          <button
            type="button"
            onClick={() => setSuccessToast(null)}
            className="font-semibold hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Status Summary KPIs */}
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-amber-800">
            <AlertTriangle className="h-3.5 w-3.5" />
            Possible Shared Issues
          </p>
          <p className="mt-2 text-2xl font-bold text-navy-900">
            {isLoadingData ? '…' : counts.possible}
          </p>
        </div>
        <div className="rounded-2xl border border-red-200 bg-red-50/70 p-4">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-red-700">
            <ShieldCheck className="h-3.5 w-3.5" />
            Confirmed
          </p>
          <p className="mt-2 text-2xl font-bold text-navy-900">
            {isLoadingData ? '…' : counts.confirmed}
          </p>
        </div>
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
            <CheckCircle2 className="h-3.5 w-3.5" />
            Resolved
          </p>
          <p className="mt-2 text-2xl font-bold text-navy-900">
            {isLoadingData ? '…' : counts.resolved}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-slate-600">
            <XCircle className="h-3.5 w-3.5" />
            Dismissed
          </p>
          <p className="mt-2 text-2xl font-bold text-navy-900">
            {isLoadingData ? '…' : counts.dismissed}
          </p>
        </div>
      </section>

      {/* Recurring Issue Cluster Cards */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold text-navy-900">
            Detected Recurring Issue Clusters
          </h3>
          <Link
            to={`/owner/buildings?property=${selectedPropertyId}`}
            className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-700"
          >
            <GitBranch className="h-3.5 w-3.5" />
            Manage Infrastructure Stacks →
          </Link>
        </div>

        {isLoadingData ? (
          <div className="flex items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white py-14 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
            Loading clusters…
          </div>
        ) : clusters.length === 0 ? (
          <div className="rounded-2xl border border-slate-200/90 bg-white px-6 py-12 text-center shadow-xs">
            <Sparkles className="mx-auto h-9 w-9 text-slate-300" />
            <h4 className="mt-3 text-sm font-semibold text-navy-900">
              No recurring shared issues detected yet
            </h4>
            <p className="mx-auto mt-1 max-w-md text-xs text-slate-500">
              Detection runs automatically when new complaints are submitted. Click <strong>Re-run detection</strong> to scan manually.
            </p>
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {clusters.map((cluster) => {
              const signals = cluster.evidence_signals ?? []
              const level = formatAttentionLabel(cluster.attention_level)
              const timeSignal = signals.find((s) => s.key === 'time_proximity')
              return (
              <article
                key={cluster.id}
                className="flex flex-col justify-between rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs transition-colors hover:border-blue-300"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${clusterBadgeClass(
                        cluster.verification_status,
                      )}`}
                    >
                      {formatVerificationStatus(cluster.verification_status)}
                    </span>
                    <span
                      title="Rule-based heuristic, not a probability"
                      className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold cursor-help ${levelBadgeClass(
                        level,
                      )}`}
                    >
                      {level}
                    </span>
                    <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] font-medium text-slate-700">
                      {formatCategory(cluster.category)}
                    </span>
                    {cluster.is_demo_data && (
                      <span className="rounded-full border border-purple-200 bg-purple-50 px-2 py-0.5 text-[10px] font-semibold uppercase text-purple-700">
                        Illustrative data
                      </span>
                    )}
                  </div>

                  <h4 className="mt-3 text-base font-bold text-navy-900">
                    {formatClusterCardTitle(cluster)}
                  </h4>

                  <p className="mt-1.5 text-xs font-medium text-slate-700">
                    {timeSignal?.detail ||
                      formatTimeSpan(
                        cluster.first_complaint_at,
                        cluster.last_complaint_at,
                        cluster.complaint_ids.length,
                      )}
                  </p>

                  <p className="mt-0.5 text-xs text-slate-500">
                    <span className="font-semibold text-navy-900">Floors:</span>{' '}
                    {cluster.affected_floors.join(', ')} ·{' '}
                    {formatDateTime(cluster.first_complaint_at)} →{' '}
                    {formatDateTime(cluster.last_complaint_at)}
                  </p>

                  {/* Evidence Signal Chips */}
                  {signals.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {signals.map((signal) => (
                        <span
                          key={signal.key}
                          title={signal.detail}
                          className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                            signal.matched
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                              : 'border-slate-200 bg-slate-50 text-slate-400'
                          }`}
                        >
                          {signal.matched ? (
                            <Check className="h-3 w-3 shrink-0 text-emerald-600" />
                          ) : (
                            <Minus className="h-3 w-3 shrink-0 text-slate-400" />
                          )}
                          {signal.label}
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="mt-3">
                    {cluster.infrastructure_connection_verified &&
                    cluster.infrastructure_group_name ? (
                      <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-200">
                        <GitBranch className="h-3 w-3" />
                        Topology Verified: {cluster.infrastructure_group_name}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 rounded-lg bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800 ring-1 ring-amber-200">
                        <AlertTriangle className="h-3 w-3" />
                        Shared Infrastructure Unverified
                      </span>
                    )}
                  </div>
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3">
                  <span className="text-xs text-slate-500">
                    {cluster.complaint_ids.length} linked{' '}
                    {cluster.complaint_ids.length === 1 ? 'complaint' : 'complaints'}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleOpenCluster(cluster.id)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-700"
                  >
                    Inspect Evidence &amp; Verify
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </article>
              )
            })}
          </div>
        )}
      </section>

      {/* Dynamic Floor Heatmap */}
      <section className="space-y-3">
        <div>
          <h3 className="text-base font-bold text-navy-900">
            Dynamic Building Heatmap
          </h3>
          <p className="text-xs text-slate-500">
            Derived directly from live apartments, complaints, clusters, and infrastructure links.
          </p>
        </div>

        <BuildingHeatmap
          blocks={blocks}
          units={units}
          complaints={complaints}
          clusters={clusters}
          infrastructureGroups={infrastructureGroups}
          isLoading={isLoadingData}
          onSelectCluster={handleOpenCluster}
        />
      </section>

      {activeClusterId && (
        <ClusterEvidenceModal
          cluster={activeCluster}
          isLoading={isLoadingDetail}
          errorMessage={detailError}
          isSubmitting={isVerifying}
          onClose={() => {
            setActiveClusterId(null)
            setActiveCluster(null)
            setDetailError(null)
          }}
          onVerify={handleVerifyCluster}
        />
      )}
    </div>
  )
}
