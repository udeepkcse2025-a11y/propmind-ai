import { ArrowRight, Building2, Home, Info } from 'lucide-react'
import { Link } from 'react-router-dom'
import AuthLayout from '../components/auth/AuthLayout.tsx'

export default function RoleSelectionPage() {
  return (
    <AuthLayout
      badge="Get Started"
      title="Choose how you use PropMind AI"
      subtitle="Select your role to sign in or create a property owner account."
      backTo="/"
      backLabel="Back to landing page"
      maxWidthClass="max-w-3xl"
    >
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        {/* Property Owner Card */}
        <article className="flex flex-col justify-between rounded-2xl border border-slate-200/90 bg-white p-7 shadow-sm transition-all hover:border-blue-300/80 hover:shadow-lg hover:shadow-navy-900/[0.06]">
          <div>
            <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-navy-900 text-blue-400 shadow-sm">
              <Building2 className="h-6 w-6" strokeWidth={1.85} />
            </span>
            <span className="mt-5 inline-flex rounded-full border border-blue-200/80 bg-blue-50 px-2.5 py-0.5 text-xs font-semibold text-blue-700">
              OWNER
            </span>
            <h2 className="mt-3 text-xl font-semibold tracking-tight text-navy-900">
              Property Owner
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              Create an owner account or sign in to manage upcoming property
              operations, issue tracking, and maintenance workflows.
            </p>
          </div>

          <div className="mt-7 flex flex-col gap-2.5">
            <Link
              to="/register/owner"
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-navy-900 px-5 py-3 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-navy-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
            >
              Create Owner Account
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              to="/login?role=owner"
              className="inline-flex w-full items-center justify-center rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-navy-900 transition-colors hover:border-blue-300 hover:bg-blue-50/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
            >
              Owner Sign In
            </Link>
          </div>
        </article>

        {/* Tenant Card */}
        <article className="flex flex-col justify-between rounded-2xl border border-slate-200/90 bg-white p-7 shadow-sm transition-all hover:border-blue-300/80 hover:shadow-lg hover:shadow-navy-900/[0.06]">
          <div>
            <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-blue-50 text-blue-700 ring-1 ring-blue-100">
              <Home className="h-6 w-6" strokeWidth={1.85} />
            </span>
            <span className="mt-5 inline-flex rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
              TENANT
            </span>
            <h2 className="mt-3 text-xl font-semibold tracking-tight text-navy-900">
              Tenant
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              Sign in with your assigned resident credentials to access your
              account once property onboarding is enabled.
            </p>

            <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-blue-100 bg-blue-50/60 p-3 text-xs leading-relaxed text-blue-900">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />
              <span>
                Open tenant self-registration is disabled. Tenant accounts will
                be created through property invitations in an upcoming phase.
              </span>
            </div>
          </div>

          <div className="mt-7">
            <Link
              to="/login?role=tenant"
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-3 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
            >
              Tenant Sign In
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </article>
      </div>
    </AuthLayout>
  )
}
