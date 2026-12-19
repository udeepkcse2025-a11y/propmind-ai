import { useEffect, useRef, useState } from 'react'
import {
  Bell,
  Building2,
  ChevronDown,
  Home,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquareWarning,
  Settings,
  X,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext.tsx'
import { PendingUploadsProvider } from '../../context/PendingUploadsContext.tsx'
import { TenantProfileProvider } from '../../context/TenantProfileContext.tsx'

interface NavItem {
  label: string
  to: string
  icon: LucideIcon
  comingSoon?: boolean
}

const navItems: NavItem[] = [
  { label: 'Overview', to: '/tenant/home', icon: LayoutDashboard },
  { label: 'My Apartment', to: '/tenant/apartment', icon: Home },
  { label: 'Complaints', to: '/tenant/complaints', icon: MessageSquareWarning },
  {
    label: 'Notifications',
    to: '/tenant/notifications',
    icon: Bell,
    comingSoon: true,
  },
  { label: 'Settings', to: '/tenant/settings', icon: Settings },
]

function getPageTitle(pathname: string): string {
  if (pathname === '/tenant/apartment') return 'My Apartment'
  if (pathname.startsWith('/tenant/complaints/')) return 'Complaint Details'
  if (pathname === '/tenant/complaints') return 'Complaints'
  if (pathname === '/tenant/notifications') return 'Notifications'
  if (pathname === '/tenant/settings') return 'Settings'
  return 'Overview'
}

export default function TenantLayout() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [profileOpen, setProfileOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement | null>(null)

  const pageTitle = getPageTitle(location.pathname)

  const initials = (user?.full_name || 'T')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('')

  useEffect(() => {
    setSidebarOpen(false)
    setProfileOpen(false)
  }, [location.pathname])

  useEffect(() => {
    function handleOutsideClick(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setProfileOpen(false)
      }
    }
    document.addEventListener('mousedown', handleOutsideClick)
    return () => document.removeEventListener('mousedown', handleOutsideClick)
  }, [])

  function handleLogout() {
    logout()
    navigate('/login?role=tenant', { replace: true })
  }

  // Distinct light resident-portal sidebar (contrasting with the owner's dark navy sidebar)
  const sidebarContent = (
    <div className="flex h-full flex-col border-r border-slate-200/90 bg-white text-slate-700">
      {/* Brand */}
      <div className="flex h-16 shrink-0 items-center justify-between border-b border-slate-200/80 px-5">
        <Link
          to="/tenant/home"
          className="flex items-center gap-2.5 text-navy-900 transition-opacity hover:opacity-90"
        >
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-600 text-white shadow-sm">
            <Building2 className="h-5 w-5" strokeWidth={2} />
          </span>
          <div className="leading-none">
            <span className="block text-base font-bold tracking-tight text-navy-900">
              PropMind <span className="text-blue-600">AI</span>
            </span>
            <span className="mt-0.5 block text-[10px] font-semibold uppercase tracking-wider text-blue-600">
              Resident Portal
            </span>
          </div>
        </Link>

        <button
          type="button"
          onClick={() => setSidebarOpen(false)}
          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-navy-900 lg:hidden"
          aria-label="Close navigation menu"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Navigation */}
      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-5" aria-label="Tenant Navigation">
        <p className="mb-2 px-3 text-[11px] font-semibold uppercase tracking-widest text-slate-400">
          Resident Home
        </p>

        {navItems.map((item) => {
          const Icon = item.icon
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/tenant/home'}
              className={({ isActive }) =>
                `flex items-center justify-between rounded-xl px-3 py-2.5 text-sm font-medium transition-colors ${
                  isActive
                    ? 'bg-blue-50 text-blue-700 ring-1 ring-blue-200/80'
                    : item.comingSoon
                      ? 'text-slate-400 hover:bg-slate-50 hover:text-slate-600'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-navy-900'
                }`
              }
            >
              <span className="flex items-center gap-3">
                <Icon className="h-4 w-4 shrink-0" strokeWidth={1.9} />
                <span>{item.label}</span>
              </span>
              {item.comingSoon && (
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                  Soon
                </span>
              )}
            </NavLink>
          )
        })}
      </nav>

      {/* Bottom Resident Card */}
      <div className="border-t border-slate-200/80 bg-slate-50/70 p-4">
        <div className="mb-3 rounded-xl border border-slate-200/80 bg-white px-3 py-2.5">
          <p className="truncate text-xs font-semibold text-navy-900">
            {user?.full_name || 'Resident'}
          </p>
          <p className="truncate text-[11px] text-slate-500">
            {user?.email || user?.phone_number}
          </p>
        </div>

        <button
          type="button"
          onClick={handleLogout}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:border-red-300 hover:bg-red-50 hover:text-red-700"
        >
          <LogOut className="h-3.5 w-3.5" />
          Sign Out
        </button>
      </div>
    </div>
  )

  return (
    <TenantProfileProvider>
      <PendingUploadsProvider>
      <div className="flex min-h-screen bg-slate-50 text-slate-900">
        {/* Desktop Sidebar */}
        <aside className="hidden w-64 shrink-0 lg:fixed lg:inset-y-0 lg:left-0 lg:flex lg:flex-col">
          {sidebarContent}
        </aside>

        {/* Mobile Drawer */}
        {sidebarOpen && (
          <div className="fixed inset-0 z-50 flex lg:hidden" role="dialog" aria-modal="true">
            <div
              className="fixed inset-0 bg-navy-950/45 backdrop-blur-xs"
              onClick={() => setSidebarOpen(false)}
            />
            <aside className="relative flex w-64 max-w-[85vw] flex-col shadow-2xl">
              {sidebarContent}
            </aside>
          </div>
        )}

        {/* Main Content */}
        <div className="flex min-w-0 flex-1 flex-col lg:pl-64">
          <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center justify-between border-b border-slate-200/80 bg-white/90 px-4 backdrop-blur-md sm:px-6 lg:px-8">
            <div className="flex min-w-0 items-center gap-3">
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                className="inline-flex items-center justify-center rounded-lg p-2 text-slate-600 hover:bg-slate-100 hover:text-navy-900 lg:hidden"
                aria-label="Open navigation menu"
              >
                <Menu className="h-5 w-5" />
              </button>

              <div className="flex min-w-0 items-center gap-2.5">
                <h1 className="truncate text-lg font-bold tracking-tight text-navy-900 sm:text-xl">
                  {pageTitle}
                </h1>
                <span className="hidden rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-sky-700 sm:inline-flex">
                  Tenant
                </span>
              </div>
            </div>

            {/* Profile Menu */}
            <div className="relative" ref={menuRef}>
              <button
                type="button"
                onClick={() => setProfileOpen((open) => !open)}
                className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-white py-1.5 pl-2 pr-3 text-left transition-colors hover:border-blue-300 hover:bg-slate-50"
                aria-expanded={profileOpen}
                aria-haspopup="menu"
              >
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 text-xs font-bold text-white">
                  {initials}
                </span>
                <span className="hidden max-w-[140px] truncate text-sm font-medium text-navy-900 sm:block">
                  {user?.full_name}
                </span>
                <ChevronDown className="h-4 w-4 text-slate-400" />
              </button>

              {profileOpen && (
                <div
                  role="menu"
                  className="absolute right-0 mt-2 w-56 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg shadow-navy-900/10"
                >
                  <div className="border-b border-slate-100 px-4 py-3">
                    <p className="truncate text-sm font-semibold text-navy-900">
                      {user?.full_name}
                    </p>
                    <p className="truncate text-xs text-slate-500">
                      {user?.email || user?.phone_number}
                    </p>
                  </div>
                  <div className="p-1.5">
                    <Link
                      to="/tenant/settings"
                      role="menuitem"
                      onClick={() => setProfileOpen(false)}
                      className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-slate-700 hover:bg-slate-100 hover:text-navy-900"
                    >
                      <Settings className="h-4 w-4 text-slate-400" />
                      Account Settings
                    </Link>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={handleLogout}
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-red-600 hover:bg-red-50"
                    >
                      <LogOut className="h-4 w-4" />
                      Sign Out
                    </button>
                  </div>
                </div>
              )}
            </div>
          </header>

          <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
            <Outlet />
          </main>
        </div>
      </div>
      </PendingUploadsProvider>
    </TenantProfileProvider>
  )
}
