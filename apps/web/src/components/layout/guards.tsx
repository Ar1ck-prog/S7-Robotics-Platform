import { Navigate, Outlet, useLocation } from 'react-router';
import { LogoMark } from '@/components/brand/Logo';
import { homeFor, useAuth } from '@/lib/auth';
import type { Role } from '@/lib/types';
import { tr } from '@/lib/i18n';

export function FullscreenLoader() {
  return (
    <div className="grid min-h-dvh place-items-center" role="status" aria-label={tr('Загрузка')}>
      <LogoMark className="h-10 animate-pulse" />
    </div>
  );
}

/** Frontend only hides what the role cannot use; the API enforces every rule. */
export function RequireAuth({ roles }: { roles?: Role[] }) {
  const { user, ready } = useAuth();
  const location = useLocation();
  if (!ready) return <FullscreenLoader />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  if (roles && !roles.includes(user.role)) return <Navigate to={homeFor(user.role)} replace />;
  return <Outlet />;
}

export function HomeRedirect() {
  const { user, ready } = useAuth();
  if (!ready) return <FullscreenLoader />;
  return <Navigate to={user ? homeFor(user.role) : '/login'} replace />;
}
