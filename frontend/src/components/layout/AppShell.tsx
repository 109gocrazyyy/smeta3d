import { BarChart3, Box, Calculator, ClipboardList, LogOut } from 'lucide-react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuthStore } from '../../store/useAuthStore';

const NAV = [
  { to: '/calculator', label: 'Калькулятор', icon: Calculator, end: false },
  { to: '/orders', label: 'Заказы', icon: ClipboardList, end: false },
  { to: '/presets', label: 'Пресеты', icon: Box, end: false },
  { to: '/analytics', label: 'Аналитика', icon: BarChart3, end: false },
];

export function AppShell() {
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const navigate = useNavigate();

  const onLogout = () => {
    logout();
    navigate('/login', { replace: true });
  };
  const studio = user?.studio_name ?? 'Смета3D';

  return (
    <div className="flex h-[100dvh] w-full flex-col overflow-hidden md:flex-row" style={{ backgroundColor: 'var(--bg-base)' }}>
      {/* Десктопный сайдбар */}
      <aside
        className="hidden w-[200px] shrink-0 flex-col md:flex"
        style={{ backgroundColor: 'var(--bg-panel)', borderRight: '1px solid var(--border-default)' }}
      >
        <div className="px-3 py-3" style={{ borderBottom: '1px solid var(--border-default)' }}>
          <Link to="/" className="block" title="На главную страницу">
            <div className="num text-[13px] font-semibold tracking-tight" style={{ color: 'var(--accent-primary)' }}>
              СМЕТА3D
            </div>
            <div className="mt-0.5 truncate text-xs" style={{ color: 'var(--text-secondary)' }} title={studio}>
              {studio}
            </div>
          </Link>
        </div>
        <nav className="flex flex-1 flex-col gap-0.5 p-2">
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className="flex items-center gap-2 px-2 py-1.5 text-[13px]"
              style={({ isActive }) => ({
                borderRadius: 'var(--radius-sm)',
                color: isActive ? 'var(--text-primary)' : 'var(--text-secondary)',
                backgroundColor: isActive ? 'var(--bg-input)' : 'transparent',
                border: `1px solid ${isActive ? 'var(--border-default)' : 'transparent'}`,
              })}
            >
              <Icon size={15} />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="p-2" style={{ borderTop: '1px solid var(--border-default)' }}>
          <div className="truncate px-2 pb-1.5 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
            {user?.email}
          </div>
          <button type="button" onClick={onLogout} className="btn w-full justify-start">
            <LogOut size={14} />
            Выйти
          </button>
        </div>
      </aside>

      {/* Мобильная верхняя панель */}
      <header
        className="flex shrink-0 items-center justify-between px-3 md:hidden"
        style={{
          height: 44,
          paddingTop: 'env(safe-area-inset-top)',
          boxSizing: 'content-box',
          backgroundColor: 'var(--bg-panel)',
          borderBottom: '1px solid var(--border-default)',
        }}
      >
        <Link to="/" className="flex min-w-0 items-baseline gap-2" title="На главную страницу">
          <span className="num text-[13px] font-semibold" style={{ color: 'var(--accent-primary)' }}>
            СМЕТА3D
          </span>
          <span className="truncate text-xs" style={{ color: 'var(--text-secondary)' }}>
            {studio}
          </span>
        </Link>
        <button type="button" onClick={onLogout} aria-label="Выйти" className="cursor-pointer p-2" style={{ color: 'var(--text-secondary)' }}>
          <LogOut size={18} />
        </button>
      </header>

      <main className="min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto md:overflow-hidden">
        <Outlet />
      </main>

      {/* Мобильная нижняя навигация */}
      <nav
        className="grid shrink-0 grid-cols-4 md:hidden"
        style={{
          backgroundColor: 'var(--bg-panel)',
          borderTop: '1px solid var(--border-default)',
          paddingBottom: 'env(safe-area-inset-bottom)',
        }}
      >
        {NAV.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className="flex flex-col items-center gap-0.5 py-1.5 text-[10px]"
            style={({ isActive }) => ({
              color: isActive ? 'var(--accent-primary)' : 'var(--text-secondary)',
            })}
          >
            <Icon size={18} />
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
