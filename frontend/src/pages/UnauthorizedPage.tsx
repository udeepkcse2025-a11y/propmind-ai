import { ArrowLeft, ShieldAlert } from 'lucide-react'
import { Link } from 'react-router-dom'
import AuthLayout from '../components/auth/AuthLayout.tsx'
import { getHomeRouteForRole, useAuth } from '../context/AuthContext.tsx'

export default function UnauthorizedPage() {
  const { user, logout } = useAuth()
  const homePath = user ? getHomeRouteForRole(user.role) : '/login'

  return (
    <AuthLayout
      badge="Access Restricted"
      title="You don't have access to this page"
      subtitle="Your current account role does not have permission to view that section."
      backTo={homePath}
      backLabel={user ? 'Back to your home' : 'Go to sign in'}
    >
      <div className="rounded-2xl border border-slate-200/90 bg-white p-7 text-center shadow-sm">
        <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-amber-50 text-amber-600 ring-1 ring-amber-200">
          <ShieldAlert className="h-6 w-6" />
        </span>

        {user && (
          <p className="mt-4 text-sm text-slate-600">
            Signed in as{' '}
            <span className="font-semibold text-navy-900">{user.email || user.phone_number}</span> (
            <span className="font-semibold text-blue-700">{user.role}</span>).
          </p>
        )}

        <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
          <Link
            to={homePath}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-navy-900 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-navy-800"
          >
            <ArrowLeft className="h-4 w-4" />
            {user ? 'Return to My Home' : 'Go to Sign In'}
          </Link>
          {user && (
            <button
              type="button"
              onClick={logout}
              className="inline-flex items-center justify-center rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-navy-900 transition-colors hover:bg-slate-50"
            >
              Sign Out
            </button>
          )}
        </div>
      </div>
    </AuthLayout>
  )
}
