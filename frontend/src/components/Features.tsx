import { BrainCircuit, Globe2, Radar, Wrench } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

interface Feature {
  title: string
  description: string
  layer: string
  icon: LucideIcon
}

const features: Feature[] = [
  {
    title: 'Multilingual AI Complaints',
    description:
      'Enable residents to submit property issues naturally in their preferred language so critical maintenance details are never lost in translation.',
    layer: 'Intake Layer',
    icon: Globe2,
  },
  {
    title: 'AI Complaint Understanding',
    description:
      'Transform unstructured descriptions into clear, standardized issue records capturing category, affected area, and severity context.',
    layer: 'Analysis Layer',
    icon: BrainCircuit,
  },
  {
    title: 'Recurring Infrastructure Detection',
    description:
      'Connect related reports across apartments, floors, and time periods to reveal systemic building faults hidden in isolated tickets.',
    layer: 'Pattern Layer',
    icon: Radar,
  },
  {
    title: 'Intelligent Maintenance Resolution',
    description:
      'Support faster, well-coordinated repairs by equipping property teams with structured histories and clear resolution pathways.',
    layer: 'Action Layer',
    icon: Wrench,
  },
]

export default function Features() {
  return (
    <section id="features" className="scroll-mt-16 bg-slate-50 py-20 lg:py-28">
      <div className="mx-auto max-w-6xl px-6 lg:px-8">
        <div className="max-w-2xl">
          <p className="text-xs font-semibold uppercase tracking-widest text-blue-600">
            Core Capabilities
          </p>
          <h2 className="mt-3 text-3xl font-bold tracking-tight text-navy-900 sm:text-4xl">
            Four pillars of intelligent property management
          </h2>
          <p className="mt-4 text-base leading-relaxed text-slate-600">
            Every layer of PropMind AI is architected to move teams from reactive
            ticket handling to proactive infrastructure stewardship.
          </p>
        </div>

        <div className="mt-14 grid grid-cols-1 gap-6 md:grid-cols-2">
          {features.map((feature) => {
            const Icon = feature.icon
            return (
              <article
                key={feature.title}
                className="group relative flex flex-col justify-between rounded-2xl border border-slate-200/90 bg-white p-8 shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:border-blue-300/80 hover:shadow-lg hover:shadow-navy-900/[0.06]"
              >
                <div>
                  <div className="flex items-center justify-between">
                    <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-navy-900 text-blue-400 shadow-sm transition-colors group-hover:bg-blue-600 group-hover:text-white">
                      <Icon className="h-6 w-6" strokeWidth={1.85} />
                    </div>
                    <span className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-medium text-slate-600 transition-colors group-hover:border-blue-100 group-hover:bg-blue-50 group-hover:text-blue-700">
                      {feature.layer}
                    </span>
                  </div>

                  <h3 className="mt-6 text-xl font-semibold tracking-tight text-navy-900">
                    {feature.title}
                  </h3>
                  <p className="mt-3 text-sm leading-relaxed text-slate-600 sm:text-base">
                    {feature.description}
                  </p>
                </div>

                <div className="mt-8 h-px w-full bg-gradient-to-r from-blue-500/20 via-slate-200 to-transparent" />
              </article>
            )
          })}
        </div>
      </div>
    </section>
  )
}
