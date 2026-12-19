import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Globe2,
  ImagePlus,
  Loader2,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react'
import type {
  ClassifiedAiError,
  VisionComplaintSuggestion,
} from '../../types/ai.ts'
import {
  formatFileSize,
  MAX_ATTACHMENTS_PER_COMPLAINT,
} from '../../types/attachment.ts'
import {
  COMPLAINT_CATEGORY_OPTIONS,
  type ComplaintCategory,
} from '../../types/complaint.ts'

export interface SelectablePhotoItem {
  id: string
  file: File
  previewUrl: string
}

interface VisionAiDraftAssistantProps {
  selectedImages: SelectablePhotoItem[]
  activeImageId: string | null
  onSelectActiveImage: (id: string) => void
  onRequestPickPhoto: () => void
  suggestion: VisionComplaintSuggestion | null
  draftTitle: string
  draftCategory: ComplaintCategory
  draftDescription: string
  draftValidationError: string | null
  onDraftTitleChange: (value: string) => void
  onDraftCategoryChange: (value: ComplaintCategory) => void
  onDraftDescriptionChange: (value: string) => void
  isAnalyzing: boolean
  errorState: ClassifiedAiError | null
  appliedNotice: boolean
  onDismissAppliedNotice: () => void
  disabled: boolean
  onAnalyze: () => void
  onApplyDraft: () => void
  onIgnoreDraft: () => void
}

