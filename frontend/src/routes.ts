/** The pages as separate files: each is loaded when it is needed, or a moment before (see `preload`). */
import { lazy } from 'react';

const files = {
  '/': () => import('@/pages/OverviewPage'),
  '/index': () => import('@/pages/index/ProcessIndexPage'),
  '/library': () => import('@/pages/library/ProcessLibraryPage'),
  '/organization': () => import('@/pages/organization/OrganizationPage'),
  '/kpis': () => import('@/pages/kpis/KpisPage'),
  '/kpis/:code': () => import('@/pages/kpis/KpiPage'),
  '/data-quality': () => import('@/pages/quality/DataQualityPage'),
  '/approvals': () => import('@/pages/governance/GovernancePage'),
  '/journeys': () => import('@/pages/journeys/JourneysPage'),
  '/guide': () => import('@/pages/guide/GuidePage'),
  '/manage/access': () => import('@/pages/governance/UsersPage'),
  '/manage/audit': () => import('@/pages/AuditPage'),
  '/manage/reference': () => import('@/pages/admin/ReferenceDataPage'),
  '/manage/settings': () => import('@/pages/admin/SettingsPage'),
  '/manage/backup': () => import('@/pages/admin/BackupPage'),
  '/manage/analytics': () => import('@/pages/admin/AnalyticsPage'),
  '/manage/api': () => import('@/pages/admin/ApiAccessPage'),
};

export const OverviewPage = lazy(files['/']);
export const ProcessIndexPage = lazy(files['/index']);
export const ProcessLibraryPage = lazy(files['/library']);
export const OrganizationPage = lazy(files['/organization']);
export const KpisPage = lazy(files['/kpis']);
export const KpiPage = lazy(files['/kpis/:code']);
export const DataQualityPage = lazy(files['/data-quality']);
export const GovernancePage = lazy(files['/approvals']);
export const JourneysPage = lazy(files['/journeys']);
export const GuidePage = lazy(files['/guide']);
export const UsersPage = lazy(files['/manage/access']);
export const AuditPage = lazy(files['/manage/audit']);
export const ReferenceDataPage = lazy(files['/manage/reference']);
export const SettingsPage = lazy(files['/manage/settings']);
export const BackupPage = lazy(files['/manage/backup']);
export const AnalyticsPage = lazy(files['/manage/analytics']);
export const ApiAccessPage = lazy(files['/manage/api']);

/** Load the file of a page ahead of the click. A failure says nothing here: the click tries again and shows it. */
export function preload(to: string): void {
  files[to as keyof typeof files]?.().catch(() => undefined);
}
