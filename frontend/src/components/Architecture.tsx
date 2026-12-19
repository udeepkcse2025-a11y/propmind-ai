import { ArrowUpRight, Database, Layers, Server } from 'lucide-react'

const stackItems = [
  {
    name: 'Frontend Interface',
    tech: 'React · TypeScript · Vite · Tailwind CSS',
    description:
      'Responsive single-page application structured for fast local development and clean modular growth.',
    icon: Layers,
  },
  {
    name: 'REST API Backend',
    tech: 'Python · FastAPI · Uvicorn',
    description:
      'Independent API service exposing version-ready REST endpoints with environment-driven configuration.',
    icon: Server,
  },
  {
    name: 'Relational Data Layer',
    tech: 'PostgreSQL · SQLAlchemy',
    description:
      'Database connection module prepared with safe error handling and ready for future domain models.',
    icon: Database,
  },
]

export default function Architecture() {
  return (
    <>
      <section
        id="architecture"
        className="scroll-mt-16 border-t border-slate-200/80 bg-white py-20 lg:py-24"
      >
        <div className="mx-auto max-w-6xl px-6 lg:px-8">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-xs font-semibold uppercase tracking-widest text-blue-600">
              Platform Architecture
            </p>
            <h2 className="mt-3 text-3xl font-bold tracking-tight text-navy-900 sm:text-4xl">
              Decoupled foundation built to scale
            </h2>
            <p className="mt-4 text-base leading-relaxed text-slate-600">
              Frontend and backend services run independently over REST APIs so
              each layer can evolve cleanly across upcoming phases.
            </p>
          </div>

          <div className="mt-14 grid grid-cols-1 gap-6 md:grid-cols-3">
            {stackItems.map((item) => {
              const Icon = item.icon
              return (
                <div
                  key={item.name}
                  className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-7"
                >
                  <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-white text-blue-600 shadow-xs ring-1 ring-slate-200">
                    <Icon className="h-5 w-5" strokeWidth={1.85} />
                  </span>
                  <h3 className="mt-5 text-base font-semibold text-navy-900">
                    {item.name}
                  </h3>
                  <p className="mt-1 text-xs font-medium text-blue-700">
                    {item.tech}
                  </p>
                  <p className="mt-3 text-sm leading-relaxed text-slate-600">
                    {item.description}
                  </p>
                </div>
              )
            })}
          </div>
        </div>
      </section>

      <section id="get-started" className="scroll-mt-16 bg-slate-50 py-20 lg:py-24">
        <div className="mx-auto max-w-6xl px-6 lg:px-8">
          <div className="relative overflow-hidden rounded-3xl bg-navy-900 px-8 py-14 shadow-xl shadow-navy-900/15 sm:px-14 sm:py-16">
            <div
              className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full bg-blue-500/20 blur-3xl"
              aria-hidden="true"
            />
            <div
              className="pointer-events-none absolute -bottom-24 -left-24 h-72 w-72 rounded-full bg-blue-700/20 blur-3xl"
              aria-hidden="true"
            />

            <div className="relative flex flex-col items-start justify-between gap-8 lg:flex-row lg:items-center">
              <div className="max-w-2xl">
                <span className="inline-flex items-center rounded-full border border-blue-400/30 bg-blue-500/10 px-3 py-1 text-xs font-semibold text-blue-200">
                  Phase 1 · Initial Foundation
                </span>
                <h2 className="mt-4 text-3xl font-bold tracking-tight text-white sm:text-4xl">
                  Ready for the next phase of intelligent property operations.
                </h2>
                <p className="mt-4 text-base leading-relaxed text-slate-300">
                  The core frontend, FastAPI service, and PostgreSQL integration
                  structure are in place. Authentication, tenant and owner
                  workflows, and AI services are reserved for future phases.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <a
                  href="#features"
                  className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-3 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-blue-500"
                >
                  Review Capabilities
                  <ArrowUpRight className="h-4 w-4" />
                </a>
                <a
                  href="#top"
                  className="inline-flex items-center rounded-xl border border-white/15 bg-white/5 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-white/10"
                >
                  Back to Top
                </a>
              </div>
            </div>
          </div>
        </div>
      </section>
    </>
  )
}
