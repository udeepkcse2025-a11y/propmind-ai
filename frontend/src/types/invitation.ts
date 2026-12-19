export type InvitationStatus =
  | 'INVITED'
  | 'ACTIVE'
  | 'EXPIRED'
  | 'REVOKED'
  | 'CANCELLED'

export type SupportedInviteLanguage = 'en' | 'ta' | 'te' | 'hi' | 'ml'

export const INVITATION_LANGUAGE_OPTIONS: Array<{
  code: SupportedInviteLanguage
  label: string
  nativeLabel: string
}> = [
  { code: 'en', label: 'English', nativeLabel: 'English' },
  { code: 'ta', label: 'Tamil', nativeLabel: 'தமிழ்' },
  { code: 'te', label: 'Telugu', nativeLabel: 'తెలుగు' },
  { code: 'hi', label: 'Hindi', nativeLabel: 'हिन्दी' },
  { code: 'ml', label: 'Malayalam', nativeLabel: 'മലയാളം' },
]

export const INVITATION_STATUS_OPTIONS: Array<{
  value: '' | InvitationStatus
  label: string
}> = [
  { value: '', label: 'All statuses' },
  { value: 'INVITED', label: 'Invited' },
  { value: 'ACTIVE', label: 'Active' },
  { value: 'EXPIRED', label: 'Expired' },
  { value: 'REVOKED', label: 'Revoked' },
  { value: 'CANCELLED', label: 'Cancelled' },
]

export interface TenantInvitationCreatePayload {
  tenant_name: string
  tenant_phone: string
  tenant_email?: string | null
  property_id: string
  unit_id: string
  preferred_language: string
  rent_amount?: number | null
  lease_start_date?: string | null
  lease_end_date?: string | null
}

export interface TenantInvitation {
  id: string
  property_id: string
  property_name: string
  block_name: string | null
  unit_id: string
  unit_number: string
  floor_number: number
  tenant_name: string
  tenant_phone: string
  tenant_email: string | null
  preferred_language: string
  invitation_status: InvitationStatus
  rent_amount: number | null
  lease_start_date: string | null
  lease_end_date: string | null
  resend_count: number
  last_sent_at: string
  expires_at: string
  accepted_at: string | null
  revoked_at: string | null
  created_at: string
  updated_at: string
}

export interface TenantInvitationWithLink extends TenantInvitation {
  invitation_url: string
  whatsapp_share_message: string
  whatsapp_share_url: string
}

export interface PublicInvitationPreview {
  invitation_status: InvitationStatus
  tenant_name: string | null
  masked_phone: string | null
  preferred_language: string | null
  property_name: string | null
  block_name: string | null
  unit_number: string | null
  floor_number: number | null
  rent_amount: number | null
  lease_start_date: string | null
  lease_end_date: string | null
  expires_at: string | null
  otp_required: boolean
  otp_verified: boolean
  existing_account_detected: boolean
  message: string
}

export interface OTPStatusResponse {
  message: string
  masked_phone: string
  expires_in_seconds: number | null
  resend_after_seconds: number | null
  otp_verified: boolean
}

export interface TenantInvitationActivatePayload {
  confirm_apartment: boolean
  password: string
  confirm_password?: string
  preferred_language?: string
  tenant_email?: string | null
}

export interface TenantInvitationActivateResponse {
  message: string
  user_id: string
  assignment_id: string
  property_name: string
  block_name: string | null
  unit_number: string
  preferred_language: string
  invitation_status: InvitationStatus
  reused_existing_account: boolean
  access_token: string
  token_type: string
  expires_in: number
}

export function normalizeIndianPhoneClient(raw: string): string | null {
  const compact = raw.replace(/[^\d+]/g, '')
  let national = ''
  if (compact.startsWith('+91')) {
    national = compact.slice(3)
  } else if (compact.startsWith('+')) {
    return null
  } else if (compact.length === 12 && compact.startsWith('91')) {
    national = compact.slice(2)
  } else if (compact.length === 11 && compact.startsWith('0')) {
    national = compact.slice(1)
  } else {
    national = compact
  }
  return /^[6-9]\d{9}$/.test(national) ? `+91${national}` : null
}

export function maskPhoneForDisplay(phone: string): string {
  if (phone.length <= 4) return '****'
  const prefix = phone.startsWith('+91') ? '+91' : ''
  return `${prefix}******${phone.slice(-4)}`
}

export function resolveInviteLanguage(code: string | null | undefined): SupportedInviteLanguage {
  const base = (code ?? 'en').trim().toLowerCase().split('-')[0]
  if (base === 'ta' || base === 'te' || base === 'hi' || base === 'ml') {
    return base
  }
  return 'en'
}
