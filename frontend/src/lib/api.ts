import type {
  LoginPayload,
  RegisterOwnerPayload,
  TokenResponse,
  User,
} from '../types/auth.ts'
import type { VisionComplaintSuggestion } from '../types/ai.ts'
import type { ComplaintAttachment } from '../types/attachment.ts'
import type {
  Complaint,
  ComplaintAssignmentPayload,
  ComplaintCategory,
  ComplaintCreatePayload,
  ComplaintPriority,
  ComplaintStatus,
  OwnerComplaint,
} from '../types/complaint.ts'
import type {
  ClusterVerificationStatus,
  ClusterVerifyPayload,
  DetectIssuesResponse,
  InfrastructureGroup,
  InfrastructureGroupCreatePayload,
  RecurringIssueClusterDetail,
  RecurringIssueClusterSummary,
} from '../types/insights.ts'
import type {
  ApartmentUnit,
  ApartmentUnitCreatePayload,
  BuildingBlock,
  BuildingBlockCreatePayload,
  Property,
  PropertyCreatePayload,
  PropertyDetail,
  PropertyUpdatePayload,
} from '../types/property.ts'
import type {
  OTPStatusResponse,
  PublicInvitationPreview,
  TenantInvitation,
  TenantInvitationActivatePayload,
  TenantInvitationActivateResponse,
  TenantInvitationCreatePayload,
  TenantInvitationWithLink,
  InvitationStatus,
} from '../types/invitation.ts'
import type {
  TenantDetail,
  TenantMoveOutPayload,
  TenantMoveOutResponse,
  TenantOnboardPayload,
  TenantOnboardResponse,
  TenantReassignPayload,
  TenantReassignResponse,
  TenantSelf,
  TenantSummary,
} from '../types/tenant.ts'

const RAW_BASE_URL = import.meta.env.VITE_API_BASE_URL?.trim() || 'http://127.0.0.1:8000/api'
export const API_BASE_URL = RAW_BASE_URL.replace(/\/+$/, '')

export class ApiError extends Error {
  readonly status: number
  readonly fieldErrors?: Record<string, string>

  constructor(
    message: string,
    status: number,
    fieldErrors?: Record<string, string>,
  ) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.fieldErrors = fieldErrors
  }
}

interface ValidationDetailItem {
  loc?: Array<string | number>
  msg?: string
}

function parseErrorPayload(payload: unknown, fallbackMessage: string): {
  message: string
  fieldErrors?: Record<string, string>
} {
  if (!payload || typeof payload !== 'object') {
    return { message: fallbackMessage }
  }

  const detail = (payload as { detail?: unknown }).detail

  if (typeof detail === 'string' && detail.trim()) {
    return { message: detail }
  }

  if (Array.isArray(detail)) {
    const fieldErrors: Record<string, string> = {}
    const messages: string[] = []

    for (const item of detail as ValidationDetailItem[]) {
      const msg = typeof item.msg === 'string' ? item.msg.replace(/^Value error,\s*/i, '') : ''
      if (!msg) continue
      const field = item.loc && item.loc.length > 0 ? String(item.loc[item.loc.length - 1]) : ''
      if (field && field !== 'body') {
        fieldErrors[field] = msg
      }
      messages.push(msg)
    }

    return {
      message: messages[0] || fallbackMessage,
      fieldErrors: Object.keys(fieldErrors).length > 0 ? fieldErrors : undefined,
    }
  }

  return { message: fallbackMessage }
}

async function request<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const url = `${API_BASE_URL}${path}`
  const headers = new Headers(options.headers)

  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }

  let response: Response
  try {
    response = await fetch(url, {
      ...options,
      headers,
    })
  } catch {
    throw new ApiError(
      'Unable to reach the PropMind AI server. Make sure the backend API is running.',
      0,
    )
  }

  if (response.status === 204) {
    return undefined as T
  }

  let data: unknown = null
  const contentType = response.headers.get('content-type') || ''
  if (contentType.includes('application/json')) {
    try {
      data = await response.json()
    } catch {
      data = null
    }
  }

  if (!response.ok) {
    const fallback =
      response.status === 401
        ? 'Invalid credentials or expired session.'
        : response.status === 403
          ? 'You do not have permission to perform this action.'
          : response.status >= 500
            ? 'The server encountered an error. Please try again later.'
            : 'Request could not be completed.'

    const parsed = parseErrorPayload(data, fallback)
    throw new ApiError(parsed.message, response.status, parsed.fieldErrors)
  }

  return data as T
}

