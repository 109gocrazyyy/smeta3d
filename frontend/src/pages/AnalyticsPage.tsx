import { RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { RoiSection } from '../components/analytics/RoiSection';
import { api, ApiError } from '../lib/api';
import {
  fmtGrams,
  fmtKg,
  fmtMoney,
  fmtNum,
  fmtPercent,
  MATERIAL_COLORS,
  ORDER_STATUS_META,
} from '../lib/format';
import type { AnalyticsSummaryResponse } from '../types/api';

function KpiCell({
  label,
  value,
  sub,
  color,
}: {
  label: string;
  value: string;
  sub: string;
  color?: string;
}) {
  return (
    <div className="flex flex-col justify-between p-4" style={{ backgroundColor: 'var(--bg-panel)' }}>
      <div className="text-[11px] uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
        {label}
      </div>
      <div className="num mt-2 text-2xl font-semibold tracking-tight" style={{ color: color ?? 'var(--text-primary)' }}>
        {value}
      </div>
      <div className="num mt-1.5 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
        {sub}
      </div>
    </div>
  );
}

function MeterBar({ percent, color }: { percent: number; color: string }) {
  const clamped = Math.max(0, Math.min(100, percent));
  return (
    <div
      className="h-2 w-full overflow-hidden"
      style={{
        backgroundColor: 'var(--bg-input)',
        border: '1px solid var(--border-default)',
        borderRadius: '2px',
      }}
    >
      <div
        style={{
          width: `${clamped}%`,
          height: '100%',
          backgroundColor: color,
        }}
      />
    </div>
  );
}

export function AnalyticsPage() {
  const [data, setData] = useState<AnalyticsSummaryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadSummary = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.analytics.summary(signal);
      setData(res);
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return;
      setError(e instanceof ApiError ? e.message : 'Не удалось загрузить аналитику.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const ctrl = new AbortController();
    void loadSummary(ctrl.signal);
    return () => ctrl.abort();
  }, [loadSummary]);

  const totalWeightG = data ? data.material_usage.reduce((acc, m) => acc + m.total_weight_g, 0) : 0;
  const totalMatCost = data ? data.material_usage.reduce((acc, m) => acc + m.total_material_cost, 0) : 0;
  const costShare =
    data && data.total_revenue > 0 ? Math.max(0, Math.min(100, (data.total_cost / data.total_revenue) * 100)) : 0;
  const profitShare =
    data && data.total_revenue > 0 ? Math.max(0, Math.min(100, (data.total_profit / data.total_revenue) * 100)) : 0;

  return (
    <div className="flex min-h-full w-full flex-col overflow-x-hidden md:h-full md:overflow-hidden">
      {/* Шапка */}
      <div
        className="flex shrink-0 flex-wrap items-center justify-between gap-3 px-4 py-3"
        style={{ backgroundColor: 'var(--bg-panel)', borderBottom: '1px solid var(--border-default)' }}
      >
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h1 className="text-sm font-semibold uppercase tracking-wider">Аналитика</h1>
          {data && (
            <span className="num text-xs" style={{ color: 'var(--text-secondary)' }}>
              Расход пластика: {totalWeightG >= 1000 ? fmtKg(totalWeightG / 1000) : fmtGrams(totalWeightG)}
            </span>
          )}
        </div>
        <button type="button" className="btn" disabled={loading} onClick={() => void loadSummary()}>
          <RefreshCw size={14} />
          Обновить
        </button>
      </div>

      {/* Контент */}
      <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto p-4">
        {loading && !data ? (
          <div className="num flex h-48 items-center justify-center text-xs" style={{ color: 'var(--text-secondary)' }}>
            ЗАГРУЗКА АНАЛИТИКИ...
          </div>
        ) : error ? (
          <div
            className="panel flex flex-col items-start gap-2 p-4 text-xs"
            style={{ borderColor: 'var(--status-error)' }}
          >
            <span style={{ color: 'var(--status-error)' }}>{error}</span>
            <button type="button" className="btn" onClick={() => void loadSummary()}>
              Повторить
            </button>
          </div>
        ) : data ? (
          <div className="mx-auto flex max-w-6xl flex-col gap-4">
            {/* Верхняя строка KPI в 1px сетке */}
            <div
              className="grid grid-cols-1 gap-px sm:grid-cols-2 lg:grid-cols-4"
              style={{
                backgroundColor: 'var(--border-default)',
                border: '1px solid var(--border-default)',
                borderRadius: 'var(--radius-sm)',
                overflow: 'hidden',
              }}
            >
              <KpiCell
                label="Общая выручка"
                value={fmtMoney(data.total_revenue)}
                sub={`Себестоимость: ${fmtMoney(data.total_cost)}`}
                color="var(--accent-primary)"
              />
              <KpiCell
                label="Чистая прибыль"
                value={fmtMoney(data.total_profit)}
                sub="По активным и завершённым заказам"
                color={data.total_profit < 0 ? 'var(--status-error)' : 'var(--status-ok)'}
              />
              <KpiCell
                label="Средняя маржа"
                value={fmtPercent(data.average_margin_percent)}
                sub="Отношение прибыли к выручке"
                color={
                  data.average_margin_percent < 0
                    ? 'var(--status-error)'
                    : data.average_margin_percent < 15 && data.total_revenue > 0
                      ? 'var(--status-warning)'
                      : 'var(--text-primary)'
                }
              />
              <KpiCell
                label="Всего заказов"
                value={String(data.total_orders)}
                sub={`Актив.: ${data.active_orders} · Заверш.: ${data.completed_orders} · Отм.: ${data.cancelled_orders}`}
              />
            </div>

            {/* Структура выручки (себестоимость / прибыль) */}
            {data.total_revenue > 0 && (
              <section className="panel overflow-hidden">
                <div className="section-title flex flex-wrap items-center justify-between gap-1">
                  <span>Структура выручки</span>
                  <span className="num normal-case">
                    Себестоимость {fmtPercent(costShare)} / Прибыль {fmtPercent(profitShare)}
                  </span>
                </div>
                <div className="p-4">
                  <svg
                    viewBox="0 0 1000 22"
                    preserveAspectRatio="none"
                    className="block h-5 w-full"
                    style={{
                      border: '1px solid var(--border-default)',
                      borderRadius: '2px',
                      backgroundColor: 'var(--bg-input)',
                    }}
                    role="img"
                    aria-label={`Себестоимость ${fmtPercent(costShare)}, прибыль ${fmtPercent(profitShare)}`}
                  >
                    <rect x={0} y={0} width={Math.round(costShare * 10)} height={22} fill="#3B82F6" />
                    <rect
                      x={Math.round(costShare * 10)}
                      y={0}
                      width={Math.max(0, 1000 - Math.round(costShare * 10))}
                      height={22}
                      fill={data.total_profit >= 0 ? '#22C55E' : '#EF4444'}
                    />
                  </svg>
                  <div className="num mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2">
                      <span className="inline-block h-2.5 w-2.5" style={{ backgroundColor: '#3B82F6' }} />
                      <span style={{ color: 'var(--text-secondary)' }}>Себестоимость:</span>
                      <span>{fmtMoney(data.total_cost)}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span
                        className="inline-block h-2.5 w-2.5"
                        style={{ backgroundColor: data.total_profit >= 0 ? '#22C55E' : '#EF4444' }}
                      />
                      <span style={{ color: 'var(--text-secondary)' }}>Чистая прибыль:</span>
                      <span>{fmtMoney(data.total_profit)}</span>
                    </div>
                  </div>
                </div>
              </section>
            )}

            {/* Разбивки: по статусам и по материалам */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {/* Заказы по статусам */}
              <section className="panel flex flex-col overflow-hidden">
                <div className="section-title flex flex-wrap items-center justify-between gap-1">
                  <span>Заказы по статусам</span>
                  <span className="num normal-case">{data.total_orders} шт</span>
                </div>

                {data.total_orders === 0 ? (
                  <div className="p-6 text-center text-xs" style={{ color: 'var(--text-secondary)' }}>
                    Нет данных по заказам. Создайте первый заказ в Калькуляторе.
                  </div>
                ) : (
                  <div className="flex flex-col gap-3 p-4">
                    {/* Составная шкала */}
                    <div
                      className="flex h-3 w-full overflow-hidden"
                      style={{
                        backgroundColor: 'var(--bg-input)',
                        border: '1px solid var(--border-default)',
                        borderRadius: '2px',
                      }}
                    >
                      {data.orders_by_status.map((item) => {
                        if (item.count === 0) return null;
                        const pct = (item.count / data.total_orders) * 100;
                        return (
                          <div
                            key={item.status}
                            title={`${ORDER_STATUS_META[item.status].label}: ${item.count} (${fmtPercent(pct)})`}
                            style={{
                              width: `${pct}%`,
                              backgroundColor: ORDER_STATUS_META[item.status].color,
                            }}
                          />
                        );
                      })}
                    </div>

                    <div className="flex flex-col divide-y" style={{ borderColor: 'var(--border-default)' }}>
                      {data.orders_by_status.map((item) => {
                        const meta = ORDER_STATUS_META[item.status];
                        const pct = data.total_orders > 0 ? (item.count / data.total_orders) * 100 : 0;
                        return (
                          <div
                            key={item.status}
                            className="flex flex-col gap-1.5 py-2.5 first:pt-1 last:pb-0"
                            style={{ borderColor: 'var(--border-default)' }}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                              <div className="flex items-center gap-2">
                                <span
                                  className="inline-block h-2.5 w-2.5 shrink-0"
                                  style={{ backgroundColor: meta.color }}
                                />
                                <span className="font-medium">{meta.label}</span>
                              </div>
                              <div className="num flex items-center gap-2 sm:gap-3">
                                <span>
                                  {item.count} шт{' '}
                                  <span style={{ color: 'var(--text-secondary)' }}>({fmtPercent(pct)})</span>
                                </span>
                                <span className="min-w-[80px] text-right font-medium sm:w-24">{fmtMoney(item.revenue)}</span>
                              </div>
                            </div>
                            <MeterBar percent={pct} color={meta.color} />
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </section>

              {/* Расход и стоимость по материалам */}
              <section className="panel flex flex-col overflow-hidden">
                <div className="section-title flex flex-wrap items-center justify-between gap-1">
                  <span>Расход по материалам</span>
                  <span className="num normal-case">
                    {fmtMoney(totalMatCost)} · {totalWeightG >= 1000 ? fmtKg(totalWeightG / 1000) : fmtGrams(totalWeightG)}
                  </span>
                </div>

                {data.material_usage.length === 0 ? (
                  <div className="p-6 text-center text-xs" style={{ color: 'var(--text-secondary)' }}>
                    Нет данных по расходу пластика (учитываются все заказы, кроме отменённых).
                  </div>
                ) : (
                  <div className="flex flex-col gap-3 p-4">
                    {/* Составная шкала веса */}
                    <div
                      className="flex h-3 w-full overflow-hidden"
                      style={{
                        backgroundColor: 'var(--bg-input)',
                        border: '1px solid var(--border-default)',
                        borderRadius: '2px',
                      }}
                    >
                      {data.material_usage.map((item) => {
                        if (item.total_weight_g <= 0 || totalWeightG <= 0) return null;
                        const pct = (item.total_weight_g / totalWeightG) * 100;
                        const barColor = MATERIAL_COLORS[item.material_type] ?? '#3B82F6';
                        return (
                          <div
                            key={item.material_type}
                            title={`${item.material_type}: ${fmtGrams(item.total_weight_g)} (${fmtPercent(pct)})`}
                            style={{ width: `${pct}%`, backgroundColor: barColor }}
                          />
                        );
                      })}
                    </div>

                    <div className="flex flex-col divide-y" style={{ borderColor: 'var(--border-default)' }}>
                      {data.material_usage.map((item) => {
                        const weightPct = totalWeightG > 0 ? (item.total_weight_g / totalWeightG) * 100 : 0;
                        const costPct = totalMatCost > 0 ? (item.total_material_cost / totalMatCost) * 100 : 0;
                        const barColor = MATERIAL_COLORS[item.material_type] ?? '#3B82F6';
                        return (
                          <div
                            key={item.material_type}
                            className="flex flex-col gap-1.5 py-2.5 first:pt-1 last:pb-0"
                            style={{ borderColor: 'var(--border-default)' }}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                              <div className="flex items-center gap-2">
                                <span
                                  className="inline-block h-2.5 w-2.5 shrink-0"
                                  style={{ backgroundColor: barColor }}
                                />
                                <span className="num font-semibold">{item.material_type}</span>
                                <span className="num text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                                  {item.orders_count} зак.
                                </span>
                              </div>
                              <div className="num flex items-center gap-2 sm:gap-3">
                                <span>
                                  {item.total_weight_g >= 1000
                                    ? `${fmtNum(item.total_weight_kg)} кг`
                                    : fmtGrams(item.total_weight_g)}{' '}
                                  <span style={{ color: 'var(--text-secondary)' }}>({fmtPercent(weightPct)})</span>
                                </span>
                                <span className="min-w-[80px] text-right font-medium sm:w-24">
                                  {fmtMoney(item.total_material_cost)}
                                </span>
                              </div>
                            </div>
                            <MeterBar percent={weightPct} color={barColor} />
                            <div className="num flex justify-between text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                              <span>Доля по массе: {fmtPercent(weightPct)}</span>
                              <span>Доля затрат на пластик: {fmtPercent(costPct)}</span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </section>
            </div>

            {/* Окупаемость оборудования */}
            <RoiSection />
          </div>
        ) : null}
      </div>
    </div>
  );
}
