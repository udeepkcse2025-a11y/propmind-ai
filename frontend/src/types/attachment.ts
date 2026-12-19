export const MAX_ATTACHMENTS_PER_COMPLAINT = 5
export const MAX_ATTACHMENT_SIZE_BYTES = 5 * 1024 * 1024 // 5 MB

export const ALLOWED_IMAGE_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const

export const ALLOWED_IMAGE_EXTENSIONS = [
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
] as const

export interface ComplaintAttachment {
  id: string
  complaint_id: string
  original_filename: string
  mime_type: string
  file_size_bytes: number
  uploaded_at: string
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

export function validateImageFile(file: File): string | null {
  const lowerName = file.name.toLowerCase()
  const hasAllowedExt = ALLOWED_IMAGE_EXTENSIONS.some((ext) =>
    lowerName.endsWith(ext),
  )
  if (!hasAllowedExt) {
    return `"${file.name}" has an unsupported format. Allowed: JPEG, PNG, and WebP.`
  }

  if (
    file.type &&
    !(ALLOWED_IMAGE_MIME_TYPES as readonly string[]).includes(file.type)
  ) {
    return `"${file.name}" has an unsupported file type (${file.type}). Allowed: JPEG, PNG, and WebP.`
  }

  if (file.size <= 0) {
    return `"${file.name}" is empty and cannot be uploaded.`
  }

  if (file.size > MAX_ATTACHMENT_SIZE_BYTES) {
    return `"${file.name}" (${formatFileSize(file.size)}) exceeds the 5 MB per-image limit.`
  }

  return null
}