export const authApi = {
  registerOwner(payload: RegisterOwnerPayload): Promise<User> {
    return request<User>('/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },

  login(payload: LoginPayload): Promise<TokenResponse> {
    return request<TokenResponse>('/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },

  getMe(accessToken: string): Promise<User> {
    return request<User>('/auth/me', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    })
  },
}

function authHeaders(accessToken: string): HeadersInit {
  return {
    Authorization: `Bearer ${accessToken}`,
  }
}

export const propertyApi = {
  list(accessToken: string): Promise<Property[]> {
    return request<Property[]>('/properties', {
      method: 'GET',
      headers: authHeaders(accessToken),
    })
  },

  getDetail(accessToken: string, propertyId: string): Promise<PropertyDetail> {
    return request<PropertyDetail>(`/properties/${propertyId}`, {
      method: 'GET',
      headers: authHeaders(accessToken),
    })
  },

  create(accessToken: string, payload: PropertyCreatePayload): Promise<Property> {
    return request<Property>('/properties', {
      method: 'POST',
      headers: authHeaders(accessToken),
      body: JSON.stringify(payload),
    })
  },

  update(
    accessToken: string,
    propertyId: string,
    payload: PropertyUpdatePayload,
  ): Promise<Property> {
    return request<Property>(`/properties/${propertyId}`, {
      method: 'PATCH',
      headers: authHeaders(accessToken),
      body: JSON.stringify(payload),
    })
  },

  remove(accessToken: string, propertyId: string): Promise<void> {
    return request<void>(`/properties/${propertyId}`, {
      method: 'DELETE',
      headers: authHeaders(accessToken),
    })
  },

  listBlocks(accessToken: string, propertyId: string): Promise<BuildingBlock[]> {
    return request<BuildingBlock[]>(`/properties/${propertyId}/blocks`, {
      method: 'GET',
      headers: authHeaders(accessToken),
    })
  },

  createBlock(
    accessToken: string,
    propertyId: string,
    payload: BuildingBlockCreatePayload,
  ): Promise<BuildingBlock> {
    return request<BuildingBlock>(`/properties/${propertyId}/blocks`, {
      method: 'POST',
      headers: authHeaders(accessToken),
      body: JSON.stringify(payload),
    })
  },

  listUnits(
    accessToken: string,
    propertyId: string,
    blockId?: string,
  ): Promise<ApartmentUnit[]> {
    const query = blockId ? `?block_id=${encodeURIComponent(blockId)}` : ''
    return request<ApartmentUnit[]>(`/properties/${propertyId}/units${query}`, {
      method: 'GET',
      headers: authHeaders(accessToken),
    })
  },

  createUnit(
    accessToken: string,
    propertyId: string,
    payload: ApartmentUnitCreatePayload,
  ): Promise<ApartmentUnit> {
    return request<ApartmentUnit>(`/properties/${propertyId}/units`, {
      method: 'POST',
      headers: authHeaders(accessToken),
      body: JSON.stringify(payload),
    })
  },
}

export interface ListTenantsParams {
  property_id?: string
  unit_id?: string
  active_only?: boolean
}

export const tenantApi = {
  listTenants(
    accessToken: string,
    params: ListTenantsParams = {},
  ): Promise<TenantSummary[]> {
    const query = new URLSearchParams()
    if (params.property_id) query.set('property_id', params.property_id)
    if (params.unit_id) query.set('unit_id', params.unit_id)
    if (typeof params.active_only === 'boolean') {
      query.set('active_only', String(params.active_only))
    }
    const qs = query.toString()
    return request<TenantSummary[]>(`/tenants${qs ? `?${qs}` : ''}`, {
      method: 'GET',
      headers: authHeaders(accessToken),
    })
  },

  onboardTenant(
    accessToken: string,
    payload: TenantOnboardPayload,
  ): Promise<TenantOnboardResponse> {
    return request<TenantOnboardResponse>('/tenants', {
      method: 'POST',
      headers: authHeaders(accessToken),
      body: JSON.stringify(payload),
    })
  },

  getTenantDetails(
    accessToken: string,
    tenantId: string,
  ): Promise<TenantDetail> {
    return request<TenantDetail>(`/tenants/${tenantId}`, {
      method: 'GET',
      headers: authHeaders(accessToken),
    })
  },

  moveOutTenant(
    accessToken: string,
    tenantId: string,
    payload?: TenantMoveOutPayload,
  ): Promise<TenantMoveOutResponse> {
    const body = payload?.move_out_date
      ? JSON.stringify({ move_out_date: payload.move_out_date })
      : undefined
    return request<TenantMoveOutResponse>(`/tenants/${tenantId}/move-out`, {
      method: 'POST',
      headers: authHeaders(accessToken),
      body,
    })
  },

  reassignTenant(
    accessToken: string,
    tenantId: string,
    payload: TenantReassignPayload,
  ): Promise<TenantReassignResponse> {
    const body: TenantReassignPayload = {
      property_id: payload.property_id,
      unit_id: payload.unit_id,
    }
    if (payload.move_in_date) {
      body.move_in_date = payload.move_in_date
    }
    return request<TenantReassignResponse>(`/tenants/${tenantId}/reassign`, {
      method: 'POST',
      headers: authHeaders(accessToken),
      body: JSON.stringify(body),
    })
  },

  getMyProfile(accessToken: string): Promise<TenantSelf> {
    return request<TenantSelf>('/tenant/me', {
      method: 'GET',
      headers: authHeaders(accessToken),
    })
  },
}

export const complaintApi = {
  createComplaint(
    accessToken: string,
    payload: ComplaintCreatePayload,
  ): Promise<Complaint> {
    return request<Complaint>('/complaints', {
      method: 'POST',
      headers: authHeaders(accessToken),
      body: JSON.stringify(payload),
    })
  },

  listMyComplaints(accessToken: string): Promise<Complaint[]> {
    return request<Complaint[]>('/complaints/my', {
      method: 'GET',
      headers: authHeaders(accessToken),
    })
  },

  getMyComplaint(
    accessToken: string,
    complaintId: string,
  ): Promise<Complaint> {
    return request<Complaint>(`/complaints/${complaintId}`, {
      method: 'GET',
      headers: authHeaders(accessToken),
    })
  },

  listOwnerComplaints(
    accessToken: string,
    params: OwnerComplaintListParams = {},
  ): Promise<OwnerComplaint[]> {
    const query = new URLSearchParams()
    if (params.property_id) query.set('property_id', params.property_id)
    if (params.category) query.set('category', params.category)
    if (params.priority) query.set('priority', params.priority)
    if (params.status) query.set('status', params.status)
    const qs = query.toString()
    return request<OwnerComplaint[]>(`/owner/complaints${qs ? `?${qs}` : ''}`, {
      method: 'GET',
      headers: authHeaders(accessToken),
    })
  },

  getOwnerComplaint(
    accessToken: string,
    complaintId: string,
  ): Promise<OwnerComplaint> {
    return request<OwnerComplaint>(`/owner/complaints/${complaintId}`, {
      method: 'GET',
      headers: authHeaders(accessToken),
    })
  },

  updateComplaintStatus(
    accessToken: string,
    complaintId: string,
    status: ComplaintStatus,
  ): Promise<OwnerComplaint> {
    return request<OwnerComplaint>(`/owner/complaints/${complaintId}/status`, {
      method: 'PATCH',
      headers: authHeaders(accessToken),
      body: JSON.stringify({ status }),
    })
  },

  assignWorker(
    accessToken: string,
    complaintId: string,
    payload: ComplaintAssignmentPayload,
  ): Promise<OwnerComplaint> {
    return request<OwnerComplaint>(
      `/owner/complaints/${complaintId}/assignment`,
      {
        method: 'PATCH',
        headers: authHeaders(accessToken),
        body: JSON.stringify(payload),
      },
    )
  },

  translateOwnerComplaint(
    accessToken: string,
    complaintId: string,
  ): Promise<OwnerComplaint> {
    return request<OwnerComplaint>(
      `/owner/complaints/${complaintId}/translate`,
      {
        method: 'POST',
        headers: authHeaders(accessToken),
      },
    )
  },

  confirmResolution(
    accessToken: string,
    complaintId: string,
    confirmed: boolean,
  ): Promise<Complaint> {
    return request<Complaint>(
      `/complaints/${complaintId}/confirm-resolution`,
      {
        method: 'POST',
        headers: authHeaders(accessToken),
        body: JSON.stringify({ confirmed }),
      },
    )
  },

  uploadAttachment(
    accessToken: string,
    complaintId: string,
    file: File,
  ): Promise<ComplaintAttachment> {
    const formData = new FormData()
    formData.append('file', file)
    return request<ComplaintAttachment>(
      `/complaints/${complaintId}/attachments`,
      {
        method: 'POST',
        headers: authHeaders(accessToken),
        body: formData,
      },
    )
  },

  listAttachments(
    accessToken: string,
    complaintId: string,
  ): Promise<ComplaintAttachment[]> {
    return request<ComplaintAttachment[]>(
      `/complaints/${complaintId}/attachments`,
      {
        method: 'GET',
        headers: authHeaders(accessToken),
      },
    )
  },

  listOwnerAttachments(
    accessToken: string,
    complaintId: string,
  ): Promise<ComplaintAttachment[]> {
    return request<ComplaintAttachment[]>(
      `/owner/complaints/${complaintId}/attachments`,
      {
        method: 'GET',
        headers: authHeaders(accessToken),
      },
    )
  },

  async getAttachmentImage(
    accessToken: string,
    complaintId: string,
    attachmentId: string,
  ): Promise<Blob> {
    const url = `${API_BASE_URL}/complaints/${complaintId}/attachments/${attachmentId}`
    let response: Response
    try {
      response = await fetch(url, {
        method: 'GET',
        headers: authHeaders(accessToken),
      })
    } catch {
      throw new ApiError(
        'Unable to reach the PropMind AI server. Make sure the backend API is running.',
        0,
      )
    }

    if (!response.ok) {
      let detail: unknown = null
      const contentType = response.headers.get('content-type') || ''
      if (contentType.includes('application/json')) {
        try {
          detail = await response.json()
        } catch {
          detail = null
        }
      }
      const parsed = parseErrorPayload(
        detail,
        response.status === 401
          ? 'Session expired. Please sign in again.'
          : 'Unable to load attachment image.',
      )
      throw new ApiError(parsed.message, response.status, parsed.fieldErrors)
    }

    return response.blob()
  },
}

export const aiApi = {
  analyzeComplaintImage(
    accessToken: string,
    file: File,
    language?: string,
  ): Promise<VisionComplaintSuggestion> {
    const formData = new FormData()
    formData.append('file', file)
    if (language && language.trim()) {
      formData.append('language', language.trim().toLowerCase())
    }
    return request<VisionComplaintSuggestion>('/ai/analyze-complaint-image', {
      method: 'POST',
      headers: authHeaders(accessToken),
      body: formData,
    })
  },
}

export const invitationApi = {
  create(
    accessToken: string,
    payload: TenantInvitationCreatePayload,
  ): Promise<TenantInvitationWithLink> {
    return request<TenantInvitationWithLink>('/tenants/invitations', {
      method: 'POST',
      headers: authHeaders(accessToken),
      body: JSON.stringify(payload),
    })
  },

  list(
    accessToken: string,
    params: { status?: InvitationStatus; property_id?: string } = {},
  ): Promise<TenantInvitation[]> {
    const query = new URLSearchParams()
    if (params.status) query.set('status', params.status)
    if (params.property_id) query.set('property_id', params.property_id)
    const qs = query.toString()
    return request<TenantInvitation[]>(`/tenants/invitations${qs ? `?${qs}` : ''}`, {
      method: 'GET',
      headers: authHeaders(accessToken),
    })
  },

  resend(
    accessToken: string,
    invitationId: string,
  ): Promise<TenantInvitationWithLink> {
    return request<TenantInvitationWithLink>(
      `/tenants/invitations/${invitationId}/resend`,
      {
        method: 'POST',
        headers: authHeaders(accessToken),
      },
    )
  },

  cancel(
    accessToken: string,
    invitationId: string,
  ): Promise<TenantInvitation> {
    return request<TenantInvitation>(
      `/tenants/invitations/${invitationId}/cancel`,
      {
        method: 'POST',
        headers: authHeaders(accessToken),
      },
    )
  },

  preview(token: string): Promise<PublicInvitationPreview> {
    return request<PublicInvitationPreview>(
      `/tenant-invitations/${encodeURIComponent(token)}`,
      {
        method: 'GET',
      },
    )
  },

  sendOtp(token: string): Promise<OTPStatusResponse> {
    return request<OTPStatusResponse>(
      `/tenant-invitations/${encodeURIComponent(token)}/send-otp`,
      {
        method: 'POST',
      },
    )
  },

  verifyOtp(token: string, otpCode: string): Promise<OTPStatusResponse> {
    return request<OTPStatusResponse>(
      `/tenant-invitations/${encodeURIComponent(token)}/verify-otp`,
      {
        method: 'POST',
        body: JSON.stringify({ otp_code: otpCode }),
      },
    )
  },

  activate(
    token: string,
    payload: TenantInvitationActivatePayload,
  ): Promise<TenantInvitationActivateResponse> {
    return request<TenantInvitationActivateResponse>(
      `/tenant-invitations/${encodeURIComponent(token)}/activate`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    )
  },
}

export const infrastructureApi = {
  list(accessToken: string, propertyId: string): Promise<InfrastructureGroup[]> {
    return request<InfrastructureGroup[]>(
      `/owner/properties/${propertyId}/infrastructure`,
      {
        method: 'GET',
        headers: authHeaders(accessToken),
      },
    )
  },

  create(
    accessToken: string,
    propertyId: string,
    payload: InfrastructureGroupCreatePayload,
  ): Promise<InfrastructureGroup> {
    return request<InfrastructureGroup>(
      `/owner/properties/${propertyId}/infrastructure`,
      {
        method: 'POST',
        headers: authHeaders(accessToken),
        body: JSON.stringify(payload),
      },
    )
  },

  replaceUnits(
    accessToken: string,
    propertyId: string,
    groupId: string,
    unitIds: string[],
  ): Promise<InfrastructureGroup> {
    return request<InfrastructureGroup>(
      `/owner/properties/${propertyId}/infrastructure/${groupId}/units`,
      {
        method: 'PUT',
        headers: authHeaders(accessToken),
        body: JSON.stringify({ unit_ids: unitIds }),
      },
    )
  },

  remove(
    accessToken: string,
    propertyId: string,
    groupId: string,
  ): Promise<void> {
    return request<void>(
      `/owner/properties/${propertyId}/infrastructure/${groupId}`,
      {
        method: 'DELETE',
        headers: authHeaders(accessToken),
      },
    )
  },
}

export const insightsApi = {
  detect(
    accessToken: string,
    propertyId: string,
    windowDays = 30,
  ): Promise<DetectIssuesResponse> {
    return request<DetectIssuesResponse>('/owner/insights/detect', {
      method: 'POST',
      headers: authHeaders(accessToken),
      body: JSON.stringify({ property_id: propertyId, window_days: windowDays }),
    })
  },

  listClusters(
    accessToken: string,
    params: {
      property_id?: string
      verification_status?: ClusterVerificationStatus
      category?: ComplaintCategory
      include_demo?: boolean
    } = {},
  ): Promise<RecurringIssueClusterSummary[]> {
    const query = new URLSearchParams()
    if (params.property_id) query.set('property_id', params.property_id)
    if (params.verification_status) {
      query.set('verification_status', params.verification_status)
    }
    if (params.category) query.set('category', params.category)
    if (typeof params.include_demo === 'boolean') {
      query.set('include_demo', String(params.include_demo))
    }
    const qs = query.toString()
    return request<RecurringIssueClusterSummary[]>(
      `/owner/insights/clusters${qs ? `?${qs}` : ''}`,
      {
        method: 'GET',
        headers: authHeaders(accessToken),
      },
    )
  },

  getClusterDetail(
    accessToken: string,
    clusterId: string,
  ): Promise<RecurringIssueClusterDetail> {
    return request<RecurringIssueClusterDetail>(
      `/owner/insights/clusters/${clusterId}`,
      {
        method: 'GET',
        headers: authHeaders(accessToken),
      },
    )
  },

  verifyCluster(
    accessToken: string,
    clusterId: string,
    payload: ClusterVerifyPayload,
  ): Promise<RecurringIssueClusterDetail> {
    return request<RecurringIssueClusterDetail>(
      `/owner/insights/clusters/${clusterId}/verify`,
      {
        method: 'PATCH',
        headers: authHeaders(accessToken),
        body: JSON.stringify(payload),
      },
    )
  },
}

export interface OwnerComplaintListParams {
  property_id?: string
  category?: ComplaintCategory
  priority?: ComplaintPriority
  status?: ComplaintStatus
}
