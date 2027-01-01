import { BrowserRouter, Routes, Route, useLocation, Link } from 'react-router-dom';
import { useEffect } from 'react';
import './App.css';

import Header from '@/widgets/Header';
import { useFullscreen } from '@/shared/lib/useFullscreen';
import { getRouteDocumentTitle, useDocumentTitle } from '@/shared/lib/useDocumentTitle';
import { AuthProvider, ProtectedRoute, useAuth } from '@/features/auth';
import { useWorkspaceTabs, WorkspaceTabsProvider } from '@/features/workspace';
import { ThemeProvider } from '@/features/theme';
import { isInstalledApp } from '@/shared/lib/androidApp';
import AndroidNavigation from './AndroidNavigation';
import WorkspaceFrame from './WorkspaceFrame';
import { DEVICE_MODE_PREFIX, deviceOwner, isDeviceOnly } from '@/shared/lib/deviceMode';
import {
  capabilityManifest,
  isCapabilityVisibleInNavigation,
  type CapabilityRoute,
} from './capabilityManifest.tsx';

const renderRoute = (route: CapabilityRoute, key: string, isProtected?: boolean) => {
  const element =
    route.element && isProtected ? <ProtectedRoute>{route.element}</ProtectedRoute> : route.element;

  if (route.index) {
    return <Route key={key} index element={element} />;
  }

  return (
    <Route key={key} path={route.path} element={element}>
      {route.children?.map((child, index) => renderRoute(child, `${key}.${index}`, isProtected))}
    </Route>
  );
};

const AppRoutes = () => {
  const location = useLocation();
  const local = isDeviceOnly();
  const localRoute = /^\/(?:$|blog(?:\/|$)|canvas(?:\/|$)|planner(?:\/|$)|library(?:\/|$)|settings(?:\/|$))/.test(location.pathname);
  useEffect(() => {
    const changed = (event: StorageEvent) => {
      if (event.key === null || event.key === `${DEVICE_MODE_PREFIX}${deviceOwner()}` || event.key === 'flownote_auth_user') {
        window.dispatchEvent(new Event('flownote-device-mode-changing'));
        window.location.replace('/settings');
      }
    };
    window.addEventListener('storage', changed);
    return () => window.removeEventListener('storage', changed);
  }, []);
  const { isFullscreen } = useFullscreen();
  const [titleFeature, titleDetail] = getRouteDocumentTitle(location.pathname);
  useDocumentTitle(titleFeature, titleDetail, 0);
  // 전체 화면(전체로 보기) 중에는 브라우저 UI와 함께 fot 헤더도 숨긴다.
  const shouldShowHeader = !isInstalledApp && !isFullscreen && !["/login", "/signup"].includes(location.pathname);
  const inWorkspace = /^\/(canvas|blog)(\/|$)/.test(location.pathname);
  const canvasEditor = /^\/canvas\/[^/]+$/.test(location.pathname);
  const { user } = useAuth();
  const activeTab = useWorkspaceTabs()?.tabs.find(tab => tab.path === location.pathname);
  const routes = <Routes>
    {capabilityManifest
      .filter((capability) => capability.enabled)
      .flatMap((capability) =>
        capability.routes.map((route, index) =>
          renderRoute(route, `${capability.id}.${index}`, capability.protected),
        ),
      )}
  </Routes>;

  return (
    <>
      {shouldShowHeader && !(inWorkspace && user) && <Header isCapabilityVisible={isCapabilityVisibleInNavigation} />}
      {local && canvasEditor && <Link to="/settings" className="device-mode-editor-badge">기기 전용 · 설정</Link>}
      {local && !localRoute ? <main className="p-6"><h1 className="text-xl font-bold">서버 연결이 필요한 기능입니다</h1><p className="my-3">기기 전용 모드에서는 이 기능을 사용할 수 없습니다.</p><Link to="/settings" className="underline">동기화 설정으로 이동</Link></main> : inWorkspace && user ? (
        <WorkspaceFrame activeTab={activeTab} fullscreen={isFullscreen} owner={user.id}>{routes}</WorkspaceFrame>
      ) : routes}
      {isInstalledApp && <AndroidNavigation key={location.pathname} />}
    </>
  );
};

function AccountRoutes() {
  const { user } = useAuth();
  return <WorkspaceTabsProvider key={user?.id ?? 'guest'}><AppRoutes /></WorkspaceTabsProvider>;
}

const App = () => {
  return (
    <div className='App'>
      <div className='w-full'>
        <BrowserRouter>
          <ThemeProvider>
            <AuthProvider>
              <AccountRoutes />
            </AuthProvider>
          </ThemeProvider>
        </BrowserRouter>
      </div>
    </div>
  );
};

export default App;
