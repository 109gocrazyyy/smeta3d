import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { api, ApiError } from '../../lib/api';
import { fmtMoney, fmtNum, fmtPercent } from '../../lib/format';
import { parseSnapshot } from '../../lib/snapshot';
import type { OrderResponse, PrinterPresetResponse } from '../../types/api';

/** Календарных дней в месяце для прогноза (принтеры работают и без оператора). */
const DAYS_PER_MONTH = 30;
const MONTHS = 12;
/** Минимум реальных заказов, при котором статистика студии считается достоверной. */
const MIN_ORDERS_FOR_STATS = 3;
/** Бенчмарк малой студии при нехватке данных. */
const BENCH_PROFIT_PER_HOUR = 150;
const BENCH_PROFIT_PER_ORDER = 1800;

const COLOR_GRID = '#232730';
const COLOR_TEXT = '#8B949E';
const COLOR_ACCENT = '#3B82F6';
const COLOR_COST = '#F59E0B';
const COLOR_OK = '#22C55E';

interface StudioStats {
  orders: number;
  profitPerHour: number;
  profitPerOrder: number;
  isBenchmark: boolean;
}

function computeStudioStats(orders: OrderResponse[]): StudioStats {
  let profit = 0;
  let hours = 0;
  let count = 0;
  for (const o of orders) {
    if (o.status === 'cancelled') continue;
    const h = parseSnapshot(o.calculation_snapshot).metrics.totalPrintHours;
    if (!(h > 0)) continue;
    profit += o.profit;
    hours += h;
    count += 1;
  }
  if (count >= MIN_ORDERS_FOR_STATS && hours > 0) {
    return {
      orders: count,
      profitPerHour: profit / hours,
      profitPerOrder: profit / count,
      isBenchmark: false,
    };
  }
  return {
    orders: count,
    profitPerHour: BENCH_PROFIT_PER_HOUR,
    profitPerOrder: BENCH_PROFIT_PER_ORDER,
    isBenchmark: true,
  };
}

function fmtCompact(v: number): string {
  const abs = Math.abs(v);
  if (abs >= 1_000_000) return `${fmtNum(v / 1_000_000)} млн`;
  if (abs >= 1_000) return `${fmtNum(Math.round(v / 100) / 10)} тыс`;
  return fmtNum(Math.round(v));
}

function niceCeil(v: number): number {
  if (v <= 0) return 1;
  const pow = 10 ** Math.floor(Math.log10(v));
  const n = v / pow;
  const step = n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10;
  return step * pow;
}

function fmtDuration(months: number): string {
  if (!Number.isFinite(months)) return '—';
  return `${fmtNum(Math.round(months * 10) / 10)} мес`;
}

function useElementWidth<T extends HTMLElement>(): [RefObject<T | null>, number] {
  const ref = useRef<T | null>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  return [ref, width];
}

function RoiKpi({ label, value, sub, color }: { label: string; value: string; sub: string; color?: string }) {
  return (
    <div className="flex min-w-0 flex-col justify-between p-4" style={{ backgroundColor: 'var(--bg-panel)' }}>
      <div className="text-[11px] uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
        {label}
      </div>
      <div className="num mt-2 truncate text-xl font-semibold tracking-tight" style={{ color: color ?? 'var(--text-primary)' }}>
        {value}
      </div>
      <div className="num mt-1.5 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
        {sub}
      </div>
    </div>
  );
}

interface ChartProps {
  width: number;
  cost: number;
  monthlyProfit: number;
  breakEvenMonths: number | null;
}

