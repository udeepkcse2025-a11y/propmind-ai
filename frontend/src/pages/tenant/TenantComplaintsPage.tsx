import { useCallback, useEffect, useRef, useState } from 'react'
import type { ChangeEvent, FormEvent } from 'react'
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Globe2,
  Home,
  ImagePlus,
  Loader2,
  MessageSquareWarning,
  Send,
  X,
} from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import {
  ComplaintPriorityBadge,
  ComplaintStatusBadge,
} from '../../components/tenant/ComplaintBadges.tsx'
import VisionAiDraftAssistant from '../../components/tenant/VisionAiDraftAssistant.tsx'
import { useAuth } from '../../context/AuthContext.tsx'
import {
  usePendingUploads,
  type PendingFailedUpload,
} from '../../context/PendingUploadsContext.tsx'
import { useTenantProfile } from '../../context/TenantProfileContext.tsx'
import { aiApi, ApiError, complaintApi } from '../../lib/api.ts'
import {
  classifyAiError,
  type ClassifiedAiError,
  type VisionComplaintSuggestion,
} from '../../types/ai.ts'
import {
  formatFileSize,
  MAX_ATTACHMENTS_PER_COMPLAINT,
  validateImageFile,
} from '../../types/attachment.ts'
import {
  COMPLAINT_CATEGORY_OPTIONS,
  formatCategory,
  formatDateTime,
  type Complaint,
  type ComplaintCategory,
} from '../../types/complaint.ts'

type UploadItemState = 'pending' | 'uploading' | 'uploaded' | 'failed'

interface SelectedImageItem {
  id: string
  file: File
  previewUrl: string
  status: UploadItemState
  errorMessage?: string
}

interface PartialFailureSummary {
  complaintId: string
  complaintTitle: string
  uploadedCount: number
  failedCount: number
  totalCount: number
}

