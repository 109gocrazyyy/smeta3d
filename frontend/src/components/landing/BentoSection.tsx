import {
  ArrowUpRight,
  CheckCircle2,
  ExternalLink,
  FileDown,
  Loader2,
  Lock,
  Terminal,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { API_DOCS_URL } from '../../lib/api';
import { fmtMoney, fmtPercent } from '../../lib/format';
import {
  calculateLocalQuote,
  SHOWCASE_MATERIALS,
  SHOWCASE_PRINTERS,
} from '../../lib/localPricing';
import type { HealthV1Response, PublicStatsResponse } from '../../types/api';
import { Reveal } from './Reveal';
import { useAnimatedNumber } from './useAnimatedNumber';

interface MaterialMatrixItem {
  id: 'PLA' | 'PETG' | 'ABS' | 'ASA' | 'TPU';
  dotColor: string;
  strengthPct: number;
  strengthLabel: string;
  tempPct: number;
  tempLabel: string;
  easePct: number;
  easeLabel: string;
  costPct: number;
  pricePerKg: number;
  density: number;
  nozzleBed: string;
  note: string;
}

const MATERIAL_MATRIX: readonly MaterialMatrixItem[] = [
  {
    id: 'PLA',
    dotColor: '#94A3B8',
    strengthPct: 68,
    strengthLabel: '58 МПа',
    tempPct: 44,
    tempLabel: '55 °C HDT',
    easePct: 94,
    easeLabel: 'Высокая',
    costPct: 42,
    pricePerKg: 1650,
    density: 1.24,
    nozzleBed: '210 / 60 °C',
    note: 'Минимальная усадка, высокая точность геометрии — макеты и оснастка.',
  },
  {
    id: 'PETG',
    dotColor: '#3B82F6',
    strengthPct: 78,
    strengthLabel: '52 МПа · вязкий',
    tempPct: 68,
    tempLabel: '74 °C HDT',
    easePct: 78,
    easeLabel: 'Хорошая',
    costPct: 50,
    pricePerKg: 1950,
    density: 1.27,
    nozzleBed: '240 / 80 °C',
    note: 'Ударопрочность и химстойкость — корпуса, кронштейны и функциональные узлы.',
  },
  {
    id: 'ABS',
    dotColor: '#CBD5E1',
    strengthPct: 82,
    strengthLabel: '46 МПа · жёсткий',
    tempPct: 92,
    tempLabel: '98 °C HDT',
    easePct: 40,
    easeLabel: 'Термокамера',
    costPct: 40,
    pricePerKg: 1550,
    density: 1.04,
    nozzleBed: '255 / 105 °C',
    note: 'Термостойкие механизмы и корпуса электроники, допускает постобработку.',
  },
  {
    id: 'ASA',
    dotColor: '#F59E0B',
    strengthPct: 86,
    strengthLabel: '50 МПа · УФ',
    tempPct: 96,
    tempLabel: '102 °C HDT',
    easePct: 34,
    easeLabel: 'Камера + вытяжка',
    costPct: 88,
    pricePerKg: 3400,
    density: 1.07,
    nozzleBed: '260 / 105 °C',
    note: 'Устойчивость к ультрафиолету и улице — автокомпоненты и уличные корпуса.',
  },
  {
    id: 'TPU',
    dotColor: '#38BDF8',
    strengthPct: 64,
    strengthLabel: '95A Шор · эласт.',
    tempPct: 70,
    tempLabel: '80 °C',
    easePct: 52,
    easeLabel: 'Direct Drive',
    costPct: 82,
    pricePerKg: 3200,
    density: 1.21,
    nozzleBed: '225 / 50 °C',
    note: 'Демпферы, уплотнители и гибкие бамперы с высокой стойкостью к истиранию.',
  },
] as const;

const STACK_BADGES = ['Three.js', 'FastAPI', 'PostgreSQL 16', 'iOS Safari Ready'] as const;

function AnimatedMeter({
  label,
  value,
  pct,
  barColor,
}: {
  label: string;
  value: string;
  pct: number;
  barColor: string;
}) {
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-2 text-[12px]">
        <span className="text-[#86868B]">{label}</span>
        <span className="num font-medium text-[#F5F5F7]">{value}</span>
      </div>
      <div className="h-[6px] w-full overflow-hidden rounded-full bg-white/[0.06]">
        <div
          className="h-full rounded-full"
          style={{
            width: `${Math.min(100, Math.max(6, pct))}%`,
            backgroundColor: barColor,
            transition: 'width 520ms cubic-bezier(0.16, 1, 0.3, 1), background-color 300ms ease',
          }}
        />
      </div>
    </div>
  );
}