/** Векторный график окупаемости: накопленная прибыль за 12 месяцев против стоимости принтера. */
function RoiChart({ width, cost, monthlyProfit, breakEvenMonths }: ChartProps) {
  const W = Math.max(width, 280);
  const H = 260;
  const m = { l: W < 420 ? 46 : 58, r: 14, t: 18, b: 34 };
  const iw = W - m.l - m.r;
  const ih = H - m.t - m.b;

  const cumEnd = Math.max(0, monthlyProfit) * MONTHS;
  const yMax = niceCeil(Math.max(cost, cumEnd) * 1.08);
  const x = (month: number) => m.l + (month / MONTHS) * iw;
  const y = (value: number) => m.t + ih - (Math.min(Math.max(value, 0), yMax) / yMax) * ih;

  const points = Array.from({ length: MONTHS + 1 }, (_, i) => `${x(i)},${y(Math.max(0, monthlyProfit) * i)}`).join(' ');
  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * yMax);
  const xStep = W < 420 ? 2 : 1;
  const xTicks = Array.from({ length: MONTHS + 1 }, (_, i) => i).filter((i) => i % xStep === 0);
  const showBreak = breakEvenMonths !== null && breakEvenMonths <= MONTHS;
  const bx = showBreak ? x(breakEvenMonths) : 0;
  const by = y(cost);
  const labelLeft = showBreak && bx > W * 0.62;

  return (
    <svg
      width={W}
      height={H}
      viewBox={`0 0 ${W} ${H}`}
      className="block max-w-full"
      role="img"
      aria-label={`Кривая окупаемости за ${MONTHS} месяцев`}
      style={{ fontFamily: "'JetBrains Mono', ui-monospace, monospace", fontVariantNumeric: 'tabular-nums' }}
    >
      {/* Сетка и подписи оси Y */}
      {yTicks.map((v) => (
        <g key={v}>
          <line x1={m.l} x2={W - m.r} y1={y(v)} y2={y(v)} stroke={COLOR_GRID} strokeWidth={1} />
          <text x={m.l - 6} y={y(v) + 3.5} textAnchor="end" fontSize={10} fill={COLOR_TEXT}>
            {fmtCompact(v)}
          </text>
        </g>
      ))}
      {/* Ось X */}
      {xTicks.map((i) => (
        <g key={i}>
          <line x1={x(i)} x2={x(i)} y1={m.t + ih} y2={m.t + ih + 4} stroke={COLOR_TEXT} strokeWidth={1} />
          <text x={x(i)} y={m.t + ih + 16} textAnchor="middle" fontSize={10} fill={COLOR_TEXT}>
            {i}
          </text>
        </g>
      ))}
      <line x1={m.l} x2={W - m.r} y1={m.t + ih} y2={m.t + ih} stroke={COLOR_TEXT} strokeWidth={1} />
      <line x1={m.l} x2={m.l} y1={m.t} y2={m.t + ih} stroke={COLOR_TEXT} strokeWidth={1} />
      <text x={m.l + iw / 2} y={H - 4} textAnchor="middle" fontSize={10} fill={COLOR_TEXT}>
        Месяцы работы, мес
      </text>
      <text x={m.l + 4} y={m.t - 5} fontSize={10} fill={COLOR_TEXT}>
        ₽ накопленной прибыли
      </text>

      {/* Стоимость принтера — пунктир */}
      <line x1={m.l} x2={W - m.r} y1={by} y2={by} stroke={COLOR_COST} strokeWidth={1.5} strokeDasharray="6 4" />
      <text x={W - m.r - 4} y={by - 5} textAnchor="end" fontSize={10} fill={COLOR_COST}>
        Принтер: {fmtMoney(cost)}
      </text>

      {/* Кривая накопленной прибыли */}
      <polyline points={points} fill="none" stroke={COLOR_ACCENT} strokeWidth={2} strokeLinejoin="round" />

      {/* Точка безубыточности */}
      {showBreak && (
        <g>
          <line x1={bx} x2={bx} y1={by} y2={m.t + ih} stroke={COLOR_OK} strokeWidth={1} strokeDasharray="3 3" />
          <circle cx={bx} cy={by} r={5} fill="#0B0D10" stroke={COLOR_OK} strokeWidth={2} />
          <text
            x={labelLeft ? bx - 9 : bx + 9}
            y={by + 16}
            textAnchor={labelLeft ? 'end' : 'start'}
            fontSize={10}
            fill={COLOR_OK}
          >
            Break-even · {fmtDuration(breakEvenMonths)}
          </text>
        </g>
      )}
    </svg>
  );
}