export default function TenantComplaintsPage() {
  const { token, logout } = useAuth()
  const { profile, isLoading: isProfileLoading } = useTenantProfile()
  const { setFailedUploads } = usePendingUploads()
  const navigate = useNavigate()
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  // Form state (strictly limited to title, description, category, and optional photos)
  const [title, setTitle] = useState('')
  const [category, setCategory] = useState<ComplaintCategory>('PLUMBING')
  const [description, setDescription] = useState('')
  const [selectedImages, setSelectedImages] = useState<SelectedImageItem[]>([])
  const [imageValidationErrors, setImageValidationErrors] = useState<string[]>([])

  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [successMessage, setSuccessMessage] = useState<string | null>(null)
  const [lastCreatedId, setLastCreatedId] = useState<string | null>(null)
  const [partialFailure, setPartialFailure] = useState<PartialFailureSummary | null>(null)

  // Vision AI draft assistant state (separate from main form; never auto-submits)
  const [aiActiveImageId, setAiActiveImageId] = useState<string | null>(null)
  const [isAnalyzingAi, setIsAnalyzingAi] = useState(false)
  const isAnalyzingAiRef = useRef(false)
  const aiRequestSeqRef = useRef(0)
  const [aiSuggestion, setAiSuggestion] =
    useState<VisionComplaintSuggestion | null>(null)
  const [aiDraftTitle, setAiDraftTitle] = useState('')
  const [aiDraftCategory, setAiDraftCategory] =
    useState<ComplaintCategory>('OTHER')
  const [aiDraftDescription, setAiDraftDescription] = useState('')
  const [aiDraftValidationError, setAiDraftValidationError] = useState<
    string | null
  >(null)
  const [aiError, setAiError] = useState<ClassifiedAiError | null>(null)
  const [aiAppliedNotice, setAiAppliedNotice] = useState(false)

  // Complaints list state
  const [complaints, setComplaints] = useState<Complaint[]>([])
  const [isLoadingList, setIsLoadingList] = useState(true)
  const [listError, setListError] = useState<string | null>(null)

  // Keep latest previews ref to revoke all object URLs on unmount
  const selectedImagesRef = useRef<SelectedImageItem[]>([])
  useEffect(() => {
    selectedImagesRef.current = selectedImages
  }, [selectedImages])

  useEffect(() => {
    return () => {
      for (const item of selectedImagesRef.current) {
        URL.revokeObjectURL(item.previewUrl)
      }
    }
  }, [])

  const handleAuthError = useCallback(
    (error: unknown, fallback: string): string => {
      if (error instanceof ApiError) {
        if (error.status === 401) {
          logout()
          navigate('/login', { replace: true })
          return 'Your session has expired. Please sign in again.'
        }
        if (error.status === 403 && !error.message.toLowerCase().includes('assignment')) {
          navigate('/unauthorized', { replace: true })
          return error.message
        }
        return error.message
      }
      return fallback
    },
    [logout, navigate],
  )

  const loadComplaints = useCallback(async () => {
    if (!token) return
    setIsLoadingList(true)
    setListError(null)
    try {
      const items = await complaintApi.listMyComplaints(token)
      setComplaints(items)
    } catch (error) {
      setListError(handleAuthError(error, 'Unable to load your complaints.'))
    } finally {
      setIsLoadingList(false)
    }
  }, [handleAuthError, token])

  useEffect(() => {
    loadComplaints()
  }, [loadComplaints])

  const activeUnit = profile?.assigned_unit ?? null
  const preferredLanguage = profile?.preferred_language ?? 'en'
  const totalSelectedBytes = selectedImages.reduce((sum, item) => sum + item.file.size, 0)

  function clearFieldError(field: string) {
    if (fieldErrors[field]) {
      setFieldErrors((prev) => ({ ...prev, [field]: '' }))
    }
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const incoming = Array.from(event.target.files ?? [])
    // Reset input so re-selecting the same filename triggers onChange
    event.target.value = ''
    if (incoming.length === 0) return

    const errors: string[] = []
    const remainingSlots = MAX_ATTACHMENTS_PER_COMPLAINT - selectedImages.length

    if (remainingSlots <= 0) {
      setImageValidationErrors([
        `Maximum of ${MAX_ATTACHMENTS_PER_COMPLAINT} images allowed per complaint.`,
      ])
      return
    }

    const accepted: SelectedImageItem[] = []
    for (const file of incoming) {
      if (accepted.length >= remainingSlots) {
        errors.push(
          `Only ${MAX_ATTACHMENTS_PER_COMPLAINT} images can be attached per complaint. "${file.name}" was skipped.`,
        )
        continue
      }

      const validationError = validateImageFile(file)
      if (validationError) {
        errors.push(validationError)
        continue
      }

      accepted.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
        file,
        previewUrl: URL.createObjectURL(file),
        status: 'pending',
      })
    }

    setImageValidationErrors(errors)
    if (accepted.length > 0) {
      setSelectedImages((prev) => [...prev, ...accepted])
      setAiActiveImageId((prev) => prev ?? accepted[0].id)
    }
  }

  function handleRemoveImage(id: string) {
    if (isSubmitting || isAnalyzingAi) return
    setSelectedImages((prev) => {
      const target = prev.find((item) => item.id === id)
      if (target) {
        URL.revokeObjectURL(target.previewUrl)
      }
      const next = prev.filter((item) => item.id !== id)
      if (aiActiveImageId === id) {
        setAiActiveImageId(next[0]?.id ?? null)
      }
      return next
    })
    setImageValidationErrors([])
  }

  function clearAllImages() {
    for (const item of selectedImagesRef.current) {
      URL.revokeObjectURL(item.previewUrl)
    }
    setSelectedImages([])
    setAiActiveImageId(null)
    setImageValidationErrors([])
  }

  function resetAiState() {
    aiRequestSeqRef.current += 1
    setAiSuggestion(null)
    setAiDraftTitle('')
    setAiDraftCategory('OTHER')
    setAiDraftDescription('')
    setAiDraftValidationError(null)
    setAiError(null)
    setAiAppliedNotice(false)
  }

  async function handleAnalyzeWithAi() {
    if (!token || isAnalyzingAiRef.current || isSubmitting || !activeUnit) return

    const target =
      selectedImages.find((item) => item.id === aiActiveImageId) ??
      selectedImages[0] ??
      null

    if (!target) {
      setAiError(
        classifyAiError(400, 'Please select a JPEG, PNG, or WebP photo first.'),
      )
      return
    }

    const validationError = validateImageFile(target.file)
    if (validationError) {
      setAiError(classifyAiError(400, validationError))
      return
    }

    isAnalyzingAiRef.current = true
    const seq = ++aiRequestSeqRef.current
    setIsAnalyzingAi(true)
    setAiError(null)
    setAiSuggestion(null)
    setAiDraftValidationError(null)
    setAiAppliedNotice(false)

    try {
      const result = await aiApi.analyzeComplaintImage(token, target.file, preferredLanguage)
      // Ignore stale responses if the user submitted or dismissed while awaiting
      if (seq !== aiRequestSeqRef.current) return

      setAiSuggestion(result)
      setAiDraftTitle(result.suggested_title)
      setAiDraftCategory(result.suggested_category)
      setAiDraftDescription(result.suggested_description)
    } catch (error) {
      if (seq !== aiRequestSeqRef.current) return

      if (error instanceof ApiError) {
        if (error.status === 401) {
          logout()
          navigate('/login', { replace: true })
          return
        }
        if (
          error.status === 403 &&
          !error.message.toLowerCase().includes('assignment')
        ) {
          navigate('/unauthorized', { replace: true })
          return
        }
        setAiError(classifyAiError(error.status, error.message))
      } else {
        setAiError(
          classifyAiError(
            0,
            'Unable to analyse the image right now. Please retry or continue manually.',
          ),
        )
      }
    } finally {
      isAnalyzingAiRef.current = false
      setIsAnalyzingAi(false)
    }
  }

  function handleApplyAiDraft() {
    const trimmedTitle = aiDraftTitle.trim()
    const trimmedDescription = aiDraftDescription.trim()

    if (trimmedTitle.length < 3 || trimmedDescription.length < 5) {
      setAiDraftValidationError(
        'Please provide a title (at least 3 characters) and description (at least 5 characters) before using this draft.',
      )
      return
    }

    setTitle(trimmedTitle)
    setCategory(aiDraftCategory)
    setDescription(trimmedDescription)
    setFieldErrors((prev) => ({
      ...prev,
      title: '',
      description: '',
      category: '',
    }))
    setAiDraftValidationError(null)
    setAiSuggestion(null)
    setAiError(null)
    setAiAppliedNotice(true)
  }

  function handleIgnoreAiDraft() {
    resetAiState()
  }

  function validate(): boolean {
    const errors: Record<string, string> = {}
    if (title.trim().length < 3) {
      errors.title = 'Title must be at least 3 characters.'
    } else if (title.trim().length > 200) {
      errors.title = 'Title must be 200 characters or fewer.'
    }

    if (description.trim().length < 5) {
      errors.description = 'Description must be at least 5 characters.'
    } else if (description.trim().length > 4000) {
      errors.description = 'Description must be 4000 characters or fewer.'
    }

    setFieldErrors(errors)
    return Object.keys(errors).length === 0
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!token || isSubmitting) return

    setSubmitError(null)
    setSuccessMessage(null)
    setLastCreatedId(null)
    setPartialFailure(null)
    setImageValidationErrors([])

    if (!validate()) return

    // Double-check selected files right before submitting
    const invalidFiles = selectedImages
      .map((item) => validateImageFile(item.file))
      .filter((msg): msg is string => Boolean(msg))
    if (invalidFiles.length > 0) {
      setImageValidationErrors(invalidFiles)
      return
    }

    setIsSubmitting(true)
    try {
      // Step 1: Create the complaint record
      const created = await complaintApi.createComplaint(token, {
        title: title.trim(),
        description: description.trim(),
        category,
        preferred_language: preferredLanguage,
      })

      // Step 2: Upload each selected photo individually
      const imagesSnapshot = [...selectedImages]
      let uploadedCount = 0
      const failedItems: PendingFailedUpload[] = []

      for (const item of imagesSnapshot) {
        setSelectedImages((prev) =>
          prev.map((img) =>
            img.id === item.id ? { ...img, status: 'uploading', errorMessage: undefined } : img,
          ),
        )

        try {
          await complaintApi.uploadAttachment(token, created.id, item.file)
          uploadedCount += 1
          setSelectedImages((prev) =>
            prev.map((img) =>
              img.id === item.id ? { ...img, status: 'uploaded' } : img,
            ),
          )
        } catch (error) {
          const message = handleAuthError(
            error,
            `Failed to upload "${item.file.name}".`,
          )
          failedItems.push({
            id: item.id,
            file: item.file,
            errorMessage: message,
          })
          setSelectedImages((prev) =>
            prev.map((img) =>
              img.id === item.id ? { ...img, status: 'failed', errorMessage: message } : img,
            ),
          )
        }
      }

      // Reset complaint text form immediately so user never accidentally submits a duplicate
      setTitle('')
      setDescription('')
      setCategory('PLUMBING')
      setFieldErrors({})
      clearAllImages()
      resetAiState()
      setLastCreatedId(created.id)

      if (failedItems.length > 0) {
        setFailedUploads(created.id, failedItems)
        setPartialFailure({
          complaintId: created.id,
          complaintTitle: created.title,
          uploadedCount,
          failedCount: failedItems.length,
          totalCount: imagesSnapshot.length,
        })
      } else if (uploadedCount > 0) {
        setSuccessMessage(
          `Complaint "${created.title}" submitted successfully with ${uploadedCount} ${uploadedCount === 1 ? 'photo' : 'photos'} attached.`,
        )
      } else {
        setSuccessMessage(
          `Complaint "${created.title}" submitted successfully with status OPEN.`,
        )
      }

      await loadComplaints()
    } catch (error) {
      if (error instanceof ApiError) {
        setSubmitError(handleAuthError(error, error.message))
        if (error.fieldErrors) setFieldErrors(error.fieldErrors)
      } else {
        setSubmitError('Could not submit complaint. Please try again.')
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
    <div className="space-y-8">
      {/* Submission Form Card */}
      <section className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-xs sm:p-7">
        <div className="flex flex-col gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-bold text-navy-900">
              <MessageSquareWarning className="h-5 w-5 text-blue-600" />
              Submit a Complaint
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Your complaint is linked automatically to your assigned apartment
              unit and saved with an initial status of Open.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {activeUnit && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-medium text-slate-700">
                <Home className="h-3.5 w-3.5 text-blue-600" />
                {activeUnit.block_name ? `${activeUnit.block_name} · ` : ''}
                Unit {activeUnit.unit_number}
              </span>
            )}
            <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-200 bg-sky-50 px-3 py-1 text-xs font-semibold uppercase text-sky-700">
              <Globe2 className="h-3.5 w-3.5" />
              {preferredLanguage}
            </span>
          </div>
        </div>

        {!isProfileLoading && !activeUnit && (
          <div
            role="alert"
            className="mt-5 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <span>
              You do not currently have an active apartment assignment. Contact
              your property owner before submitting a complaint.
            </span>
          </div>
        )}

        {/* Partial Upload Failure Alert */}
        {partialFailure && (
          <div
            role="alert"
            className="mt-5 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
              <div className="flex-1">
                <p className="font-semibold">
                  Complaint created, but {partialFailure.failedCount} of{' '}
                  {partialFailure.totalCount}{' '}
                  {partialFailure.totalCount === 1 ? 'photo' : 'photos'} failed to upload
                </p>
                <p className="mt-1 text-xs leading-relaxed text-amber-800">
                  &ldquo;{partialFailure.complaintTitle}&rdquo; is saved with status
                  OPEN ({partialFailure.uploadedCount} uploaded). Do not submit
                  the complaint again — open its details page to retry the failed
                  photo {partialFailure.failedCount === 1 ? 'upload' : 'uploads'}.
                </p>
                <Link
                  to={`/tenant/complaints/${partialFailure.complaintId}`}
                  className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-amber-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-800"
                >
                  View &amp; Retry Uploads
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>
          </div>
        )}

        {successMessage && (
          <div
            role="status"
            className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
          >
            <span className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              {successMessage}
            </span>
            <div className="flex items-center gap-3">
              {lastCreatedId && (
                <Link
                  to={`/tenant/complaints/${lastCreatedId}`}
                  className="text-xs font-semibold text-emerald-800 underline hover:text-emerald-950"
                >
                  View Details
                </Link>
              )}
              <button
                type="button"
                onClick={() => setSuccessMessage(null)}
                className="text-xs font-semibold text-emerald-700 hover:underline"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {submitError && (
          <div
            role="alert"
            className="mt-5 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
            <span>{submitError}</span>
          </div>
        )}

        {/* Vision AI Draft Assistant (outside <form> so Enter never auto-submits) */}
        <VisionAiDraftAssistant
          selectedImages={selectedImages}
          activeImageId={aiActiveImageId}
          onSelectActiveImage={setAiActiveImageId}
          onRequestPickPhoto={() => fileInputRef.current?.click()}
          suggestion={aiSuggestion}
          draftTitle={aiDraftTitle}
          draftCategory={aiDraftCategory}
          draftDescription={aiDraftDescription}
          draftValidationError={aiDraftValidationError}
          onDraftTitleChange={(val) => {
            setAiDraftTitle(val)
            if (aiDraftValidationError) setAiDraftValidationError(null)
          }}
          onDraftCategoryChange={setAiDraftCategory}
          onDraftDescriptionChange={(val) => {
            setAiDraftDescription(val)
            if (aiDraftValidationError) setAiDraftValidationError(null)
          }}
          isAnalyzing={isAnalyzingAi}
          errorState={aiError}
          appliedNotice={aiAppliedNotice}
          onDismissAppliedNotice={() => setAiAppliedNotice(false)}
          disabled={isSubmitting || isProfileLoading || !activeUnit}
          onAnalyze={handleAnalyzeWithAi}
          onApplyDraft={handleApplyAiDraft}
          onIgnoreDraft={handleIgnoreAiDraft}
        />

        <div className="mt-5 flex items-center gap-3 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          <span className="h-px flex-1 bg-slate-200" />
          <span>Complaint Form</span>
          <span className="h-px flex-1 bg-slate-200" />
        </div>

        <form onSubmit={handleSubmit} noValidate className="mt-4 space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label
                htmlFor="complaint-title"
                className="mb-1.5 block text-sm font-medium text-navy-900"
              >
                Complaint title
              </label>
              <input
                id="complaint-title"
                type="text"
                maxLength={200}
                disabled={isSubmitting}
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value)
                  clearFieldError('title')
                }}
                placeholder="e.g., Kitchen sink pipe leaking"
                className={inputClass('title')}
              />
              {fieldErrors.title && (
                <p className="mt-1 text-xs font-medium text-red-600">
                  {fieldErrors.title}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="complaint-category"
                className="mb-1.5 block text-sm font-medium text-navy-900"
              >
                Category
              </label>
              <select
                id="complaint-category"
                disabled={isSubmitting}
                value={category}
                onChange={(e) => setCategory(e.target.value as ComplaintCategory)}
                className={inputClass('category')}
              >
                {COMPLAINT_CATEGORY_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label
              htmlFor="complaint-description"
              className="mb-1.5 block text-sm font-medium text-navy-900"
            >
              Description
            </label>
            <textarea
              id="complaint-description"
              rows={4}
              maxLength={4000}
              disabled={isSubmitting}
              value={description}
              onChange={(e) => {
                setDescription(e.target.value)
                clearFieldError('description')
              }}
              placeholder="Describe the issue clearly, including which room or area is affected."
              className={inputClass('description')}
            />
            {fieldErrors.description && (
              <p className="mt-1 text-xs font-medium text-red-600">
                {fieldErrors.description}
              </p>
            )}
          </div>

          {/* Photo Attachment Picker */}
          <div className="rounded-xl border border-slate-200/90 bg-slate-50/50 p-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <label
                  htmlFor="complaint-photos"
                  className="block text-sm font-medium text-navy-900"
                >
                  Photos{' '}
                  <span className="text-xs font-normal text-slate-400">
                    (optional · JPEG, PNG, or WebP · max 5 images, 5 MB each)
                  </span>
                </label>
                {selectedImages.length > 0 && (
                  <p className="mt-0.5 text-xs font-medium text-slate-600">
                    {selectedImages.length} / {MAX_ATTACHMENTS_PER_COMPLAINT}{' '}
                    selected · Total size: {formatFileSize(totalSelectedBytes)}
                  </p>
                )}
              </div>

              <div className="flex items-center gap-2">
                <input
                  ref={fileInputRef}
                  id="complaint-photos"
                  type="file"
                  accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                  multiple
                  disabled={
                    isSubmitting ||
                    selectedImages.length >= MAX_ATTACHMENTS_PER_COMPLAINT
                  }
                  onChange={handleFileChange}
                  className="sr-only"
                />
                <button
                  type="button"
                  disabled={
                    isSubmitting ||
                    selectedImages.length >= MAX_ATTACHMENTS_PER_COMPLAINT
                  }
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-navy-900 transition-colors hover:border-blue-300 hover:bg-blue-50/40 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <ImagePlus className="h-4 w-4 text-blue-600" />
                  Select Photos
                </button>
              </div>
            </div>

            {imageValidationErrors.length > 0 && (
              <div
                role="alert"
                className="mt-3 space-y-1 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700"
              >
                {imageValidationErrors.map((msg, idx) => (
                  <p key={`${idx}-${msg}`} className="flex items-start gap-1.5">
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>{msg}</span>
                  </p>
                ))}
              </div>
            )}

            {selectedImages.length > 0 && (
              <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-5">
                {selectedImages.map((item) => (
                  <li
                    key={item.id}
                    className="relative overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs"
                  >
                    <div className="relative aspect-square bg-slate-100">
                      <img
                        src={item.previewUrl}
                        alt={item.file.name}
                        className="h-full w-full object-cover"
                      />

                      {!isSubmitting && !isAnalyzingAi && (
                        <button
                          type="button"
                          onClick={() => handleRemoveImage(item.id)}
                          aria-label={`Remove ${item.file.name}`}
                          className="absolute right-1.5 top-1.5 rounded-full bg-navy-950/75 p-1 text-white transition-colors hover:bg-red-600"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}

                      {item.status !== 'pending' && (
                        <div className="absolute inset-0 flex items-center justify-center bg-navy-950/50 text-white">
                          {item.status === 'uploading' && (
                            <Loader2 className="h-5 w-5 animate-spin" />
                          )}
                          {item.status === 'uploaded' && (
                            <CheckCircle2 className="h-6 w-6 text-emerald-400" />
                          )}
                          {item.status === 'failed' && (
                            <AlertCircle className="h-6 w-6 text-red-400" />
                          )}
                        </div>
                      )}
                    </div>

                    <div className="px-2 py-1.5">
                      <p className="truncate text-[11px] font-medium text-navy-900">
                        {item.file.name}
                      </p>
                      <p className="text-[10px] text-slate-500">
                        {formatFileSize(item.file.size)}
                        {item.status === 'uploading' && ' · Uploading…'}
                        {item.status === 'uploaded' && ' · Uploaded'}
                        {item.status === 'failed' && ' · Failed'}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="flex flex-col items-start justify-between gap-3 pt-1 sm:flex-row sm:items-center">
            <p className="text-xs text-slate-500">
              Priority and status are managed by the system and property owner.
            </p>
            <button
              type="submit"
              disabled={isSubmitting || isProfileLoading || !activeUnit}
              className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {selectedImages.length > 0 ? 'Submitting & Uploading…' : 'Submitting…'}
                </>
              ) : (
                <>
                  <Send className="h-4 w-4" />
                  Submit Complaint
                </>
              )}
            </button>
          </div>
        </form>
      </section>

      {/* My Complaints List */}
      <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs">
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
          <div>
            <h2 className="text-base font-bold text-navy-900">My Complaints</h2>
            <p className="text-xs text-slate-500">
              All complaints submitted from your account, newest first
            </p>
          </div>
          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-600">
            {isLoadingList ? '…' : complaints.length}
          </span>
        </div>

        {listError && (
          <div
            role="alert"
            className="m-6 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
            <span className="flex-1">{listError}</span>
            <button
              type="button"
              onClick={loadComplaints}
              className="text-xs font-semibold underline hover:text-red-900"
            >
              Retry
            </button>
          </div>
        )}

        {isLoadingList ? (
          <div className="flex items-center justify-center gap-2 px-6 py-16 text-sm text-slate-500">
            <Loader2 className="h-5 w-5 animate-spin text-blue-600" />
            Loading your complaints…
          </div>
        ) : complaints.length === 0 && !listError ? (
          <div className="px-6 py-16 text-center">
            <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-sky-50 text-blue-600 ring-1 ring-blue-100">
              <MessageSquareWarning className="h-6 w-6" />
            </span>
            <h3 className="mt-4 text-sm font-semibold text-navy-900">
              No complaints submitted yet
            </h3>
            <p className="mt-1 text-sm text-slate-500">
              Use the form above whenever you need to report a maintenance issue.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[700px] text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-6 py-3">Complaint</th>
                  <th className="px-6 py-3">Category</th>
                  <th className="px-6 py-3">Submitted</th>
                  <th className="px-6 py-3">Priority</th>
                  <th className="px-6 py-3">Status</th>
                  <th className="px-6 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {complaints.map((complaint) => (
                  <tr
                    key={complaint.id}
                    className="transition-colors hover:bg-slate-50/70"
                  >
                    <td className="px-6 py-4">
                      <p className="font-semibold text-navy-900">
                        {complaint.title}
                      </p>
                      <p className="text-xs text-slate-500">
                        {complaint.block_name ? `${complaint.block_name} · ` : ''}
                        Unit {complaint.unit_number}
                      </p>
                    </td>
                    <td className="px-6 py-4 text-xs font-medium text-slate-700">
                      {formatCategory(complaint.category)}
                    </td>
                    <td className="px-6 py-4 text-xs text-slate-600">
                      {formatDateTime(complaint.created_at)}
                    </td>
                    <td className="px-6 py-4">
                      <ComplaintPriorityBadge priority={complaint.priority} />
                    </td>
                    <td className="px-6 py-4">
                      <ComplaintStatusBadge status={complaint.status} />
                    </td>
                    <td className="px-6 py-4 text-right">
                      <Link
                        to={`/tenant/complaints/${complaint.id}`}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-700"
                      >
                        Details
                        <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}
