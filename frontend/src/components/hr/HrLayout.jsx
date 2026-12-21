import React, { Suspense, useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import HrSidebar from './HrSidebar';
import HrNavbar from './HrNavbar';
import HrChatWidget from './HrChatWidget';
import PresenceNotifier from './PresenceNotifier';
import NotificationPrompt from './NotificationPrompt';
import ErrorBoundary from '../ErrorBoundary';
import PageLoader from '../PageLoader';
import { useMediaQuery, MOBILE_NAV_QUERY } from '../../hooks/useMediaQuery';

/** The HR Management module's own shell - a second, parallel navigation reached from the main CRM's sidebar, mounted at /hr. */
export const HrLayout = () => {
  const location = useLocation();
  const isMobile = useMediaQuery(MOBILE_NAV_QUERY);
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    document.documentElement.classList.add('app-shell-active');
    return () => document.documentElement.classList.remove('app-shell-active');
  }, []);

  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname, isMobile]);

  useEffect(() => {
    if (!mobileOpen) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape') setMobileOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileOpen]);

  const toggleSidebar = () => {
    if (isMobile) setMobileOpen((open) => !open);
    else setIsCollapsed((collapsed) => !collapsed);
  };

  return (
    <div className="app-shell">
      <HrSidebar
        isCollapsed={isCollapsed && !isMobile}
        isMobile={isMobile}
        isOpen={mobileOpen}
        onClose={() => setMobileOpen(false)}
      />

      {isMobile && mobileOpen && <div className="sidebar-backdrop" onClick={() => setMobileOpen(false)} aria-hidden="true" />}

      <div className="app-main">
        <HrNavbar onToggleSidebar={toggleSidebar} isMenuOpen={isMobile ? mobileOpen : !isCollapsed} />
        <main className="app-content hr-app-content" id="main-content">
          <NotificationPrompt />
          <ErrorBoundary resetKey={location.pathname}>
            <Suspense fallback={<PageLoader />}>
              <Outlet />
            </Suspense>
          </ErrorBoundary>
        </main>
      </div>
      <PresenceNotifier />
      {!location.pathname.startsWith('/hr/chat') && <HrChatWidget />}
    </div>
  );
};

export default HrLayout;
