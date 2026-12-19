import { Loader2 } from 'lucide-react'
import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext.tsx'
import type { UserRole } from '../../types/auth.ts'

interface ProtectedRouteProps {
  allowedRoles?: UserRole[]
}

export default function ProtectedRoute({ allowedRoles }: ProtectedRouteProps) {
  const { user, isAuthenticated, isLoading } = useAuth()
  const location = useLocation()

  if (isLoading) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-6 text-center">
        <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-navy-900 text-blue-400 shadow-sm">
          <Loader2 className="h-6 w-6 animate-spin" />
        </span>
        <p className="mt-4 text-sm font-medium text-slate-600">
          Verifying your session…
        </p>
      </div>
    )
  }

  if (!isAuthenticated || !user) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />
  }

  if (allowedRoles && !allowedRoles.includes(user.role)) {
    return (
      <Navigate
        to="/unauthorized"
        replace
        state={{ attemptedPath: location.pathname, requiredRoles: allowedRoles }}
      />
    )
  }

  return <Outlet />
}
