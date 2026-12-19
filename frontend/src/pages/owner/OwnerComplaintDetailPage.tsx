import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import {
  AlertCircle,
  ArrowLeft,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  Globe2,
  Languages,
  Loader2,
  Mail,
  Phone,
  Save,
  Tag,
  User as UserIcon,
  Wrench,
} from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import AttachmentGallery from '../../components/tenant/AttachmentGallery.tsx'
import {
  ComplaintPriorityBadge,
  ComplaintStatusBadge,
  ComplaintStatusProgress,
} from '../../components/tenant/ComplaintBadges.tsx'
import { useAuth } from '../../context/AuthContext.tsx'
import { useOwnerApiError } from '../../hooks/useOwnerApiError.ts'
import { ApiError, complaintApi } from '../../lib/api.ts'
import { INVITATION_LANGUAGE_OPTIONS } from '../../types/invitation.ts'
import type { ComplaintAttachment } from '../../types/attachment.ts'

function getLanguageDisplayName(code: string | null | undefined): string {
  const base = (code ?? 'en').trim().toLowerCase().split('-')[0]
  const match = INVITATION_LANGUAGE_OPTIONS.find((opt) => opt.code === base)
  return match ? match.label : (code ?? 'Unknown').toUpperCase()
}
import {
  ALLOWED_STATUS_TRANSITIONS,
  formatCategory,
  formatDateTime,
  formatStatus,
  type ComplaintStatus,
  type OwnerComplaint,
} from '../../types/complaint.ts'

