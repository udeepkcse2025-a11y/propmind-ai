import {
  ArrowRight,
  BrainCircuit,
  ChevronRight,
  Globe2,
  Radar,
  Wrench,
} from 'lucide-react'
import { Link } from 'react-router-dom'

const workflowStages = [
  {
    step: '01',
    title: 'Multilingual Intake',
    detail: 'Tenant reports captured in their native language',
    icon: Globe2,
  },
  {
    step: '02',
    title: 'Structured Analysis',
    detail: 'Issue category, context, and urgency organized clearly',
    icon: BrainCircuit,
  },
  {
    step: '03',
    title: 'Pattern Detection',
    detail: 'Recurring infrastructure signals linked across units',
    icon: Radar,
  },
  {
    step: '04',
    title: 'Guided Resolution',
    detail: 'Actionable maintenance workflows for property teams',
    icon: Wrench,
  },
]

export default function Hero() {
  return (
    <section
      id="top"
      className="relative overflow-hidden border-b border-slate-200/80 bg-white"
    >
      {/* Subtle Architectural Backdrop */}
      <div
        className="pointer-events-none absolute inset-0 bg-grid-subtle [mask-image:radial-gradient(ellipse_75%_65%_at_50%_0%,#000_45%,transparent_100%)]"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute left-1/2 top-0 h-[420px] w-[900px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-blue-100/70 blur-3xl"
        aria-hidden="true"
      />

      <div className="relative mx-auto max-w-6xl px-6 pb-20 pt-20 lg:px-8 lg:pb-28 lg:pt-24">
        <div className="mx-auto max-w-3xl text-center">
          {/* Eyebrow */}
          <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-blue-200/80 bg-blue-50/90 px-3.5 py-1.5 text-xs font-semibold tracking-wide text-blue-800">
            <span className="h-1.5 w-1.5 rounded-full bg-blue-600" />
            AI-Powered Multilingual Property Management
          </div>

          {/* Display Heading */}
          <h1 className="text-4xl font-extrabold tracking-tight text-navy-900 sm:text-5xl lg:text-6xl lg:leading-[1.1]">
            Modern intelligence for every building you manage.
          </h1>

          {/* Required Tagline */}
          <p className="mt-6 text-lg font-medium text-blue-700 sm:text-xl">
            From individual complaints to intelligent property management.
          </p>

          {/* Supporting Copy */}
          <p className="mx-auto mt-4 max-w-2xl text-base leading-relaxed text-slate-600 sm:text-lg">
            PropMind AI is designed to bridge multilingual tenant communication,
            structured complaint analysis, recurring infrastructure detection,
            and coordinated maintenance resolution in one cohesive platform.
          </p>

          {/* Action Buttons */}
          <div className="mt-10 flex flex-col items-center justify-center gap-3.5 sm:flex-row">
            <Link
              to="/get-started"
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-navy-900 px-6 py-3.5 text-sm font-semibold text-white shadow-md shadow-navy-900/10 transition-all hover:-translate-y-0.5 hover:bg-navy-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 sm:w-auto"
            >
              Get Started
              <ArrowRight className="h-4 w-4" />
            </Link>
            <a
              href="#features"
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-6 py-3.5 text-sm font-semibold text-navy-900 shadow-xs transition-all hover:-translate-y-0.5 hover:border-blue-300 hover:bg-blue-50/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 sm:w-auto"
            >
              Explore Features
              <ChevronRight className="h-4 w-4 text-blue-600" />
            </a>
          </div>
        </div>

        {/* Conceptual Platform Flow (no mock data or fabricated metrics) */}
        <div className="mt-16 rounded-2xl border border-slate-200/90 bg-slate-50/80 p-3 shadow-lg shadow-navy-900/[0.04] backdrop-blur-sm lg:mt-20">
          <div className="rounded-xl border border-slate-200/70 bg-white p-6 sm:p-8">
            <div className="mb-6 flex flex-col justify-between gap-2 border-b border-slate-100 pb-4 sm:flex-row sm:items-center">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Planned Platform Pipeline
              </p>
              <span className="inline-flex w-fit items-center rounded-md bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">
                Conceptual Architecture
              </span>
            </div>

            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4 lg:gap-4">
              {workflowStages.map((stage, index) => {
                const Icon = stage.icon
                return (
                  <div key={stage.step} className="relative flex flex-col">
                    <div className="flex items-center justify-between">
                      <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-blue-50 text-blue-700 ring-1 ring-blue-100">
                        <Icon className="h-5 w-5" strokeWidth={1.85} />
                      </span>
                      <span className="text-xs font-bold tracking-widest text-slate-300">
                        {stage.step}
                      </span>
                    </div>
                    <h2 className="mt-4 text-sm font-semibold text-navy-900">
                      {stage.title}
                    </h2>
                    <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                      {stage.detail}
                    </p>
                    {index < workflowStages.length - 1 && (
                      <ChevronRight
                        className="pointer-events-none absolute -right-3.5 top-3 hidden h-4 w-4 text-slate-300 lg:block"
                        aria-hidden="true"
                      />
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
