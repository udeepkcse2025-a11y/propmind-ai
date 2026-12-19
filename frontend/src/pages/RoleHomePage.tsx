import {
  Building2,
  Globe2,
  Home,
  LogOut,
  Mail,
  Phone,
  ShieldCheck,
} from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext.tsx'
import type { UserRole } from '../types/auth.ts'

interface RoleHomePageProps {
  role: UserRole
}

export default function RoleHomePage({ role }: RoleHomePageProps) {
  const { user, logout } = useAuth()
  const navigate = useNavigate()

  const isOwner = role === 'OWNER'
  const Icon = isOwner ? Building2 : Home

  function handleLogout() {
    logout()
    navigate('/login', { replace: true })
  }

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200/80 bg-white">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-6 lg:px-8">
          <Link
            to="/"
            className="flex items-center gap-2.5 text-navy-900 transition-opacity hover:opacity-90"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-navy-900 text-blue-400 shadow-sm">
              <Building2 className="h-5 w-5" strokeWidth={2} />
            </span>
            <span className="text-lg font-bold tracking-tight">
              PropMind <span className="text-blue-600">AI</span>
            </span>
          </Link>

          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-navy-900 transition-colors hover:border-red-300 hover:bg-red-50 hover:text-red-700"
          >
            <LogOut className="h-4 w-4" />
            Sign Out
          </button>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col justify-center px-6 py-12 lg:px-8">
        <div className="rounded-3xl border border-slate-200/90 bg-white p-8 shadow-sm sm:p-10">
          <div className="flex flex-col items-start justify-between gap-4 border-b border-slate-100 pb-6 sm:flex-row sm:items-center">
            <div className="flex items-center gap-4">
              <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-navy-900 text-blue-400 shadow-sm">
                <Icon className="h-7 w-7" strokeWidth={1.85} />
              </span>
              <div>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-xs font-semibold text-blue-700">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  {role} · Authenticated
                </span>
                <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-navy-900 sm:text-3xl">
                  {isOwner ? 'Owner Home' : 'Tenant Home'}
                </h1>
              </div>
            </div>
          </div>

          <div className="mt-6 rounded-2xl border border-blue-100 bg-blue-50/60 p-4 text-sm leading-relaxed text-blue-900">
            This is a temporary {isOwner ? 'owner' : 'tenant'} placeholder page
            confirming your authenticated session via{' '}
            <code className="rounded bg-white/80 px-1.5 py-0.5 font-mono text-xs text-blue-800">
              GET /api/auth/me
            </code>
            . Full dashboards will be built in an upcoming phase.
          </div>

          {user && (
            <dl className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-4">
                <dt className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Full Name
                </dt>
                <dd className="mt-1.5 text-sm font-semibold text-navy-900">
                  {user.full_name}
                </dd>
              </div>

              <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-4">
                <dt className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  <Mail className="h-3.5 w-3.5" />
                  Email
                </dt>
                <dd className="mt-1.5 text-sm font-semibold text-navy-900">
                  {user.email}
                </dd>
              </div>

              <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-4">
                <dt className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  <Phone className="h-3.5 w-3.5" />
                  Phone Number
                </dt>
                <dd className="mt-1.5 text-sm font-semibold text-navy-900">
                  {user.phone_number || 'Not provided'}
                </dd>
              </div>

              <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-4">
                <dt className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  <Globe2 className="h-3.5 w-3.5" />
                  Preferred Language
                </dt>
                <dd className="mt-1.5 text-sm font-semibold uppercase text-navy-900">
                  {user.preferred_language}
                </dd>
              </div>
            </dl>
          )}
        </div>
      </main>
    </div>
  )
}
