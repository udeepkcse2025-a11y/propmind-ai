import type { ReactNode } from 'react'
import { ArrowLeft, Building2 } from 'lucide-react'
import { Link } from 'react-router-dom'

interface AuthLayoutProps {
  title: string
  subtitle: string
  badge?: string
  backTo?: string
  backLabel?: string
  maxWidthClass?: string
  children: ReactNode
}

export default function AuthLayout({
  title,
  subtitle,
  badge,
  backTo = '/',
  backLabel = 'Back to home',
  maxWidthClass = 'max-w-md',
  children,
}: AuthLayoutProps) {
  return (
    <div className="relative flex min-h-screen flex-col bg-slate-50 text-slate-900">
      {/* Subtle architectural backdrop matching landing page */}
      <div
        className="pointer-events-none absolute inset-0 bg-grid-subtle [mask-image:radial-gradient(ellipse_75%_55%_at_50%_0%,#000_35%,transparent_100%)]"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute left-1/2 top-0 h-[360px] w-[760px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-blue-100/70 blur-3xl"
        aria-hidden="true"
      />

      {/* Minimal Header */}
      <header className="relative border-b border-slate-200/80 bg-white/80 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-6 lg:px-8">
          <Link
            to="/"
            className="flex items-center gap-2.5 text-navy-900 transition-opacity hover:opacity-90"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-navy-900 text-white shadow-sm ring-1 ring-navy-900/10">
              <Building2 className="h-5 w-5 text-blue-400" strokeWidth={2} />
            </span>
            <span className="text-lg font-bold tracking-tight">
              PropMind <span className="text-blue-600">AI</span>
            </span>
          </Link>

          <Link
            to={backTo}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 transition-colors hover:text-navy-900"
          >
            <ArrowLeft className="h-4 w-4" />
            {backLabel}
          </Link>
        </div>
      </header>

      {/* Main Content */}
      <main className="relative flex flex-1 items-center justify-center px-6 py-12 lg:py-16">
        <div className={`w-full ${maxWidthClass}`}>
          <div className="mb-8 text-center">
            {badge && (
              <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-blue-200/80 bg-blue-50/90 px-3.5 py-1 text-xs font-semibold tracking-wide text-blue-800">
                <span className="h-1.5 w-1.5 rounded-full bg-blue-600" />
                {badge}
              </div>
            )}
            <h1 className="text-2xl font-bold tracking-tight text-navy-900 sm:text-3xl">
              {title}
            </h1>
            <p className="mt-2.5 text-sm leading-relaxed text-slate-600 sm:text-base">
              {subtitle}
            </p>
          </div>

          {children}
        </div>
      </main>

      <footer className="relative border-t border-slate-200/70 bg-white/70 py-5 text-center text-xs text-slate-500">
        PropMind AI · From individual complaints to intelligent property management.
      </footer>
    </div>
  )
}