export default function OwnerComplaintDetailPage() {
  const { complaintId } = useParams<{ complaintId: string }>()
  const { token, user } = useAuth()
  const handleApiError = useOwnerApiError()

  const [complaint, setComplaint] = useState<OwnerComplaint | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const [updatingStatus, setUpdatingStatus] = useState<ComplaintStatus | null>(null)
  const [updateError, setUpdateError] = useState<string | null>(null)
  const [updateSuccess, setUpdateSuccess] = useState<string | null>(null)

  const [workerName, setWorkerName] = useState('')
  const [workerPhone, setWorkerPhone] = useState('')
  const [workerRole, setWorkerRole] = useState('Plumber')
  const [visitDateTime, setVisitDateTime] = useState('')
  const [isSavingWorker, setIsSavingWorker] = useState(false)
  const [workerError, setWorkerError] = useState<string | null>(null)
  const [workerSuccess, setWorkerSuccess] = useState<string | null>(null)
  const [isTranslating, setIsTranslating] = useState(false)
  const [translateError, setTranslateError] = useState<string | null>(null)

  const [attachments, setAttachments] = useState<ComplaintAttachment[]>([])
  const [isLoadingAttachments, setIsLoadingAttachments] = useState(true)
  const [attachmentsError, setAttachmentsError] = useState<string | null>(null)

  const handleGalleryAuthError = useCallback(
    (error: unknown) => {
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
        handleApiError(error, error.message)
      }
    },
    [handleApiError],
  )

  const loadAttachments = useCallback(async () => {
    if (!token || !complaintId) return
    setIsLoadingAttachments(true)
    setAttachmentsError(null)
    try {
      const list = await complaintApi.listOwnerAttachments(token, complaintId)
      setAttachments(list)
    } catch (error) {
      setAttachmentsError(
        handleApiError(error, 'Unable to load tenant evidence photos.'),
      )
    } finally {
      setIsLoadingAttachments(false)
    }
  }, [complaintId, handleApiError, token])

  const loadComplaint = useCallback(async () => {
    if (!token || !complaintId) return
    setIsLoading(true)
    setErrorMessage(null)
    try {
      const data = await complaintApi.getOwnerComplaint(token, complaintId)
      setComplaint(data)
      setWorkerName(data.assigned_worker_name ?? '')
      setWorkerPhone(data.assigned_worker_phone ?? '')
      setWorkerRole(data.assigned_worker_role ?? 'Plumber')
      if (data.scheduled_visit_at) {
        const dt = new Date(data.scheduled_visit_at)
        if (!Number.isNaN(dt.getTime())) {
          const offset = dt.getTimezoneOffset() * 60000
          setVisitDateTime(new Date(dt.getTime() - offset).toISOString().slice(0, 16))
        }
      } else {
        setVisitDateTime('')
      }
      await loadAttachments()
    } catch (error) {
      setErrorMessage(handleApiError(error, 'Unable to load complaint details.'))
      setIsLoadingAttachments(false)
    } finally {
      setIsLoading(false)
    }
  }, [complaintId, handleApiError, loadAttachments, token])

  useEffect(() => {
    loadComplaint()
  }, [loadComplaint])

  async function handleStatusTransition(nextStatus: ComplaintStatus) {
    if (!token || !complaint || updatingStatus) return
    setUpdateError(null)
    setUpdateSuccess(null)
    setUpdatingStatus(nextStatus)

    try {
      const updated = await complaintApi.updateComplaintStatus(
        token,
        complaint.id,
        nextStatus,
      )
      setComplaint(updated)
      setUpdateSuccess(
        `Complaint status updated to ${formatStatus(updated.status)}.`,
      )
    } catch (error) {
      if (error instanceof ApiError) {
        setUpdateError(handleApiError(error, error.message))
      } else {
        setUpdateError('Could not update complaint status. Please try again.')
      }
    } finally {
      setUpdatingStatus(null)
    }
  }

  async function handleSaveAssignment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!token || !complaint || isSavingWorker) return
    setWorkerError(null)
    setWorkerSuccess(null)

    if (workerName.trim().length < 2 || workerPhone.trim().length < 5 || !workerRole.trim()) {
      setWorkerError('Please enter worker name, role, and a valid contact number.')
      return
    }

    setIsSavingWorker(true)
    try {
      const isoVisit = visitDateTime ? new Date(visitDateTime).toISOString() : null
      const updated = await complaintApi.assignWorker(token, complaint.id, {
        assigned_worker_name: workerName.trim(),
        assigned_worker_phone: workerPhone.trim(),
        assigned_worker_role: workerRole.trim(),
        scheduled_visit_at: isoVisit,
      })
      setComplaint(updated)
      setWorkerSuccess('Maintenance professional assignment saved.')
    } catch (error) {
      if (error instanceof ApiError) {
        setWorkerError(handleApiError(error, error.message))
      } else {
        setWorkerError('Unable to save maintenance assignment.')
      }
    } finally {
      setIsSavingWorker(false)
    }
  }

  async function handleTranslateNow() {
    if (!token || !complaint || isTranslating) return
    setIsTranslating(true)
    setTranslateError(null)
    try {
      const updated = await complaintApi.translateOwnerComplaint(token, complaint.id)
      setComplaint(updated)
    } catch (error) {
      if (error instanceof ApiError) {
        setTranslateError(handleApiError(error, error.message))
      } else {
        setTranslateError('Unable to translate complaint right now.')
      }
    } finally {
      setIsTranslating(false)
    }
  }

  if (isLoading) {
    return (
      <div className="flex items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white py-20 text-sm text-slate-500">
        <Loader2 className="h-5 w-5 animate-spin text-blue-600" />
        Loading complaint details…
      </div>
    )
  }

  if (errorMessage || !complaint) {
    return (
      <div className="space-y-4">
        <Link
          to="/owner/complaints"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-navy-900"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Complaints
        </Link>
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-700"
        >
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
          <span>{errorMessage || 'Complaint not found.'}</span>
        </div>
      </div>
    )
  }

  const allowedNextStatuses = ALLOWED_STATUS_TRANSITIONS[complaint.status]

  return (
    <div className="space-y-6">
      <Link
        to="/owner/complaints"
        className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-navy-900"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to Complaints
      </Link>

      {/* Main Details & Progression */}
      <section className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-xs sm:p-8">
        <div className="flex flex-col gap-4 border-b border-slate-100 pb-6 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <ComplaintStatusBadge status={complaint.status} />
              <ComplaintPriorityBadge priority={complaint.priority} />
              <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                <Tag className="h-3 w-3 text-blue-600" />
                {formatCategory(complaint.category)}
              </span>
            </div>
            <h2 className="mt-3 text-2xl font-bold tracking-tight text-navy-900">
              {complaint.title}
            </h2>
          </div>

          <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-semibold uppercase text-blue-700">
            <Globe2 className="h-3.5 w-3.5" />
            {complaint.preferred_language}
          </span>
        </div>

        {/* Status Progression */}
        <div className="mt-6 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-5 sm:p-6">
          <p className="mb-5 text-xs font-semibold uppercase tracking-wider text-slate-500">
            Status Progression
          </p>
          <ComplaintStatusProgress currentStatus={complaint.status} />
        </div>

        {/* Status Management Controls */}
        <div className="mt-6 rounded-2xl border border-blue-100 bg-blue-50/40 p-5">
          <div className="flex flex-col gap-1">
            <h3 className="text-sm font-bold text-navy-900">
              Update Complaint Status
            </h3>
            <p className="text-xs text-slate-600">
              Only valid backend-supported transitions from{' '}
              <span className="font-semibold text-navy-900">
                {formatStatus(complaint.status)}
              </span>{' '}
              are shown.
            </p>
          </div>

          {updateSuccess && (
            <div
              role="status"
              className="mt-4 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-800"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              <span>{updateSuccess}</span>
            </div>
          )}

          {updateError && (
            <div
              role="alert"
              className="mt-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <span>{updateError}</span>
            </div>
          )}

          {allowedNextStatuses.length === 0 ? (
            <p className="mt-4 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs font-medium text-slate-600">
              This complaint is closed (terminal status). No further status
              transitions are allowed.
            </p>
          ) : (
            <div className="mt-4 flex flex-wrap gap-2.5">
              {allowedNextStatuses.map((nextStatus) => {
                const isBusy = updatingStatus === nextStatus
                const isPrimary =
                  nextStatus === 'RESOLVED' ||
                  nextStatus === 'ACKNOWLEDGED' ||
                  nextStatus === 'IN_PROGRESS'
                return (
                  <button
                    key={nextStatus}
                    type="button"
                    disabled={Boolean(updatingStatus)}
                    onClick={() => handleStatusTransition(nextStatus)}
                    className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                      isPrimary
                        ? 'bg-navy-900 text-white shadow-sm hover:bg-navy-800'
                        : 'border border-slate-300 bg-white text-navy-900 hover:bg-slate-50'
                    }`}
                  >
                    {isBusy && <Loader2 className="h-4 w-4 animate-spin" />}
                    Mark as {formatStatus(nextStatus)}
                  </button>
                )
              })}
            </div>
          )}
        </div>

        {/* Full Description & Owner Translation */}
        {(() => {
          const srcLangBase = (complaint.preferred_language || 'en').toLowerCase().split('-')[0]
          const ownerLangBase = (
            complaint.owner_language_code ||
            user?.preferred_language ||
            'en'
          ).toLowerCase().split('-')[0]
          const languagesDiffer = srcLangBase !== ownerLangBase
          const hasTranslation =
            complaint.translation_status === 'DONE' &&
            Boolean(complaint.owner_language_title || complaint.owner_language_description)
          const showRetryButton =
            languagesDiffer &&
            (complaint.translation_status === 'FAILED' ||
              complaint.translation_status === 'SKIPPED' ||
              complaint.translation_status === 'PENDING')

          return (
            <div className="mt-6 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Description &amp; Translation
                </h3>
                {showRetryButton && (
                  <button
                    type="button"
                    disabled={isTranslating}
                    onClick={handleTranslateNow}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100 disabled:opacity-60"
                  >
                    {isTranslating ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Languages className="h-3.5 w-3.5" />
                    )}
                    {isTranslating ? 'Translating…' : 'Translate now'}
                  </button>
                )}
              </div>

              {translateError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{translateError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-4">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Original ({getLanguageDisplayName(complaint.preferred_language)})
                  </p>
                  <p className="mt-1.5 text-sm font-semibold text-navy-900">
                    {complaint.title}
                  </p>
                  <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-slate-800">
                    {complaint.description}
                  </p>
                </div>

                <div className="rounded-xl border border-blue-100 bg-blue-50/40 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-blue-700">
                      Translated for you ({getLanguageDisplayName(ownerLangBase)})
                    </p>
                    <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-semibold text-blue-800">
                      AI translation
                    </span>
                  </div>
                  {hasTranslation ? (
                    <>
                      <p className="mt-1.5 text-sm font-semibold text-navy-900">
                        {complaint.owner_language_title || complaint.title}
                      </p>
                      <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-slate-800">
                        {complaint.owner_language_description || complaint.description}
                      </p>
                    </>
                  ) : (
                    <p className="mt-2 text-xs italic text-slate-500">
                      {!languagesDiffer
                        ? 'Complaint is already in your preferred language.'
                        : complaint.translation_status === 'FAILED'
                          ? 'Translation failed. Click "Translate now" to retry.'
                          : complaint.translation_status === 'SKIPPED'
                            ? 'Translation was skipped. Click "Translate now" to translate.'
                            : 'Translation pending.'}
                    </p>
                  )}
                </div>
              </div>
            </div>
          )
        })()}

        {/* Timestamps */}
        <dl className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-4">
            <dt className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
              <Calendar className="h-3.5 w-3.5 text-blue-600" />
              Submitted
            </dt>
            <dd className="mt-1.5 text-sm font-semibold text-navy-900">
              {formatDateTime(complaint.created_at)}
            </dd>
          </div>

          <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-4">
            <dt className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
              <Clock className="h-3.5 w-3.5 text-blue-600" />
              Last Updated
            </dt>
            <dd className="mt-1.5 text-sm font-semibold text-navy-900">
              {formatDateTime(complaint.updated_at)}
            </dd>
          </div>
        </dl>
      </section>

      {/* Maintenance Professional Assignment */}
      <section className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-xs sm:p-8">
        <div className="border-b border-slate-100 pb-4">
          <h3 className="flex items-center gap-2 text-base font-bold text-navy-900">
            <Wrench className="h-4 w-4 text-blue-600" />
            Maintenance Professional Assignment
          </h3>
          <p className="mt-0.5 text-xs text-slate-500">
            Assign a plumber, electrician, or technician and record the expected visit time. Visible to the tenant.
          </p>
        </div>

        {workerSuccess && (
          <div
            role="status"
            className="mt-4 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            <span>{workerSuccess}</span>
          </div>
        )}

        {workerError && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{workerError}</span>
          </div>
        )}

        <form onSubmit={handleSaveAssignment} noValidate className="mt-4 space-y-4">
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label htmlFor="worker-name" className="mb-1 block text-xs font-semibold text-navy-900">
                Professional name
              </label>
              <input
                id="worker-name"
                type="text"
                maxLength={120}
                value={workerName}
                onChange={(e) => setWorkerName(e.target.value)}
                placeholder="e.g., Ramesh Kumar"
                className="w-full rounded-xl border border-slate-300 bg-slate-50/60 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              />
            </div>

            <div>
              <label htmlFor="worker-role" className="mb-1 block text-xs font-semibold text-navy-900">
                Role / Trade
              </label>
              <select
                id="worker-role"
                value={workerRole}
                onChange={(e) => setWorkerRole(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50/60 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              >
                <option value="Plumber">Plumber</option>
                <option value="Electrician">Electrician</option>
                <option value="Technician">Technician</option>
                <option value="Drainage Specialist">Drainage Specialist</option>
                <option value="Lift Engineer">Lift Engineer</option>
                <option value="General Maintenance">General Maintenance</option>
              </select>
            </div>

            <div>
              <label htmlFor="worker-phone" className="mb-1 block text-xs font-semibold text-navy-900">
                Contact number
              </label>
              <input
                id="worker-phone"
                type="tel"
                maxLength={30}
                value={workerPhone}
                onChange={(e) => setWorkerPhone(e.target.value)}
                placeholder="+91 98765 43210"
                className="w-full rounded-xl border border-slate-300 bg-slate-50/60 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              />
            </div>

            <div>
              <label htmlFor="visit-datetime" className="mb-1 block text-xs font-semibold text-navy-900">
                Expected visit <span className="font-normal text-slate-400">(optional)</span>
              </label>
              <input
                id="visit-datetime"
                type="datetime-local"
                value={visitDateTime}
                onChange={(e) => setVisitDateTime(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50/60 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={isSavingWorker}
            className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
          >
            {isSavingWorker ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            Save Assignment
          </button>
        </form>
      </section>

      {/* Tenant Evidence / Photos */}
      <section className="space-y-4 rounded-2xl border border-slate-200/90 bg-white p-6 shadow-xs sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4">
          <div>
            <h3 className="text-base font-bold text-navy-900">
              Tenant Evidence / Photos
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Private images submitted by the tenant, retrieved via authenticated requests.
            </p>
          </div>
          {!isLoadingAttachments && !attachmentsError && (
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-600">
              {attachments.length} {attachments.length === 1 ? 'photo' : 'photos'}
            </span>
          )}
        </div>

        {token && (
          <AttachmentGallery
            token={token}
            complaintId={complaint.id}
            attachments={attachments}
            isLoading={isLoadingAttachments}
            errorMessage={attachmentsError}
            onAuthError={handleGalleryAuthError}
            onRetryList={loadAttachments}
            showTimestamps
            emptyTitle="No tenant evidence photos attached"
            emptyDescription="The tenant has not uploaded any photos for this complaint."
          />
        )}
      </section>

      {/* Tenant & Property Cards */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-xs">
          <div className="flex items-center justify-between border-b border-slate-100 pb-4">
            <h3 className="flex items-center gap-2 text-base font-bold text-navy-900">
              <UserIcon className="h-4 w-4 text-blue-600" />
              Tenant Contact
            </h3>
            <Link
              to={`/owner/tenants/${complaint.tenant_user_id}`}
              className="text-xs font-semibold text-blue-600 hover:text-blue-700"
            >
              View Profile →
            </Link>
          </div>

          <dl className="mt-4 space-y-3 text-sm">
            <div>
              <dt className="text-xs text-slate-500">Name</dt>
              <dd className="font-semibold text-navy-900">
                {complaint.tenant_name}
              </dd>
            </div>
            <div className="flex items-center gap-2 text-slate-700">
              <Mail className="h-4 w-4 text-slate-400" />
              <span className="break-all">
                {complaint.tenant_email || 'Not provided'}
              </span>
            </div>
            <div className="flex items-center gap-2 text-slate-700">
              <Phone className="h-4 w-4 text-slate-400" />
              <span>{complaint.tenant_phone || 'Not provided'}</span>
            </div>
          </dl>
        </section>

        <section className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-xs">
          <div className="flex items-center justify-between border-b border-slate-100 pb-4">
            <h3 className="flex items-center gap-2 text-base font-bold text-navy-900">
              <Building2 className="h-4 w-4 text-blue-600" />
              Property &amp; Apartment
            </h3>
            <Link
              to={`/owner/properties/${complaint.property_id}`}
              className="text-xs font-semibold text-blue-600 hover:text-blue-700"
            >
              View Property →
            </Link>
          </div>

          <dl className="mt-4 space-y-3 text-sm">
            <div>
              <dt className="text-xs text-slate-500">Property</dt>
              <dd className="font-semibold text-navy-900">
                {complaint.property_name}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Block</dt>
              <dd className="font-semibold text-navy-900">
                {complaint.block_name || 'Direct property unit'}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Unit &amp; Floor</dt>
              <dd className="font-semibold text-navy-900">
                Unit {complaint.unit_number} ·{' '}
                {complaint.floor_number === 0
                  ? 'Ground Floor'
                  : `Floor ${complaint.floor_number}`}
              </dd>
            </div>
          </dl>
        </section>
      </div>
    </div>
  )
}
