import { ArrowUpRight, ExternalLink, FileText, Loader2, Terminal } from 'lucide-react';
import { useMemo, useState } from 'react';
import { API_DOCS_URL } from '../../lib/api';
import { fmtMoney, fmtPercent } from '../../lib/format';
import { calculateLocalQuote, SHOWCASE_MATERIALS, SHOWCASE_PRINTERS } from '../../lib/localPricing';
import type { HealthV1Response, PublicStatsResponse } from '../../types/api';

interface MaterialMatrixItem {
  id: 'PLA' | 'PETG' | 'ABS' | 'ASA' | 'TPU';
  color: string;
  strengthPct: number;
  strengthLabel: string;
  tempPct: number;
  tempLabel: string;
  difficultyPct: number;
  difficultyLabel: string;
  pricePct: number;
  pricePerKg: number;
  density: number;
  nozzleBed: string;
  note: string;
}

const MATERIAL_MATRIX: readonly MaterialMatrixItem[] = [
  {
    id: 'PLA',
    color: '#3B82F6',
    strengthPct: 68,
    strengthLabel: '58 МПа',
    tempPct: 48,
    tempLabel: '55 °C HDT',
    difficultyPct: 20,
    difficultyLabel: 'Низкая',
    pricePct: 42,
    pricePerKg: 1650,
    density: 1.24,
    nozzleBed: '210 / 60 °C',
    note: 'Минимальная усадка, высокая точность геометрии, макеты и оснастка.',
  },
  {
    id: 'PETG',
    color: '#22C55E',
    strengthPct: 76,
    strengthLabel: '52 МПа · вязкий',
    tempPct: 68,
    tempLabel: '74 °C HDT',
    difficultyPct: 38,
    difficultyLabel: 'Средняя',
    pricePct: 50,
    pricePerKg: 1950,
    density: 1.27,
    nozzleBed: '240 / 80 °C',
    note: 'Ударопрочность, химическая стойкость, корпуса и силовые кронштейны.',
  },
  {
    id: 'ABS',
    color: '#F59E0B',
    strengthPct: 82,
    strengthLabel: '46 МПа · жёсткий',
    tempPct: 92,
    tempLabel: '98 °C HDT',
    difficultyPct: 74,
    difficultyLabel: 'Термокамера',
    pricePct: 40,
    pricePerKg: 1550,
    density: 1.04,
    nozzleBed: '255 / 105 °C',
    note: 'Термостойкие механизмы, корпуса электроники, допускает постобработку.',
  },
  {
    id: 'ASA',
    color: '#EF4444',
    strengthPct: 84,
    strengthLabel: '50 МПа · УФ',
    tempPct: 96,
    tempLabel: '102 °C HDT',
    difficultyPct: 80,
    difficultyLabel: 'Камера + вытяжка',
    pricePct: 88,
    pricePerKg: 3400,
    density: 1.07,
    nozzleBed: '260 / 105 °C',
    note: 'Устойчивость к ультрафиолету и атмосферным нагрузкам, авто-детали.',
  },
  {
    id: 'TPU',
    color: '#A855F7',
    strengthPct: 62,
    strengthLabel: '95A Шор · эласт.',
    tempPct: 70,
    tempLabel: '80 °C',
    difficultyPct: 66,
    difficultyLabel: 'Direct Drive',
    pricePct: 82,
    pricePerKg: 3200,
    density: 1.21,
    nozzleBed: '225 / 50 °C',
    note: 'Демпферы, уплотнители, гибкие бамперы, высокая стойкость к истиранию.',
  },
] as const;

