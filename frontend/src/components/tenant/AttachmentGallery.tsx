import { useEffect, useState } from 'react'
import { AlertCircle, Download, Image as ImageIcon, Loader2, X, ZoomIn } from 'lucide-react'
import { complaintApi } from '../../lib/api.ts'
import { formatFileSize, type ComplaintAttachment } from '../../types/attachment.ts'
import { formatDateTime } from '../../types/complaint.ts'

interface AttachmentGalleryProps {
  token: string
  complaintId: string
  attachments: ComplaintAttachment[]
  isLoading: boolean
  errorMessage: string | null
  onAuthError?: (error: unknown) => void
  onRetryList?: () => void
  showTimestamps?: boolean
  emptyTitle?: string
  emptyDescription?: string
}

interface ImageEntry {
  url?: string
  loading: boolean
  error?: string
}

export default function AttachmentGallery({
  token,
  complaintId,
  attachments,
  isLoading,
  errorMessage,
  onAuthError,
  onRetryList,
  showTimestamps = false,
  emptyTitle = 'No photos attached yet',
  emptyDescription = 'Attached images are stored privately and accessible only to you and your property owner.',
}: AttachmentGalleryProps) {
  const [imageEntries, setImageEntries] = useState<Record<string, ImageEntry>>({})
  const [previewItem, setPreviewItem] = useState<ComplaintAttachment | null>(null)

  // Allow closing preview lightbox with Escape key
  useEffect(() => {
    if (!previewItem) return
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setPreviewItem(null)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [previewItem])

  useEffect(() => {
    if (!token || attachments.length === 0) {
      setImageEntries({})
      return
    }

    let cancelled = false
    const createdUrls: string[] = []

    const initial: Record<string, ImageEntry> = {}
    for (const att of attachments) {
      initial[att.id] = { loading: true }
    }
    setImageEntries(initial)

    attachments.forEach((att) => {
      complaintApi
        .getAttachmentImage(token, complaintId, att.id)
        .then((blob) => {
          if (cancelled) return
          const objectUrl = URL.createObjectURL(blob)
          createdUrls.push(objectUrl)
          setImageEntries((prev) => ({
            ...prev,
            [att.id]: { url: objectUrl, loading: false },
          }))
        })
        .catch((error) => {
          if (cancelled) return
          if (onAuthError) onAuthError(error)
          setImageEntries((prev) => ({
            ...prev,
            [att.id]: {
              loading: false,
              error: 'Failed to load image.',
            },
          }))
        })
    })

    // Always revoke temporary object URLs on dependency change or unmount
    return () => {
      cancelled = true
      for (const url of createdUrls) {
        URL.revokeObjectURL(url)
      }
    }
  }, [attachments, complaintId, onAuthError, token])

  function handleDownload(att: ComplaintAttachment) {
    const entry = imageEntries[att.id]
    if (!entry?.url) return
    const anchor = document.createElement('a')
    anchor.href = entry.url
    anchor.download = att.original_filename
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
  }

  if (isLoading) {
    return (
      <div className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50/50 py-10 text-sm text-slate-500">
        <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
        Loading photos…
      </div>
    )
  }

  if (errorMessage) {
    return (
      <div
        role="alert"
        className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700"
      >
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
        <span className="flex-1">{errorMessage}</span>
        {onRetryList && (
          <button
            type="button"
            onClick={onRetryList}
            className="text-xs font-semibold underline hover:text-red-900"
          >
            Retry
          </button>
        )}
      </div>
    )
  }

  if (attachments.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/50 px-6 py-10 text-center">
        <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-slate-100 text-slate-400">
          <ImageIcon className="h-5 w-5" />
        </span>
        <p className="mt-3 text-sm font-medium text-slate-700">
          {emptyTitle}
        </p>
        <p className="mt-1 text-xs text-slate-500">
          {emptyDescription}
        </p>
      </div>
    )
  }

  const previewUrl = previewItem ? imageEntries[previewItem.id]?.url : undefined

  return (
    <>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {attachments.map((att) => {
          const entry = imageEntries[att.id]
          return (
            <figure
              key={att.id}
              className="group overflow-hidden rounded-xl border border-slate-200/90 bg-white shadow-xs"
            >
              <div className="relative flex aspect-video items-center justify-center overflow-hidden bg-slate-100">
                {entry?.loading ? (
                  <Loader2 className="h-5 w-5 animate-spin text-blue-600" />
                ) : entry?.url ? (
                  <>
                    <img
                      src={entry.url}
                      alt={att.original_filename}
                      className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
                    />
                    <button
                      type="button"
                      onClick={() => setPreviewItem(att)}
                      className="absolute inset-0 flex items-center justify-center bg-navy-950/0 opacity-0 transition-all group-hover:bg-navy-950/35 group-hover:opacity-100"
                      aria-label={`Preview ${att.original_filename}`}
                    >
                      <span className="inline-flex items-center gap-1.5 rounded-lg bg-white/95 px-3 py-1.5 text-xs font-semibold text-navy-900 shadow-sm">
                        <ZoomIn className="h-3.5 w-3.5" />
                        Preview
                      </span>
                    </button>
                  </>
                ) : (
                  <span className="px-3 text-center text-xs text-red-600">
                    {entry?.error || 'Image unavailable'}
                  </span>
                )}
              </div>

              <figcaption className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-navy-900">
                    {att.original_filename}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {formatFileSize(att.file_size_bytes)}
                    {showTimestamps && ` · ${formatDateTime(att.uploaded_at)}`}
                  </p>
                </div>

                {entry?.url && (
                  <button
                    type="button"
                    onClick={() => handleDownload(att)}
                    className="shrink-0 rounded-lg border border-slate-200 bg-slate-50 p-1.5 text-slate-600 transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700"
                    aria-label={`Download ${att.original_filename}`}
                  >
                    <Download className="h-3.5 w-3.5" />
                  </button>
                )}
              </figcaption>
            </figure>
          )
        })}
      </div>

      {/* Preview Lightbox */}
      {previewItem && previewUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/80 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label={`Image preview: ${previewItem.original_filename}`}
          onClick={() => setPreviewItem(null)}
        >
          <div
            className="relative max-h-[90vh] max-w-4xl overflow-hidden rounded-2xl bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-4 border-b border-slate-200 px-5 py-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-navy-900">
                  {previewItem.original_filename}
                </p>
                <p className="text-xs text-slate-500">
                  {formatFileSize(previewItem.file_size_bytes)} · {previewItem.mime_type}
                  {showTimestamps && ` · Uploaded ${formatDateTime(previewItem.uploaded_at)}`}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleDownload(previewItem)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-navy-900 hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewItem(null)}
                  className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-navy-900"
                  aria-label="Close preview"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            <div className="flex max-h-[calc(90vh-64px)] items-center justify-center bg-slate-950 p-4">
              <img
                src={previewUrl}
                alt={previewItem.original_filename}
                className="max-h-[calc(90vh-96px)] w-auto max-w-full rounded-lg object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </>
  )
}
