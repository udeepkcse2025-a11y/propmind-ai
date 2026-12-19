import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import {
  AlertCircle,
  AlertTriangle,
  Building2,
  Calendar,
  CheckCircle2,
  DoorOpen,
  Eye,
  EyeOff,
  Globe2,
  KeyRound,
  Loader2,
  Phone,
  ShieldCheck,
} from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import AuthLayout from '../components/auth/AuthLayout.tsx'
import { useAuth } from '../context/AuthContext.tsx'
import { ApiError, invitationApi } from '../lib/api.ts'
import { INVITE_I18N } from '../lib/invitationI18n.ts'
import {
  INVITATION_LANGUAGE_OPTIONS,
  resolveInviteLanguage,
  type PublicInvitationPreview,
  type SupportedInviteLanguage,
  type TenantInvitationActivateResponse,
} from '../types/invitation.ts'

export default function InviteTenantPage() {
  const { token } = useParams<{ token: string }>()
  const navigate = useNavigate()
  const { loginWithToken } = useAuth()

  const [uiLang, setUiLang] = useState<SupportedInviteLanguage>('en')
  const [preview, setPreview] = useState<PublicInvitationPreview | null>(null)
  const [isLoadingPreview, setIsLoadingPreview] = useState(true)
  const [previewNotFound, setPreviewNotFound] = useState(false)
  const [previewError, setPreviewError] = useState<string | null>(null)

  // OTP state
  const [otpSent, setOtpSent] = useState(false)
  const [otpCode, setOtpCode] = useState('')
  const [otpVerified, setOtpVerified] = useState(false)
  const [isSendingOtp, setIsSendingOtp] = useState(false)
  const [isVerifyingOtp, setIsVerifyingOtp] = useState(false)
  const [otpError, setOtpError] = useState<string | null>(null)
  const [otpNotice, setOtpNotice] = useState<string | null>(null)
  const [cooldownSeconds, setCooldownSeconds] = useState(0)

  // Activation state (kept strictly in React memory; NEVER persisted to storage)
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [optionalEmail, setOptionalEmail] = useState('')
  const [apartmentConfirmed, setApartmentConfirmed] = useState(false)
  const [isActivating, setIsActivating] = useState(false)
  const [activateError, setActivateError] = useState<string | null>(null)
  const [activationResult, setActivationResult] =
    useState<TenantInvitationActivateResponse | null>(null)

  const t = INVITE_I18N[uiLang]
  const otpRequired = preview?.otp_required ?? false
  const canActivate = !otpRequired || otpVerified

  const loadPreview = useCallback(async () => {
    if (!token) {
      setPreviewNotFound(true)
      setIsLoadingPreview(false)
      return
    }
    setIsLoadingPreview(true)
    setPreviewError(null)
    setPreviewNotFound(false)
    try {
      const data = await invitationApi.preview(token)
      setPreview(data)
      if (data.preferred_language) {
        setUiLang(resolveInviteLanguage(data.preferred_language))
      }
      if (data.otp_verified) {
        setOtpVerified(true)
      }
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.status === 404) {
          setPreviewNotFound(true)
        } else if (error.status === 0) {
          setPreviewError(INVITE_I18N.en.networkError)
        } else {
          setPreviewError(error.message)
        }
      } else {
        setPreviewError(INVITE_I18N.en.generalError)
      }
    } finally {
      setIsLoadingPreview(false)
    }
  }, [token])

  useEffect(() => {
    loadPreview()
  }, [loadPreview])

  // Countdown timer for resend cooldown
  useEffect(() => {
    if (cooldownSeconds <= 0) return
    const timer = window.setTimeout(() => {
      setCooldownSeconds((prev) => Math.max(prev - 1, 0))
    }, 1000)
    return () => window.clearTimeout(timer)
  }, [cooldownSeconds])

  async function handleSendOtp() {
    if (!token || isSendingOtp || cooldownSeconds > 0) return
    setIsSendingOtp(true)
    setOtpError(null)
    setOtpNotice(null)
    try {
      const result = await invitationApi.sendOtp(token)
      setOtpSent(true)
      setOtpNotice(t.otpSentBanner)
      setCooldownSeconds(result.resend_after_seconds ?? 60)
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.status === 503) {
          setOtpError(t.otpUnavailable503)
        } else if (error.status === 429) {
          setOtpError(error.message || t.otpRateLimited429)
        } else if (error.status === 410) {
          setOtpError(t.invitationExpired410)
        } else if (error.status === 404) {
          setOtpError(t.invitationInvalid404)
        } else if (error.status === 0) {
          setOtpError(t.networkError)
        } else {
          setOtpError(error.message || t.generalError)
        }
      } else {
        setOtpError(t.generalError)
      }
    } finally {
      setIsSendingOtp(false)
    }
  }

  async function handleVerifyOtp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!token || isVerifyingOtp) return
    setOtpError(null)
    setOtpNotice(null)

    const cleaned = otpCode.trim()
    if (!/^\d{6}$/.test(cleaned)) {
      setOtpError(t.otpInvalidFormat)
      return
    }

    setIsVerifyingOtp(true)
    try {
      const result = await invitationApi.verifyOtp(token, cleaned)
      if (result.otp_verified) {
        setOtpVerified(true)
        setOtpCode('')
        setOtpNotice(t.otpVerifiedMsg)
      }
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.status === 400) {
          setOtpError(error.message || t.otpBadOrExpired400)
        } else if (error.status === 429) {
          setOtpError(error.message || t.otpRateLimited429)
        } else if (error.status === 410) {
          setOtpError(t.invitationExpired410)
        } else if (error.status === 404) {
          setOtpError(t.invitationInvalid404)
        } else if (error.status === 0) {
          setOtpError(t.networkError)
        } else {
          setOtpError(error.message || t.generalError)
        }
      } else {
        setOtpError(t.generalError)
      }
    } finally {
      setIsVerifyingOtp(false)
    }
  }

  async function handleActivate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!token || !preview || isActivating || !canActivate) return
    setActivateError(null)

    if (otpRequired && !apartmentConfirmed) {
      setActivateError(t.confirmApartmentError)
      return
    }

    const isExisting = preview.existing_account_detected
    if (!isExisting) {
      if (
        password.length < 8 ||
        !/[a-zA-Z]/.test(password) ||
        !/[0-9]/.test(password)
      ) {
        setActivateError(t.passwordWeakError)
        return
      }
      if (password !== confirmPassword) {
        setActivateError(t.passwordMismatchError)
        return
      }
    } else if (!password) {
      setActivateError(t.passwordWeakError)
      return
    }

    setIsActivating(true)
    try {
      const result = await invitationApi.activate(token, {
        confirm_apartment: otpRequired ? apartmentConfirmed : true,
        password,
        confirm_password: isExisting ? undefined : confirmPassword,
        preferred_language: preview.preferred_language || uiLang,
        tenant_email: optionalEmail.trim().toLowerCase() || null,
      })
      // Immediately clear plaintext passwords from React state
      setPassword('')
      setConfirmPassword('')

      if (result.access_token) {
        try {
          await loginWithToken(result.access_token)
          navigate('/tenant/home', { replace: true })
          return
        } catch {
          // Fall back to success card with login link if profile fetch fails
        }
      }
      setActivationResult(result)
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.status === 410) {
          setActivateError(t.invitationExpired410)
        } else if (error.status === 404) {
          setActivateError(t.invitationInvalid404)
        } else if (error.status === 0) {
          setActivateError(t.networkError)
        } else {
          setActivateError(error.message || t.generalError)
        }
      } else {
        setActivateError(t.generalError)
      }
    } finally {
      setIsActivating(false)
    }
  }

  const languageSwitcher = (
    <div className="mb-4 flex items-center justify-end gap-2">
      <Globe2 className="h-4 w-4 text-blue-600" aria-hidden="true" />
      <label htmlFor="invite-ui-language" className="sr-only">
        {t.languageSwitcherLabel}
      </label>
      <select
        id="invite-ui-language"
        value={uiLang}
        onChange={(e) => setUiLang(e.target.value as SupportedInviteLanguage)}
        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-navy-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
      >
        {INVITATION_LANGUAGE_OPTIONS.map((opt) => (
          <option key={opt.code} value={opt.code}>
            {opt.nativeLabel} ({opt.label})
          </option>
        ))}
      </select>
    </div>
  )

  if (isLoadingPreview) {
    return (
      <AuthLayout badge={t.badge} title={t.welcomeTitle} subtitle={t.loading} backTo="/" backLabel={t.goHome}>
        <div className="flex items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white py-16 text-sm text-slate-600 shadow-sm">
          <Loader2 className="h-5 w-5 animate-spin text-blue-600" />
          {t.loading}
        </div>
      </AuthLayout>
    )
  }

  if (activationResult) {
    return (
      <AuthLayout
        badge={t.badge}
        title={t.activationSuccessTitle}
        subtitle={
          activationResult.reused_existing_account
            ? t.activationSuccessDescExisting
            : t.activationSuccessDescNew
        }
        backTo="/"
        backLabel={t.goHome}
      >
        <div className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
          <div className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
            <div>
              <p className="font-semibold">{activationResult.property_name}</p>
              <p className="mt-0.5 text-xs text-emerald-800">
                {activationResult.block_name ? `${activationResult.block_name} · ` : ''}
                Unit {activationResult.unit_number}
              </p>
              <p className="mt-2 text-xs text-emerald-800">{t.signInWithPhoneHint}</p>
            </div>
          </div>

          <Link
            to="/login?role=tenant"
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-navy-900 px-5 py-3 text-sm font-semibold text-white hover:bg-navy-800"
          >
            {t.goToLogin}
          </Link>
        </div>
      </AuthLayout>
    )
  }

  // Invalid / non-INVITED statuses
  if (previewNotFound || previewError || !preview || preview.invitation_status !== 'INVITED') {
    let heading = t.statusInvalidTitle
    let description = previewError || t.statusInvalidDesc
    let showLogin = false

    if (preview) {
      if (preview.invitation_status === 'EXPIRED') {
        heading = t.statusExpiredTitle
        description = t.statusExpiredDesc
      } else if (preview.invitation_status === 'REVOKED') {
        heading = t.statusRevokedTitle
        description = t.statusRevokedDesc
      } else if (preview.invitation_status === 'CANCELLED') {
        heading = t.statusCancelledTitle
        description = t.statusCancelledDesc
      } else if (preview.invitation_status === 'ACTIVE') {
        heading = t.statusActiveTitle
        description = t.statusActiveDesc
        showLogin = true
      }
    }

    return (
      <AuthLayout badge={t.badge} title={heading} subtitle={description} backTo="/" backLabel={t.goHome}>
        {languageSwitcher}
        <div className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm sm:p-8">
          <span
            className={`mx-auto flex h-12 w-12 items-center justify-center rounded-2xl ${
              showLogin
                ? 'bg-emerald-50 text-emerald-600'
                : 'bg-amber-50 text-amber-600'
            }`}
          >
            {showLogin ? (
              <CheckCircle2 className="h-6 w-6" />
            ) : (
              <AlertTriangle className="h-6 w-6" />
            )}
          </span>
          <p className="text-sm text-slate-600">{description}</p>
          <div className="flex flex-col gap-2.5 sm:flex-row sm:justify-center">
            {showLogin && (
              <Link
                to="/login?role=tenant"
                className="inline-flex items-center justify-center rounded-xl bg-navy-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-navy-800"
              >
                {t.goToLogin}
              </Link>
            )}
            <Link
              to="/"
              className="inline-flex items-center justify-center rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-navy-900 hover:bg-slate-50"
            >
              {t.goHome}
            </Link>
          </div>
        </div>
      </AuthLayout>
    )
  }

  return (
    <AuthLayout
      badge={t.badge}
      title={`${t.welcomeTitle}, ${preview.tenant_name ?? ''}`.trim()}
      subtitle={t.assignedSubtitle}
      backTo="/"
      backLabel={t.goHome}
    >
      {languageSwitcher}

      <div className="space-y-5 rounded-2xl border border-slate-200/90 bg-white p-6 shadow-sm sm:p-8">
        {/* Read-only assigned apartment preview */}
        <dl className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 text-sm sm:grid-cols-2">
          <div>
            <dt className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <Building2 className="h-3.5 w-3.5 text-blue-600" />
              {t.propertyLabel}
            </dt>
            <dd className="mt-1 font-semibold text-navy-900">
              {preview.property_name}
            </dd>
          </div>

          <div>
            <dt className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <DoorOpen className="h-3.5 w-3.5 text-blue-600" />
              {t.unitLabel}
            </dt>
            <dd className="mt-1 font-semibold text-navy-900">
              {preview.block_name ? `${preview.block_name} · ` : ''}
              {preview.unit_number} (
              {preview.floor_number === 0
                ? t.groundFloor
                : `${t.floorLabel} ${preview.floor_number}`}
              )
            </dd>
          </div>

          <div>
            <dt className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <Phone className="h-3.5 w-3.5 text-blue-600" />
              {t.phoneLabel}
            </dt>
            <dd className="mt-1 font-mono text-xs font-semibold text-navy-900">
              {preview.masked_phone}
            </dd>
          </div>

          {preview.expires_at && (
            <div>
              <dt className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <Calendar className="h-3.5 w-3.5 text-blue-600" />
                {t.expiresLabel}
              </dt>
              <dd className="mt-1 text-xs font-medium text-slate-700">
                {new Date(preview.expires_at).toLocaleDateString()}
              </dd>
            </div>
          )}

          {preview.rent_amount !== null && (
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                {t.rentLabel}
              </dt>
              <dd className="mt-1 text-xs font-semibold text-navy-900">
                ₹{preview.rent_amount.toLocaleString()}
              </dd>
            </div>
          )}

          {(preview.lease_start_date || preview.lease_end_date) && (
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                {t.leaseLabel}
              </dt>
              <dd className="mt-1 text-xs font-medium text-slate-700">
                {preview.lease_start_date ?? '—'} → {preview.lease_end_date ?? '—'}
              </dd>
            </div>
          )}
        </dl>

        {/* Step 1: Phone OTP Verification (hidden when OTP_REQUIRED=false) */}
        {otpRequired && (
        <div className="space-y-3 rounded-xl border border-slate-200 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-sm font-bold text-navy-900">
              <ShieldCheck className="h-4 w-4 text-blue-600" />
              {t.otpStepTitle}
            </h2>
            {otpVerified && (
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                <CheckCircle2 className="h-3 w-3" />
                {t.otpVerifiedBadge}
              </span>
            )}
          </div>

          {!otpVerified ? (
            <>
              <p className="text-xs text-slate-600">{t.otpStepDesc}</p>

              <button
                type="button"
                disabled={isSendingOtp || cooldownSeconds > 0}
                onClick={handleSendOtp}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-navy-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-navy-800 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isSendingOtp ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    {t.sendingOtp}
                  </>
                ) : cooldownSeconds > 0 ? (
                  `${t.resendOtp} (${cooldownSeconds}s)`
                ) : otpSent ? (
                  t.resendOtp
                ) : (
                  t.sendOtp
                )}
              </button>

              {otpNotice && (
                <div
                  role="status"
                  className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-900"
                >
                  {otpNotice}
                </div>
              )}

              {otpError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700"
                >
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-600" />
                  <span>{otpError}</span>
                </div>
              )}

              {otpSent && (
                <form onSubmit={handleVerifyOtp} noValidate className="space-y-3 pt-1">
                  <div>
                    <label
                      htmlFor="invite-otp-code"
                      className="mb-1 block text-xs font-semibold text-navy-900"
                    >
                      {t.otpLabel}
                    </label>
                    <input
                      id="invite-otp-code"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      value={otpCode}
                      onChange={(e) =>
                        setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))
                      }
                      placeholder={t.otpPlaceholder}
                      className="w-full rounded-xl border border-slate-300 bg-slate-50/60 px-3.5 py-2.5 font-mono text-sm tracking-widest text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={isVerifyingOtp}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {isVerifyingOtp ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        {t.verifyingOtp}
                      </>
                    ) : (
                      t.verifyOtp
                    )}
                  </button>
                </form>
              )}
            </>
          ) : (
            <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
              {t.otpVerifiedMsg}
            </p>
          )}
        </div>
        )}

        {/* Step 2: Account Activation (shown immediately when OTP_REQUIRED=false, else after OTP verification) */}
        {canActivate && (
          <form
            onSubmit={handleActivate}
            noValidate
            className="space-y-4 rounded-xl border border-blue-200/80 bg-blue-50/30 p-4"
          >
            <div>
              <h2 className="flex items-center gap-2 text-sm font-bold text-navy-900">
                <KeyRound className="h-4 w-4 text-blue-600" />
                {t.activateStepTitle}
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                {preview.existing_account_detected
                  ? t.activateStepDescExisting
                  : t.activateStepDescNew}
              </p>
            </div>

            <div>
              <label
                htmlFor="activate-password"
                className="mb-1 block text-xs font-semibold text-navy-900"
              >
                {preview.existing_account_detected
                  ? t.existingPasswordLabel
                  : t.passwordLabel}
              </label>
              <div className="relative">
                <input
                  id="activate-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={
                    preview.existing_account_detected
                      ? 'current-password'
                      : 'new-password'
                  }
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pl-3.5 pr-10 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
              {!preview.existing_account_detected && (
                <p className="mt-1 text-[11px] text-slate-500">
                  {t.passwordRuleHint}
                </p>
              )}
            </div>

            {!preview.existing_account_detected && (
              <>
                <div>
                  <label
                    htmlFor="activate-confirm-password"
                    className="mb-1 block text-xs font-semibold text-navy-900"
                  >
                    {t.confirmPasswordLabel}
                  </label>
                  <input
                    id="activate-confirm-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                  />
                </div>

                <div>
                  <label
                    htmlFor="activate-optional-email"
                    className="mb-1 block text-xs font-semibold text-navy-900"
                  >
                    {t.emailOptionalLabel}
                  </label>
                  <input
                    id="activate-optional-email"
                    type="email"
                    autoComplete="email"
                    value={optionalEmail}
                    onChange={(e) => setOptionalEmail(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                  />
                </div>
              </>
            )}

            {otpRequired && (
              <label className="flex cursor-pointer items-start gap-2.5 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={apartmentConfirmed}
                  onChange={(e) => setApartmentConfirmed(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                />
                <span>{t.confirmApartmentCheckbox}</span>
              </label>
            )}

            {activateError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700"
              >
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-600" />
                <span>{activateError}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={isActivating}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-3 text-sm font-semibold text-white shadow-sm hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isActivating ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {t.activatingButton}
                </>
              ) : (
                t.activateButton
              )}
            </button>
          </form>
        )}
      </div>
    </AuthLayout>
  )
}
