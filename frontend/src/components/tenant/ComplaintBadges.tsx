import { Check } from 'lucide-react'
import {
  COMPLAINT_STATUS_ORDER,
  formatPriority,
  formatStatus,
  type ComplaintPriority,
  type ComplaintStatus,
} from '../../types/complaint.ts'

const STATUS_STYLES: Record<ComplaintStatus, string> = {
  OPEN: 'border-amber-200 bg-amber-50 text-amber-800',
  ACKNOWLEDGED: 'border-sky-200 bg-sky-50 text-sky-800',
  IN_PROGRESS: 'border-blue-200 bg-blue-50 text-blue-800',
  RESOLVED: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  CLOSED: 'border-slate-200 bg-slate-100 text-slate-700',
}

const PRIORITY_STYLES: Record<ComplaintPriority, string> = {
  LOW: 'border-slate-200 bg-slate-50 text-slate-600',
  MEDIUM: 'border-blue-200 bg-blue-50 text-blue-700',
  HIGH: 'border-orange-200 bg-orange-50 text-orange-700',
  CRITICAL: 'border-red-200 bg-red-50 text-red-700',
}

export function ComplaintStatusBadge({ status }: { status: ComplaintStatus }) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${STATUS_STYLES[status]}`}
    >
      {formatStatus(status)}
    </span>
  )
}

export function ComplaintPriorityBadge({
  priority,
}: {
  priority: ComplaintPriority
}) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${PRIORITY_STYLES[priority]}`}
    >
      {formatPriority(priority)}
    </span>
  )
}

export function ComplaintStatusProgress({
  currentStatus,
}: {
  currentStatus: ComplaintStatus
}) {
  const currentIndex = COMPLAINT_STATUS_ORDER.indexOf(currentStatus)

  return (
    <ol
      aria-label="Complaint status progression"
      className="grid grid-cols-1 gap-3 sm:grid-cols-5 sm:gap-2"
    >
      {COMPLAINT_STATUS_ORDER.map((step, index) => {
        const isCompleted = index < currentIndex
        const isCurrent = index === currentIndex

        return (
          <li key={step} className="relative flex items-center gap-3 sm:flex-col sm:text-center">
            {/* Connector line on desktop */}
            {index < COMPLAINT_STATUS_ORDER.length - 1 && (
              <span
                aria-hidden="true"
                className={`pointer-events-none absolute left-[calc(50%+18px)] top-4 hidden h-0.5 w-[calc(100%-36px)] sm:block ${
                  index < currentIndex ? 'bg-blue-600' : 'bg-slate-200'
                }`}
              />
            )}

            <span
              aria-current={isCurrent ? 'step' : undefined}
              className={`relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold transition-colors ${
                isCompleted
                  ? 'bg-blue-600 text-white'
                  : isCurrent
                    ? step === 'RESOLVED'
                      ? 'bg-emerald-600 text-white ring-4 ring-emerald-100'
                      : step === 'CLOSED'
                        ? 'bg-navy-900 text-white ring-4 ring-slate-200'
                        : 'bg-blue-600 text-white ring-4 ring-blue-100'
                    : 'border border-slate-300 bg-white text-slate-400'
              }`}
            >
              {isCompleted ? <Check className="h-4 w-4" strokeWidth={2.5} /> : index + 1}
            </span>

            <div className="min-w-0">
              <p
                className={`text-xs font-semibold ${
                  isCurrent
                    ? 'text-navy-900'
                    : isCompleted
                      ? 'text-blue-700'
                      : 'text-slate-400'
                }`}
              >
                {formatStatus(step)}
              </p>
              {isCurrent && (
                <p className="text-[10px] font-medium text-slate-500">
                  Current status
                </p>
              )}
            </div>
          </li>
        )
      })}
    </ol>
  )
}