export default function VisionAiDraftAssistant({
  selectedImages,
  activeImageId,
  onSelectActiveImage,
  onRequestPickPhoto,
  suggestion,
  draftTitle,
  draftCategory,
  draftDescription,
  draftValidationError,
  onDraftTitleChange,
  onDraftCategoryChange,
  onDraftDescriptionChange,
  isAnalyzing,
  errorState,
  appliedNotice,
  onDismissAppliedNotice,
  disabled,
  onAnalyze,
  onApplyDraft,
  onIgnoreDraft,
}: VisionAiDraftAssistantProps) {
  const activeImage =
    selectedImages.find((item) => item.id === activeImageId) ??
    selectedImages[0] ??
    null

  const canPickMore = selectedImages.length < MAX_ATTACHMENTS_PER_COMPLAINT
  const analyzeDisabled = disabled || isAnalyzing || !activeImage

  const inputClass =
    'w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 disabled:cursor-not-allowed disabled:bg-slate-100'

  return (
    <div
      aria-labelledby="vision-ai-assistant-heading"
      aria-busy={isAnalyzing}
      className="mt-5 rounded-2xl border border-blue-200/80 bg-gradient-to-br from-sky-50/70 via-white to-blue-50/50 p-4 sm:p-5"
    >
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-600 text-white shadow-xs">
              <Sparkles className="h-4 w-4" aria-hidden="true" />
            </span>
            <h3
              id="vision-ai-assistant-heading"
              className="text-sm font-bold text-navy-900"
            >
              Vision AI Draft Assistant
            </h3>
            <span className="rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700">
              Optional
            </span>
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
            Select a maintenance photo to draft a complaint title, category, and
            description. You can review, edit, or ignore suggestions before
            submitting manually.
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {canPickMore && (
            <button
              type="button"
              disabled={disabled || isAnalyzing}
              onClick={onRequestPickPhoto}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-navy-900 transition-colors hover:border-blue-300 hover:bg-blue-50/50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <ImagePlus className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
              {selectedImages.length === 0 ? 'Choose Photo' : 'Add Photo'}
            </button>
          )}
          <button
            type="button"
            disabled={analyzeDisabled}
            onClick={onAnalyze}
            className="inline-flex items-center gap-1.5 rounded-xl bg-navy-900 px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-navy-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isAnalyzing ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                Analysing image...
              </>
            ) : (
              <>
                <Sparkles className="h-3.5 w-3.5 text-sky-300" aria-hidden="true" />
                Analyse with AI
              </>
            )}
          </button>
        </div>
      </div>

      {/* Photo selector (reuses complaint photos) */}
      {selectedImages.length > 0 ? (
        <div className="mt-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Photo to analyse{' '}
            {activeImage && (
              <span className="font-normal normal-case tracking-normal text-slate-600">
                — {activeImage.file.name} ({formatFileSize(activeImage.file.size)})
              </span>
            )}
          </p>
          <div
            role="group"
            aria-label="Select a photo to analyse with AI"
            className="mt-2 flex flex-wrap gap-2.5"
          >
            {selectedImages.map((item) => {
              const isSelected = activeImage?.id === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={isSelected}
                  disabled={disabled || isAnalyzing}
                  onClick={() => onSelectActiveImage(item.id)}
                  className={`group relative h-14 w-14 overflow-hidden rounded-xl border-2 transition-all focus:outline-none focus:ring-2 focus:ring-blue-600/30 disabled:cursor-not-allowed disabled:opacity-60 ${
                    isSelected
                      ? 'border-blue-600 ring-2 ring-blue-600/20'
                      : 'border-slate-200 hover:border-blue-300'
                  }`}
                  title={`Select ${item.file.name} for AI analysis`}
                >
                  <img
                    src={item.previewUrl}
                    alt={item.file.name}
                    className="h-full w-full object-cover"
                  />
                  {isSelected && (
                    <span className="absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded-full bg-blue-600 text-white shadow-xs">
                      <Check className="h-2.5 w-2.5" aria-hidden="true" />
                    </span>
                  )}
                </button>
              )
            })}
          </div>
        </div>
      ) : (
        <p className="mt-3 text-xs text-slate-500">
          No photo selected yet. Use <span className="font-medium text-slate-700">Choose Photo</span> above or select photos in the complaint form below.
        </p>
      )}

      {/* Loading state */}
      {isAnalyzing && (
        <div
          role="status"
          aria-live="polite"
          className="mt-4 flex items-start gap-2.5 rounded-xl border border-blue-200 bg-blue-50/80 px-4 py-3 text-sm text-navy-900"
        >
          <Loader2
            className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-blue-600"
            aria-hidden="true"
          />
          <div>
            <p className="font-semibold">Analysing image...</p>
            <p className="mt-0.5 text-xs text-slate-600">
              Generating a draft complaint in your preferred language. Your
              existing form text and selected photos are preserved.
            </p>
          </div>
        </div>
      )}

      {/* Error state */}
      {!isAnalyzing && errorState && (
        <div
          role="alert"
          className="mt-4 flex flex-col gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle
              className="mt-0.5 h-4 w-4 shrink-0 text-red-600"
              aria-hidden="true"
            />
            <div>
              <p className="font-semibold">{errorState.heading}</p>
              <p className="mt-0.5 text-xs text-red-700">{errorState.message}</p>
            </div>
          </div>
          <button
            type="button"
            disabled={analyzeDisabled}
            onClick={onAnalyze}
            className="inline-flex w-fit shrink-0 items-center gap-1.5 rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 transition-colors hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Retry Analysis
          </button>
        </div>
      )}

      {/* Applied confirmation */}
      {!isAnalyzing && !suggestion && appliedNotice && (
        <div
          role="status"
          aria-live="polite"
          className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-xs text-sky-900"
        >
          <span className="flex items-center gap-2 font-medium">
            <CheckCircle2
              className="h-4 w-4 shrink-0 text-blue-600"
              aria-hidden="true"
            />
            AI draft copied into the complaint form below. Please review and
            edit before clicking Submit Complaint.
          </span>
          <button
            type="button"
            onClick={onDismissAppliedNotice}
            className="font-semibold text-blue-700 hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Suggestion Review Panel */}
      {!isAnalyzing && suggestion && (
        <div className="mt-4 space-y-4 rounded-xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
          {/* Status header: Completed vs Uncertain */}
          {suggestion.is_uncertain ? (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-3 text-sm text-amber-900"
            >
              <AlertTriangle
                className="mt-0.5 h-4 w-4 shrink-0 text-amber-600"
                aria-hidden="true"
              />
              <div className="min-w-0 flex-1">
                <p className="font-semibold">
                  Unclear image / insufficient information.
                </p>
                {suggestion.uncertainty_reason && (
                  <p className="mt-0.5 text-xs text-amber-800">
                    {suggestion.uncertainty_reason}
                  </p>
                )}
                <p className="mt-1 text-xs text-amber-800">
                  Please try a clearer photo, edit the fields below carefully, or
                  ignore these suggestions and enter your complaint manually.
                </p>
              </div>
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-300 bg-white px-2.5 py-0.5 text-[11px] font-semibold uppercase text-amber-800">
                <Globe2 className="h-3 w-3" aria-hidden="true" />
                {suggestion.language}
              </span>
            </div>
          ) : (
            <div
              role="status"
              aria-live="polite"
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-900"
            >
              <span className="flex items-center gap-2 font-semibold">
                <CheckCircle2
                  className="h-4 w-4 shrink-0 text-emerald-600"
                  aria-hidden="true"
                />
                Analysis completed.
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-white px-2.5 py-0.5 text-[11px] font-semibold uppercase text-emerald-800">
                <Globe2 className="h-3 w-3" aria-hidden="true" />
                {suggestion.language}
              </span>
            </div>
          )}

          {/* Required review disclaimer */}
          <div className="rounded-lg border border-blue-100 bg-blue-50/60 px-3.5 py-2 text-xs text-navy-900">
            <p className="font-semibold">
              AI-generated suggestions. Please review and edit before submitting.
            </p>
            <p className="mt-0.5 text-[11px] text-slate-600">
              {suggestion.provider_notice}
            </p>
          </div>

          {/* Editable suggested fields (outside <form>, Enter never submits) */}
          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <label
                  htmlFor="ai-suggested-title"
                  className="mb-1 block text-xs font-semibold text-navy-900"
                >
                  Suggested complaint title
                </label>
                <input
                  id="ai-suggested-title"
                  type="text"
                  maxLength={200}
                  disabled={disabled}
                  value={draftTitle}
                  onChange={(e) => onDraftTitleChange(e.target.value)}
                  className={inputClass}
                />
              </div>

              <div>
                <label
                  htmlFor="ai-suggested-category"
                  className="mb-1 block text-xs font-semibold text-navy-900"
                >
                  Suggested category
                </label>
                <select
                  id="ai-suggested-category"
                  disabled={disabled}
                  value={draftCategory}
                  onChange={(e) =>
                    onDraftCategoryChange(e.target.value as ComplaintCategory)
                  }
                  className={inputClass}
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
                htmlFor="ai-suggested-description"
                className="mb-1 block text-xs font-semibold text-navy-900"
              >
                Suggested description
              </label>
              <textarea
                id="ai-suggested-description"
                rows={3}
                maxLength={4000}
                disabled={disabled}
                value={draftDescription}
                onChange={(e) => onDraftDescriptionChange(e.target.value)}
                className={inputClass}
              />
            </div>

            {draftValidationError && (
              <p
                role="alert"
                className="flex items-center gap-1.5 text-xs font-medium text-red-600"
              >
                <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                {draftValidationError}
              </p>
            )}
          </div>

          {/* Review Actions */}
          <div className="flex flex-col-reverse gap-2 border-t border-slate-100 pt-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={disabled}
                onClick={onIgnoreDraft}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 hover:text-navy-900 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
                Ignore Suggestions
              </button>
              <button
                type="button"
                disabled={analyzeDisabled}
                onClick={onAnalyze}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50/40 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Re-analyse
              </button>
            </div>

            <button
              type="button"
              disabled={disabled}
              onClick={onApplyDraft}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              Use This Draft
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
