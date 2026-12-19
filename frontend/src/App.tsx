import { Bell } from 'lucide-react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import ProtectedRoute from './components/auth/ProtectedRoute.tsx'
import OwnerLayout from './components/owner/OwnerLayout.tsx'
import TenantComingSoonView from './components/tenant/TenantComingSoonView.tsx'
import TenantLayout from './components/tenant/TenantLayout.tsx'
import { AuthProvider } from './context/AuthContext.tsx'
import InviteTenantPage from './pages/InviteTenantPage.tsx'
import LandingPage from './pages/LandingPage.tsx'
import LoginPage from './pages/LoginPage.tsx'
import OwnerRegisterPage from './pages/OwnerRegisterPage.tsx'
import BuildingFlatsPage from './pages/owner/BuildingFlatsPage.tsx'
import MyPropertiesPage from './pages/owner/MyPropertiesPage.tsx'
import OwnerComplaintDetailPage from './pages/owner/OwnerComplaintDetailPage.tsx'
import OwnerComplaintsPage from './pages/owner/OwnerComplaintsPage.tsx'
import OwnerInsightsPage from './pages/owner/OwnerInsightsPage.tsx'
import OwnerOverviewPage from './pages/owner/OwnerOverviewPage.tsx'
import OwnerSettingsPage from './pages/owner/OwnerSettingsPage.tsx'
import PropertyDetailPage from './pages/owner/PropertyDetailPage.tsx'
import TenantDetailPage from './pages/owner/TenantDetailPage.tsx'
import TenantsPage from './pages/owner/TenantsPage.tsx'
import RoleSelectionPage from './pages/RoleSelectionPage.tsx'
import MyApartmentPage from './pages/tenant/MyApartmentPage.tsx'
import TenantComplaintDetailPage from './pages/tenant/TenantComplaintDetailPage.tsx'
import TenantComplaintsPage from './pages/tenant/TenantComplaintsPage.tsx'
import TenantOverviewPage from './pages/tenant/TenantOverviewPage.tsx'
import TenantSettingsPage from './pages/tenant/TenantSettingsPage.tsx'
import UnauthorizedPage from './pages/UnauthorizedPage.tsx'

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/get-started" element={<RoleSelectionPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register/owner" element={<OwnerRegisterPage />} />
          <Route path="/invite/:token" element={<InviteTenantPage />} />
          <Route path="/unauthorized" element={<UnauthorizedPage />} />

          {/* Authenticated Owner Routes */}
          <Route element={<ProtectedRoute allowedRoles={['OWNER']} />}>
            <Route path="/owner" element={<OwnerLayout />}>
              <Route index element={<Navigate to="/owner/home" replace />} />
              <Route path="home" element={<OwnerOverviewPage />} />
              <Route path="properties" element={<MyPropertiesPage />} />
              <Route path="properties/:propertyId" element={<PropertyDetailPage />} />
              <Route path="buildings" element={<BuildingFlatsPage />} />
              <Route path="tenants" element={<TenantsPage />} />
              <Route path="tenants/:tenantId" element={<TenantDetailPage />} />
              <Route path="complaints" element={<OwnerComplaintsPage />} />
              <Route path="complaints/:complaintId" element={<OwnerComplaintDetailPage />} />
              <Route path="insights" element={<OwnerInsightsPage />} />
              <Route path="settings" element={<OwnerSettingsPage />} />
            </Route>
          </Route>

          {/* Authenticated Tenant Routes */}
          <Route element={<ProtectedRoute allowedRoles={['TENANT']} />}>
            <Route path="/tenant" element={<TenantLayout />}>
              <Route index element={<Navigate to="/tenant/home" replace />} />
              <Route path="home" element={<TenantOverviewPage />} />
              <Route path="apartment" element={<MyApartmentPage />} />
              <Route path="complaints" element={<TenantComplaintsPage />} />
              <Route path="complaints/:complaintId" element={<TenantComplaintDetailPage />} />
              <Route
                path="notifications"
                element={
                  <TenantComingSoonView
                    title="Notifications"
                    description="Receive timely maintenance updates, resolution alerts, and announcements from your property owner."
                    phaseNote="Planned for an upcoming phase once complaint workflows are enabled."
                    icon={Bell}
                  />
                }
              />
              <Route path="settings" element={<TenantSettingsPage />} />
            </Route>
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  )
}
