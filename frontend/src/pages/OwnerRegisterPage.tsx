import { useState } from 'react'
import type { FormEvent } from 'react'
import { AlertCircle, Eye, EyeOff, Loader2, UserPlus } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import AuthLayout from '../components/auth/AuthLayout.tsx'
import { useAuth } from '../context/AuthContext.tsx'
import { ApiError } from '../lib/api.ts'

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const PHONE_PATTERN = /^\+?[0-9\s\-().]{7,20}$/

const LANGUAGE_OPTIONS = [
  { code: 'en', label: 'English (en)' },
  { code: 'hi', label: 'Hindi (hi)' },
  { code: 'es', label: 'Spanish (es)' },
  { code: 'fr', label: 'French (fr)' },
  { code: 'de', label: 'German (de)' },
  { code: 'ar', label: 'Arabic (ar)' },
  { code: 'pt', label: 'Portuguese (pt)' },
  { code: 'ta', label: 'Tamil (ta)' },
  { code: 'te', label: 'Telugu (te)' },
  { code: 'kn', label: 'Kannada (kn)' },
  { code: 'bn', label: 'Bengali (bn)' },
]

export default function OwnerRegisterPage() {
  const { registerOwner } = useAuth()
  const navigate = useNavigate()

  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [phoneNumber, setPhoneNumber] = useState('')
  const [preferredLanguage, setPreferredLanguage] = useState('en')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})

  function clearFieldError(field: string) {
    if (fieldErrors[field]) {
      setFieldErrors((prev) => ({ ...prev, [field]: '' }))
    }
  }

  function validate(): boolean {
    const errors: Record<string, string> = {}

    if (fullName.trim().length < 2) {
      errors.full_name = 'Full name must be at least 2 characters.'
    }

    if (!email.trim()) {
      errors.email = 'Email address is required.'
    } else if (!EMAIL_PATTERN.test(email.trim())) {
      errors.email = 'Enter a valid email address.'
    }

    const trimmedPhone = phoneNumber.trim()
    if (trimmedPhone && !PHONE_PATTERN.test(trimmedPhone)) {
      errors.phone_number = 'Enter a valid phone number (7–20 digits).'
    }

    if (password.length < 8) {
      errors.password = 'Password must be at least 8 characters.'
    } else if (!/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) {
      errors.password = 'Password must contain at least one letter and one number.'
    }

    if (!confirmPassword) {
      errors.confirm_password = 'Please confirm your password.'
    } else if (password !== confirmPassword) {
      errors.confirm_password = 'Passwords do not match.'
    }

    setFieldErrors(errors)
    return Object.keys(errors).length === 0
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setErrorMessage(null)

    if (!validate()) {
      return
    }

    setIsSubmitting(true)
    try {
      const createdUser = await registerOwner({
        full_name: fullName.trim(),
        email: email.trim().toLowerCase(),
        phone_number: phoneNumber.trim() || null,
        password,
        preferred_language: preferredLanguage,
      })

      navigate('/login?role=owner', {
        replace: true,
        state: {
          registeredEmail: createdUser.email,
          registrationSuccess: true,
        },
      })
    } catch (error) {
      if (error instanceof ApiError) {
        setErrorMessage(error.message)
        if (error.fieldErrors) {
          setFieldErrors(error.fieldErrors)
        }
      } else {
        setErrorMessage('Unable to create your account right now. Please try again.')
      }
    } finally {
      setIsSubmitting(false)
    }
  }

  const inputClass = (field: string) =>
    `w-full rounded-xl border bg-slate-50/50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:bg-white focus:outline-none focus:ring-2 ${
      fieldErrors[field]
        ? 'border-red-300 focus:border-red-500 focus:ring-red-500/20'
        : 'border-slate-300 focus:border-blue-600 focus:ring-blue-600/20'
    }`

  return (
    <AuthLayout
      badge="Property Owner Onboarding"
      title="Create your owner account"
      subtitle="Register as a property owner to get started with PropMind AI."
      backTo="/get-started"
      backLabel="Change role"
      maxWidthClass="max-w-lg"
    >
      <div className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-sm sm:p-8">
        {errorMessage && (
          <div
            role="alert"
            className="mb-5 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-700"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
            <span>{errorMessage}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <div>
            <label
              htmlFor="register-full-name"
              className="mb-1.5 block text-sm font-medium text-navy-900"
            >
              Full name
            </label>
            <input
              id="register-full-name"
              name="full_name"
              type="text"
              autoComplete="name"
              value={fullName}
              onChange={(event) => {
                setFullName(event.target.value)
                clearFieldError('full_name')
              }}
              placeholder="Alex Morgan"
              className={inputClass('full_name')}
            />
            {fieldErrors.full_name && (
              <p className="mt-1.5 text-xs font-medium text-red-600">
                {fieldErrors.full_name}
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="register-email"
              className="mb-1.5 block text-sm font-medium text-navy-900"
            >
              Email address
            </label>
            <input
              id="register-email"
              name="email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => {
                setEmail(event.target.value)
                clearFieldError('email')
              }}
              placeholder="owner@example.com"
              className={inputClass('email')}
            />
            {fieldErrors.email && (
              <p className="mt-1.5 text-xs font-medium text-red-600">
                {fieldErrors.email}
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="register-phone"
                className="mb-1.5 block text-sm font-medium text-navy-900"
              >
                Phone number <span className="text-xs font-normal text-slate-400">(optional)</span>
              </label>
              <input
                id="register-phone"
                name="phone_number"
                type="tel"
                autoComplete="tel"
                value={phoneNumber}
                onChange={(event) => {
                  setPhoneNumber(event.target.value)
                  clearFieldError('phone_number')
                }}
                placeholder="+1-555-010-2020"
                className={inputClass('phone_number')}
              />
              {fieldErrors.phone_number && (
                <p className="mt-1.5 text-xs font-medium text-red-600">
                  {fieldErrors.phone_number}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="register-language"
                className="mb-1.5 block text-sm font-medium text-navy-900"
              >
                Preferred language
              </label>
              <select
                id="register-language"
                name="preferred_language"
                value={preferredLanguage}
                onChange={(event) => {
                  setPreferredLanguage(event.target.value)
                  clearFieldError('preferred_language')
                }}
                className={inputClass('preferred_language')}
              >
                {LANGUAGE_OPTIONS.map((lang) => (
                  <option key={lang.code} value={lang.code}>
                    {lang.label}
                  </option>
                ))}
              </select>
              {fieldErrors.preferred_language && (
                <p className="mt-1.5 text-xs font-medium text-red-600">
                  {fieldErrors.preferred_language}
                </p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="register-password"
                className="mb-1.5 block text-sm font-medium text-navy-900"
              >
                Password
              </label>
              <div className="relative">
                <input
                  id="register-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={password}
                  onChange={(event) => {
                    setPassword(event.target.value)
                    clearFieldError('password')
                  }}
                  placeholder="Min 8 characters"
                  className={`${inputClass('password')} pr-10`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((visible) => !visible)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-navy-900"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
              {fieldErrors.password && (
                <p className="mt-1.5 text-xs font-medium text-red-600">
                  {fieldErrors.password}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="register-confirm-password"
                className="mb-1.5 block text-sm font-medium text-navy-900"
              >
                Confirm password
              </label>
              <input
                id="register-confirm-password"
                name="confirm_password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(event) => {
                  setConfirmPassword(event.target.value)
                  clearFieldError('confirm_password')
                }}
                placeholder="Re-enter password"
                className={inputClass('confirm_password')}
              />
              {fieldErrors.confirm_password && (
                <p className="mt-1.5 text-xs font-medium text-red-600">
                  {fieldErrors.confirm_password}
                </p>
              )}
            </div>
          </div>

          <p className="text-xs text-slate-500">
            Use at least 8 characters including both letters and numbers.
          </p>

          <button
            type="submit"
            disabled={isSubmitting}
            className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-navy-900 px-5 py-3 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-navy-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-not-allowed disabled:opacity-65"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Creating account…
              </>
            ) : (
              <>
                <UserPlus className="h-4 w-4" />
                Create Owner Account
              </>
            )}
          </button>
        </form>

        <div className="mt-6 border-t border-slate-100 pt-5 text-center text-sm text-slate-600">
          Already have an account?{' '}
          <Link
            to="/login?role=owner"
            className="font-semibold text-blue-600 hover:text-blue-700"
          >
            Sign in
          </Link>
        </div>
      </div>
    </AuthLayout>
  )
}
