import { useCallback, useEffect, useRef, useState } from 'react'
import type { ChangeEvent } from 'react'
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  Globe2,
  ImagePlus,
  Loader2,
  Phone,
  RefreshCw,
  Tag,
  Trash2,
  Wrench,
} from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import AttachmentGallery from '../../components/tenant/AttachmentGallery.tsx'
import {
  ComplaintPriorityBadge,
  ComplaintStatusBadge,
  ComplaintStatusProgress,
} from '../../components/tenant/ComplaintBadges.tsx'
import { useAuth } from '../../context/AuthContext.tsx'
import { usePendingUploads } from '../../context/PendingUploadsContext.tsx'
import { ApiError, complaintApi } from '../../lib/api.ts'
import {
  formatFileSize,
  MAX_ATTACHMENTS_PER_COMPLAINT,
  validateImageFile,
  type ComplaintAttachment,
} from '../../types/attachment.ts'
import {
  formatCategory,
  formatDateTime,
  type Complaint,
} from '../../types/complaint.ts'

export default function TenantComplaintDetailPage() {
  const { complaintId } = useParams<{ complaintId: string }>()
  const { token, logout } = useAuth()
  const { getFailedUploads, removeFailedUpload, setFailedUploads } =
    usePendingUploads()
  const navigate = useNavigate()
  const addPhotosInputRef = useRef<HTMLInputElement | null>(null)

  const [complaint, setComplaint] = useState<Complaint | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const [attachments, setAttachments] = useState<ComplaintAttachment[]>([])
  const [isLoadingAttachments, setIsLoadingAttachments] = useState(true)
  const [attachmentsError, setAttachmentsError] = useState<string | null>(null)

  const [retryingId, setRetryingId] = useState<string | null>(null)
  const [isUploadingAdditional, setIsUploadingAdditional] = useState(false)
  const [uploadFeedback, setUploadFeedback] = useState<string | null>(null)
  const [uploadError, setUploadError] = useState<string | null>(null)
  const [isConfirming, setIsConfirming] = useState(false)
  const [confirmFeedback, setConfirmFeedback] = useState<string | null>(null)
  const [confirmError, setConfirmError] = useState<string | null>(null)

  const handleAuthError = useCallback(
    (error: unknown) => {
      if (error instanceof ApiError) {
        if (error.status === 401) {
          logout()
          navigate('/login', { replace: true })
          return
        }
        if (error.status === 403) {
          navigate('/unauthorized', { replace: true })
        }
      }
    },
    [logout, navigate],
  )

  const loadAttachments = useCallback(async () => {
    if (!token || !complaintId) return
    setIsLoadingAttachments(true)
    setAttachmentsError(null)
    try {
      const list = await complaintApi.listAttachments(token, complaintId)
      setAttachments(list)
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.status === 401 || error.status === 403) {
          handleAuthError(error)
          return
        }
        setAttachmentsError(error.message)
      } else {
        setAttachmentsError('Unable to load complaint attachments.')
      }
    } finally {
      setIsLoadingAttachments(false)
    }
  }, [complaintId, handleAuthError, token])

  const loadDetail = useCallback(async () => {
    if (!token || !complaintId) return
    setIsLoading(true)
    setErrorMessage(null)
    try {
      const data = await complaintApi.getMyComplaint(token, complaintId)
      setComplaint(data)
      await loadAttachments()
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.status === 401 || error.status === 403) {
          handleAuthError(error)
          return
        }
        setErrorMessage(error.message)
      } else {
        setErrorMessage('Unable to load complaint details.')
      }
      setIsLoadingAttachments(false)
    } finally {
      setIsLoading(false)
    }
  }, [complaintId, handleAuthError, loadAttachments, token])

  useEffect(() => {
    loadDetail()
  }, [loadDetail])

  const pendingFailed = complaintId ? getFailedUploads(complaintId) : []
  const remainingSlots = Math.max(
    MAX_ATTACHMENTS_PER_COMPLAINT - attachments.length,
    0,
  )

  async function handleRetryUpload(uploadId: string, file: File) {
    if (!token || !complaintId || retryingId) return
    setRetryingId(uploadId)
    setUploadFeedback(null)
    setUploadError(null)
    try {
      await complaintApi.uploadAttachment(token, complaintId, file)
      removeFailedUpload(complaintId, uploadId)
      setUploadFeedback(`"${file.name}" uploaded successfully.`)
      await loadAttachments()
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.status === 401 || error.status === 403) {
          handleAuthError(error)
          return
        }
        const updated = pendingFailed.map((item) =>
          item.id === uploadId ? { ...item, errorMessage: error.message } : item,
        )
        setFailedUploads(complaintId, updated)
        setUploadError(error.message)
      } else {
        setUploadError(`Retry failed for "${file.name}". Please try again.`)
      }
    } finally {
      setRetryingId(null)
    }
  }

  async function handleAddAdditionalPhotos(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? [])
    event.target.value = ''
    if (!token || !complaintId || files.length === 0 || isUploadingAdditional) return

    setUploadFeedback(null)
    setUploadError(null)

    const validFiles: File[] = []
    const errors: string[] = []

    for (const file of files) {
      if (validFiles.length >= remainingSlots) {
        errors.push(
          `Maximum of ${MAX_ATTACHMENTS_PER_COMPLAINT} images allowed per complaint.`,
        )
        break
      }
      const err = validateImageFile(file)
      if (err) {
        errors.push(err)
      } else {
        validFiles.push(file)
      }
    }

    if (validFiles.length === 0) {
      setUploadError(errors[0] || 'No valid images selected.')
      return
    }

    setIsUploadingAdditional(true)
    let uploadedCount = 0
    const newlyFailed: Array<{ id: string; file: File; errorMessage: string }> = []

    for (const file of validFiles) {
      try {
        await complaintApi.uploadAttachment(token, complaintId, file)
        uploadedCount += 1
      } catch (error) {
        if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
          handleAuthError(error)
          setIsUploadingAdditional(false)
          return
        }
        const msg =
          error instanceof ApiError
            ? error.message
            : `Failed to upload "${file.name}".`
        errors.push(msg)
        newlyFailed.push({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
          file,
          errorMessage: msg,
        })
      }
    }

    if (newlyFailed.length > 0) {
      setFailedUploads(complaintId, [...pendingFailed, ...newlyFailed])
    }

    if (uploadedCount > 0) {
      setUploadFeedback(
        `${uploadedCount} ${uploadedCount === 1 ? 'photo' : 'photos'} uploaded successfully.`,
      )
      await loadAttachments()
    }

    if (errors.length > 0) {
      setUploadError(errors[0])
    }

    setIsUploadingAdditional(false)
  }

  async function handleConfirmResolution(confirmed: boolean) {
    if (!token || !complaint || isConfirming) return
    setIsConfirming(true)
    setConfirmFeedback(null)
    setConfirmError(null)
    try {
      const updated = await complaintApi.confirmResolution(token, complaint.id, confirmed)
      setComplaint(updated)
      setConfirmFeedback(
        confirmed
          ? 'Thank you! Resolution confirmed and complaint closed.'
          : 'Complaint reopened and returned to In Progress for follow-up.',
      )
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.status === 401 || error.status === 403) {
          handleAuthError(error)
          return
        }
        setConfirmError(error.message)
      } else {
        setConfirmError('Unable to update resolution status.')
      }
    } finally {
      setIsConfirming(false)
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
          to="/tenant/complaints"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-navy-900"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to My Complaints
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

  return (
    <div className="space-y-6">
      <Link
        to="/tenant/complaints"
        className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-navy-900"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to My Complaints
      </Link>

      {/* Main Details Card */}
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

          <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-sky-200 bg-sky-50 px-3 py-1 text-xs font-semibold uppercase text-sky-700">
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

        {/* Tenant Resolution Confirmation */}
        {complaint.status === 'RESOLVED' && (
          <div className="mt-6 rounded-2xl border border-emerald-200 bg-emerald-50/60 p-5">
            <h3 className="text-sm font-bold text-navy-900">
              Has this issue been resolved?
            </h3>
            <p className="mt-1 text-xs text-slate-600">
              Confirm resolution to close this complaint, or reopen it if the problem persists.
            </p>
            <div className="mt-3 flex flex-wrap gap-2.5">
              <button
                type="button"
                disabled={isConfirming}
                onClick={() => handleConfirmResolution(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
              >
                {isConfirming ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                Confirm Resolved
              </button>
              <button
                type="button"
                disabled={isConfirming}
                onClick={() => handleConfirmResolution(false)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-white px-4 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-50 disabled:opacity-60"
              >
                Still Unresolved (Reopen)
              </button>
            </div>
          </div>
        )}

        {confirmFeedback && (
          <div
            role="status"
            className="mt-4 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            <span>{confirmFeedback}</span>
          </div>
        )}

        {confirmError && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-700"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{confirmError}</span>
          </div>
        )}

        {/* Assigned Maintenance Professional */}
        <div className="mt-6 rounded-2xl border border-blue-100 bg-blue-50/40 p-5">
          <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-blue-800">
            <Wrench className="h-3.5 w-3.5 text-blue-600" />
            Assigned Maintenance Professional
          </h3>
          {complaint.assigned_worker_name ? (
            <div className="mt-3 grid grid-cols-1 gap-3 text-sm sm:grid-cols-3">
              <div>
                <p className="text-[11px] text-slate-500">Name &amp; Role</p>
                <p className="font-semibold text-navy-900">
                  {complaint.assigned_worker_name}
                  {complaint.assigned_worker_role ? ` (${complaint.assigned_worker_role})` : ''}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-slate-500">Contact</p>
                <p className="flex items-center gap-1.5 font-semibold text-navy-900">
                  <Phone className="h-3.5 w-3.5 text-blue-600" />
                  {complaint.assigned_worker_phone || 'Not provided'}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-slate-500">Expected Visit</p>
                <p className="font-semibold text-navy-900">
                  {complaint.scheduled_visit_at
                    ? formatDateTime(complaint.scheduled_visit_at)
                    : 'Not scheduled yet'}
                </p>
              </div>
            </div>
          ) : (
            <p className="mt-2 text-xs text-slate-600">
              No maintenance professional has been assigned yet. Your property owner will update this once scheduled.
            </p>
          )}
        </div>

        {/* Description */}
        <div className="mt-6">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Description
          </h3>
          <p className="mt-2 whitespace-pre-wrap rounded-xl border border-slate-200/70 bg-slate-50/50 p-4 text-sm leading-relaxed text-slate-800">
            {complaint.description}
          </p>
        </div>

        {/* Metadata */}
        <dl className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-4">
            <dt className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
              <Building2 className="h-3.5 w-3.5 text-blue-600" />
              Location
            </dt>
            <dd className="mt-1.5 text-sm font-semibold text-navy-900">
              {complaint.property_name}
            </dd>
            <dd className="mt-0.5 text-xs text-slate-500">
              {complaint.block_name ? `${complaint.block_name} · ` : ''}
              Unit {complaint.unit_number} (
              {complaint.floor_number === 0
                ? 'Ground Floor'
                : `Floor ${complaint.floor_number}`}
              )
            </dd>
          </div>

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

      {/* Attachments & Retry Section */}
      <section className="space-y-4 rounded-2xl border border-slate-200/90 bg-white p-6 shadow-xs sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div>
            <h3 className="text-base font-bold text-navy-900">
              Photos ({attachments.length} / {MAX_ATTACHMENTS_PER_COMPLAINT})
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Private attachments retrieved via authenticated requests.
            </p>
          </div>

          {remainingSlots > 0 && (
            <div>
              <input
                ref={addPhotosInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                multiple
                disabled={isUploadingAdditional}
                onChange={handleAddAdditionalPhotos}
                className="sr-only"
                aria-label="Add photos to complaint"
              />
              <button
                type="button"
                disabled={isUploadingAdditional}
                onClick={() => addPhotosInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-navy-900 hover:border-blue-300 hover:bg-blue-50/40 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isUploadingAdditional ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600" />
                    Uploading…
                  </>
                ) : (
                  <>
                    <ImagePlus className="h-3.5 w-3.5 text-blue-600" />
                    Add Photos ({remainingSlots} left)
                  </>
                )}
              </button>
            </div>
          )}
        </div>

        {uploadFeedback && (
          <div
            role="status"
            className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            <span>{uploadFeedback}</span>
          </div>
        )}

        {uploadError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
            <span>{uploadError}</span>
          </div>
        )}

        {/* In-Memory Failed Uploads Retry Panel */}
        {pendingFailed.length > 0 && (
          <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50/70 p-4">
            <div className="flex items-start gap-2 text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <div className="text-xs leading-relaxed">
                <p className="font-semibold">
                  Pending Failed Uploads (Current Session Only)
                </p>
                <p className="mt-0.5 text-amber-800">
                  These files failed during upload and are held only in memory.
                  If you refresh or leave the page, you will need to select them
                  again using &ldquo;Add Photos&rdquo;.
                </p>
              </div>
            </div>

            <ul className="space-y-2">
              {pendingFailed.map((item) => (
                <li
                  key={item.id}
                  className="flex flex-col justify-between gap-2 rounded-lg border border-amber-200 bg-white px-3.5 py-2.5 sm:flex-row sm:items-center"
                >
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-navy-900">
                      {item.file.name}{' '}
                      <span className="font-normal text-slate-500">
                        ({formatFileSize(item.file.size)})
                      </span>
                    </p>
                    <p className="text-[11px] text-red-600">
                      {item.errorMessage}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      disabled={Boolean(retryingId)}
                      onClick={() => handleRetryUpload(item.id, item.file)}
                      className="inline-flex items-center gap-1 rounded-lg bg-navy-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-navy-800 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {retryingId === item.id ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <RefreshCw className="h-3 w-3" />
                      )}
                      Retry
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(retryingId)}
                      onClick={() => removeFailedUpload(complaint.id, item.id)}
                      className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-100 hover:text-red-600"
                      aria-label={`Dismiss ${item.file.name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Authenticated Private Image Gallery */}
        {token && (
          <AttachmentGallery
            token={token}
            complaintId={complaint.id}
            attachments={attachments}
            isLoading={isLoadingAttachments}
            errorMessage={attachmentsError}
            onAuthError={handleAuthError}
            onRetryList={loadAttachments}
          />
        )}
      </section>
    </div>
  )
}
