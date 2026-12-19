import type { LucideIcon } from 'lucide-react'
import { Link } from 'react-router-dom'

interface TenantComingSoonViewProps {
  title: string
  description: string
  phaseNote: string
  icon: LucideIcon
}

export default function TenantComingSoonView({
  title,
  description,
  phaseNote,
  icon: Icon,
}: TenantComingSoonViewProps) {
  return (
    <div className="mx-auto max-w-2xl rounded-2xl border border-slate-200/90 bg-white p-10 text-center shadow-xs">
      <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-sky-50 text-blue-600 ring-1 ring-blue-100">
        <Icon className="h-7 w-7" strokeWidth={1.85} />
      </span>
      <span className="mt-5 inline-flex rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700">
        Coming Soon
      </span>
      <h2 className="mt-4 text-2xl font-bold tracking-tight text-navy-900">
        {title}
      </h2>
      <p className="mx-auto mt-3 max-w-lg text-sm leading-relaxed text-slate-600 sm:text-base">
        {description}
      </p>
      <p className="mt-4 text-xs text-slate-400">{phaseNote}</p>

      <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
        <Link
          to="/tenant/apartment"
          className="rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700"
        >
          View My Apartment
        </Link>
        <Link
          to="/tenant/home"
          className="rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-navy-900 hover:bg-slate-50"
        >
          Back to Overview
        </Link>
      </div>
    </div>
  )
}
