import { useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuthStore } from '../store/useAuthStore';

export function AuthPage() {
  const token = useAuthStore((s) => s.token);
  const { login, register, demoLogin, loading, error, clearError } = useAuthStore();
  const navigate = useNavigate();
  const location = useLocation();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [studio, setStudio] = useState('');

  const from = (location.state as { from?: string } | null)?.from;
  const target = from && from !== '/' && from !== '/login' ? from : '/calculator';

  if (token) return <Navigate to={target} replace />;

  const go = () => navigate(target, { replace: true });

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      if (mode === 'login') await login(email, password);
      else await register({ email, password, studio_name: studio.trim() || undefined });
      go();
    } catch {
      /* ошибка в сторе */
    }
  };

  const onDemo = async () => {
    try {
      await demoLogin();
      go();
    } catch {
      /* ошибка в сторе */
    }
  };

  const switchMode = (m: 'login' | 'register') => {
    clearError();
    setMode(m);
  };

  return (
    <div className="grid-bg flex min-h-[100dvh] w-full items-center justify-center overflow-x-hidden p-4">
      <div className="panel w-full max-w-[360px]">
        <div className="px-4 py-3" style={{ borderBottom: '1px solid var(--border-default)' }}>
          <Link to="/" className="inline-block" title="На главную страницу">
            <div className="num text-sm font-semibold" style={{ color: 'var(--accent-primary)' }}>
              СМЕТА3D
            </div>
          </Link>
          <div className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
            Расчёт стоимости 3D-печати
          </div>
        </div>

        <div className="grid grid-cols-2" style={{ borderBottom: '1px solid var(--border-default)' }}>
          {(['login', 'register'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => switchMode(m)}
              className="cursor-pointer py-2 text-xs font-medium uppercase tracking-wider"
              style={{
                color: mode === m ? 'var(--text-primary)' : 'var(--text-secondary)',
                backgroundColor: mode === m ? 'var(--bg-input)' : 'transparent',
                borderBottom: `2px solid ${mode === m ? 'var(--accent-primary)' : 'transparent'}`,
              }}
            >
              {m === 'login' ? 'Вход' : 'Регистрация'}
            </button>
          ))}
        </div>

        <form onSubmit={onSubmit} className="flex flex-col gap-3 p-4">
          {mode === 'register' && (
            <div>
              <label className="label" htmlFor="studio">Название студии</label>
              <input id="studio" className="field" value={studio} maxLength={255} placeholder="Моя 3D-студия" onChange={(e) => setStudio(e.target.value)} />
            </div>
          )}
          <div>
            <label className="label" htmlFor="email">Эл. почта</label>
            <input id="email" type="email" autoComplete="email" required className="field" value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor="password">Пароль</label>
            <input
              id="password"
              type="password"
              required
              minLength={mode === 'register' ? 6 : 1}
              maxLength={72}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              className="field"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>

          {error && (
            <div className="px-2 py-1.5 text-xs" style={{ color: 'var(--status-error)', border: '1px solid var(--status-error)', borderRadius: 'var(--radius-sm)' }}>
              {error}
            </div>
          )}

          <button type="submit" disabled={loading} className="btn btn-primary">
            {loading ? 'Подождите...' : mode === 'login' ? 'Войти' : 'Создать аккаунт'}
          </button>
        </form>

        <div className="p-4 pt-0">
          <div className="mb-3 flex items-center gap-2 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
            <span className="h-px flex-1" style={{ backgroundColor: 'var(--border-default)' }} />
            ИЛИ
            <span className="h-px flex-1" style={{ backgroundColor: 'var(--border-default)' }} />
          </div>
          <button
            type="button"
            onClick={onDemo}
            disabled={loading}
            className="btn w-full"
            style={{ height: 40, borderColor: 'var(--accent-primary)', color: 'var(--accent-primary)', fontWeight: 600 }}
          >
            Демо-вход (тестовая студия)
          </button>
        </div>
      </div>
    </div>
  );
}
