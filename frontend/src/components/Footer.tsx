import { Building2 } from 'lucide-react'

export default function Footer() {
  const year = new Date().getFullYear()

  return (
    <footer className="border-t border-slate-200/80 bg-white">
      <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-6 px-6 py-10 sm:flex-row sm:items-center lg:px-8">
        <div>
          <a href="#top" className="inline-flex items-center gap-2 text-navy-900">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-navy-900 text-blue-400">
              <Building2 className="h-4 w-4" strokeWidth={2} />
            </span>
            <span className="text-base font-bold tracking-tight">
              PropMind <span className="text-blue-600">AI</span>
            </span>
          </a>
          <p className="mt-2 text-sm text-slate-500">
            From individual complaints to intelligent property management.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-6 text-sm text-slate-500">
          <a href="#features" className="transition-colors hover:text-navy-900">
            Features
          </a>
          <a
            href="#architecture"
            className="transition-colors hover:text-navy-900"
          >
            Architecture
          </a>
          <a
            href="#get-started"
            className="transition-colors hover:text-navy-900"
          >
            Foundation
          </a>
          <span className="text-slate-400">&copy; {year} PropMind AI</span>
        </div>
      </div>
    </footer>
  )
}
