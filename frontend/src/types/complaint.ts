export type ComplaintCategory =
  | 'PLUMBING'
  | 'ELECTRICAL'
  | 'CLEANING'
  | 'STRUCTURAL'
  | 'SECURITY'
  | 'LIFT'
  | 'DRAINAGE'
  | 'OTHER'

export type ComplaintPriority = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL'

export type ComplaintStatus =
  | 'OPEN'
  | 'ACKNOWLEDGED'
  | 'IN_PROGRESS'
  | 'RESOLVED'
  | 'CLOSED'

export const COMPLAINT_CATEGORY_OPTIONS: Array<{
  value: ComplaintCategory
  label: string
}> = [
  { value: 'PLUMBING', label: 'Plumbing' },
  { value: 'ELECTRICAL', label: 'Electrical' },
  { value: 'CLEANING', label: 'Cleaning' },
  { value: 'STRUCTURAL', label: 'Structural' },
  { value: 'SECURITY', label: 'Security' },
  { value: 'LIFT', label: 'Lift' },
  { value: 'DRAINAGE', label: 'Drainage' },
  { value: 'OTHER', label: 'Other' },
]

export const COMPLAINT_PRIORITY_OPTIONS: Array<{
  value: ComplaintPriority
  label: string
}> = [
  { value: 'LOW', label: 'Low' },
  { value: 'MEDIUM', label: 'Medium' },
  { value: 'HIGH', label: 'High' },
  { value: 'CRITICAL', label: 'Critical' },
]

export const COMPLAINT_STATUS_ORDER: ComplaintStatus[] = [
  'OPEN',
  'ACKNOWLEDGED',
  'IN_PROGRESS',
  'RESOLVED',
  'CLOSED',
]

// Matches backend ALLOWED_STATUS_TRANSITIONS exactly
export const ALLOWED_STATUS_TRANSITIONS: Record<ComplaintStatus, ComplaintStatus[]> = {
  OPEN: ['ACKNOWLEDGED', 'IN_PROGRESS', 'CLOSED'],
  ACKNOWLEDGED: ['IN_PROGRESS', 'RESOLVED', 'CLOSED'],
  IN_PROGRESS: ['RESOLVED', 'CLOSED'],
  RESOLVED: ['CLOSED', 'IN_PROGRESS'],
  CLOSED: [],
}

export interface ComplaintCreatePayload {
  title: string
  description: string
  category: ComplaintCategory
  preferred_language?: string
}

export interface ComplaintAssignmentPayload {
  assigned_worker_name: string
  assigned_worker_phone: string
  assigned_worker_role: string
  scheduled_visit_at?: string | null
}

export interface Complaint {
  id: string
  tenant_user_id: string
  property_id: string
  property_name: string
  unit_id: string
  unit_number: string
  floor_number: number
  block_name: string | null
  title: string
  description: string
  category: ComplaintCategory
  priority: ComplaintPriority
  status: ComplaintStatus
  preferred_language: string
  assigned_worker_name?: string | null
  assigned_worker_phone?: string | null
  assigned_worker_role?: string | null
  scheduled_visit_at?: string | null
  created_at: string
  updated_at: string
}

export type ComplaintTranslationStatus =
  | 'PENDING'
  | 'DONE'
  | 'SKIPPED'
  | 'FAILED'

export interface OwnerComplaint extends Complaint {
  tenant_name: string
  tenant_email: string | null
  tenant_phone: string | null
  owner_language_title?: string | null
  owner_language_description?: string | null
  owner_language_code?: string | null
  translation_status?: ComplaintTranslationStatus
}

export function formatCategory(category: ComplaintCategory): string {
  const match = COMPLAINT_CATEGORY_OPTIONS.find((opt) => opt.value === category)
  return match ? match.label : category
}

export function formatStatus(status: ComplaintStatus): string {
  switch (status) {
    case 'OPEN':
      return 'Open'
    case 'ACKNOWLEDGED':
      return 'Acknowledged'
    case 'IN_PROGRESS':
      return 'In Progress'
    case 'RESOLVED':
      return 'Resolved'
    case 'CLOSED':
      return 'Closed'
  }
}

export function formatPriority(priority: ComplaintPriority): string {
  switch (priority) {
    case 'LOW':
      return 'Low'
    case 'MEDIUM':
      return 'Medium'
    case 'HIGH':
      return 'High'
    case 'CRITICAL':
      return 'Critical'
  }
}

export function formatDateTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}
