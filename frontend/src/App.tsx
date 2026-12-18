import { useCallback, useEffect, useState } from 'react';
import { Activity, Database, RefreshCw, Server } from 'lucide-react';

interface HealthResponse {
  status?: string;
  db?: string;
  detail?: string;
}

type CheckState = 'loading' | 'ok' | 'degraded' | 'offline';

export function App() {
  const [state, setState] = useState<CheckState>('loading');
  const [backendStatus, setBackendStatus] = useState<string>('ПРОВЕРКА...');
  const [dbStatus, setDbStatus] = useState<string>('ПРОВЕРКА...');
  const [detail, setDetail] = useState<string | null>(null);
  const [checkedAt, setCheckedAt] = useState<string>('—');

  const checkHealth = useCallback(async () => {
    setState('loading');
    setBackendStatus('ПРОВЕРКА...');
    setDbStatus('ПРОВЕРКА...');
    setDetail(null);

    try {
      const response = await fetch('/api/v1/health');
      const data: HealthResponse = await response.json();
      const now = new Date().toLocaleTimeString('ru-RU', { hour12: false });
      setCheckedAt(now);

      if (response.ok && data.status === 'ok' && data.db === 'connected') {
        setState('ok');
        setBackendStatus('ONLINE');
        setDbStatus('CONNECTED');
      } else {
        setState('degraded');
        setBackendStatus('ONLINE');
        setDbStatus(data.db === 'disconnected' ? 'DISCONNECTED' : 'ERROR');
        setDetail(data.detail ?? 'База данных недоступна');
      }
    } catch {
      const now = new Date().toLocaleTimeString('ru-RU', { hour12: false });
      setCheckedAt(now);
      setState('offline');
      setBackendStatus('OFFLINE');
      setDbStatus('UNKNOWN');
      setDetail('Сервер API недоступен (ожидается запуск на порту 8000)');
    }
  }, []);

  useEffect(() => {
    void checkHealth();
  }, [checkHealth]);

  const indicatorColor =
    state === 'ok'
      ? 'var(--status-ok)'
      : state === 'loading'
        ? 'var(--accent-primary)'
        : state === 'degraded'
          ? 'var(--status-warning)'
          : 'var(--status-error)';

  return (
    <div
      className="min-h-screen flex items-center justify-center p-6"
      style={{ backgroundColor: 'var(--bg-base)', color: 'var(--text-primary)' }}
    >
      <div
        className="w-full max-w-lg p-6"
        style={{
          backgroundColor: 'var(--bg-panel)',
          border: '1px solid var(--border-default)',
          borderRadius: 'var(--radius-md)',
        }}
      >
        <div
          className="flex items-center justify-between pb-4 mb-4"
          style={{ borderBottom: '1px solid var(--border-default)' }}
        >
          <div className="flex items-center gap-2.5">
            <Activity size={18} style={{ color: 'var(--accent-primary)' }} />
            <h1 className="text-base font-semibold tracking-tight">Смета3D v2.0</h1>
          </div>
          <span
            className="font-mono-tabular text-xs px-2 py-0.5"
            style={{
              backgroundColor: 'var(--bg-input)',
              border: '1px solid var(--border-default)',
              borderRadius: 'var(--radius-sm)',
              color: 'var(--text-secondary)',
            }}
          >
            CAD / STEP 01
          </span>
        </div>

        <p className="text-sm mb-5" style={{ color: 'var(--text-secondary)' }}>
          Каркас инженерного приложения развёрнут. Телеметрия подключения к сервисам:
        </p>

        <div className="space-y-2.5 mb-5">
          <div
            className="flex items-center justify-between px-3 py-2.5"
            style={{
              backgroundColor: 'var(--bg-input)',
              border: '1px solid var(--border-default)',
              borderRadius: 'var(--radius-sm)',
            }}
          >
            <div className="flex items-center gap-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
              <Server size={14} />
              <span>BACKEND API</span>
            </div>
            <div className="flex items-center gap-2 font-mono-tabular text-xs font-medium">
              <span
                className="inline-block w-2 h-2"
                style={{
                  backgroundColor: state === 'offline' ? 'var(--status-error)' : state === 'loading' ? 'var(--accent-primary)' : 'var(--status-ok)',
                  borderRadius: '2px',
                }}
              />
              <span>{backendStatus}</span>
            </div>
          </div>

          <div
            className="flex items-center justify-between px-3 py-2.5"
            style={{
              backgroundColor: 'var(--bg-input)',
              border: '1px solid var(--border-default)',
              borderRadius: 'var(--radius-sm)',
            }}
          >
            <div className="flex items-center gap-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
              <Database size={14} />
              <span>POSTGRESQL</span>
            </div>
            <div className="flex items-center gap-2 font-mono-tabular text-xs font-medium">
              <span
                className="inline-block w-2 h-2"
                style={{
                  backgroundColor: indicatorColor,
                  borderRadius: '2px',
                }}
              />
              <span>{dbStatus}</span>
            </div>
          </div>
        </div>

        {detail && (
          <div
            className="mb-5 px-3 py-2 text-xs font-mono-tabular"
            style={{
              backgroundColor: 'var(--bg-input)',
              border: '1px solid var(--border-default)',
              borderRadius: 'var(--radius-sm)',
              color: state === 'degraded' ? 'var(--status-warning)' : 'var(--status-error)',
            }}
          >
            {detail}
          </div>
        )}

        <div
          className="flex items-center justify-between pt-4"
          style={{ borderTop: '1px solid var(--border-default)' }}
        >
          <span className="font-mono-tabular text-xs" style={{ color: 'var(--text-secondary)' }}>
            ПРОВЕРКА: {checkedAt}
          </span>
          <button
            type="button"
            onClick={() => void checkHealth()}
            disabled={state === 'loading'}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium cursor-pointer disabled:opacity-50"
            style={{
              backgroundColor: 'var(--bg-input)',
              border: '1px solid var(--border-default)',
              borderRadius: 'var(--radius-sm)',
              color: 'var(--text-primary)',
            }}
          >
            <RefreshCw size={13} className={state === 'loading' ? 'animate-spin' : ''} />
            <span>Обновить</span>
          </button>
        </div>
      </div>
    </div>
  );
}

export default App;
