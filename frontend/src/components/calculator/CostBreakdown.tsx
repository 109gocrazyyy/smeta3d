import type { QuoteCalculateResponse } from '../../types/api';
import { fmtGrams, fmtMoney, fmtPercent } from '../../lib/format';

function Row({ label, value, strong, color }: { label: string; value: string; strong?: boolean; color?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-2 px-3 py-1" style={{ fontWeight: strong ? 600 : 400 }}>
      <span style={{ color: strong ? 'var(--text-primary)' : 'var(--text-secondary)' }}>{label}</span>
      <span className="num whitespace-nowrap" style={{ color: color ?? 'var(--text-primary)' }}>{value}</span>
    </div>
  );
}

const Sep = () => <div style={{ borderTop: '1px solid var(--border-default)' }} />;

export function CostBreakdown({ r }: { r: QuoteCalculateResponse }) {
  const marginColor = r.margin_percent < 0 ? 'var(--status-error)' : r.margin_percent < 15 ? 'var(--status-warning)' : 'var(--text-primary)';
  const profitColor = r.profit < 0 ? 'var(--status-error)' : 'var(--text-primary)';
  const hasSupports = r.supports_weight_g > 0 || r.supports_cost > 0;
  return (
    <div className="text-xs">
      <Row label="Пластик" value={fmtMoney(r.material_cost)} />
      {hasSupports && (
        <Row
          label={`Поддержки (+${fmtGrams(r.supports_weight_g)})`}
          value={fmtMoney(r.supports_cost)}
          color="var(--status-warning)"
        />
      )}
      <Row label="Электроэнергия" value={fmtMoney(r.electricity_cost)} />
      <Row label="Амортизация принтера" value={fmtMoney(r.depreciation_cost)} />
      <Row label="Труд / постобработка" value={fmtMoney(r.labor_cost)} />
      <Row label="Резерв на брак" value={fmtMoney(r.defect_reserve_cost)} />
      <Sep />
      <Row label="Себестоимость" value={fmtMoney(r.cost_price)} strong />
      <Row label="Себестоимость за 1 шт" value={fmtMoney(r.unit_cost_price)} />
      <Sep />
      <div className="px-3 py-2" style={{ backgroundColor: 'var(--bg-input)' }}>
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-[11px] uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>Цена клиенту</span>
          <span className="num text-lg font-semibold" style={{ color: 'var(--accent-primary)' }}>{fmtMoney(r.total_price)}</span>
        </div>
      </div>
      <Row label="Цена за 1 шт" value={fmtMoney(r.unit_price)} strong />
      <Sep />
      <Row label="Чистая прибыль" value={fmtMoney(r.profit)} color={profitColor} strong />
      <Row label="Маржа" value={fmtPercent(r.margin_percent)} color={marginColor} strong />
    </div>
  );
}
