import { useEffect, useState } from 'react'
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  GitBranch,
  Globe2,
  Loader2,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import { formatCategory, formatDateTime } from '../../types/complaint.ts'
import {
  formatVerificationStatus,
  type ClusterVerificationStatus,
  type RecurringIssueClusterDetail,
} from '../../types/insights.ts'

interface ClusterEvidenceModalProps {
  cluster: RecurringIssueClusterDetail | null
  isLoading: boolean
  errorMessage: string | null
  isSubmitting: boolean
  onClose: () => void
  onVerify: (
    clusterId: string,
    status: ClusterVerificationStatus,
    notes: string,
  ) => Promise<void>
}

function statusBadgeClass(status: ClusterVerificationStatus): string {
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

export default function ClusterEvidenceModal({
  cluster,
  isLoading,
  errorMessage,
  isSubmitting,
  onClose,
  onVerify,
}: ClusterEvidenceModalProps) {
  const [ownerNotes, setOwnerNotes] = useState('')

  useEffect(() => {
    setOwnerNotes(cluster?.owner_notes ?? '')
  }, [cluster?.id, cluster?.owner_notes])

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Recurring issue evidence"
    >
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-6 py-4">
          <div className="min-w-0">
            {cluster ? (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${statusBadgeClass(
                      cluster.verification_status,
                    )}`}
                  >
                    {formatVerificationStatus(cluster.verification_status)}
                  </span>
                  <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                    {formatCategory(cluster.category)}
                  </span>
                  {cluster.attention_level && (
                    <span
                      title="Rule-based heuristic, not a probability"
                      className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold cursor-help ${
                        cluster.attention_level === 'HIGH'
                          ? 'border-red-200 bg-red-50 text-red-700'
                          : cluster.attention_level === 'MEDIUM'
                            ? 'border-amber-200 bg-amber-50 text-amber-800'
                            : 'border-slate-200 bg-slate-100 text-slate-700'
                      }`}
                    >
                      {cluster.attention_level === 'HIGH'
                        ? 'High'
                        : cluster.attention_level === 'MEDIUM'
                          ? 'Medium'
                          : 'Low'}
                    </span>
                  )}
                  {cluster.is_demo_data && (
                    <span className="rounded-full border border-purple-200 bg-purple-50 px-2.5 py-0.5 text-[11px] font-semibold uppercase text-purple-700">
                      Illustrative data
                    </span>
                  )}
                </div>
                <h2 className="mt-2 text-lg font-bold text-navy-900">{cluster.title}</h2>
                <p className="text-xs text-slate-500">
                  {cluster.property_name}
                  {cluster.block_name ? ` · ${cluster.block_name}` : ''} · Units{' '}
                  {cluster.affected_unit_numbers.join(', ')} (Floors{' '}
                  {cluster.affected_floors.join(', ')})
                </p>
              </>
            ) : (
              <h2 className="text-base font-bold text-navy-900">Cluster Evidence Details</h2>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-navy-900"
            aria-label="Close evidence panel"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          {isLoading ? (
            <div className="flex items-center justify-center gap-2 py-16 text-sm text-slate-500">
              <Loader2 className="h-5 w-5 animate-spin text-blue-600" />
              Loading evidence details…
            </div>
          ) : errorMessage || !cluster ? (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{errorMessage || 'Unable to load cluster details.'}</span>
            </div>
          ) : (
            <>
              {/* Topology Verification Banner */}
              {cluster.infrastructure_connection_verified && cluster.infrastructure_group_name ? (
                <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
                  <GitBranch className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                  <div>
                    <p className="font-semibold">
                      Supported by explicit infrastructure topology:{' '}
                      {cluster.infrastructure_group_name}
                    </p>
                    <p className="text-xs text-emerald-800">
                      All affected apartments are explicitly linked to this shared infrastructure group.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                  <div>
                    <p className="font-semibold">Shared infrastructure connection unverified</p>
                    <p className="text-xs text-amber-800">
                      These apartments do not all share an explicit stack/riser mapping yet. Physical
                      inspection is required before confirming a shared fault.
                    </p>
                  </div>
                </div>
              )}

              {/* Structured Evidence Signals Checklist */}
              {cluster.evidence_signals && cluster.evidence_signals.length > 0 && (
                <section className="rounded-xl border border-slate-200 bg-white p-4">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Evidence Signals
                  </h3>
                  <ul className="mt-2.5 grid gap-2 sm:grid-cols-2">
                    {cluster.evidence_signals.map((sig) => (
                      <li
                        key={sig.key}
                        className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${
                          sig.matched
                            ? 'border-emerald-200 bg-emerald-50/70 text-emerald-950'
                            : 'border-slate-200 bg-slate-50 text-slate-500'
                        }`}
                      >
                        {sig.matched ? (
                          <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                        ) : (
                          <X className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                        )}
                        <div className="min-w-0">
                          <p className="font-semibold">{sig.label}</p>
                          <p className="text-[11px] opacity-80">{sig.detail}</p>
                        </div>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {/* Grouping Reasons & Common Symptoms */}
              <div className="grid gap-4 md:grid-cols-2">
                <section className="rounded-xl border border-slate-200 bg-slate-50/60 p-4">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Why These Were Grouped
                  </h3>
                  <ul className="mt-2.5 space-y-1.5 text-xs leading-relaxed text-slate-700">
                    {cluster.grouping_reasons.map((reason, idx) => (
                      <li key={`${idx}-${reason}`} className="flex items-start gap-2">
                        <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-blue-600" />
                        <span>{reason}</span>
                      </li>
                    ))}
                  </ul>
                </section>

                <section className="rounded-xl border border-slate-200 bg-slate-50/60 p-4">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Common Symptoms &amp; Time Range
                  </h3>
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {cluster.common_symptoms.map((sym) => (
                      <span
                        key={sym}
                        className="rounded-md bg-blue-50 px-2 py-0.5 text-xs font-semibold text-blue-700 ring-1 ring-blue-100"
                      >
                        {sym.replace(/_/g, ' ')}
                      </span>
                    ))}
                  </div>
                  <p className="mt-3 text-xs text-slate-600">
                    First reported:{' '}
                    <span className="font-semibold text-navy-900">
                      {formatDateTime(cluster.first_complaint_at)}
                    </span>
                  </p>
                  <p className="mt-1 text-xs text-slate-600">
                    Latest reported:{' '}
                    <span className="font-semibold text-navy-900">
                      {formatDateTime(cluster.last_complaint_at)}
                    </span>
                  </p>
                </section>
              </div>

              {/* Linked Evidence Complaints */}
              <section className="space-y-3">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Evidence Complaints ({cluster.complaints.length})
                </h3>
                <div className="space-y-3">
                  {cluster.complaints.map((c) => {
                    const area = typeof c.normalized_symptoms?.area === 'string'
                      ? c.normalized_symptoms.area
                      : null
                    const component = typeof c.normalized_symptoms?.component === 'string'
                      ? c.normalized_symptoms.component
                      : null
                    const issueType = typeof c.normalized_symptoms?.issue_type === 'string'
                      ? c.normalized_symptoms.issue_type
                      : null

                    return (
                      <article
                        key={c.id}
                        className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="font-bold text-navy-900">
                              Unit {c.unit_number}
                            </span>
                            <span className="text-slate-400">·</span>
                            <span className="text-slate-600">
                              {c.floor_number === 0 ? 'Ground Floor' : `Floor ${c.floor_number}`}
                            </span>
                            <span className="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-semibold uppercase text-blue-700">
                              <Globe2 className="h-3 w-3" />
                              {c.original_language || c.preferred_language}
                            </span>
                            <span className="text-slate-400">{formatDateTime(c.created_at)}</span>
                          </div>
                          <Link
                            to={`/owner/complaints/${c.id}`}
                            className="text-xs font-semibold text-blue-600 hover:text-blue-700"
                          >
                            Open Complaint →
                          </Link>
                        </div>

                        <div className="mt-3 grid gap-3 md:grid-cols-2">
                          <div className="rounded-lg bg-slate-50 p-3">
                            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                              Original Tenant Complaint
                            </p>
                            <p className="mt-1 text-xs font-semibold text-navy-900">{c.title}</p>
                            <p className="mt-1 whitespace-pre-wrap text-xs leading-relaxed text-slate-700">
                              {c.description}
                            </p>
                          </div>

                          <div className="rounded-lg bg-blue-50/40 p-3">
                            <p className="text-[10px] font-semibold uppercase tracking-wider text-blue-700">
                              Normalized English Meaning ({c.normalization_status})
                            </p>
                            {c.normalized_title || c.normalized_description ? (
                              <>
                                <p className="mt-1 text-xs font-semibold text-navy-900">
                                  {c.normalized_title || c.title}
                                </p>
                                <p className="mt-1 text-xs leading-relaxed text-slate-700">
                                  {c.normalized_description || c.description}
                                </p>
                              </>
                            ) : (
                              <p className="mt-1 text-xs italic text-slate-500">
                                Not AI-normalized (original English text used for deterministic rule matching).
                              </p>
                            )}
                            {(area || component || issueType) && (
                              <p className="mt-2 text-[11px] text-slate-600">
                                {area && <span>Area: <strong>{area}</strong></span>}
                                {component && <span> · Component: <strong>{component}</strong></span>}
                                {issueType && <span> · Issue: <strong>{issueType.replace(/_/g, ' ')}</strong></span>}
                              </p>
                            )}
                          </div>
                        </div>
                      </article>
                    )
                  })}
                </div>
              </section>

              {/* Owner Verification Controls */}
              <section className="rounded-xl border border-slate-200 bg-slate-50/80 p-4">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                  Owner Verification
                </h3>
                <p className="mt-1 text-xs text-slate-500">
                  All detections begin as possible shared issues. Record your verification decision after review.
                </p>

                <label
                  htmlFor="cluster-owner-notes"
                  className="mt-3 block text-xs font-semibold text-navy-900"
                >
                  Notes <span className="font-normal text-slate-400">(optional)</span>
                </label>
                <textarea
                  id="cluster-owner-notes"
                  rows={2}
                  maxLength={2000}
                  value={ownerNotes}
                  onChange={(e) => setOwnerNotes(e.target.value)}
                  disabled={isSubmitting}
                  placeholder="Add inspection findings or plumber notes…"
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />

                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => onVerify(cluster.id, 'CONFIRMED', ownerNotes)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Confirm Issue
                  </button>
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => onVerify(cluster.id, 'RESOLVED', ownerNotes)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Mark Resolved
                  </button>
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => onVerify(cluster.id, 'DISMISSED', ownerNotes)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-60"
                  >
                    <XCircle className="h-3.5 w-3.5" />
                    Dismiss
                  </button>
                  {isSubmitting && (
                    <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Saving…
                    </span>
                  )}
                </div>
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