function MeterRow({
  label,
  value,
  pct,
  color,
}: {
  label: string;
  value: string;
  pct: number;
  color: string;
}) {
  return (
    <div>
      <div className="mb-1 flex items-baseline justify-between gap-2 text-[11px]">
        <span style={{ color: 'var(--text-secondary)' }}>{label}</span>
        <span className="num font-medium" style={{ color: 'var(--text-primary)' }}>
          {value}
        </span>
      </div>
      <div className="h-1.5 w-full" style={{ backgroundColor: 'var(--bg-base)', border: '1px solid var(--border-default)' }}>
        <div className="h-full" style={{ width: `${Math.min(100, Math.max(4, pct))}%`, backgroundColor: color }} />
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
  const [showDefect10, setShowDefect10] = useState(false);
  const [selectedMatId, setSelectedMatId] = useState<MaterialMatrixItem['id']>('PETG');

  // Виджет 1: Рентген себестоимости — считаем по тем же формулам, что и бэкенд
  const xray = useMemo(() => {
    const printer = SHOWCASE_PRINTERS[0]; // Bambu Lab P2S
    const material = SHOWCASE_MATERIALS[1]; // PETG
    const res = calculateLocalQuote({
      volumeCm3: 95,
      infillPercent: 35,
      printHours: 3.4,
      quantity: 8,
      overhangPercent: 11.5,
      includeSupports: true,
      defectRatePercent: showDefect10 ? 10 : 0,
      laborHours: 0,
      markupPercent: 55,
      electricityRate: 6.5,
      laborRate: 500,
      printer,
      material,
    });

    const supportsAndDefect = res.supportsCost + res.defectReserveCost;
    const total = Math.max(0.01, res.totalPrice);
    const segments = [
      { key: 'plastic', label: 'Пластик', value: res.materialCost, color: '#3B82F6' },
      { key: 'elec', label: 'Электричество', value: res.electricityCost, color: '#06B6D4' },
      { key: 'depr', label: 'Амортизация', value: res.depreciationCost, color: '#8B5CF6' },
      {
        key: 'risk',
        label: showDefect10 ? 'Поддержки и брак (10%)' : 'Поддержки (брак 0%)',
        value: supportsAndDefect,
        color: '#F59E0B',
      },
      { key: 'margin', label: 'Маржа', value: res.profit, color: '#22C55E' },
    ].map((seg) => ({
      ...seg,
      pct: (seg.value / total) * 100,
    }));

    return { res, segments };
  }, [showDefect10]);

  const activeMat =
    MATERIAL_MATRIX.find((m) => m.id === selectedMatId) ?? MATERIAL_MATRIX[0];

  const sampleSlug = stats?.sample_quote_slug ?? null;
  const dbOnline = healthState === 'online' && health?.db === 'connected';

  return (
    <section className="panel overflow-hidden">
      <div className="section-title flex flex-wrap items-center justify-between gap-2">
        <span>02 · Инженерный Bento-блок · Экономика, материалы и архитектура</span>
        <span className="num text-[10px] normal-case" style={{ color: 'var(--text-secondary)' }}>
          4 ИНТЕРАКТИВНЫХ МОДУЛЯ
        </span>
      </div>

      {/* 1px сетка из 4 виджетов */}
      <div
        className="grid grid-cols-1 md:grid-cols-2"
        style={{ gap: 1, backgroundColor: 'var(--border-default)' }}
      >
        {/* ВИДЖЕТ 1: Рентген себестоимости */}
        <div className="flex flex-col justify-between p-4" style={{ backgroundColor: 'var(--bg-panel)' }}>
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="num text-[10px] uppercase tracking-wider" style={{ color: 'var(--accent-primary)' }}>
                  01 · Рентген себестоимости
                </div>
                <div className="mt-0.5 text-sm font-semibold">Структура цены партии 8 шт · PETG</div>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={showDefect10}
                onClick={() => setShowDefect10((v) => !v)}
                className="inline-flex h-7 cursor-pointer items-center gap-2 px-2 text-[11px]"
                style={{
                  backgroundColor: showDefect10 ? 'var(--bg-input)' : 'var(--bg-base)',
                  border: `1px solid ${showDefect10 ? 'var(--status-warning)' : 'var(--border-default)'}`,
                  borderRadius: 'var(--radius-sm)',
                  color: showDefect10 ? 'var(--status-warning)' : 'var(--text-secondary)',
                }}
              >
                <span
                  className="inline-block h-2 w-2"
                  style={{ backgroundColor: showDefect10 ? 'var(--status-warning)' : '#3a4150' }}
                />
                <span>Показать влияние брака 10%</span>
              </button>
            </div>

            {/* Сегментированная полоса */}
            <div
              className="mt-4 flex h-3.5 w-full overflow-hidden"
              style={{
                backgroundColor: 'var(--bg-base)',
                border: '1px solid var(--border-default)',
                borderRadius: 2,
              }}
              aria-label="Разбивка стоимости"
            >
              {xray.segments.map((seg) => (
                <div
                  key={seg.key}
                  title={`${seg.label}: ${fmtMoney(seg.value)} (${seg.pct.toFixed(1)}%)`}
                  style={{
                    width: `${seg.pct}%`,
                    backgroundColor: seg.color,
                    borderRight: '1px solid var(--bg-base)',
                    transition: 'width 180ms ease',
                  }}
                />
              ))}
            </div>

            {/* Моноширинная таблица сегментов */}
            <div className="mt-3 flex flex-col gap-1.5">
              {xray.segments.map((seg) => (
                <div key={seg.key} className="flex items-center justify-between gap-2 text-xs">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="inline-block h-2.5 w-2.5 shrink-0" style={{ backgroundColor: seg.color }} />
                    <span className="truncate" style={{ color: 'var(--text-secondary)' }}>
                      {seg.label}
                    </span>
                  </div>
                  <div className="num flex shrink-0 items-baseline gap-3">
                    <span style={{ color: 'var(--text-primary)' }}>{fmtMoney(seg.value)}</span>
                    <span className="w-12 text-right text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                      {fmtPercent(seg.pct)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div
            className="num mt-4 flex items-center justify-between gap-2 px-2.5 py-2 text-xs"
            style={{
              backgroundColor: 'var(--bg-base)',
              border: '1px solid var(--border-default)',
              borderRadius: 'var(--radius-sm)',
            }}
          >
            <div>
              <span style={{ color: 'var(--text-secondary)' }}>Себестоимость: </span>
              <span className="font-semibold">{fmtMoney(xray.res.costPrice)}</span>
            </div>
            <div>
              <span style={{ color: 'var(--text-secondary)' }}>Клиенту: </span>
              <span className="font-semibold" style={{ color: 'var(--accent-primary)' }}>
                {fmtMoney(xray.res.totalPrice)}
              </span>
            </div>
          </div>
        </div>

        {/* ВИДЖЕТ 2: Матрица материалов */}
        <div className="flex flex-col justify-between p-4" style={{ backgroundColor: 'var(--bg-panel)' }}>
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="num text-[10px] uppercase tracking-wider" style={{ color: 'var(--accent-primary)' }}>
                  02 · Матрица материалов
                </div>
                <div className="mt-0.5 text-sm font-semibold">Физико-механические параметры полимеров</div>
              </div>
              <span className="num text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                {activeMat.density.toFixed(2)} г/см³ · {activeMat.nozzleBed}
              </span>
            </div>

            <div className="mt-3 grid grid-cols-5 gap-1">
              {MATERIAL_MATRIX.map((m) => {
                const active = m.id === activeMat.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setSelectedMatId(m.id)}
                    className="num flex h-7 cursor-pointer items-center justify-center gap-1.5 text-xs font-medium"
                    style={{
                      backgroundColor: active ? 'var(--bg-input)' : 'var(--bg-base)',
                      border: `1px solid ${active ? 'var(--accent-primary)' : 'var(--border-default)'}`,
                      borderRadius: 'var(--radius-sm)',
                      color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                    }}
                  >
                    <span className="inline-block h-2 w-2 shrink-0" style={{ backgroundColor: m.color }} />
                    {m.id}
                  </button>
                );
              })}
            </div>

            <div className="mt-3.5 flex flex-col gap-2.5">
              <MeterRow label="Прочность" value={activeMat.strengthLabel} pct={activeMat.strengthPct} color="#3B82F6" />
              <MeterRow label="Термостойкость" value={activeMat.tempLabel} pct={activeMat.tempPct} color="#22C55E" />
              <MeterRow
                label="Сложность печати"
                value={activeMat.difficultyLabel}
                pct={activeMat.difficultyPct}
                color={activeMat.difficultyPct > 65 ? '#F59E0B' : '#8B949E'}
              />
              <MeterRow
                label="Цена за кг"
                value={`${fmtMoney(activeMat.pricePerKg)} / кг`}
                pct={activeMat.pricePct}
                color="#06B6D4"
              />
            </div>
          </div>

          <div
            className="mt-4 px-2.5 py-2 text-[11px] leading-snug"
            style={{
              backgroundColor: 'var(--bg-base)',
              border: '1px solid var(--border-default)',
              borderRadius: 'var(--radius-sm)',
              color: 'var(--text-secondary)',
            }}
          >
            {activeMat.note}
          </div>
        </div>

        {/* ВИДЖЕТ 3: Публичная клиентская смета */}
        <div className="flex flex-col justify-between p-4" style={{ backgroundColor: 'var(--bg-panel)' }}>
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="num text-[10px] uppercase tracking-wider" style={{ color: 'var(--accent-primary)' }}>
                  03 · Публичная клиентская смета
                </div>
                <div className="mt-0.5 text-sm font-semibold">Ссылка для согласования без раскрытия маржи</div>
              </div>
              <span
                className="num px-1.5 py-0.5 text-[10px]"
                style={{
                  backgroundColor: 'rgba(34, 197, 94, 0.12)',
                  border: '1px solid rgba(34, 197, 94, 0.35)',
                  borderRadius: 2,
                  color: '#22C55E',
                }}
              >
                СНИМОК JSONB
              </span>
            </div>

            {/* Мини-превью карточки /q/:slug */}
            <div
              className="mt-3 overflow-hidden"
              style={{
                backgroundColor: 'var(--bg-base)',
                border: '1px solid var(--border-default)',
                borderRadius: 'var(--radius-sm)',
              }}
            >
              <div
                className="flex items-center justify-between gap-2 px-3 py-2"
                style={{ backgroundColor: 'var(--bg-input)', borderBottom: '1px solid var(--border-default)' }}
              >
                <div className="flex items-center gap-2 text-xs">
                  <FileText size={13} style={{ color: 'var(--accent-primary)' }} />
                  <span className="font-medium">Коммерческое предложение</span>
                </div>
                <span className="num text-[11px]" style={{ color: 'var(--accent-primary)' }}>
                  /q/{sampleSlug ?? 'sm3d01corp'}
                </span>
              </div>

              <div className="grid grid-cols-3 text-[11px]" style={{ borderBottom: '1px solid var(--border-default)' }}>
                <div className="p-2.5" style={{ borderRight: '1px solid var(--border-default)' }}>
                  <div className="text-[10px] uppercase" style={{ color: 'var(--text-secondary)' }}>
                    Доступ
                  </div>
                  <div className="num mt-0.5">Без логина</div>
                </div>
                <div className="p-2.5" style={{ borderRight: '1px solid var(--border-default)' }}>
                  <div className="text-[10px] uppercase" style={{ color: 'var(--text-secondary)' }}>
                    Скрыто
                  </div>
                  <div className="num mt-0.5">Себест. и маржа</div>
                </div>
                <div className="p-2.5">
                  <div className="text-[10px] uppercase" style={{ color: 'var(--text-secondary)' }}>
                    Экспорт
                  </div>
                  <div className="num mt-0.5">PDF клиента</div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 px-3 py-2 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                <span>Неизменяемый снимок расчёта фиксирует цену заказа навсегда.</span>
              </div>
            </div>
          </div>

          <div className="mt-4">
            <button
              type="button"
              disabled={openingSampleQuote}
              onClick={onOpenSampleQuote}
              className="btn w-full"
              style={{ borderColor: 'var(--accent-primary)', color: 'var(--text-primary)' }}
            >
              {openingSampleQuote ? <Loader2 size={14} className="animate-spin" /> : <ArrowUpRight size={14} />}
              <span className="num">
                {openingSampleQuote
                  ? 'Загрузка примера...'
                  : `Открыть живой пример /q/${sampleSlug ?? '...'}`}
              </span>
            </button>
          </div>
        </div>

        {/* ВИДЖЕТ 4: Архитектура и API */}
        <div className="flex flex-col justify-between p-4" style={{ backgroundColor: 'var(--bg-panel)' }}>
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="num text-[10px] uppercase tracking-wider" style={{ color: 'var(--accent-primary)' }}>
                  04 · Архитектура и API
                </div>
                <div className="mt-0.5 text-sm font-semibold">Вычислительная геометрия и асинхронный стек</div>
              </div>
              <Terminal size={14} style={{ color: 'var(--text-secondary)' }} />
            </div>

            {/* Формула объёма знаковых тетраэдров */}
            <div
              className="mt-3 px-3 py-2.5"
              style={{
                backgroundColor: 'var(--bg-base)',
                border: '1px solid var(--border-default)',
                borderRadius: 'var(--radius-sm)',
              }}
            >
              <div className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
                Объём замкнутого треугольного меша (знаковые тетраэдры)
              </div>
              <div className="num mt-1.5 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                V = 1/6 * Σ v0 · (v1 × v2)
              </div>
              <div className="mt-1 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                Анализ STL/3MF выполняется локально за O(N) без отправки геометрии на сервер.
              </div>
            </div>

            {/* Живой статус API / PostgreSQL */}
            <div
              className="mt-3 grid grid-cols-3 text-xs"
              style={{
                gap: 1,
                backgroundColor: 'var(--border-default)',
                border: '1px solid var(--border-default)',
                borderRadius: 'var(--radius-sm)',
                overflow: 'hidden',
              }}
            >
              <div className="p-2" style={{ backgroundColor: 'var(--bg-base)' }}>
                <div className="text-[10px] uppercase" style={{ color: 'var(--text-secondary)' }}>
                  FastAPI
                </div>
                <div className="num mt-0.5 flex items-center gap-1.5 text-[11px]">
                  <span
                    className="inline-block h-2 w-2 shrink-0"
                    style={{
                      backgroundColor:
                        healthState === 'online'
                          ? 'var(--status-ok)'
                          : healthState === 'loading'
                            ? 'var(--status-warning)'
                            : 'var(--status-error)',
                    }}
                  />
                  <span>
                    {healthState === 'online' ? 'ОНЛАЙН' : healthState === 'loading' ? 'ПРОВЕРКА' : 'ОФЛАЙН'}
                  </span>
                </div>
              </div>

              <div className="p-2" style={{ backgroundColor: 'var(--bg-base)' }}>
                <div className="text-[10px] uppercase" style={{ color: 'var(--text-secondary)' }}>
                  PostgreSQL 16
                </div>
                <div
                  className="num mt-0.5 text-[11px]"
                  style={{
                    color: dbOnline
                      ? 'var(--status-ok)'
                      : healthState === 'loading'
                        ? 'var(--status-warning)'
                        : 'var(--status-error)',
                  }}
                >
                  {dbOnline ? 'ПОДКЛЮЧЕНА' : healthState === 'loading' ? 'ПРОВЕРКА...' : 'ОТКЛЮЧЕНА'}
                </div>
              </div>

              <div className="p-2" style={{ backgroundColor: 'var(--bg-base)' }}>
                <div className="text-[10px] uppercase" style={{ color: 'var(--text-secondary)' }}>
                  Задержка
                </div>
                <div className="num mt-0.5 text-[11px]">
                  {latencyMs != null ? `${latencyMs} мс` : '—'}
                </div>
              </div>
            </div>
          </div>

          <div className="mt-4 flex items-center justify-between gap-2">
            <span className="num text-[11px]" style={{ color: 'var(--text-secondary)' }}>
              SQLAlchemy 2.0 · asyncpg · Pydantic v2
            </span>
            <a
              href={API_DOCS_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="btn shrink-0"
            >
              <span>Swagger /docs</span>
              <ExternalLink size={13} />
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}
