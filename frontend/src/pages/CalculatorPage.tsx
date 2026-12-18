import { Download, FileText, Save } from 'lucide-react';
import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { CostBreakdown } from '../components/calculator/CostBreakdown';
import { SaveOrderModal } from '../components/calculator/SaveOrderModal';
import { NumField } from '../components/ui/NumField';
import { exportQuoteCsv } from '../lib/exportCsv';
import { exportQuotePdf } from '../lib/exportPdf';
import { fmtGrams, fmtNum, fmtMoney } from '../lib/format';
import { useAuthStore } from '../store/useAuthStore';
import { buildCalcRequest, useCalculatorStore, type PrintParams } from '../store/useCalculatorStore';

// three.js грузится отдельным чанком, чтобы не утяжелять основной бандл
const Viewport3D = lazy(() => import('../components/viewer/Viewport3D').then((m) => ({ default: m.Viewport3D })));

function ViewportFallback() {
  return (
    <div className="grid-bg flex h-full min-h-[240px] w-full items-center justify-center">
      <div className="panel num px-3 py-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
        Инициализация 3D-движка...
      </div>
    </div>
  );
}

function Telemetry({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 px-3 py-1.5" style={{ borderRight: '1px solid var(--border-default)' }}>
      <div className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>{label}</div>
      <div className="num truncate text-xs">{value}</div>
    </div>
  );
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section style={{ borderBottom: '1px solid var(--border-default)' }}>
      <div className="section-title">{title}</div>
      <div className="p-3">{children}</div>
    </section>
  );
}

interface SliderProps {
  label: string;
  field: keyof PrintParams;
  min: number;
  max: number;
  step: number;
  suffix: string;
  integer?: boolean;
  slider?: boolean;
}

function ParamRow({ label, field, min, max, step, suffix, integer, slider }: SliderProps) {
  const value = useCalculatorStore((s) => s[field]);
  const setParams = useCalculatorStore((s) => s.setParams);
  return (
    <div>
      <div className="mb-1 flex items-center justify-between gap-2">
        <label className="label !mb-0">{label}</label>
        <div className="w-[88px] shrink-0">
          <NumField
            value={value}
            integer={integer}
            max={max}
            suffix={suffix}
            onChange={(v) => setParams({ [field]: v ?? (field === 'quantity' ? 1 : field === 'infill' ? 5 : 0) } as Partial<PrintParams>)}
          />
        </div>
      </div>
      {slider && (
        <input type="range" min={min} max={max} step={step} value={Math.min(Math.max(value, min), max)} onChange={(e) => setParams({ [field]: Number(e.target.value) } as Partial<PrintParams>)} />
      )}
    </div>
  );
}

