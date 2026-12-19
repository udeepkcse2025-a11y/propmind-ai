import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react'
import type { ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from './AuthContext.tsx'
import { ApiError, tenantApi } from '../lib/api.ts'
import type { TenantSelf } from '../types/tenant.ts'

interface TenantProfileContextValue {
  profile: TenantSelf | null
  isLoading: boolean
  errorMessage: string | null
  refreshProfile: () => Promise<void>
}

const TenantProfileContext = createContext<TenantProfileContextValue | null>(null)

export function TenantProfileProvider({ children }: { children: ReactNode }) {
  const { token, logout } = useAuth()
  const navigate = useNavigate()

  const [profile, setProfile] = useState<TenantSelf | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const fetchProfile = useCallback(async () => {
    if (!token) return
    setIsLoading(true)
    setErrorMessage(null)
    try {
      const data = await tenantApi.getMyProfile(token)
      setProfile(data)
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.status === 401) {
          logout()
          navigate('/login', { replace: true })
          return
        }
        if (error.status === 403) {
          navigate('/unauthorized', { replace: true })
          return
        }
        setErrorMessage(error.message)
      } else {
        setErrorMessage('Unable to load your resident profile from the server.')
      }
    } finally {
      setIsLoading(false)
    }
  }, [logout, navigate, token])

  // Fetch GET /api/tenant/me once when entering the tenant portal
  useEffect(() => {
    fetchProfile()
  }, [fetchProfile])

  const value = useMemo<TenantProfileContextValue>(
    () => ({
      profile,
      isLoading,
      errorMessage,
      refreshProfile: fetchProfile,
    }),
    [profile, isLoading, errorMessage, fetchProfile],
  )

  return (
    <TenantProfileContext.Provider value={value}>
      {children}
    </TenantProfileContext.Provider>
  )
}

export function useTenantProfile(): TenantProfileContextValue {
  const ctx = useContext(TenantProfileContext)
  if (!ctx) {
    throw new Error('useTenantProfile must be used within a TenantProfileProvider.')
  }
  return ctx
}
