import { ChevronDown, ChevronRight } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  analyzePrintSetup,
  isEnclosedPrinter,
  type AdvisorSeverity,
  type PrintAdvisorAction,
} from '../../lib/printAdvisor';
import { useCalculatorStore } from '../../store/useCalculatorStore';

const SEVERITY_META: Record<
  AdvisorSeverity,
  { color: string; bg: string; border: string; badge: string }
> = {
  critical: {
    color: 'var(--status-error)',
    bg: 'rgba(239, 68, 68, 0.10)',
    border: 'rgba(239, 68, 68, 0.45)',
    badge: 'КРИТИЧНО',
  },
  warning: {
    color: 'var(--status-warning)',
    bg: 'rgba(245, 158, 11, 0.10)',
    border: 'rgba(245, 158, 11, 0.45)',
    badge: 'ВНИМАНИЕ',
  },
  tip: {
    color: 'var(--accent-primary)',
    bg: 'rgba(59, 130, 246, 0.10)',
    border: 'rgba(59, 130, 246, 0.45)',
    badge: 'СОВЕТ',
  },
};

const OK_META = {
  color: 'var(--status-ok)',
  bg: 'rgba(34, 197, 94, 0.10)',
  border: 'rgba(34, 197, 94, 0.40)',
};

function formatRecommendationCount(count: number): string {
  if (count === 0) return 'Параметры в норме';
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return `${count} совет`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${count} совета`;
  return `${count} советов`;
}

function TelemetryCell({
  label,
  value,
  highlightColor,
  borderRight,
}: {
  label: string;
  value: string;
  highlightColor?: string;
  borderRight?: boolean;
}) {
  return (
    <div
      className="min-w-0 px-2 py-1.5"
      style={{
        borderRight: borderRight ? '1px solid var(--border-default)' : undefined,
      }}
    >
      <div className="text-[9px] uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
        {label}
      </div>
      <div
        className="num truncate text-[11px] font-medium"
        style={{ color: highlightColor ?? 'var(--text-primary)' }}
      >
        {value}
      </div>
    </div>
  );
}

export function PrintAdvisorPanel() {
  const [open, setOpen] = useState(true);

  const dimensions = useCalculatorStore((s) => s.dimensions);
  const overhangPercent = useCalculatorStore((s) => s.overhangPercent);
  const printerId = useCalculatorStore((s) => s.printerId);
  const filamentId = useCalculatorStore((s) => s.filamentId);
  const printers = useCalculatorStore((s) => s.printers);
  const filaments = useCalculatorStore((s) => s.filaments);
  const infill = useCalculatorStore((s) => s.infill);
  const quantity = useCalculatorStore((s) => s.quantity);
  const includeSupports = useCalculatorStore((s) => s.includeSupports);
  const defectRate = useCalculatorStore((s) => s.defectRate);

  const setPrinterId = useCalculatorStore((s) => s.setPrinterId);
  const setIncludeSupports = useCalculatorStore((s) => s.setIncludeSupports);
  const setParams = useCalculatorStore((s) => s.setParams);

  const printer = useMemo(() => printers.find((p) => p.id === printerId) ?? null, [printers, printerId]);
  const filament = useMemo(() => filaments.find((f) => f.id === filamentId) ?? null, [filaments, filamentId]);

  const report = useMemo(
    () =>
      analyzePrintSetup({
        dimensions,
        overhangPercent,
        printer,
        printers,
        materialType: filament?.material_type ?? null,
        infill,
        quantity,
        includeSupports,
        defectRate,
      }),
    [
      dimensions,
      overhangPercent,
      printer,
      printers,
      filament?.material_type,
      infill,
      quantity,
      includeSupports,
      defectRate,
    ],
  );

  const applyAction = (action: PrintAdvisorAction) => {
    switch (action.type) {
      case 'select_printer':
        setPrinterId(action.printerId);
        break;
      case 'set_supports':
        setIncludeSupports(action.includeSupports);
        break;
      case 'set_infill':
        setParams({ infill: action.infill });
        break;
      case 'set_defect_rate':
        setParams({ defectRate: action.defectRate });
        break;
    }
  };

  const count = report.recommendations.length;
  const topSeverity: AdvisorSeverity | null = count > 0 ? report.recommendations[0].severity : null;
  const badgeStyle = topSeverity ? SEVERITY_META[topSeverity] : OK_META;

  const chamberMismatch =
    report.profile.chamber === 'Закрытая' && printer !== null && !isEnclosedPrinter(printer);

  return (
    <section
      style={{
        backgroundColor: 'var(--bg-panel)',
        borderBottom: '1px solid var(--border-default)',
      }}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-2 text-left transition-colors"
        style={{
          borderBottom: open ? '1px solid var(--border-default)' : undefined,
        }}
      >
        <span className="flex min-w-0 items-center gap-1.5">
          {open ? (
            <ChevronDown size={13} style={{ color: 'var(--text-secondary)', flexShrink: 0 }} />
          ) : (
            <ChevronRight size={13} style={{ color: 'var(--text-secondary)', flexShrink: 0 }} />
          )}
          <span
            className="truncate text-[11px] font-semibold uppercase tracking-[0.06em]"
            style={{ color: 'var(--text-secondary)' }}
          >
            Советник печати
          </span>
        </span>

        <span
          className="num shrink-0 px-1.5 py-0.5 text-[10px] font-medium leading-tight"
          style={{
            color: badgeStyle.color,
            backgroundColor: badgeStyle.bg,
            border: `1px solid ${badgeStyle.border}`,
            borderRadius: 'var(--radius-sm)',
          }}
        >
          {formatRecommendationCount(count)}
        </span>
      </button>

      {open && (
        <div className="flex flex-col gap-2.5 p-3">
          {/* Телеметрия рекомендуемых режимов под выбранный материал */}
          <div
            style={{
              backgroundColor: 'var(--bg-input)',
              border: '1px solid var(--border-default)',
              borderRadius: 'var(--radius-sm)',
              overflow: 'hidden',
            }}
          >
            <div
              className="grid grid-cols-3"
              style={{ borderBottom: '1px solid var(--border-default)' }}
            >
              <TelemetryCell label="Сопло" value={report.profile.nozzleTemp} borderRight />
              <TelemetryCell label="Стол" value={report.profile.bedTemp} borderRight />
              <TelemetryCell label="Обдув" value={report.profile.cooling} />
            </div>
            <div className="grid grid-cols-2">
              <TelemetryCell
                label="Камера"
                value={report.profile.chamber}
                highlightColor={chamberMismatch ? 'var(--status-warning)' : undefined}
                borderRight
              />
              <TelemetryCell
                label="Сушка"
                value={report.profile.drying}
                highlightColor={report.profile.dryingRequired ? 'var(--text-primary)' : 'var(--text-secondary)'}
              />
            </div>
          </div>

          {/* Список инженерных рекомендаций */}
          {count === 0 ? (
            <div
              className="px-2.5 py-2 text-[11px] leading-snug"
              style={{
                backgroundColor: 'var(--bg-input)',
                border: '1px solid var(--border-default)',
                borderLeft: '2px solid var(--status-ok)',
                borderRadius: 'var(--radius-sm)',
                color: 'var(--text-secondary)',
              }}
            >
              Режимы печати, габариты и оборудование согласованы — критических замечаний нет.
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {report.recommendations.map((rec) => {
                const meta = SEVERITY_META[rec.severity];
                return (
                  <div
                    key={rec.id}
                    className="flex flex-col gap-1.5 px-2.5 py-2"
                    style={{
                      backgroundColor: 'var(--bg-input)',
                      border: '1px solid var(--border-default)',
                      borderLeft: `2px solid ${meta.color}`,
                      borderRadius: 'var(--radius-sm)',
                    }}
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <span
                        className="text-xs font-medium leading-tight"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        {rec.title}
                      </span>
                      <span
                        className="num shrink-0 text-[9px] font-semibold tracking-wider"
                        style={{ color: meta.color }}
                      >
                        {meta.badge}
                      </span>
                    </div>

                    <p
                      className="m-0 text-[11px] leading-snug"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {rec.description}
                    </p>

                    {rec.action && (
                      <div className="pt-0.5">
                        <button
                          type="button"
                          onClick={() => applyAction(rec.action!)}
                          className="num inline-flex h-6 cursor-pointer items-center px-2 text-[11px] font-medium transition-colors"
                          style={{
                            backgroundColor: 'var(--bg-panel)',
                            color: meta.color,
                            border: `1px solid ${meta.border}`,
                            borderRadius: 'var(--radius-sm)',
                          }}
                        >
                          {rec.action.label}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
