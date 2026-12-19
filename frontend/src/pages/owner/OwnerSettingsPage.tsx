import { Globe2, Mail, Phone, ShieldCheck, User as UserIcon } from 'lucide-react'
import { useAuth } from '../../context/AuthContext.tsx'

export default function OwnerSettingsPage() {
  const { user } = useAuth()

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <section className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-xs sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-5">
          <div>
            <h2 className="text-lg font-bold text-navy-900">Account Profile</h2>
            <p className="mt-1 text-sm text-slate-500">
              Authenticated profile loaded directly from{' '}
              <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs text-slate-700">
                GET /api/auth/me
              </code>
              .
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700">
            <ShieldCheck className="h-3.5 w-3.5" />
            {user?.role}
          </span>
        </div>

        {user && (
          <dl className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-4">
              <dt className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <UserIcon className="h-3.5 w-3.5" />
                Full Name
              </dt>
              <dd className="mt-1.5 text-sm font-semibold text-navy-900">
                {user.full_name}
              </dd>
            </div>

            <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-4">
              <dt className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <Mail className="h-3.5 w-3.5" />
                Email Address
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

        <div className="mt-6 rounded-xl border border-slate-200/80 bg-slate-50 p-4 text-xs leading-relaxed text-slate-600">
          Profile editing, password rotation, and notification preferences will be
          available in an upcoming phase.
        </div>
      </section>
    </div>
  )
}
