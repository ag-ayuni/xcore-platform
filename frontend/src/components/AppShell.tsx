import { useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';

import { api } from '@/api/client';
import { SideBar, TopBar } from '@/components/Frame';
import { ActivityBar } from '@/components/Loading';
import { Menu } from '@/components/Sidebar';
import { preload } from '@/routes';
import { useApprovals, usePrefetch } from '@/api/hooks';
import { meSummary } from '@/lib/access';
import { useBrand } from '@/lib/brand';
import { useAuth } from '@/auth/AuthContext';

/** Adoption & usage: report each page a person opens (one count per page change; never blocks the app). */
function usePageTracking(enabled: boolean) {
  const { pathname } = useLocation();
  useEffect(() => {
    if (!enabled) return;
    const t = setTimeout(() => {
      api.post('/usage/track/', { page: pathname }).catch(() => undefined);
    }, 400);
    return () => clearTimeout(t);
  }, [pathname, enabled]);
}

export function AppShell() {
  const { user, signOut } = useAuth();
  usePageTracking(!!user);
  const prefetch = usePrefetch();
  /** The pointer is on a link: by the time of the click its page and data are mostly here. */
  const near = (to: string) => () => {
    preload(to);
    prefetch(to);
  };
  useEffect(() => {
    const t = setTimeout(() => ['/library', '/index', '/organization'].forEach(preload), 2500);
    return () => clearTimeout(t);
  }, []);
  const [collapsed, setCollapsed] = useState(false);
  const pending = useApprovals({ status: 'pending', for_me: 1 }).data?.length ?? 0;
  const { platform } = useBrand();
  useEffect(() => {
    document.title = platform;
  }, [platform]);

  return (
    <div className={collapsed ? 'shell shell--collapsed' : 'shell'}>
      <TopBar
        name={user?.display_name || user?.username || ''}
        role={meSummary(user)}
        onMenu={() => setCollapsed((c) => !c)}
        onSignOut={() => void signOut()}
      >
        <ActivityBar />
      </TopBar>
      <SideBar>
        <Menu admin={!!user?.is_admin} pending={pending} near={near} />
      </SideBar>
      <main className="main">
        <Outlet />
      </main>
    </div>
  );
}
