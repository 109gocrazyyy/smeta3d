import { useEffect } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuthStore } from '../../store/useAuthStore';

export function ProtectedRoute() {
  const token = useAuthStore((s) => s.token);
  const user = useAuthStore((s) => s.user);
  const ready = useAuthStore((s) => s.ready);
  const fetchMe = useAuthStore((s) => s.fetchMe);
  const location = useLocation();

  useEffect(() => {
    if (token && !user) void fetchMe();
  }, [token, user, fetchMe]);

  if (!token) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (!user && !ready) {
    return (
      <div className="flex h-dvh items-center justify-center num text-xs" style={{ color: 'var(--text-secondary)' }}>
        ЗАГРУЗКА...
      </div>
    );
  }
  return <Outlet />;
}
