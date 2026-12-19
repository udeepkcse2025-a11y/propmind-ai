import {
  AlertCircle,
  Globe2,
  Loader2,
  Mail,
  Phone,
  ShieldCheck,
  User as UserIcon,
} from 'lucide-react'
import { useTenantProfile } from '../../context/TenantProfileContext.tsx'

export default function TenantSettingsPage() {
  const { profile, isLoading, errorMessage } = useTenantProfile()

  if (isLoading) {
    return (
      <div className="flex items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white py-20 text-sm text-slate-500">
        <Loader2 className="h-5 w-5 animate-spin text-blue-600" />
        Loading account settings…
      </div>
    )
  }

  if (errorMessage || !profile) {
    return (
      <div
        role="alert"
        className="flex items-start gap-2.5 rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-700"
      >
        <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
        <span>{errorMessage || 'Unable to load account settings.'}</span>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <section className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-xs sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-5">
          <div>
            <h2 className="text-lg font-bold text-navy-900">Resident Profile</h2>
            <p className="mt-1 text-sm text-slate-500">
              Read-only account details retrieved from{' '}
              <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs text-slate-700">
                GET /api/tenant/me
              </code>
              .
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-200 bg-sky-50 px-3 py-1 text-xs font-semibold text-sky-700">
            <ShieldCheck className="h-3.5 w-3.5" />
            {profile.role}
          </span>
        </div>

        <dl className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-4">
            <dt className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
              <UserIcon className="h-3.5 w-3.5" />
              Full Name
            </dt>
            <dd className="mt-1.5 text-sm font-semibold text-navy-900">
              {profile.full_name}
            </dd>
          </div>

          <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-4">
            <dt className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
              <Mail className="h-3.5 w-3.5" />
              Email Address
            </dt>
            <dd className="mt-1.5 break-all text-sm font-semibold text-navy-900">
              {profile.email || 'Not provided'}
            </dd>
          </div>

          <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-4">
            <dt className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
              <Phone className="h-3.5 w-3.5" />
              Phone Number
            </dt>
            <dd className="mt-1.5 text-sm font-semibold text-navy-900">
              {profile.phone_number || 'Not provided'}
            </dd>
          </div>

          <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-4">
            <dt className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
              <Globe2 className="h-3.5 w-3.5" />
              Preferred Language
            </dt>
            <dd className="mt-1.5 text-sm font-semibold uppercase text-navy-900">
              {profile.preferred_language}
            </dd>
          </div>
        </dl>

        <div className="mt-6 rounded-xl border border-slate-200/80 bg-slate-50 p-4 text-xs leading-relaxed text-slate-600">
          Profile editing and password change controls are planned for a future
          phase. Contact your property owner if any resident detail needs to be
          updated.
        </div>
      </section>
    </div>
  )
}