export function RoiSection() {
  const [printers, setPrinters] = useState<PrinterPresetResponse[]>([]);
  const [orders, setOrders] = useState<OrderResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [printerId, setPrinterId] = useState('');
  const [hoursPerDay, setHoursPerDay] = useState(8);
  const [chartRef, chartWidth] = useElementWidth<HTMLDivElement>();

  useEffect(() => {
    const ctrl = new AbortController();
    (async () => {
      try {
        const [p, o] = await Promise.all([api.presets.printers(), api.orders.list(undefined, ctrl.signal)]);
        if (ctrl.signal.aborted) return;
        setPrinters(p);
        setOrders(o);
        setPrinterId((prev) => prev || (p.find((x) => x.is_default) ?? p[0])?.id || '');
      } catch (e) {
        if (e instanceof DOMException && e.name === 'AbortError') return;
        setError(e instanceof ApiError ? e.message : 'Не удалось загрузить данные для расчёта окупаемости.');
      } finally {
        if (!ctrl.signal.aborted) setLoading(false);
      }
    })();
    return () => ctrl.abort();
  }, []);

  const printer = printers.find((p) => p.id === printerId) ?? null;
  const stats = useMemo(() => computeStudioStats(orders), [orders]);

  const calc = useMemo(() => {
    if (!printer) return null;
    const cost = printer.purchase_price;
    const dailyProfit = stats.profitPerHour * hoursPerDay;
    const monthlyProfit = dailyProfit * DAYS_PER_MONTH;
    const profitable = dailyProfit > 0;
    const breakEvenDays = profitable ? cost / dailyProfit : null;
    const breakEvenMonths = breakEvenDays !== null ? breakEvenDays / DAYS_PER_MONTH : null;
    const ordersToPayback = stats.profitPerOrder > 0 ? Math.ceil(cost / stats.profitPerOrder) : null;
    const net12 = monthlyProfit * MONTHS - cost;
    const roi = cost > 0 ? (net12 / cost) * 100 : 0;
    return { cost, monthlyProfit, breakEvenDays, breakEvenMonths, ordersToPayback, net12, roi };
  }, [printer, stats, hoursPerDay]);

  return (
    <section className="panel overflow-hidden">
      <div className="section-title flex flex-wrap items-center justify-between gap-1">
        <span>Окупаемость оборудования (ROI)</span>
        <span className="num normal-case">{MONTHS} мес · {DAYS_PER_MONTH} дн/мес</span>
      </div>

      {loading ? (
        <div className="num p-6 text-center text-xs" style={{ color: 'var(--text-secondary)' }}>
          ЗАГРУЗКА ДАННЫХ...
        </div>
      ) : error ? (
        <div className="p-4 text-xs" style={{ color: 'var(--status-error)' }}>
          {error}
        </div>
      ) : printers.length === 0 ? (
        <div className="p-6 text-center text-xs" style={{ color: 'var(--text-secondary)' }}>
          В базе нет принтеров. Добавьте принтер в разделе «Пресеты», чтобы рассчитать окупаемость.
        </div>
      ) : (
        <div className="flex flex-col gap-4 p-4">
          {/* Параметры */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="min-w-0">
              <label className="label" htmlFor="roi-printer">
                Принтер
              </label>
              <select id="roi-printer" className="field" value={printerId} onChange={(e) => setPrinterId(e.target.value)}>
                {printers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} · {fmtMoney(p.purchase_price)}
                  </option>
                ))}
              </select>
            </div>
            <div className="min-w-0">
              <div className="mb-1 flex items-center justify-between gap-2">
                <label className="label !mb-0" htmlFor="roi-hours">
                  Средняя загрузка студии
                </label>
                <span className="num text-xs font-semibold" style={{ color: 'var(--accent-primary)' }}>
                  {hoursPerDay} ч/день
                </span>
              </div>
              <input
                id="roi-hours"
                type="range"
                min={4}
                max={20}
                step={1}
                value={hoursPerDay}
                onChange={(e) => setHoursPerDay(Number(e.target.value))}
              />
              <div className="num mt-1 flex justify-between text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                <span>4 ч</span>
                <span>20 ч</span>
              </div>
            </div>
          </div>

          {/* Источник данных */}
          <div
            className="num px-3 py-2 text-[11px] leading-relaxed"
            style={{
              backgroundColor: 'var(--bg-input)',
              border: `1px solid ${stats.isBenchmark ? 'var(--status-warning)' : 'var(--border-default)'}`,
              borderRadius: 'var(--radius-sm)',
              color: stats.isBenchmark ? 'var(--status-warning)' : 'var(--text-secondary)',
            }}
          >
            {stats.isBenchmark
              ? `Бенчмарк: в базе мало заказов (${stats.orders} из ${MIN_ORDERS_FOR_STATS} необходимых), `
              : `По данным студии (${stats.orders} заказов): `}
            {fmtMoney(stats.profitPerHour)}/ч печати · {fmtMoney(stats.profitPerOrder)} прибыли на заказ.
            {!stats.isBenchmark && ' Прибыль учтена после амортизации — оценка консервативная.'}
          </div>

          {calc && (
            <>
              <div
                className="grid grid-cols-1 gap-px sm:grid-cols-2 lg:grid-cols-4"
                style={{
                  backgroundColor: 'var(--border-default)',
                  border: '1px solid var(--border-default)',
                  borderRadius: 'var(--radius-sm)',
                  overflow: 'hidden',
                }}
              >
                <RoiKpi
                  label="Точка безубыточности"
                  value={calc.breakEvenDays !== null ? `${fmtNum(Math.ceil(calc.breakEvenDays))} дн` : 'Не окупается'}
                  sub={calc.breakEvenMonths !== null ? `≈ ${fmtDuration(calc.breakEvenMonths)}` : 'Прибыль на час ≤ 0'}
                  color={calc.breakEvenDays !== null ? 'var(--accent-primary)' : 'var(--status-error)'}
                />
                <RoiKpi
                  label="Заказов до окупаемости"
                  value={calc.ordersToPayback !== null ? `${fmtNum(calc.ordersToPayback)} шт` : '—'}
                  sub={`При ${fmtMoney(stats.profitPerOrder)} прибыли на заказ`}
                />
                <RoiKpi
                  label={`Чистая прибыль за ${MONTHS} мес`}
                  value={fmtMoney(calc.net12)}
                  sub={`${fmtMoney(calc.monthlyProfit)} в месяц до вычета принтера`}
                  color={calc.net12 < 0 ? 'var(--status-error)' : 'var(--status-ok)'}
                />
                <RoiKpi
                  label="ROI за 12 месяцев"
                  value={fmtPercent(calc.roi)}
                  sub={`Вложения: ${fmtMoney(calc.cost)}`}
                  color={calc.roi < 0 ? 'var(--status-error)' : 'var(--status-ok)'}
                />
              </div>

              {/* График */}
              <div>
                <div ref={chartRef} className="w-full overflow-hidden">
                  {chartWidth > 0 && (
                    <RoiChart
                      width={chartWidth}
                      cost={calc.cost}
                      monthlyProfit={calc.monthlyProfit}
                      breakEvenMonths={calc.breakEvenMonths}
                    />
                  )}
                </div>
                <div className="num mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  <span className="flex items-center gap-1.5">
                    <span className="inline-block h-0.5 w-4" style={{ backgroundColor: COLOR_ACCENT }} />
                    Накопленная прибыль
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="inline-block w-4 border-t border-dashed" style={{ borderColor: COLOR_COST }} />
                    Стоимость принтера
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="inline-block h-2 w-2" style={{ border: `2px solid ${COLOR_OK}` }} />
                    Break-even
                  </span>
                </div>
                {calc.breakEvenMonths !== null && calc.breakEvenMonths > MONTHS && (
                  <div className="num mt-2 text-[11px]" style={{ color: 'var(--status-warning)' }}>
                    Окупаемость наступит позже, чем через {MONTHS} мес ({fmtDuration(calc.breakEvenMonths)}).
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}
