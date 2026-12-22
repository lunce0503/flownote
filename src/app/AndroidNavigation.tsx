import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { LibraryIcon, PlannerIcon, WorkspaceIcon } from '@/shared/ui/featureIcons';
import { Grid2X2, House, Settings, Terminal, X } from 'lucide-react';
import { useAuth } from '@/features/auth';
import { useFullscreen } from '@/shared/lib/useFullscreen';
import { hasNativeTerminal, isDesktopApp, NATIVE_TERMINAL_PATH } from '@/shared/lib/androidApp';
import { capabilityManifest } from './capabilityManifest';
import './android-app.css';

const desktopSidebarQuery = '(min-width: 1000px)';

const primary = [
  { path: '/', label: '홈', icon: House },
  { path: '/canvas', label: '작업 공간', icon: WorkspaceIcon },
  { path: '/library', label: '책장', icon: LibraryIcon },
  { path: '/planner', label: '플래너', icon: PlannerIcon },
];
export default function AndroidNavigation() {
  const { pathname } = useLocation();
  const { isAuthenticated, logout } = useAuth();
  const { isFullscreen } = useFullscreen();
  const [menuOpen, setMenuOpen] = useState(false);
  const [desktopSidebar, setDesktopSidebar] = useState(() => isDesktopApp && window.matchMedia(desktopSidebarQuery).matches);
  const menuRef = useRef<HTMLElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const authPage = pathname === '/login' || pathname === '/signup';
  const editor = /^\/canvas\/[^/]+$/.test(pathname);
  const showNavigation = !authPage && !isFullscreen && (!editor || desktopSidebar);

  useEffect(() => {
    if (!isDesktopApp) return;
    const query = window.matchMedia(desktopSidebarQuery);
    const update = () => {
      setDesktopSidebar(query.matches);
      if (editor && !query.matches) setMenuOpen(false);
    };
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, [editor]);

  useEffect(() => {
    if (!menuOpen || !showNavigation) return;
    const previous = document.body.style.overflow;
    const menuButton = menuButtonRef.current;
    document.body.style.overflow = 'hidden';
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
      if (event.key !== 'Tab') return;
      const controls = menuRef.current?.querySelectorAll<HTMLElement>('a, button');
      if (!controls?.length) return;
      const first = controls[0], last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', close);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener('keydown', close);
      menuButton?.focus();
    };
  }, [menuOpen, showNavigation]);

  useEffect(() => {
    document.documentElement.dataset.appNavigation = showNavigation ? 'visible' : 'hidden';
  }, [showNavigation]);

  if (!isAuthenticated && !authPage) return <Navigate to="/login" replace />;
  if (!showNavigation) return null;

  return <>
    <nav className="android-navigation" aria-label="앱 기능">
        {primary.map(({ path, label, icon: Icon }) => <Link key={path} to={path}
          aria-current={(path === '/' ? pathname === '/' : (pathname.startsWith(path) || (path === '/canvas' && pathname.startsWith('/blog')))) ? 'page' : undefined}>
          <Icon size={21} aria-hidden="true" /><span>{label}</span>
        </Link>)}
        <button ref={menuButtonRef} type="button" aria-label="전체 기능" aria-expanded={menuOpen} onClick={() => setMenuOpen(true)}>
          <Grid2X2 size={21} aria-hidden="true" /><span>전체</span>
        </button>
    </nav>
    {menuOpen && <div className="android-menu-backdrop" onClick={() => setMenuOpen(false)}>
      <section ref={menuRef} className="android-menu" role="dialog" aria-modal="true" aria-labelledby="android-menu-title"
        onClick={event => event.stopPropagation()}>
        <div className="android-menu-heading"><h2 id="android-menu-title">전체 기능</h2>
          <button autoFocus data-android-menu-close type="button" aria-label="전체 기능 닫기" onClick={() => setMenuOpen(false)}><X size={22} /></button>
        </div>
        <div className="android-menu-grid">
          {capabilityManifest.filter(item => item.enabled && item.nav).map(item => {
            const path = item.routes.find(route => route.path && !route.path.includes(':'))?.path;
            const Icon = primary.find(entry => entry.path === path)?.icon ?? (item.id === 'settings' ? Settings : Grid2X2);
            return path ? <Link key={item.id} to={path} aria-current={pathname === path ? 'page' : undefined} onClick={() => setMenuOpen(false)}>
              <Icon size={20} aria-hidden="true" />
              <span>{item.label}{item.stage === 'development' && <small>개발 중</small>}</span>
            </Link> : null;
          })}
          {hasNativeTerminal && <a href={NATIVE_TERMINAL_PATH} onClick={() => setMenuOpen(false)}>
            <Terminal size={20} aria-hidden="true" /><span>원격 터미널</span>
          </a>}
        </div>
        <button type="button" className="android-logout" onClick={() => {
          void logout().then(() => setMenuOpen(false)).catch(() => window.alert("로그아웃하지 못했습니다. 다시 시도해주세요."));
        }}>로그아웃</button>
      </section>
    </div>}
  </>;
}
