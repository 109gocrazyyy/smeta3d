import {
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  Box,
  Calculator,
  ClipboardList,
  Layers,
  Loader2,
  Play,
  Sliders,
  Upload,
} from 'lucide-react';
import { lazy, Suspense, useEffect, useRef, useState, type DragEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { BentoSection } from '../components/landing/BentoSection';
import { LandingNavbar } from '../components/landing/LandingNavbar';
import { Reveal } from '../components/landing/Reveal';
import '../components/landing/landing.css';
import { api, API_DOCS_URL } from '../lib/api';
import { useAuthStore } from '../store/useAuthStore';
import { useCalculatorStore } from '../store/useCalculatorStore';
import type { HealthV1Response, PublicStatsResponse } from '../types/api';

const ShowcaseSection = lazy(() =>
  import('../components/landing/ShowcaseSection').then((m) => ({ default: m.ShowcaseSection })),
);

const ACCEPT_ATTR =
  '.stl,.3mf,model/stl,model/3mf,application/vnd.ms-package.3dmanufacturing-3dmodel+xml';
const MAX_FILE_BYTES = 300 * 1024 * 1024;

function isSupportedMeshFile(file: File): boolean {
  const lower = file.name.toLowerCase();
  return lower.endsWith('.stl') || lower.endsWith('.3mf');
}

function ShowcaseFallback() {
  return (
    <section
      id="showcase"
      className="lp-anchor mx-auto w-full max-w-[1280px] px-4 py-20 sm:px-6 sm:py-28 lg:px-8"
    >
      <div className="lp-surface lp-podium-backdrop flex h-[480px] items-center justify-center rounded-[24px]">
        <div className="num flex items-center gap-2 rounded-full border border-white/10 bg-black/50 px-4 py-2 text-xs text-[#86868B] backdrop-blur-md">
          <Loader2 size={14} className="animate-spin text-[#3B82F6]" />
          <span>Загрузка студийной 3D-витрины...</span>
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
        /* при оффлайне метрики спокойно отображают прочерк */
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

  const apiOnline = healthState === 'online' && health?.db === 'connected';

  return (
    <div className="landing-root min-h-[100dvh] w-full">
      {/* 1. Закреплённая Apple-шапка */}
      <LandingNavbar
        isAuthenticated={Boolean(token)}
        demoBusy={demoBusy}
        onDemoStudio={() => void handleDemoStudio()}
      />

      <main>
        {/* 2. Кинематографичный Hero-экран на полную высоту */}
        <section className="lp-hero-glow relative flex min-h-[88dvh] flex-col justify-center px-4 pb-16 pt-28 sm:px-6 sm:pb-20 sm:pt-36 lg:px-8">
          <div className="mx-auto flex w-full max-w-[1040px] flex-col items-center text-center">
            {/* Сдержанный инженерный шильдик */}
            <div className="num inline-flex items-center gap-2 rounded-full border border-white/[0.1] bg-white/[0.04] px-3.5 py-1 text-[11px] font-medium tracking-[0.06em] text-[#A1A1AA]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#3B82F6]" />
              <span>ИНЖЕНЕРНЫЙ ВЕБ-СЛАЙСЕР · FDM 3D-ПЕЧАТЬ</span>
            </div>

            {/* Крупный дисплейный заголовок с титановым градиентом */}
            <h1 className="lp-display-gradient mt-6 max-w-4xl text-4xl font-semibold leading-[1.03] tracking-[-0.04em] sm:text-6xl lg:text-7xl">
              Точная смета 3D-печати.
              <br />
              Из STL за секунду.
            </h1>

            {/* Лаконичный подзаголовок в 2 строки */}
            <p className="mt-6 max-w-2xl text-[15px] leading-relaxed text-[#86868B] sm:text-[18px] sm:leading-[1.55]">
              Анализ треугольных мешей и нависаний в браузере, расчёт себестоимости партии, CRM
              заказов и публичные клиентские сметы — в одной быстрой студии.
            </p>

            {demoError && (
              <div
                role="alert"
                className="mt-5 rounded-full border border-red-500/35 bg-red-500/10 px-4 py-1.5 text-xs text-red-300"
              >
                {demoError}
              </div>
            )}

            {/* Две чистые pill-кнопки CTA */}
            <div className="mt-8 flex flex-wrap items-center justify-center gap-3 sm:mt-9">
              <Link
                to="/calculator"
                className="group inline-flex h-12 items-center justify-center gap-2 rounded-full bg-[#3B82F6] px-6 text-[14px] font-semibold text-white shadow-[0_10px_34px_rgba(59,130,246,0.34)] transition-all hover:bg-[#2563EB] active:scale-[0.98] sm:px-7 sm:text-[15px]"
              >
                <span>Открыть калькулятор</span>
                <ArrowRight
                  size={16}
                  className="transition-transform group-hover:translate-x-0.5"
                />
              </Link>

              <button
                type="button"
                disabled={demoBusy}
                onClick={() => void handleDemoStudio()}
                className="inline-flex h-12 cursor-pointer items-center justify-center gap-2 rounded-full border border-white/[0.16] bg-white/[0.06] px-6 text-[14px] font-medium text-[#F5F5F7] backdrop-blur-md transition-all hover:border-white/[0.28] hover:bg-white/[0.11] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60 sm:px-7 sm:text-[15px]"
              >
                {demoBusy ? (
                  <Loader2 size={15} className="animate-spin" />
                ) : (
                  <Play size={14} className="fill-current" />
                )}
                <span>Запустить демо</span>
              </button>
            </div>

            {/* Интерактивный аппаратный Drop-модуль для .STL / .3MF */}
            <div
              className="mt-10 w-full max-w-[780px] sm:mt-12"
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
                className={`lp-drop-module group relative cursor-pointer rounded-[22px] p-4 text-left sm:p-5 ${
                  dragActive ? 'lp-drop-module-active' : ''
                }`}
              >
                {/* Внутренняя пунктирная рамка аппаратного сканера */}
                <div
                  className="flex flex-col items-center justify-between gap-4 rounded-[16px] border border-dashed px-4 py-5 transition-colors sm:flex-row sm:px-6 sm:py-5"
                  style={{
                    borderColor: dragActive
                      ? 'rgba(59, 130, 246, 0.7)'
                      : 'rgba(255, 255, 255, 0.12)',
                  }}
                >
                  <div className="flex flex-col items-center gap-3.5 text-center sm:flex-row sm:text-left">
                    <div
                      className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[14px] border transition-all duration-200 group-hover:border-[#3B82F6]/50"
                      style={{
                        backgroundColor: dragActive
                          ? 'rgba(59, 130, 246, 0.18)'
                          : 'rgba(255, 255, 255, 0.04)',
                        borderColor: dragActive
                          ? 'rgba(59, 130, 246, 0.6)'
                          : 'rgba(255, 255, 255, 0.1)',
                        color: '#3B82F6',
                      }}
                    >
                      {dropBusy ? (
                        <Loader2 size={22} className="animate-spin" />
                      ) : dragActive ? (
                        <Upload size={22} />
                      ) : (
                        <Box size={22} />
                      )}
                    </div>

                    <div>
                      <div className="text-[14px] font-medium text-[#F5F5F7] sm:text-[15px]">
                        {dropBusy
                          ? 'Подготавливаем 3D-калькулятор и расчёт...'
                          : dragActive
                            ? 'Отпустите файл для мгновенного расчёта'
                            : 'Перетащите .STL или .3MF — расчёт геометрии и сметы за секунду'}
                      </div>
                      <div className="num mt-1 text-[11px] text-[#86868B]">
                        ASCII / Binary STL · 3MF · до 300 МБ · мгновенный вход в демо-студию
                      </div>
                    </div>
                  </div>

                  <span className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-white/[0.14] bg-white/[0.05] px-4 text-[12px] font-medium text-[#F5F5F7] transition-colors group-hover:border-[#3B82F6]/60 group-hover:bg-[#3B82F6]/15">
                    <span>Выбрать файл</span>
                  </span>
                </div>
              </div>

              {dropError && (
                <div
                  role="alert"
                  className="mt-3 rounded-[12px] border border-red-500/35 bg-red-500/10 px-4 py-2 text-center text-xs text-red-300"
                >
                  {dropError}
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Спокойная полоса живой телеметрии из /api/v1/public/stats */}
        <section
          aria-label="Живая телеметрия платформы"
          className="border-y border-white/[0.08] bg-[#08090C]/90"
        >
          <div className="mx-auto grid max-w-[1280px] grid-cols-2 gap-y-4 px-4 py-4 sm:px-6 md:grid-cols-4 lg:px-8">
            <div className="flex flex-col gap-0.5 md:border-r md:border-white/[0.06] md:pr-6">
              <span className="text-[11px] text-[#6E6E73]">Заказов в PostgreSQL</span>
              <span className="num text-[17px] font-semibold text-[#F5F5F7]">
                {stats ? stats.total_orders.toLocaleString('ru-RU') : '—'}
              </span>
            </div>

            <div className="flex flex-col gap-0.5 md:border-r md:border-white/[0.06] md:px-6">
              <span className="text-[11px] text-[#6E6E73]">Пресеты принтеров</span>
              <span className="num text-[17px] font-semibold text-[#F5F5F7]">
                {stats ? stats.total_printers.toLocaleString('ru-RU') : '—'}
              </span>
            </div>

            <div className="flex flex-col gap-0.5 md:border-r md:border-white/[0.06] md:px-6">
              <span className="text-[11px] text-[#6E6E73]">База филаментов</span>
              <span className="num text-[17px] font-semibold text-[#F5F5F7]">
                {stats ? stats.total_filaments.toLocaleString('ru-RU') : '—'}
              </span>
            </div>

            <div className="flex flex-col justify-center gap-0.5 md:pl-6">
              <span className="text-[11px] text-[#6E6E73]">Статус облачного API</span>
              <div className="num flex items-center gap-2 text-[13px] font-medium">
                <span className="relative flex h-2.5 w-2.5 shrink-0 items-center justify-center">
                  {apiOnline && (
                    <span className="lp-pulse-ring absolute inline-flex h-full w-full rounded-full bg-emerald-400" />
                  )}
                  <span
                    className="relative inline-flex h-2 w-2 rounded-full"
                    style={{
                      backgroundColor: apiOnline
                        ? '#22C55E'
                        : healthState === 'loading'
                          ? '#F59E0B'
                          : '#EF4444',
                    }}
                  />
                </span>
                <span
                  style={{
                    color: apiOnline
                      ? '#4ADE80'
                      : healthState === 'loading'
                        ? '#FBBF24'
                        : '#F87171',
                  }}
                >
                  {apiOnline
                    ? `API Online${latencyMs != null ? ` · ${latencyMs} мс` : ''}`
                    : healthState === 'loading'
                      ? 'Подключение...'
                      : 'API Offline'}
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* 3. Главный гвоздь программы — Студийный 3D-слайдер кейсов + Live-смета */}
        <Reveal>
          <Suspense fallback={<ShowcaseFallback />}>
            <ShowcaseSection />
          </Suspense>
        </Reveal>

        {/* 4. Асимметричная Apple-style Bento-сетка возможностей */}
        <BentoSection
          stats={stats}
          health={health}
          healthState={healthState}
          latencyMs={latencyMs}
          openingSampleQuote={sampleQuoteBusy}
          onOpenSampleQuote={() => void handleOpenSampleQuote()}
        />

        {/* 5. Финальный CTA-блок + быстрая сетка переходов во все 5 разделов */}
        <section className="mx-auto w-full max-w-[1280px] px-4 pb-24 pt-10 sm:px-6 sm:pb-28 lg:px-8">
          <Reveal>
            <div
              className="lp-surface relative overflow-hidden rounded-[24px] p-6 sm:p-10 lg:p-14"
              style={{
                backgroundImage:
                  'radial-gradient(ellipse 70% 55% at 50% 0%, rgba(148, 163, 184, 0.12) 0%, rgba(59, 130, 246, 0.05) 42%, rgba(17, 18, 22, 0) 76%)',
              }}
            >
              <div className="mx-auto max-w-2xl text-center">
                <div className="num text-[11px] font-medium uppercase tracking-[0.14em] text-[#3B82F6]">
                  Готово к работе в браузере
                </div>
                <h2 className="lp-display-gradient mt-3 text-3xl font-semibold leading-[1.08] tracking-[-0.03em] sm:text-5xl">
                  Считайте сметы точно с первого заказа.
                </h2>
                <p className="mt-4 text-[15px] leading-relaxed text-[#86868B] sm:text-[16px]">
                  Откройте рабочую студию с загруженным парком принтеров, филаментами и реальными
                  заказами в один клик — без долгой настройки.
                </p>

                <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    disabled={demoBusy}
                    onClick={() => void handleDemoStudio()}
                    className="inline-flex h-12 cursor-pointer items-center justify-center gap-2 rounded-full bg-[#F5F5F7] px-7 text-[14px] font-semibold text-black transition-all hover:bg-white active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60 sm:text-[15px]"
                  >
                    {demoBusy ? (
                      <Loader2 size={15} className="animate-spin" />
                    ) : (
                      <Play size={14} className="fill-current" />
                    )}
                    <span>Открыть демо-студию</span>
                  </button>

                  <Link
                    to="/calculator"
                    className="inline-flex h-12 items-center justify-center gap-2 rounded-full border border-white/[0.16] bg-white/[0.05] px-7 text-[14px] font-medium text-[#F5F5F7] transition-all hover:border-white/[0.28] hover:bg-white/[0.1] sm:text-[15px]"
                  >
                    <span>Перейти в калькулятор</span>
                    <ArrowRight size={15} />
                  </Link>
                </div>
              </div>

              {/* Быстрая сетка переходов во все 5 разделов */}
              <div className="mt-10 grid grid-cols-1 gap-3 border-t border-white/[0.08] pt-8 sm:grid-cols-2 lg:mt-12 lg:grid-cols-5">
                <Link
                  to="/calculator"
                  className="group flex flex-col justify-between gap-4 rounded-[16px] border border-white/[0.08] bg-[#08090C]/85 p-4 transition-all hover:border-white/[0.2] hover:bg-[#14161D]"
                >
                  <div className="flex items-center justify-between">
                    <span className="flex h-8 w-8 items-center justify-center rounded-[10px] border border-white/[0.08] bg-white/[0.04] text-[#3B82F6]">
                      <Calculator size={15} />
                    </span>
                    <ArrowUpRight
                      size={15}
                      className="text-[#6E6E73] transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-[#F5F5F7]"
                    />
                  </div>
                  <div>
                    <div className="text-[14px] font-semibold text-[#F5F5F7]">Калькулятор</div>
                    <div className="mt-1 text-[12px] leading-snug text-[#86868B]">
                      3D-вьювер, PEI-стол, нависания и срез
                    </div>
                  </div>
                </Link>

                <Link
                  to="/orders"
                  className="group flex flex-col justify-between gap-4 rounded-[16px] border border-white/[0.08] bg-[#08090C]/85 p-4 transition-all hover:border-white/[0.2] hover:bg-[#14161D]"
                >
                  <div className="flex items-center justify-between">
                    <span className="flex h-8 w-8 items-center justify-center rounded-[10px] border border-white/[0.08] bg-white/[0.04] text-[#3B82F6]">
                      <ClipboardList size={15} />
                    </span>
                    <ArrowUpRight
                      size={15}
                      className="text-[#6E6E73] transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-[#F5F5F7]"
                    />
                  </div>
                  <div>
                    <div className="text-[14px] font-semibold text-[#F5F5F7]">CRM заказов</div>
                    <div className="mt-1 text-[12px] leading-snug text-[#86868B]">
                      Статусы, JSONB-снимки, PDF и CSV
                    </div>
                  </div>
                </Link>

                <Link
                  to="/presets"
                  className="group flex flex-col justify-between gap-4 rounded-[16px] border border-white/[0.08] bg-[#08090C]/85 p-4 transition-all hover:border-white/[0.2] hover:bg-[#14161D]"
                >
                  <div className="flex items-center justify-between">
                    <span className="flex h-8 w-8 items-center justify-center rounded-[10px] border border-white/[0.08] bg-white/[0.04] text-[#3B82F6]">
                      <Sliders size={15} />
                    </span>
                    <ArrowUpRight
                      size={15}
                      className="text-[#6E6E73] transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-[#F5F5F7]"
                    />
                  </div>
                  <div>
                    <div className="text-[14px] font-semibold text-[#F5F5F7]">База пресетов</div>
                    <div className="mt-1 text-[12px] leading-snug text-[#86868B]">
                      Парк принтеров, катушки и тарифы
                    </div>
                  </div>
                </Link>

                <Link
                  to="/analytics"
                  className="group flex flex-col justify-between gap-4 rounded-[16px] border border-white/[0.08] bg-[#08090C]/85 p-4 transition-all hover:border-white/[0.2] hover:bg-[#14161D]"
                >
                  <div className="flex items-center justify-between">
                    <span className="flex h-8 w-8 items-center justify-center rounded-[10px] border border-white/[0.08] bg-white/[0.04] text-[#3B82F6]">
                      <BarChart3 size={15} />
                    </span>
                    <ArrowUpRight
                      size={15}
                      className="text-[#6E6E73] transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-[#F5F5F7]"
                    />
                  </div>
                  <div>
                    <div className="text-[14px] font-semibold text-[#F5F5F7]">Аналитика</div>
                    <div className="mt-1 text-[12px] leading-snug text-[#86868B]">
                      Выручка, прибыль, маржа и расход кг
                    </div>
                  </div>
                </Link>

                <button
                  type="button"
                  disabled={demoBusy}
                  onClick={() => void handleDemoStudio()}
                  className="group flex cursor-pointer flex-col justify-between gap-4 rounded-[16px] border border-[#3B82F6]/35 bg-[#3B82F6]/[0.08] p-4 text-left transition-all hover:border-[#3B82F6]/65 hover:bg-[#3B82F6]/[0.14] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <div className="flex items-center justify-between">
                    <span className="flex h-8 w-8 items-center justify-center rounded-[10px] border border-[#3B82F6]/35 bg-[#3B82F6]/15 text-[#93C5FD]">
                      {demoBusy ? (
                        <Loader2 size={15} className="animate-spin" />
                      ) : (
                        <Layers size={15} />
                      )}
                    </span>
                    <ArrowUpRight
                      size={15}
                      className="text-[#93C5FD] transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
                    />
                  </div>
                  <div>
                    <div className="text-[14px] font-semibold text-[#F5F5F7]">Демо-студия</div>
                    <div className="mt-1 text-[12px] leading-snug text-[#93C5FD]/80">
                      Мгновенный вход с тестовыми данными
                    </div>
                  </div>
                </button>
              </div>
            </div>
          </Reveal>
        </section>
      </main>

      {/* Чистый минималистичный футер */}
      <footer
        className="border-t border-white/[0.08] bg-black"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        <div className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-4 px-4 py-7 text-[12px] text-[#86868B] sm:px-6 lg:px-8">
          <div className="flex items-center gap-2.5">
            <span className="font-semibold text-[#F5F5F7]">Смета3D</span>
            <span className="num text-[11px] text-[#6E6E73]">v2.0</span>
            <span className="text-white/15">·</span>
            <span>Инженерная платформа расчёта 3D-печати</span>
          </div>

          <div className="num flex flex-wrap items-center gap-5 text-[11px]">
            <button
              type="button"
              disabled={sampleQuoteBusy}
              onClick={() => void handleOpenSampleQuote()}
              className="cursor-pointer text-[#86868B] transition-colors hover:text-[#F5F5F7] disabled:opacity-60"
            >
              Пример КП /q/{stats?.sample_quote_slug ?? '...'}
            </button>
            <a
              href={API_DOCS_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[#86868B] transition-colors hover:text-[#F5F5F7]"
            >
              API /docs
            </a>
            <span className="hidden text-[#6E6E73] sm:inline">
              Three.js · FastAPI · PostgreSQL 16
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}