interface BentoSectionProps {
  stats: PublicStatsResponse | null;
  health: HealthV1Response | null;
  healthState: 'loading' | 'online' | 'offline';
  latencyMs: number | null;
  openingSampleQuote: boolean;
  onOpenSampleQuote: () => void;
}

export function BentoSection({
  stats,
  health,
  healthState,
  latencyMs,
  openingSampleQuote,
  onOpenSampleQuote,
}: BentoSectionProps) {
  const [simulateDefect10, setSimulateDefect10] = useState(false);
  const [selectedMatId, setSelectedMatId] = useState<MaterialMatrixItem['id']>('PETG');

  // Виджет 1: Рентген себестоимости.
  // При фиксированной цене для клиента 10% брака наглядно «съедают» часть чистой маржи.
  const xray = useMemo(() => {
    const printer = SHOWCASE_PRINTERS[0]; // Bambu Lab P2S
    const material = SHOWCASE_MATERIALS[1]; // PETG
    const baseline = calculateLocalQuote({
      volumeCm3: 95,
      infillPercent: 35,
      printHours: 3.4,
      quantity: 8,
      overhangPercent: 11.5,
      includeSupports: true,
      defectRatePercent: 0,
      laborHours: 0,
      markupPercent: 55,
      electricityRate: 6.5,
      laborRate: 500,
      printer,
      material,
    });

    const clientPrice = baseline.totalPrice;
    const defectImpact = simulateDefect10 ? Math.round(baseline.baseCost * 0.1 * 100) / 100 : 0;
    const actualCost = Math.round((baseline.baseCost + defectImpact) * 100) / 100;
    const netMargin = Math.max(0, Math.round((clientPrice - actualCost) * 100) / 100);
    const marginPct = clientPrice > 0 ? (netMargin / clientPrice) * 100 : 0;
    const supportsAndDefect = baseline.supportsCost + defectImpact;

    const total = Math.max(0.01, clientPrice);
    const segments = [
      { key: 'plastic', label: 'Пластик', value: baseline.materialCost, color: '#3B82F6' },
      { key: 'elec', label: 'Электричество', value: baseline.electricityCost, color: '#38BDF8' },
      { key: 'depr', label: 'Амортизация', value: baseline.depreciationCost, color: '#94A3B8' },
      {
        key: 'risk',
        label: simulateDefect10 ? 'Поддержки и брак (10%)' : 'Поддержки (брак 0%)',
        value: supportsAndDefect,
        color: '#F59E0B',
      },
      { key: 'margin', label: 'Чистая маржа', value: netMargin, color: '#22C55E' },
    ].map((seg) => ({
      ...seg,
      pct: (seg.value / total) * 100,
    }));

    return { clientPrice, actualCost, netMargin, marginPct, defectImpact, segments };
  }, [simulateDefect10]);

  const animActualCost = useAnimatedNumber(xray.actualCost, 380);
  const animNetMargin = useAnimatedNumber(xray.netMargin, 380);
  const animMarginPct = useAnimatedNumber(xray.marginPct, 380);

  const activeMat =
    MATERIAL_MATRIX.find((m) => m.id === selectedMatId) ?? MATERIAL_MATRIX[0];

  const sampleSlug = stats?.sample_quote_slug ?? null;
  const dbOnline = healthState === 'online' && health?.db === 'connected';

  return (
    <section
      id="features"
      className="lp-anchor mx-auto w-full max-w-[1280px] px-4 py-20 sm:px-6 sm:py-28 lg:px-8"
    >
      <Reveal>
        <div className="mb-10 max-w-2xl sm:mb-12">
          <div className="num text-[11px] font-medium uppercase tracking-[0.14em] text-[#3B82F6]">
            Архитектура и экономика
          </div>
          <h2 className="lp-display-gradient mt-3 text-3xl font-semibold leading-[1.08] tracking-[-0.03em] sm:text-4xl lg:text-[44px]">
            Полный контроль от полигона до прибыли.
          </h2>
          <p className="mt-3 text-[15px] leading-relaxed text-[#86868B] sm:text-[16px]">
            Каждый рубль себестоимости разложен по физическим статьям, защищён от скрытого брака и
            превращается в аккуратное КП для клиента за один клик.
          </p>
        </div>
      </Reveal>

      {/* Асимметричная 12-колоночная Apple Bento-сетка */}
      <div className="grid grid-cols-1 gap-4 sm:gap-5 lg:grid-cols-12">
        {/* КАРТОЧКА 1 (7 колонок): Рентген себестоимости */}
        <Reveal className="lg:col-span-7" delayMs={40}>
          <div className="lp-surface lp-surface-hover flex h-full flex-col justify-between rounded-[22px] p-6 sm:p-7">
            <div>
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <div className="num text-[11px] font-medium uppercase tracking-[0.12em] text-[#3B82F6]">
                    01 · Рентген себестоимости
                  </div>
                  <h3 className="mt-2 text-2xl font-semibold tracking-[-0.025em] text-[#F5F5F7] sm:text-[26px]">
                    Видно, куда уходит каждый рубль.
                  </h3>
                  <p className="mt-1.5 text-[13px] text-[#86868B]">
                    Партия 8 шт. · PETG · Bambu Lab P2S · согласованная цена{' '}
                    <span className="num text-[#F5F5F7]">{fmtMoney(xray.clientPrice)}</span>
                  </p>
                </div>

                {/* Apple iOS-тумблер «Смоделировать 10% брака» */}
                <button
                  type="button"
                  role="switch"
                  aria-checked={simulateDefect10}
                  onClick={() => setSimulateDefect10((v) => !v)}
                  className="inline-flex cursor-pointer items-center gap-3 rounded-full border border-white/[0.1] bg-[#08090C] py-1.5 pl-3.5 pr-2 text-[12px] font-medium transition-colors hover:border-white/[0.2]"
                >
                  <span style={{ color: simulateDefect10 ? '#FBBF24' : '#D1D5DB' }}>
                    Смоделировать 10% брака
                  </span>
                  <span
                    className="relative inline-flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition-colors duration-250"
                    style={{
                      backgroundColor: simulateDefect10 ? '#F59E0B' : 'rgba(255, 255, 255, 0.16)',
                    }}
                  >
                    <span
                      className="h-5 w-5 rounded-full bg-white shadow-sm transition-transform duration-250"
                      style={{
                        transform: simulateDefect10 ? 'translateX(20px)' : 'translateX(0px)',
                      }}
                    />
                  </span>
                </button>
              </div>

              {/* Сегментированная шкала с плавными переходами ширины */}
              <div
                className="mt-7 flex h-4 w-full overflow-hidden rounded-full bg-[#08090C] p-[2px] ring-1 ring-white/[0.08]"
                aria-label="Сегментированная структура стоимости"
              >
                {xray.segments.map((seg, idx) => (
                  <div
                    key={seg.key}
                    title={`${seg.label}: ${fmtMoney(seg.value)} (${seg.pct.toFixed(1)}%)`}
                    className="h-full"
                    style={{
                      width: `${seg.pct}%`,
                      backgroundColor: seg.color,
                      borderRadius:
                        idx === 0
                          ? '9999px 0 0 9999px'
                          : idx === xray.segments.length - 1
                            ? '0 9999px 9999px 0'
                            : '0',
                      borderRight:
                        idx < xray.segments.length - 1 ? '2px solid #08090C' : undefined,
                      transition: 'width 520ms cubic-bezier(0.16, 1, 0.3, 1)',
                    }}
                  />
                ))}
              </div>

              {/* Легенда и суммы статей */}
              <div className="mt-5 grid grid-cols-1 gap-2 sm:grid-cols-2 sm:gap-x-6 sm:gap-y-2.5">
                {xray.segments.map((seg) => (
                  <div
                    key={seg.key}
                    className="flex items-center justify-between gap-2 text-[13px]"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span
                        className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: seg.color }}
                      />
                      <span className="truncate text-[#86868B]">{seg.label}</span>
                    </div>
                    <div className="num flex shrink-0 items-baseline gap-2.5">
                      <span className="whitespace-nowrap font-medium text-[#F5F5F7]">
                        {fmtMoney(seg.value)}
                      </span>
                      <span className="min-w-[54px] whitespace-nowrap text-right text-[11px] text-[#6E6E73]">
                        {fmtPercent(seg.pct)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Нижняя сводка сдвига маржи */}
            <div className="mt-7 flex flex-wrap items-center justify-between gap-4 rounded-[16px] border border-white/[0.08] bg-[#08090C] px-4 py-3.5">
              <div>
                <div className="text-[11px] uppercase tracking-wider text-[#6E6E73]">
                  Себестоимость партии
                </div>
                <div className="num mt-0.5 text-[18px] font-semibold text-[#F5F5F7]">
                  {fmtMoney(animActualCost)}
                </div>
              </div>

              <div className="text-right">
                <div className="text-[11px] uppercase tracking-wider text-[#6E6E73]">
                  {simulateDefect10 ? 'Маржа после 10% брака' : 'Чистая маржа студии'}
                </div>
                <div className="num mt-0.5 flex items-baseline justify-end gap-2 text-[18px] font-semibold">
                  <span style={{ color: simulateDefect10 ? '#FBBF24' : '#22C55E' }}>
                    {fmtMoney(animNetMargin)}
                  </span>
                  <span className="text-[13px] text-[#86868B]">
                    ({fmtPercent(animMarginPct)})
                  </span>
                </div>
              </div>
            </div>
          </div>
        </Reveal>

        {/* КАРТОЧКА 2 (5 колонок): Клиентская смета в 1 клик + мини-макет экрана iPhone */}
        <Reveal className="lg:col-span-5" delayMs={110}>
          <div className="lp-surface lp-surface-hover flex h-full flex-col justify-between rounded-[22px] p-6 sm:p-7">
            <div>
              <div className="num text-[11px] font-medium uppercase tracking-[0.12em] text-[#3B82F6]">
                02 · Публичная смета
              </div>
              <h3 className="mt-2 text-2xl font-semibold tracking-[-0.025em] text-[#F5F5F7] sm:text-[26px]">
                Клиентская смета в 1 клик.
              </h3>
              <p className="mt-1.5 text-[13px] leading-relaxed text-[#86868B]">
                Неизменяемый JSONB-снимок цены без авторизации и раскрытия вашей маржи.
              </p>

              {/* Мини-макет экрана iPhone с коммерческим предложением */}
              <div className="mx-auto mt-6 max-w-[290px] rounded-[26px] border border-white/[0.14] bg-[#08090C] p-3 shadow-[0_22px_50px_-16px_rgba(0,0,0,0.9)]">
                {/* Верхняя «бровь» Dynamic Island */}
                <div className="mb-3 flex items-center justify-between px-2 text-[10px] text-[#6E6E73]">
                  <span className="num font-medium text-[#86868B]">9:41</span>
                  <span className="h-3.5 w-16 rounded-full bg-black ring-1 ring-white/[0.08]" />
                  <span className="num text-[#86868B]">5G</span>
                </div>

                {/* Содержимое карточки КП внутри экрана */}
                <div className="rounded-[18px] border border-white/[0.08] bg-[#111216] p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="num text-[10px] font-semibold tracking-wider text-[#86868B]">
                      СМЕТА3D · КП
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-400">
                      <CheckCircle2 size={10} />
                      Согласовано
                    </span>
                  </div>

                  <div className="mt-2.5 text-[13px] font-semibold text-[#F5F5F7]">
                    Силовой кронштейн M6
                  </div>
                  <div className="num mt-0.5 text-[11px] text-[#86868B]">
                    PETG · 8 шт. · Заполнение 35%
                  </div>

                  <div className="mt-3 flex items-baseline justify-between border-t border-white/[0.06] pt-2.5">
                    <span className="text-[11px] text-[#86868B]">Итого к оплате</span>
                    <span className="num text-[16px] font-semibold text-[#F5F5F7]">
                      {fmtMoney(xray.clientPrice)}
                    </span>
                  </div>

                  <div className="mt-2.5 flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 text-[10px] text-[#6E6E73]">
                      <Lock size={10} />
                      Маржа скрыта
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full border border-white/[0.1] bg-white/[0.05] px-2.5 py-1 text-[10px] font-medium text-[#E5E7EB]">
                      <FileDown size={10} className="text-[#3B82F6]" />
                      PDF
                    </span>
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-6">
              <button
                type="button"
                disabled={openingSampleQuote}
                onClick={onOpenSampleQuote}
                className="inline-flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-full border border-white/[0.14] bg-white/[0.05] px-4 text-[13px] font-medium text-[#F5F5F7] transition-all hover:border-white/[0.28] hover:bg-white/[0.1] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {openingSampleQuote ? (
                  <Loader2 size={14} className="animate-spin text-[#3B82F6]" />
                ) : (
                  <ArrowUpRight size={15} className="text-[#3B82F6]" />
                )}
                <span className="num truncate">
                  {openingSampleQuote
                    ? 'Загрузка сметы...'
                    : `Открыть живой пример /q/${sampleSlug ?? '...'}`}
                </span>
              </button>
            </div>
          </div>
        </Reveal>

        {/* КАРТОЧКА 3 (5 колонок): Матрица пластиков */}
        <Reveal className="lg:col-span-5" delayMs={80}>
          <div className="lp-surface lp-surface-hover flex h-full flex-col justify-between rounded-[22px] p-6 sm:p-7">
            <div>
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <div className="num text-[11px] font-medium uppercase tracking-[0.12em] text-[#3B82F6]">
                  03 · База полимеров
                </div>
                <span className="num whitespace-nowrap text-[11px] text-[#86868B]">
                  {activeMat.density.toFixed(2)} г/см³ · {activeMat.nozzleBed}
                </span>
              </div>

              <h3 className="mt-2 text-2xl font-semibold tracking-[-0.025em] text-[#F5F5F7] sm:text-[26px]">
                Матрица пластиков.
              </h3>

              {/* Переключатель PLA / PETG / ABS / ASA / TPU */}
              <div className="mt-4 grid grid-cols-5 gap-1 rounded-[12px] border border-white/[0.08] bg-[#08090C] p-1">
                {MATERIAL_MATRIX.map((m) => {
                  const active = m.id === activeMat.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setSelectedMatId(m.id)}
                      className="num flex h-8 cursor-pointer items-center justify-center gap-1 rounded-[8px] text-[11px] font-medium transition-all"
                      style={{
                        backgroundColor: active ? '#1D2028' : 'transparent',
                        color: active ? '#F5F5F7' : '#86868B',
                        boxShadow: active
                          ? 'inset 0 1px 0 rgba(255,255,255,0.1)'
                          : 'none',
                      }}
                    >
                      <span
                        className="inline-block h-1.5 w-1.5 rounded-full"
                        style={{ backgroundColor: m.dotColor }}
                      />
                      <span>{m.id}</span>
                    </button>
                  );
                })}
              </div>

              {/* 4 плавно анимируемые шкалы */}
              <div className="mt-5 flex flex-col gap-3.5">
                <AnimatedMeter
                  label="Прочность"
                  value={activeMat.strengthLabel}
                  pct={activeMat.strengthPct}
                  barColor="#3B82F6"
                />
                <AnimatedMeter
                  label="Термостойкость"
                  value={activeMat.tempLabel}
                  pct={activeMat.tempPct}
                  barColor="#94A3B8"
                />
                <AnimatedMeter
                  label="Простота печати"
                  value={activeMat.easeLabel}
                  pct={activeMat.easePct}
                  barColor={activeMat.easePct >= 70 ? '#22C55E' : '#F59E0B'}
                />
                <AnimatedMeter
                  label="Стоимость"
                  value={`${fmtMoney(activeMat.pricePerKg)} / кг`}
                  pct={activeMat.costPct}
                  barColor="#38BDF8"
                />
              </div>
            </div>

            <div className="mt-6 rounded-[14px] border border-white/[0.06] bg-[#08090C] px-3.5 py-3 text-[12px] leading-relaxed text-[#86868B]">
              {activeMat.note}
            </div>
          </div>
        </Reveal>

        {/* КАРТОЧКА 4 (7 колонок): Вычислительная геометрия & Full-Stack */}
        <Reveal className="lg:col-span-7" delayMs={140}>
          <div className="lp-surface lp-surface-hover flex h-full flex-col justify-between rounded-[22px] p-6 sm:p-7">
            <div>
              <div className="flex items-center justify-between gap-2">
                <div className="num text-[11px] font-medium uppercase tracking-[0.12em] text-[#3B82F6]">
                  04 · Вычислительная геометрия &amp; Full-Stack
                </div>
                <Terminal size={16} className="text-[#6E6E73]" />
              </div>

              <h3 className="mt-2 text-2xl font-semibold tracking-[-0.025em] text-[#F5F5F7] sm:text-[26px]">
                Математика мешей в браузере. Асинхронный бэкенд в облаке.
              </h3>

              {/* Типографская формула объёма знаковых тетраэдров */}
              <div className="mt-5 rounded-[18px] border border-white/[0.08] bg-[#08090C] p-5 sm:p-6">
                <div className="num text-[10px] uppercase tracking-[0.14em] text-[#6E6E73]">
                  Точный объём замкнутого треугольного меша · O(N) на клиенте
                </div>
                <div className="num lp-display-gradient mt-3 text-xl font-semibold tracking-[-0.02em] sm:text-2xl lg:text-[28px]">
                  V = 1/6 · Σ v₀ · (v₁ × v₂)
                </div>
                <p className="mt-3 max-w-xl text-[13px] leading-relaxed text-[#86868B]">
                  Парсинг Binary/ASCII STL и 3MF, вычисление объёма и нависаний &gt;45° выполняются
                  локально в WebGL без отправки тяжёлой геометрии на сервер.
                </p>
              </div>

              {/* Компактные бейджи стека */}
              <div className="mt-5 flex flex-wrap items-center gap-2">
                {STACK_BADGES.map((badge) => (
                  <span
                    key={badge}
                    className="num rounded-full border border-white/[0.1] bg-white/[0.03] px-3 py-1 text-[12px] font-medium text-[#D1D5DB]"
                  >
                    {badge}
                  </span>
                ))}
              </div>
            </div>

            {/* Живой статус API + ссылка на Swagger /docs */}
            <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.08] pt-5">
              <div className="num flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[12px] text-[#86868B]">
                <span className="inline-flex items-center gap-2">
                  <span
                    className="inline-block h-2 w-2 rounded-full"
                    style={{
                      backgroundColor: dbOnline
                        ? '#22C55E'
                        : healthState === 'loading'
                          ? '#F59E0B'
                          : '#EF4444',
                    }}
                  />
                  <span className="text-[#F5F5F7]">
                    {dbOnline
                      ? 'PostgreSQL 16 подключена'
                      : healthState === 'loading'
                        ? 'Проверка API...'
                        : 'API недоступен'}
                  </span>
                </span>
                {latencyMs != null && <span>Отклик {latencyMs} мс</span>}
              </div>

              <a
                href={API_DOCS_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-10 shrink-0 items-center gap-2 rounded-full border border-white/[0.14] bg-white/[0.05] px-4 text-[13px] font-medium text-[#F5F5F7] transition-all hover:border-white/[0.28] hover:bg-white/[0.1]"
              >
                <span className="num">Swagger /docs</span>
                <ExternalLink size={13} className="text-[#3B82F6]" />
              </a>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
