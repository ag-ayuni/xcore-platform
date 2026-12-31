import { Suspense } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';

import { RequireAuth } from '@/auth/RequireAuth';
import { AppShell } from '@/components/AppShell';
import { FeedbackHost, PageBoundary } from '@/components/Feedback';
import { Loading, type Shape } from '@/components/Loading';
import {
  AnalyticsPage,
  ApiAccessPage,
  AuditPage,
  BackupPage,
  DataQualityPage,
  GovernancePage,
  JourneysPage,
  GuidePage,
  KpiPage,
  KpisPage,
  OrganizationPage,
  OverviewPage,
  ProcessIndexPage,
  ProcessLibraryPage,
  ReferenceDataPage,
  SettingsPage,
  UsersPage,
} from '@/routes';
import LoginPage from '@/pages/LoginPage';

/** The outline of a page while its file is on the way. */
function outlineOf(path: string): Shape {
  if (path === '/') return 'home';
  return path.startsWith('/library') ? 'library' : 'page';
}

export default function App() {
  const { pathname } = useLocation();
  return (
    <>
      <FeedbackHost />
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route element={<RequireAuth />}>
          <Route element={<AppShell />}>
            <Route
              path="*"
              element={
                <PageBoundary key={pathname}>
                  <Suspense fallback={<Loading shape={outlineOf(pathname)} label="Loading the page…" />}>
                    <Routes>
                      <Route index element={<OverviewPage />} />
                      <Route path="index" element={<ProcessIndexPage />} />
                      <Route path="organization" element={<OrganizationPage />} />
                      <Route path="kpis" element={<KpisPage />} />
                      <Route path="kpis/:code" element={<KpiPage />} />
                      <Route path="data-quality" element={<DataQualityPage />} />
                      <Route path="data-quality/:code" element={<DataQualityPage />} />
                      <Route path="library" element={<ProcessLibraryPage />} />
                      <Route path="library/:code" element={<ProcessLibraryPage />} />
                      <Route path="approvals" element={<GovernancePage />} />
                      <Route path="governance" element={<Navigate to="/approvals" replace />} />
                      <Route path="journeys" element={<JourneysPage />} />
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
                </PageBoundary>
              }
            />
          </Route>
        </Route>
      </Routes>
    </>
  );
}
