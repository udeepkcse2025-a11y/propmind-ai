/**
 * Token storage helper for the existing Bearer-JWT backend API.
 *
 * Security trade-off (hackathon prototype):
 * The backend issues Bearer JWTs without HttpOnly cookies. We store the access
 * token in `sessionStorage` rather than `localStorage` so it is scoped to the
 * current browser tab and automatically cleared when the tab closes, while
 * still surviving page refreshes.
 *
 * IMPORTANT: `sessionStorage` is NOT immune to XSS because same-origin scripts
 * can read it. For production deployments, migrate the backend to issue
 * `HttpOnly; Secure; SameSite` cookies instead.
 */

const ACCESS_TOKEN_KEY = 'propmind_access_token'

export function getStoredToken(): string | null {
  try {
    return window.sessionStorage.getItem(ACCESS_TOKEN_KEY)
  } catch {
    return null
  }
}

export function setStoredToken(token: string): void {
  try {
    window.sessionStorage.setItem(ACCESS_TOKEN_KEY, token)
  } catch {
    // Ignore storage quota/privacy mode failures; session stays in memory only.
  }
}

export function clearStoredToken(): void {
  try {
    window.sessionStorage.removeItem(ACCESS_TOKEN_KEY)
  } catch {
    // Ignore storage access errors.
  }
}
