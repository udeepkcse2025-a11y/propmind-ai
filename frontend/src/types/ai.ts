import type { ComplaintCategory } from './complaint.ts'

export interface VisionComplaintSuggestion {
  suggested_title: string
  suggested_category: ComplaintCategory
  suggested_description: string
  language: string
  is_uncertain: boolean
  uncertainty_reason: string | null
  needs_review: true
  provider_notice: string
}

export type AiErrorKind = 'unavailable' | 'timeout' | 'invalid_image' | 'general'

export interface ClassifiedAiError {
  kind: AiErrorKind
  heading: string
  message: string
}

export function classifyAiError(
  status: number,
  rawMessage: string,
): ClassifiedAiError {
  const safeMessage = rawMessage.trim()

  if (status === 503) {
    return {
      kind: 'unavailable',
      heading: 'AI service unavailable.',
      message:
        safeMessage ||
        'Vision AI analysis is currently unavailable. You can still submit your complaint manually.',
    }
  }

  if (status === 504) {
    return {
      kind: 'timeout',
      heading: 'Analysis timed out.',
      message:
        safeMessage ||
        'The image analysis took too long to complete. Please retry or enter the complaint manually.',
    }
  }

  if (status === 400 || status === 413) {
    return {
      kind: 'invalid_image',
      heading: 'Invalid or unsupported image.',
      message:
        safeMessage ||
        'Please select a valid JPEG, PNG, or WebP image under 5 MB.',
    }
  }

  return {
    kind: 'general',
    heading: 'General API failure.',
    message:
      safeMessage ||
      'Unable to complete image analysis right now. Please retry or continue manually.',
  }
}
