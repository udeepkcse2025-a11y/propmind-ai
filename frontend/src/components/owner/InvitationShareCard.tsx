import { useState } from 'react'
import {
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  MessageCircle,
} from 'lucide-react'
import type { TenantInvitationWithLink } from '../../types/invitation.ts'

interface InvitationShareCardProps {
  invitation: TenantInvitationWithLink
  heading?: string
  onDone?: () => void
  doneLabel?: string
}

export default function InvitationShareCard({
  invitation,
  heading = 'Invitation Created',
  onDone,
  doneLabel = 'Done',
}: InvitationShareCardProps) {
  const [copiedLink, setCopiedLink] = useState(false)
  const [copyError, setCopyError] = useState<string | null>(null)

  const expiryFormatted = new Date(invitation.expires_at).toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })

  async function handleCopyLink() {
    setCopyError(null)
    try {
      await navigator.clipboard.writeText(invitation.invitation_url)
      setCopiedLink(true)
      window.setTimeout(() => setCopiedLink(false), 2500)
    } catch {
      setCopyError('Clipboard copy failed. Please copy the link manually.')
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
        <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-semibold">{heading}</p>
            <span className="rounded-full border border-emerald-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
              {invitation.invitation_status}
            </span>
          </div>
          <p className="mt-1 text-xs text-emerald-800">
            <span className="font-semibold">{invitation.tenant_name}</span> ·{' '}
            {invitation.property_name}
            {invitation.block_name ? ` · ${invitation.block_name}` : ''} · Unit{' '}
            {invitation.unit_number}
          </p>
          <p className="mt-0.5 text-xs text-emerald-800">
            Expires: <span className="font-medium">{expiryFormatted}</span>
          </p>
        </div>
      </div>

      {/* Shareable one-time link */}
      <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
        <p className="text-xs font-semibold text-navy-900">
          One-time Invitation Link
        </p>
        <p className="text-[11px] text-slate-500">
          This link is shown only once for security. Save or share it now — no
          tenant account is created until the resident verifies their phone via
          OTP and completes activation.
        </p>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <code className="flex-1 select-all break-all rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 font-mono text-xs text-navy-900">
            {invitation.invitation_url}
          </code>
          <button
            type="button"
            onClick={handleCopyLink}
            className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-navy-900 transition-colors hover:bg-slate-100"
          >
            {copiedLink ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-600" />
                Copied Link
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" />
                Copy Link
              </>
            )}
          </button>
        </div>

        {copyError && (
          <p className="text-xs font-medium text-red-600">{copyError}</p>
        )}
      </div>

      {/* Multilingual WhatsApp message preview */}
      <div className="space-y-2 rounded-xl border border-emerald-200/80 bg-emerald-50/40 p-4">
        <p className="text-xs font-semibold text-navy-900">
          Pre-filled WhatsApp Message ({invitation.preferred_language.toUpperCase()})
        </p>
        <p className="whitespace-pre-wrap rounded-lg border border-emerald-100 bg-white p-3 text-xs leading-relaxed text-slate-700">
          {invitation.whatsapp_share_message}
        </p>
        <p className="text-[11px] text-slate-500">
          Clicking Share via WhatsApp opens WhatsApp with this pre-filled
          message. You will still need to press Send inside WhatsApp.
        </p>
      </div>

      {/* Actions */}
      <div className="flex flex-col-reverse gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:items-center sm:justify-between">
        {onDone ? (
          <button
            type="button"
            onClick={onDone}
            className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-navy-900 hover:bg-slate-50"
          >
            {doneLabel}
          </button>
        ) : (
          <span />
        )}

        <a
          href={invitation.whatsapp_share_url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-700"
        >
          <MessageCircle className="h-4 w-4" aria-hidden="true" />
          Share via WhatsApp
          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
        </a>
      </div>
    </div>
  )
}
