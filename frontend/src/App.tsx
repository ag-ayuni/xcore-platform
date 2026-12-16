import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';

import { RequireAuth } from '@/auth/RequireAuth';
import { AppShell } from '@/components/AppShell';
import { Spinner } from '@/components/ui';
import LoginPage from '@/pages/LoginPage';

const OverviewPage = lazy(() => import('@/pages/OverviewPage'));
const ProcessIndexPage = lazy(() => import('@/pages/index/ProcessIndexPage'));
const ProcessLibraryPage = lazy(() => import('@/pages/library/ProcessLibraryPage'));
const GovernancePage = lazy(() => import('@/pages/governance/GovernancePage'));
const AuditPage = lazy(() => import('@/pages/AuditPage'));
const UsersPage = lazy(() => import('@/pages/governance/UsersPage'));
const ReferenceDataPage = lazy(() => import('@/pages/admin/ReferenceDataPage'));
const SettingsPage = lazy(() => import('@/pages/admin/SettingsPage'));
const GuidePage = lazy(() => import('@/pages/guide/GuidePage'));
const BackupPage = lazy(() => import('@/pages/admin/BackupPage'));
const AnalyticsPage = lazy(() => import('@/pages/admin/AnalyticsPage'));
const ApiAccessPage = lazy(() => import('@/pages/admin/ApiAccessPage'));

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<RequireAuth />}>
        <Route element={<AppShell />}>
          <Route
            path="*"
            element={
              <Suspense fallback={<Spinner />}>
                <Routes>
                  <Route index element={<OverviewPage />} />
                  <Route path="index" element={<ProcessIndexPage />} />
                  <Route path="library" element={<ProcessLibraryPage />} />
                  <Route path="library/:code" element={<ProcessLibraryPage />} />
                  <Route path="approvals" element={<GovernancePage />} />
                  <Route path="governance" element={<Navigate to="/approvals" replace />} />
                  <Route path="guide" element={<GuidePage />} />
                  <Route path="manage/audit" element={<AuditPage />} />
                  <Route path="manage/backup" element={<BackupPage />} />
                  <Route path="audit" element={<Navigate to="/manage/audit" replace />} />
                  <Route path="manage/access" element={<UsersPage />} />
                  <Route path="access" element={<Navigate to="/manage/access" replace />} />
                  <Route path="manage/reference" element={<ReferenceDataPage />} />
                  <Route path="manage/settings" element={<SettingsPage />} />
                  <Route path="manage/analytics" element={<AnalyticsPage />} />
                  <Route path="manage/api" element={<ApiAccessPage />} />
                  <Route path="*" element={<div className="empty">Page not found.</div>} />
                </Routes>
              </Suspense>
            }
          />
        </Route>
      </Route>
    </Routes>
  );
}
