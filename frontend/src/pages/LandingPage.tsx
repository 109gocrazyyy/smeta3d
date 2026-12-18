import {
  ArrowRight,
  BarChart3,
  Box,
  Calculator,
  ClipboardList,
  FileText,
  Loader2,
  LogIn,
  Play,
  Upload,
} from 'lucide-react';
import { lazy, Suspense, useEffect, useRef, useState, type DragEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { BentoSection } from '../components/landing/BentoSection';
import { api, API_DOCS_URL } from '../lib/api';
import { useAuthStore } from '../store/useAuthStore';
import { useCalculatorStore } from '../store/useCalculatorStore';
import type { HealthV1Response, PublicStatsResponse } from '../types/api';

const ShowcaseSection = lazy(() =>
  import('../components/landing/ShowcaseSection').then((m) => ({ default: m.ShowcaseSection })),
);

const ACCEPT_ATTR = '.stl,.3mf,model/stl,model/3mf,application/vnd.ms-package.3dmanufacturing-3dmodel+xml';
const MAX_FILE_BYTES = 300 * 1024 * 1024;

function isSupportedMeshFile(file: File): boolean {
  const lower = file.name.toLowerCase();
  return lower.endsWith('.stl') || lower.endsWith('.3mf');
}

function ShowcaseFallback() {
  return (
    <section id="showcase" className="panel overflow-hidden">
      <div className="section-title">01 · Интерактивная витрина 3D-кейсов и Live-смета</div>
      <div className="grid-bg flex h-[420px] items-center justify-center">
        <div className="panel num px-3 py-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
          Загрузка 3D-витрины и инженерных моделей...
        </div>
      </div>
    </section>
  );
}

export function LandingPage() {
  const navigate = useNavigate();
  const token = useAuthStore((s) => s.token);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dragDepthRef = useRef(0);

  const [stats, setStats] = useState<PublicStatsResponse | null>(null);
  const [health, setHealth] = useState<HealthV1Response | null>(null);
  const [healthState, setHealthState] = useState<'loading' | 'online' | 'offline'>('loading');
  const [latencyMs, setLatencyMs] = useState<number | null>(null);

  const [demoBusy, setDemoBusy] = useState(false);
  const [demoError, setDemoError] = useState<string | null>(null);

  const [dragActive, setDragActive] = useState(false);
  const [dropBusy, setDropBusy] = useState(false);
  const [dropError, setDropError] = useState<string | null>(null);

  const [sampleQuoteBusy, setSampleQuoteBusy] = useState(false);

  // Тихий прогрев облачного бэкенда и загрузка живой статистики из PostgreSQL
  useEffect(() => {
    const ctrl = new AbortController();
    const t0 = performance.now();

    void api.public
      .health(ctrl.signal)
      .then((res) => {
        setHealth(res);
        setLatencyMs(Math.max(1, Math.round(performance.now() - t0)));
        setHealthState(res.status === 'ok' ? 'online' : 'offline');
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setHealthState('offline');
      });

    void api.public
      .stats(ctrl.signal)
      .then((res) => setStats(res))
      .catch(() => {
        /* тихо игнорируем при оффлайне; метрики покажут прочерк */
      });

    return () => ctrl.abort();
  }, []);

  const handleDemoStudio = async () => {
    if (demoBusy) return;
    setDemoBusy(true);
    setDemoError(null);
    try {
      await useAuthStore.getState().demoLogin();
      navigate('/calculator');
    } catch {
      setDemoError('Не удалось подключиться к демо-студии. Проверьте доступность API.');
    } finally {
      setDemoBusy(false);
    }
  };

  const handleFileHandoff = async (file: File) => {
    setDropError(null);
    if (!isSupportedMeshFile(file)) {
      setDropError('Неподдерживаемый формат. Загрузите файл .stl или .3mf.');
      return;
    }
    if (file.size === 0) {
      setDropError('Выбранный файл пуст.');
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setDropError('Файл превышает ограничение 300 МБ.');
      return;
    }

    setDropBusy(true);
    try {
      const calc = useCalculatorStore.getState();
      calc.setPendingPresetModelId(null);
      calc.setPendingFile(file);

      if (!useAuthStore.getState().token) {
        await useAuthStore.getState().demoLogin();
      }
      navigate('/calculator');
    } catch {
      useCalculatorStore.getState().setPendingFile(null);
      setDropError('Не удалось войти в демо-студию для открытия файла.');
    } finally {
      setDropBusy(false);
    }
  };

  const handleOpenSampleQuote = async () => {
    if (sampleQuoteBusy) return;
    if (stats?.sample_quote_slug) {
      navigate(`/q/${stats.sample_quote_slug}`);
      return;
    }
    // Если БД была пустой до первого сида — инициализируем демо и получаем реальный слаг
    setSampleQuoteBusy(true);
    try {
      await useAuthStore.getState().demoLogin();
      const fresh = await api.public.stats();
      setStats(fresh);
      navigate(`/q/${fresh.sample_quote_slug ?? 'sm3d01corp'}`);
    } catch {
      navigate('/q/sm3d01corp');
    } finally {
      setSampleQuoteBusy(false);
    }
  };

  const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer.types).includes('Files');
  const onDragEnter = (e: DragEvent<HTMLDivElement>) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    dragDepthRef.current++;
    setDragActive(true);
  };
  const onDragOver = (e: DragEvent<HTMLDivElement>) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };
  const onDragLeave = (e: DragEvent<HTMLDivElement>) => {
    if (!hasFiles(e)) return;
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setDragActive(false);
  };
  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    dragDepthRef.current = 0;
    setDragActive(false);
    const files = Array.from(e.dataTransfer.files);
    const picked = files.find(isSupportedMeshFile) ?? files[0];
    if (picked) void handleFileHandoff(picked);
  };

  const dbConnected = healthState === 'online' && health?.db === 'connected';

  return (
    <div className="min-h-[100dvh] w-full overflow-x-hidden" style={{ backgroundColor: 'var(--bg-base)' }}>
      {/* Закреплённая инженерная шапка (без blur/градиентов) */}
      <header
        className="sticky top-0 z-30 w-full"
        style={{
          backgroundColor: 'var(--bg-panel)',
          borderBottom: '1px solid var(--border-default)',
          paddingTop: 'env(safe-area-inset-top)',
        }}
      >
        <div className="mx-auto flex h-12 max-w-[1360px] items-center justify-between gap-3 px-3 sm:px-4">
          <div className="flex items-center gap-4">
            <Link to="/" className="flex items-center gap-2">
              <span className="num text-[13px] font-semibold tracking-tight" style={{ color: 'var(--accent-primary)' }}>
                СМЕТА3D
              </span>
              <span
                className="num px-1.5 py-0.5 text-[10px]"
                style={{
                  border: '1px solid var(--border-default)',
                  borderRadius: 2,
                  color: 'var(--text-secondary)',
                }}
              >
                v2.0
              </span>
            </Link>

            <nav className="hidden items-center gap-1 md:flex" aria-label="Разделы системы">
              <a
                href="#showcase"
                className="px-2 py-1 text-xs"
                style={{ color: 'var(--text-secondary)' }}
              >
                Витрина
              </a>
              <Link to="/calculator" className="px-2 py-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
                Калькулятор
              </Link>
              <Link to="/orders" className="px-2 py-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
                CRM
              </Link>
              <Link to="/presets" className="px-2 py-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
                Пресеты
              </Link>
              <Link to="/analytics" className="px-2 py-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
                Аналитика
              </Link>
            </nav>
          </div>

          <div className="flex items-center gap-2">
            <Link to={token ? '/calculator' : '/login'} className="btn">
              <LogIn size={13} />
              <span>{token ? 'Кабинет' : 'Войти'}</span>
            </Link>
            <button
              type="button"
              disabled={demoBusy}
              onClick={() => void handleDemoStudio()}
              className="btn btn-primary"
            >
              {demoBusy ? <Loader2 size={13} className="animate-spin" /> : <Play size={13} />}
              <span>Демо-студия</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto flex max-w-[1360px] flex-col gap-3 px-3 py-3 sm:px-4 sm:py-4">
        {/* HERO-ЭКРАН: плотные 2 колонки на десктопе */}
        <section className="panel overflow-hidden">
          <div className="grid grid-cols-1 lg:grid-cols-12">
            {/* Левая колонка: заголовок, описание, CTA, живые метрики БД */}
            <div className="flex flex-col justify-between lg:col-span-7 lg:border-r lg:border-[var(--border-default)]">
              <div className="p-4 sm:p-5">
                <div className="num inline-flex items-center gap-2 text-[10px] uppercase tracking-wider" style={{ color: 'var(--accent-primary)' }}>
                  <span>ИНЖЕНЕРНЫЙ ВЕБ-СЛАЙСЕР · FDM 3D-ПЕЧАТЬ</span>
                  <span style={{ color: 'var(--border-default)' }}>|</span>
                  <span style={{ color: 'var(--text-secondary)' }}>STL / 3MF · CRM · PDF</span>
                </div>

                <h1 className="mt-2.5 text-xl font-semibold leading-tight tracking-tight sm:text-2xl lg:text-[28px]">
                  Расчёт себестоимости 3D-печати по геометрии STL и 3MF
                </h1>

                <p className="mt-2.5 max-w-2xl text-xs leading-relaxed sm:text-[13px]" style={{ color: 'var(--text-secondary)' }}>
                  Веб-анализ треугольных мешей в браузере без серверного слайсера: точный объём знаковых
                  тетраэдров, нависания &gt;45° и автоматический учёт поддержек, раскладка тиража на PEI-столе,
                  CRM заказов с неизменяемыми снимками расчётов и публичные клиентские сметы.
                </p>

                {demoError && (
                  <div
                    className="mt-3 px-2.5 py-1.5 text-xs"
                    style={{
                      color: 'var(--status-error)',
                      border: '1px solid var(--status-error)',
                      borderRadius: 'var(--radius-sm)',
                    }}
                  >
                    {demoError}
                  </div>
                )}

                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <Link to="/calculator" className="btn btn-primary">
                    <Calculator size={14} />
                    <span>Открыть калькулятор</span>
                    <ArrowRight size={14} />
                  </Link>

                  <button
                    type="button"
                    disabled={demoBusy}
                    onClick={() => void handleDemoStudio()}
                    className="btn"
                    style={{ borderColor: 'var(--accent-primary)', color: 'var(--accent-primary)' }}
                  >
                    {demoBusy ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} />}
                    <span>Демо-студия</span>
                  </button>

                  <a href="#showcase" className="btn">
                    <span>Витрина 3D-моделей</span>
                  </a>
                </div>
              </div>

              {/* Живая строка метрик из /api/v1/public/stats и /api/v1/health */}
              <div
                className="grid grid-cols-2 sm:grid-cols-4"
                style={{
                  gap: 1,
                  backgroundColor: 'var(--border-default)',
                  borderTop: '1px solid var(--border-default)',
                }}
              >
                <div className="px-3.5 py-2.5" style={{ backgroundColor: 'var(--bg-base)' }}>
                  <div className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
                    Заказов в БД
                  </div>
                  <div className="num mt-0.5 text-sm font-semibold">
                    {stats ? stats.total_orders.toLocaleString('ru-RU') : '—'}
                  </div>
                </div>

                <div className="px-3.5 py-2.5" style={{ backgroundColor: 'var(--bg-base)' }}>
                  <div className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
                    Принтеров
                  </div>
                  <div className="num mt-0.5 text-sm font-semibold">
                    {stats ? stats.total_printers.toLocaleString('ru-RU') : '—'}
                  </div>
                </div>

                <div className="px-3.5 py-2.5" style={{ backgroundColor: 'var(--bg-base)' }}>
                  <div className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
                    Филаментов
                  </div>
                  <div className="num mt-0.5 text-sm font-semibold">
                    {stats ? stats.total_filaments.toLocaleString('ru-RU') : '—'}
                  </div>
                </div>

                <div className="px-3.5 py-2.5" style={{ backgroundColor: 'var(--bg-base)' }}>
                  <div className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
                    PostgreSQL
                  </div>
                  <div className="num mt-0.5 flex items-center gap-1.5 text-xs font-semibold">
                    <span
                      className="inline-block h-2 w-2 shrink-0"
                      style={{
                        backgroundColor: dbConnected
                          ? 'var(--status-ok)'
                          : healthState === 'loading'
                            ? 'var(--status-warning)'
                            : 'var(--status-error)',
                      }}
                    />
                    <span
                      style={{
                        color: dbConnected
                          ? 'var(--status-ok)'
                          : healthState === 'loading'
                            ? 'var(--status-warning)'
                            : 'var(--status-error)',
                      }}
                    >
                      {dbConnected
                        ? `ОНЛАЙН${latencyMs != null ? ` · ${latencyMs} мс` : ''}`
                        : healthState === 'loading'
                          ? 'ПРОГРЕВ...'
                          : 'ОФЛАЙН'}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Правая колонка: интерактивная CAD Dropzone для .stl / .3mf */}
            <div
              className="grid-bg relative flex flex-col justify-between p-4 sm:p-5 lg:col-span-5"
              onDragEnter={onDragEnter}
              onDragOver={onDragOver}
              onDragLeave={onDragLeave}
              onDrop={onDrop}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept={ACCEPT_ATTR}
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) void handleFileHandoff(f);
                }}
              />

              <div
                onClick={() => !dropBusy && fileInputRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if ((e.key === 'Enter' || e.key === ' ') && !dropBusy) {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
                className="relative flex flex-1 cursor-pointer flex-col items-center justify-center p-5 text-center transition-colors"
                style={{
                  minHeight: 224,
                  backgroundColor: dragActive ? 'rgba(59, 130, 246, 0.08)' : 'rgba(17, 20, 26, 0.88)',
                  border: `1px dashed ${dragActive ? 'var(--accent-primary)' : '#3a4150'}`,
                  borderRadius: 'var(--radius-sm)',
                }}
              >
                {/* CAD-метки в углах */}
                <span className="num pointer-events-none absolute left-2 top-1.5 text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                  + X:0 Y:0
                </span>
                <span className="num pointer-events-none absolute right-2 top-1.5 text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                  STL · 3MF
                </span>

                <div
                  className="flex h-10 w-10 items-center justify-center"
                  style={{
                    backgroundColor: 'var(--bg-input)',
                    border: `1px solid ${dragActive ? 'var(--accent-primary)' : 'var(--border-default)'}`,
                    borderRadius: 'var(--radius-sm)',
                    color: 'var(--accent-primary)',
                  }}
                >
                  {dropBusy ? <Loader2 size={18} className="animate-spin" /> : <Upload size={18} />}
                </div>

                <div className="mt-3 text-sm font-semibold">
                  {dropBusy
                    ? 'Подготовка 3D-калькулятора...'
                    : dragActive
                      ? 'Отпустите файл для расчёта'
                      : 'Перетащите .STL или .3MF модель'}
                </div>

                <div className="mt-1 max-w-xs text-xs" style={{ color: 'var(--text-secondary)' }}>
                  Мгновенный перенос на PEI-стол калькулятора с расчётом объёма, нависаний и себестоимости.
                </div>

                <div className="mt-3 flex items-center gap-2">
                  <span
                    className="btn pointer-events-none"
                    style={{ borderColor: 'var(--accent-primary)', color: 'var(--text-primary)' }}
                  >
                    Выбрать файл с диска
                  </span>
                </div>

                <div className="num mt-3 text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                  ASCII / Binary STL · 3MF · до 300 МБ · авто-вход в демо-студию
                </div>
              </div>

              {dropError && (
                <div
                  className="mt-2.5 px-2.5 py-1.5 text-xs"
                  role="alert"
                  style={{
                    backgroundColor: 'var(--bg-panel)',
                    color: 'var(--status-error)',
                    border: '1px solid var(--status-error)',
                    borderRadius: 'var(--radius-sm)',
                  }}
                >
                  {dropError}
                </div>
              )}
            </div>
          </div>
        </section>

        {/* СЕКЦИЯ 01: Интерактивная витрина 3D-кейсов и Live-смета */}
        <Suspense fallback={<ShowcaseFallback />}>
          <ShowcaseSection />
        </Suspense>

        {/* СЕКЦИЯ 02: Инженерный Bento-блок */}
        <BentoSection
          stats={stats}
          health={health}
          healthState={healthState}
          latencyMs={latencyMs}
          openingSampleQuote={sampleQuoteBusy}
          onOpenSampleQuote={() => void handleOpenSampleQuote()}
        />

        {/* СЕКЦИЯ 03: Нижний навигационный хаб по всем 5 модулям */}
        <section className="panel overflow-hidden">
          <div className="section-title">03 · Навигация по модулям «Смета3D»</div>
          <div
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5"
            style={{ gap: 1, backgroundColor: 'var(--border-default)' }}
          >
            <Link
              to="/calculator"
              className="flex flex-col justify-between gap-2 p-3 transition-colors hover:bg-[var(--bg-input)]"
              style={{ backgroundColor: 'var(--bg-panel)' }}
            >
              <div className="flex items-center justify-between">
                <span className="num text-[10px]" style={{ color: 'var(--accent-primary)' }}>
                  01
                </span>
                <Calculator size={14} style={{ color: 'var(--text-secondary)' }} />
              </div>
              <div>
                <div className="text-xs font-semibold">3D-Калькулятор</div>
                <div className="mt-0.5 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  PEI-стол, срез слоёв, тираж и нависания
                </div>
              </div>
            </Link>

            <Link
              to="/orders"
              className="flex flex-col justify-between gap-2 p-3 transition-colors hover:bg-[var(--bg-input)]"
              style={{ backgroundColor: 'var(--bg-panel)' }}
            >
              <div className="flex items-center justify-between">
                <span className="num text-[10px]" style={{ color: 'var(--accent-primary)' }}>
                  02
                </span>
                <ClipboardList size={14} style={{ color: 'var(--text-secondary)' }} />
              </div>
              <div>
                <div className="text-xs font-semibold">CRM заказов</div>
                <div className="mt-0.5 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  Статусы, поиск, JSONB-снимки и PDF/CSV
                </div>
              </div>
            </Link>

            <Link
              to="/presets"
              className="flex flex-col justify-between gap-2 p-3 transition-colors hover:bg-[var(--bg-input)]"
              style={{ backgroundColor: 'var(--bg-panel)' }}
            >
              <div className="flex items-center justify-between">
                <span className="num text-[10px]" style={{ color: 'var(--accent-primary)' }}>
                  03
                </span>
                <Box size={14} style={{ color: 'var(--text-secondary)' }} />
              </div>
              <div>
                <div className="text-xs font-semibold">База пресетов</div>
                <div className="mt-0.5 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  Парк принтеров, филаменты и тарифы
                </div>
              </div>
            </Link>

            <Link
              to="/analytics"
              className="flex flex-col justify-between gap-2 p-3 transition-colors hover:bg-[var(--bg-input)]"
              style={{ backgroundColor: 'var(--bg-panel)' }}
            >
              <div className="flex items-center justify-between">
                <span className="num text-[10px]" style={{ color: 'var(--accent-primary)' }}>
                  04
                </span>
                <BarChart3 size={14} style={{ color: 'var(--text-secondary)' }} />
              </div>
              <div>
                <div className="text-xs font-semibold">Аналитика</div>
                <div className="mt-0.5 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  Выручка, прибыль, маржа и расход кг
                </div>
              </div>
            </Link>

            <button
              type="button"
              onClick={() => void handleOpenSampleQuote()}
              disabled={sampleQuoteBusy}
              className="flex cursor-pointer flex-col justify-between gap-2 p-3 text-left transition-colors hover:bg-[var(--bg-input)]"
              style={{ backgroundColor: 'var(--bg-panel)' }}
            >
              <div className="flex items-center justify-between">
                <span className="num text-[10px]" style={{ color: 'var(--accent-primary)' }}>
                  05
                </span>
                <FileText size={14} style={{ color: 'var(--text-secondary)' }} />
              </div>
              <div>
                <div className="text-xs font-semibold">Публичная смета</div>
                <div className="num mt-0.5 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  /q/{stats?.sample_quote_slug ?? 'пример'} · без авторизации
                </div>
              </div>
            </button>
          </div>
        </section>
      </main>

      {/* Компактный инженерный футер */}
      <footer
        className="mt-2 w-full"
        style={{
          backgroundColor: 'var(--bg-panel)',
          borderTop: '1px solid var(--border-default)',
          paddingBottom: 'env(safe-area-inset-bottom)',
        }}
      >
        <div className="mx-auto flex max-w-[1360px] flex-wrap items-center justify-between gap-2 px-3 py-3 text-[11px] sm:px-4" style={{ color: 'var(--text-secondary)' }}>
          <div className="flex items-center gap-2">
            <span className="num font-semibold" style={{ color: 'var(--text-primary)' }}>
              СМЕТА3D v2.0
            </span>
            <span>·</span>
            <span>Инженерный расчёт 3D-печати</span>
          </div>
          <div className="num flex flex-wrap items-center gap-3">
            <span>React 19 · Three.js · FastAPI · PostgreSQL 16</span>
            <a
              href={API_DOCS_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="underline"
              style={{ color: 'var(--text-primary)' }}
            >
              API /docs
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
