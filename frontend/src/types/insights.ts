import type { ComplaintCategory, ComplaintStatus } from './complaint.ts'

export type InfrastructureGroupType =
  | 'DRAINAGE_STACK'
  | 'WATER_RISER'
  | 'ELECTRICAL_SHAFT'
  | 'LIFT_CORE'
  | 'COMMON_AREA'
  | 'OTHER'

export const INFRASTRUCTURE_GROUP_TYPE_OPTIONS: Array<{
  value: InfrastructureGroupType
  label: string
}> = [
  { value: 'DRAINAGE_STACK', label: 'Drainage Stack' },
  { value: 'WATER_RISER', label: 'Water Riser' },
  { value: 'ELECTRICAL_SHAFT', label: 'Electrical Shaft' },
  { value: 'LIFT_CORE', label: 'Lift Core' },
  { value: 'COMMON_AREA', label: 'Common Area' },
  { value: 'OTHER', label: 'Other' },
]

export function formatInfrastructureGroupType(type: InfrastructureGroupType): string {
  const match = INFRASTRUCTURE_GROUP_TYPE_OPTIONS.find((o) => o.value === type)
  return match ? match.label : type
}

export interface InfrastructureGroup {
  id: string
  property_id: string
  block_id: string | null
  block_name: string | null
  name: string
  group_type: InfrastructureGroupType
  notes: string | null
  unit_ids: string[]
  created_at: string
}

export interface InfrastructureGroupCreatePayload {
  name: string
  group_type: InfrastructureGroupType
  block_id?: string | null
  notes?: string | null
}

export type ComplaintNormalizationStatus =
  | 'PENDING'
  | 'NORMALIZED'
  | 'SKIPPED'
  | 'FAILED'

export type ClusterVerificationStatus =
  | 'POSSIBLE_SHARED_ISSUE'
  | 'CONFIRMED'
  | 'DISMISSED'
  | 'RESOLVED'

export function formatVerificationStatus(status: ClusterVerificationStatus): string {
  switch (status) {
    case 'POSSIBLE_SHARED_ISSUE':
      return 'Possible Shared Issue'
    case 'CONFIRMED':
      return 'Confirmed'
    case 'DISMISSED':
      return 'Dismissed'
    case 'RESOLVED':
      return 'Resolved'
  }
}

export interface NormalizedSymptoms {
  area?: string
  component?: string
  issue_type?: string
  symptoms?: string[]
  [key: string]: unknown
}

export interface DetectIssuesResponse {
  property_id: string
  window_days: number
  complaints_evaluated: number
  normalized_count: number
  normalization_skipped_count: number
  normalization_failed_count: number
  clusters_created: number
  clusters_updated: number
  cluster_ids: string[]
}

export interface ClusterEvidenceComplaint {
  id: string
  unit_id: string
  unit_number: string
  floor_number: number
  block_name: string | null
  title: string
  description: string
  preferred_language: string
  original_language: string | null
  normalized_title: string | null
  normalized_description: string | null
  normalized_symptoms: NormalizedSymptoms | null
  normalization_status: ComplaintNormalizationStatus
  category: ComplaintCategory
  status: ComplaintStatus
  is_demo_data: boolean
  created_at: string
}

export interface ClusterEvidenceSignal {
  key: string
  label: string
  matched: boolean
  detail: string
}

export interface RecurringIssueClusterSummary {
  id: string
  property_id: string
  property_name: string
  block_id: string | null
  block_name: string | null
  infrastructure_group_id: string | null
  infrastructure_group_name: string | null
  infrastructure_connection_verified: boolean
  category: ComplaintCategory
  cluster_key: string
  title: string
  common_symptoms: string[]
  grouping_reasons: string[]
  evidence_signals?: ClusterEvidenceSignal[]
  attention_level?: 'HIGH' | 'MEDIUM' | 'LOW'
  complaint_ids: string[]
  affected_unit_ids: string[]
  affected_unit_numbers: string[]
  affected_floors: number[]
  first_complaint_at: string
  last_complaint_at: string
  verification_status: ClusterVerificationStatus
  verified_by_owner_id: string | null
  verified_at: string | null
  owner_notes: string | null
  is_demo_data: boolean
  created_at: string
  updated_at: string
}

export interface RecurringIssueClusterDetail extends RecurringIssueClusterSummary {
  complaints: ClusterEvidenceComplaint[]
}

export interface ClusterVerifyPayload {
  verification_status: ClusterVerificationStatus
  owner_notes?: string | null
}
