import type { UserRole } from './auth.ts'
import type { PropertyType } from './property.ts'

export const TENANT_LANGUAGE_OPTIONS: Array<{ code: string; label: string }> = [
  { code: 'en', label: 'English (en)' },
  { code: 'hi', label: 'Hindi (hi)' },
  { code: 'es', label: 'Spanish (es)' },
  { code: 'fr', label: 'French (fr)' },
  { code: 'de', label: 'German (de)' },
  { code: 'ar', label: 'Arabic (ar)' },
  { code: 'pt', label: 'Portuguese (pt)' },
  { code: 'ta', label: 'Tamil (ta)' },
  { code: 'te', label: 'Telugu (te)' },
  { code: 'kn', label: 'Kannada (kn)' },
  { code: 'bn', label: 'Bengali (bn)' },
]

export interface AssignedUnit {
  assignment_id: string
  property_id: string
  property_name: string
  property_type: PropertyType
  address: string
  city: string
  state: string
  postal_code: string
  block_id: string | null
  block_name: string | null
  unit_id: string
  unit_number: string
  floor_number: number
  bedrooms: number
  bathrooms: number
  area_sqft: number
  move_in_date: string | null
  move_out_date: string | null
  assignment_active: boolean
}

export interface TenantSummary {
  id: string
  full_name: string
  email: string | null
  phone_number: string | null
  role: UserRole
  preferred_language: string
  is_active: boolean
  created_at: string
  updated_at: string
  assigned_unit: AssignedUnit
}

export interface TenantDetail extends TenantSummary {
  onboarded_at: string
}

export interface TenantOnboardPayload {
  full_name: string
  email: string
  phone_number: string | null
  preferred_language: string
  unit_id: string
  move_in_date: string | null
  temporary_password?: string
}

export interface TenantOnboardResponse extends TenantDetail {
  temporary_password: string | null
  password_notice: string
}

export interface TenantMoveOutPayload {
  move_out_date?: string
}

export interface TenantMoveOutResponse extends TenantDetail {
  message: string
}

export interface TenantReassignPayload {
  property_id: string
  unit_id: string
  move_in_date?: string
}

export interface TenantReassignResponse extends TenantDetail {
  previous_assignment: AssignedUnit | null
  message: string
}

export interface TenantSelf {
  id: string
  full_name: string
  email: string | null
  phone_number: string | null
  role: UserRole
  preferred_language: string
  is_active: boolean
  created_at: string
  updated_at: string
  assigned_unit: AssignedUnit | null
}
