import { useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext.tsx'
import { ApiError } from '../lib/api.ts'

/** Handles 401/403 API errors consistently across owner dashboard pages. */
export function useOwnerApiError() {
  const { logout } = useAuth()
  const navigate = useNavigate()

  return useCallback(
    (error: unknown, fallbackMessage: string): string => {
      if (error instanceof ApiError) {
        if (error.status === 401) {
          logout()
          navigate('/login', { replace: true })
          return 'Your session has expired. Please sign in again.'
        }
        if (error.status === 403) {
          navigate('/unauthorized', { replace: true })
          return error.message
        }
        return error.message
      }
      return fallbackMessage
    },
    [logout, navigate],
  )
}
