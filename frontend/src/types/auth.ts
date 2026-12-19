export type UserRole = 'OWNER' | 'TENANT'

export interface User {
  id: string
  full_name: string
  email: string | null
  phone_number: string | null
  role: UserRole
  preferred_language: string
  is_active: boolean
  created_at: string
  updated_at: string
}

export type LoginPayload =
  | { email: string; password: string }
  | { phone_number: string; password: string }

export interface RegisterOwnerPayload {
  full_name: string
  email: string
  phone_number?: string | null
  password: string
  role: 'OWNER'
  preferred_language: string
}

export interface TokenResponse {
  access_token: string
  token_type: string
  expires_in: number
  user: User
}