export function CalculatorPage() {
  const s = useCalculatorStore();
  const studioName = useAuthStore((u) => u.user?.studio_name ?? 'Смета3D');
  const [saveOpen, setSaveOpen] = useState(false);
  const [weightMode, setWeightMode] = useState<'volume' | 'weight'>('volume');
  const [pdfBusy, setPdfBusy] = useState(false);
  const [exportErr, setExportErr] = useState<string | null>(null);

  useEffect(() => {
    void useCalculatorStore.getState().loadPresets();
  }, []);

  // Новая модель из 3D-вьювера — возвращаемся к расчёту по объёму (ручной вес уже сброшен в сторе)
  useEffect(() => {
    if (s.meshRevision > 0) setWeightMode('volume');
  }, [s.meshRevision]);

  // Живой пересчёт с debounce 250 мс
  const reqKey = JSON.stringify(buildCalcRequest(s));
  useEffect(() => {
    const ctrl = new AbortController();
    const t = setTimeout(() => void useCalculatorStore.getState().calculate(ctrl.signal), 250);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [reqKey]);

  const printer = s.printers.find((p) => p.id === s.printerId);
  const filament = s.filaments.find((f) => f.id === s.filamentId);
  const canSave = !!s.result && !s.calcError;
  const dim = s.dimensions;
  const hasDim = dim.x > 0 || dim.y > 0 || dim.z > 0;

  const switchMode = (m: 'volume' | 'weight') => {
    setWeightMode(m);
    // Ручной вес имеет приоритет на бэкенде, поэтому объём модели не теряем —
    // при возврате к режиму «По объёму» расчёт сразу вернётся к данным из вьювера.
    if (m === 'volume') s.setGeometry({ manualWeightG: null });
  };

  const onExportCsv = () => {
    if (!s.result) return;
    setExportErr(null);
    exportQuoteCsv({
      studioName,
      modelFilename: s.filename.trim() || 'model.stl',
      dimensions: hasDim ? dim : null,
      snapshot: s.result.calculation_snapshot,
    });
  };

  const onExportPdf = async () => {
    if (!s.result || pdfBusy) return;
    setPdfBusy(true);
    setExportErr(null);
    try {
      await exportQuotePdf({
        studioName,
        modelFilename: s.filename.trim() || 'model.stl',
        dimensions: hasDim ? dim : null,
        snapshot: s.result.calculation_snapshot,
      });
    } catch {
      setExportErr('Не удалось сформировать PDF.');
    } finally {
      setPdfBusy(false);
    }
  };

  return (
    <div className="flex min-h-full w-full flex-col overflow-x-hidden lg:h-full lg:flex-row">
      {/* Рабочая область */}
      <div className="flex min-w-0 flex-col lg:min-h-0 lg:flex-[3] lg:border-r lg:border-[var(--border-default)]">
        <div className="grid grid-cols-2 sm:grid-cols-4" style={{ backgroundColor: 'var(--bg-panel)', borderBottom: '1px solid var(--border-default)' }}>
          <Telemetry label="Файл" value={s.filename || '—'} />
          <Telemetry label="Габариты, мм" value={hasDim ? `${fmtNum(dim.x)}×${fmtNum(dim.y)}×${fmtNum(dim.z)}` : '—'} />
          <Telemetry label="Объём" value={s.volumeCm3 ? `${fmtNum(s.volumeCm3)} см³` : '—'} />
          <Telemetry label="Вес (1 шт)" value={s.result ? fmtGrams(s.result.weight_per_unit_g) : s.manualWeightG ? fmtGrams(s.manualWeightG) : '—'} />
        </div>

        <div className="h-[300px] min-h-[240px] w-full sm:h-[360px] lg:h-auto lg:min-h-0 lg:flex-1">
          <Suspense fallback={<ViewportFallback />}>
            <Viewport3D />
          </Suspense>
        </div>

        <div style={{ backgroundColor: 'var(--bg-panel)', borderTop: '1px solid var(--border-default)' }}>
          <div className="section-title">Параметры модели (ручной ввод)</div>
          <div className="grid grid-cols-1 gap-3 p-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="label" htmlFor="fname">Имя модели</label>
              <input id="fname" className="field" placeholder="model.stl" maxLength={255} value={s.filename} onChange={(e) => s.setGeometry({ filename: e.target.value })} />
            </div>
            <div className="sm:col-span-2">
              <div className="mb-2 grid grid-cols-2" style={{ border: '1px solid var(--border-default)', borderRadius: 'var(--radius-sm)' }}>
                {(['volume', 'weight'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => switchMode(m)}
                    className="cursor-pointer py-1.5 text-xs"
                    style={{
                      backgroundColor: weightMode === m ? 'var(--bg-input)' : 'transparent',
                      color: weightMode === m ? 'var(--text-primary)' : 'var(--text-secondary)',
                    }}
                  >
                    {m === 'volume' ? 'По объёму' : 'По весу'}
                  </button>
                ))}
              </div>
              {weightMode === 'volume' ? (
                <NumField value={s.volumeCm3} suffix="см³" placeholder="Объём модели" max={1_000_000} onChange={(v) => s.setGeometry({ volumeCm3: v })} />
              ) : (
                <NumField value={s.manualWeightG} suffix="г" placeholder="Вес детали" max={1_000_000} onChange={(v) => s.setGeometry({ manualWeightG: v })} />
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Инспектор */}
      <aside className="flex w-full min-w-0 shrink-0 flex-col lg:w-[400px] lg:overflow-y-auto" style={{ backgroundColor: 'var(--bg-panel)' }}>
        <Block title="Оборудование и материал">
          {s.presetsError && (
            <div className="mb-2 text-xs" style={{ color: 'var(--status-error)' }}>
              {s.presetsError}{' '}
              <button type="button" className="cursor-pointer underline" onClick={() => void s.loadPresets()}>Повторить</button>
            </div>
          )}
          <div className="flex flex-col gap-3">
            <div>
              <label className="label" htmlFor="printer">Принтер</label>
              <select id="printer" className="field" value={s.printerId ?? ''} disabled={s.presetsLoading} onChange={(e) => s.setPrinterId(e.target.value)}>
                {s.printers.length === 0 && <option value="">{s.presetsLoading ? 'Загрузка...' : 'Нет пресетов'}</option>}
                {s.printers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              {printer && (
                <div className="num mt-1 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  {fmtNum(printer.power_watts)} Вт · {fmtMoney(printer.purchase_price)} · {fmtNum(printer.lifespan_hours)} ч
                </div>
              )}
            </div>
            <div>
              <label className="label" htmlFor="filament">Филамент</label>
              <select id="filament" className="field" value={s.filamentId ?? ''} disabled={s.presetsLoading} onChange={(e) => s.setFilamentId(e.target.value)}>
                {s.filaments.length === 0 && <option value="">{s.presetsLoading ? 'Загрузка...' : 'Нет пресетов'}</option>}
                {s.filaments.map((f) => <option key={f.id} value={f.id}>{f.name} ({f.material_type})</option>)}
              </select>
              {filament && (
                <div className="num mt-1 flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  <span className="inline-block h-2.5 w-2.5" style={{ backgroundColor: filament.color_hex, border: '1px solid var(--border-default)' }} />
                  {fmtMoney(filament.price_per_kg)}/кг · {fmtNum(filament.density_g_cm3)} г/см³
                </div>
              )}
            </div>
          </div>
        </Block>

        <Block title="Параметры печати">
          <div className="flex flex-col gap-3">
            <ParamRow label="Заполнение" field="infill" min={5} max={100} step={1} suffix="%" slider />
            <ParamRow label="Время печати" field="printHours" min={0} max={10000} step={0.1} suffix="ч" />
            <ParamRow label="Тираж" field="quantity" min={1} max={10000} step={1} suffix="шт" integer />
            <ParamRow label="Постобработка" field="laborHours" min={0} max={1000} step={0.1} suffix="ч" />
            <ParamRow label="Резерв на брак" field="defectRate" min={0} max={100} step={1} suffix="%" slider />
            <ParamRow label="Наценка" field="markupPercent" min={0} max={1000} step={5} suffix="%" />

            <div
              className="flex items-center justify-between gap-2 px-2.5 py-2"
              style={{
                backgroundColor: 'var(--bg-input)',
                border: `1px solid ${s.includeSupports && s.overhangPercent > 5 ? 'var(--status-warning)' : 'var(--border-default)'}`,
                borderRadius: 'var(--radius-sm)',
              }}
            >
              <div className="min-w-0">
                <div className="text-xs" style={{ color: 'var(--text-primary)' }}>
                  Учитывать поддержки
                </div>
                <div className="num mt-0.5 text-[10px]" style={{ color: s.overhangPercent > 5 ? 'var(--status-warning)' : 'var(--text-secondary)' }}>
                  Нависания {fmtNum(s.overhangPercent)}%
                  {s.overhangPercent > 5
                    ? s.includeSupports
                      ? s.result && s.result.supports_weight_g > 0
                        ? ` · +${fmtGrams(s.result.supports_weight_g)}`
                        : ' · автоучёт (>5%)'
                      : ' · отключены'
                    : ' · ≤5%, не требуются'}
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={s.includeSupports}
                aria-label="Учитывать поддержки"
                onClick={() => s.setIncludeSupports(!s.includeSupports)}
                className="relative h-5 w-9 shrink-0 cursor-pointer transition-colors"
                style={{
                  backgroundColor: s.includeSupports ? 'var(--accent-primary)' : 'var(--bg-base)',
                  border: `1px solid ${s.includeSupports ? 'var(--accent-primary)' : 'var(--border-default)'}`,
                  borderRadius: 'var(--radius-sm)',
                }}
              >
                <span
                  className="block h-3.5 w-3.5 transition-transform"
                  style={{
                    backgroundColor: '#E6EDF3',
                    borderRadius: 2,
                    transform: s.includeSupports ? 'translateX(17px)' : 'translateX(2px)',
                  }}
                />
              </button>
            </div>
          </div>
        </Block>

        <div className="flex-1">
          <div className="section-title flex items-center justify-between">
            <span>Смета</span>
            {s.calcLoading && <span className="num normal-case" style={{ color: 'var(--accent-primary)' }}>расчёт...</span>}
          </div>
          {s.calcError && (
            <div className="m-3 px-2 py-1.5 text-xs" style={{ color: 'var(--status-error)', border: '1px solid var(--status-error)', borderRadius: 'var(--radius-sm)' }}>
              {s.calcError}
            </div>
          )}
          {s.result ? (
            <div style={{ opacity: s.calcLoading ? 0.6 : 1 }}>
              <CostBreakdown r={s.result} />
            </div>
          ) : (
            !s.calcError && (
              <div className="px-3 py-4 text-xs" style={{ color: 'var(--text-secondary)' }}>
                Укажите объём или вес модели, время печати и выберите оборудование — расчёт появится автоматически.
              </div>
            )
          )}
        </div>

        <div className="sticky bottom-0 flex flex-col gap-2 p-3" style={{ backgroundColor: 'var(--bg-panel)', borderTop: '1px solid var(--border-default)' }}>
          {exportErr && (
            <div className="px-2 py-1 text-xs" style={{ color: 'var(--status-error)', border: '1px solid var(--status-error)', borderRadius: 'var(--radius-sm)' }}>
              {exportErr}
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className="btn" disabled={!canSave || pdfBusy} onClick={() => void onExportPdf()}>
              <FileText size={14} />
              {pdfBusy ? 'PDF...' : 'Экспорт PDF'}
            </button>
            <button type="button" className="btn" disabled={!canSave} onClick={onExportCsv}>
              <Download size={14} />
              Экспорт CSV
            </button>
          </div>
          <button type="button" className="btn btn-primary w-full" disabled={!canSave} onClick={() => setSaveOpen(true)}>
            <Save size={14} />
            Сохранить заказ
          </button>
        </div>
      </aside>

      {saveOpen && <SaveOrderModal onClose={() => setSaveOpen(false)} />}
    </div>
  );
}
