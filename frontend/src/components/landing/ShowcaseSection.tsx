import { ArrowUpRight, Loader2 } from 'lucide-react';
import { lazy, Suspense, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { fmtGrams, fmtHours, fmtMoney, fmtNum, fmtPercent } from '../../lib/format';
import {
  calculateLocalQuote,
  SHOWCASE_MATERIALS,
  SHOWCASE_PRINTERS,
} from '../../lib/localPricing';
import {
  getSampleModelStats,
  SAMPLE_MODELS,
  type SampleModelId,
} from '../../lib/sampleModels';
import { useAuthStore } from '../../store/useAuthStore';
import { useCalculatorStore } from '../../store/useCalculatorStore';
import type { MaterialType } from '../../types/api';

const ShowcaseViewer = lazy(() =>
  import('./ShowcaseViewer').then((m) => ({ default: m.ShowcaseViewer })),
);

function ViewerPlaceholder() {
  return (
    <div className="grid-bg flex h-[340px] w-full items-center justify-center sm:h-[420px] lg:h-[512px]">
      <div className="panel num px-3 py-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
        Инициализация 3D-витрины...
      </div>
    </div>
  );
}

function QuoteRow({
  label,
  value,
  tone,
  strong,
}: {
  label: string;
  value: string;
  tone?: string;
  strong?: boolean;
}) {
  return (
    <div
      className="flex items-baseline justify-between gap-2 py-1 text-xs"
      style={{ fontWeight: strong ? 600 : 400 }}
    >
      <span style={{ color: strong ? 'var(--text-primary)' : 'var(--text-secondary)' }}>{label}</span>
      <span className="num whitespace-nowrap" style={{ color: tone ?? 'var(--text-primary)' }}>
        {value}
      </span>
    </div>
  );
}

export function ShowcaseSection() {
  const navigate = useNavigate();

  const [modelId, setModelId] = useState<SampleModelId>('bracket');
  const [materialType, setMaterialType] = useState<MaterialType>('PETG');
  const [printerId, setPrinterId] = useState<string>(SHOWCASE_PRINTERS[0].id);
  const [infill, setInfill] = useState<number>(35);
  const [quantity, setQuantity] = useState<number>(4);
  const [opening, setOpening] = useState(false);
  const [openError, setOpenError] = useState<string | null>(null);

  const selectedModel = useMemo(
    () => SAMPLE_MODELS.find((m) => m.id === modelId) ?? SAMPLE_MODELS[0],
    [modelId],
  );
  const selectedMaterial = useMemo(
    () => SHOWCASE_MATERIALS.find((m) => m.type === materialType) ?? SHOWCASE_MATERIALS[0],
    [materialType],
  );
  const selectedPrinter = useMemo(
    () => SHOWCASE_PRINTERS.find((p) => p.id === printerId) ?? SHOWCASE_PRINTERS[0],
    [printerId],
  );

  // Точная геометрия всех 4 моделей вычисляется один раз через meshMath.ts
  const allStats = useMemo(
    () =>
      Object.fromEntries(
        SAMPLE_MODELS.map((m) => [m.id, getSampleModelStats(m.id)]),
      ) as Record<SampleModelId, ReturnType<typeof getSampleModelStats>>,
    [],
  );

  const stats = allStats[selectedModel.id];

  const quote = useMemo(
    () =>
      calculateLocalQuote({
        volumeCm3: stats.volumeCm3,
        infillPercent: infill,
        printHours: selectedModel.basePrintHours,
        quantity,
        overhangPercent: stats.overhangPercent,
        includeSupports: true,
        defectRatePercent: 5,
        laborHours: 0,
        markupPercent: 50,
        electricityRate: 6.5,
        laborRate: 500,
        printer: selectedPrinter,
        material: selectedMaterial,
      }),
    [stats, infill, selectedModel.basePrintHours, quantity, selectedPrinter, selectedMaterial],
  );

  const onSelectModel = (id: SampleModelId) => {
    const next = SAMPLE_MODELS.find((m) => m.id === id);
    setModelId(id);
    if (next) {
      setMaterialType(next.recommendedMaterial);
      setInfill(next.defaultInfill);
    }
  };

  const onOpenInCalculator = async () => {
    if (opening) return;
    setOpening(true);
    setOpenError(null);
    try {
      const calc = useCalculatorStore.getState();
      calc.setPendingFile(null);
      calc.setPendingPresetModelId(selectedModel.id);
      calc.setPendingPresetsPreference({
        materialType: selectedMaterial.type,
        printerName: selectedPrinter.name,
      });
      calc.setParams({
        infill,
        quantity,
        printHours: selectedModel.basePrintHours,
      });
      calc.setIncludeSupports(true);

      if (!useAuthStore.getState().token) {
        await useAuthStore.getState().demoLogin();
      }
      navigate('/calculator');
    } catch {
      setOpenError('Не удалось открыть студию. Проверьте доступность API.');
    } finally {
      setOpening(false);
    }
  };

  const hasSupports = quote.supportsWeightG > 0 || quote.supportsCost > 0;

  return (
    <section id="showcase" className="panel overflow-hidden">
      {/* Заголовок секции */}
      <div className="section-title flex flex-wrap items-center justify-between gap-2">
        <span>01 · Интерактивная витрина 3D-кейсов и Live-смета</span>
        <span className="num text-[10px] normal-case" style={{ color: 'var(--text-secondary)' }}>
          THREE.JS WEBGL · МГНОВЕННЫЙ ПЕРЕСЧЁТ 60 FPS
        </span>
      </div>

      {/* Табы переключения 4 инженерных моделей */}
      <div
        className="grid grid-cols-2 lg:grid-cols-4"
        style={{
          gap: 1,
          backgroundColor: 'var(--border-default)',
          borderBottom: '1px solid var(--border-default)',
        }}
      >
        {SAMPLE_MODELS.map((m, idx) => {
          const active = m.id === selectedModel.id;
          const mStats = allStats[m.id];
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => onSelectModel(m.id)}
              className="flex cursor-pointer flex-col gap-1 px-3 py-2 text-left transition-colors"
              style={{
                backgroundColor: active ? 'var(--bg-input)' : 'var(--bg-panel)',
                borderBottom: `2px solid ${active ? 'var(--accent-primary)' : 'transparent'}`,
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className="truncate text-xs font-medium"
                  style={{ color: active ? 'var(--text-primary)' : 'var(--text-secondary)' }}
                >
                  <span className="num mr-1.5 text-[10px]" style={{ color: active ? 'var(--accent-primary)' : 'var(--text-secondary)' }}>
                    0{idx + 1}
                  </span>
                  {m.name}
                </span>
                <span
                  className="num shrink-0 px-1.5 py-0.5 text-[10px]"
                  style={{
                    border: '1px solid var(--border-default)',
                    borderRadius: 2,
                    color: active ? 'var(--accent-primary)' : 'var(--text-secondary)',
                  }}
                >
                  {m.recommendedMaterial}
                </span>
              </div>
              <div className="num flex items-center justify-between text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                <span>{mStats.volumeCm3.toFixed(1)} см³</span>
                <span>{fmtHours(m.basePrintHours)} / шт</span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Основная 2-колоночная область: Вьюпорт слева + Live-смета справа */}
      <div className="grid grid-cols-1 lg:grid-cols-12">
        {/* Левая часть: 3D-вьюпорт */}
        <div className="flex flex-col lg:col-span-7 lg:border-r lg:border-[var(--border-default)]">
          <Suspense fallback={<ViewerPlaceholder />}>
            <ShowcaseViewer modelId={selectedModel.id} material={selectedMaterial} />
          </Suspense>

          <div
            className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
            style={{ backgroundColor: 'var(--bg-panel)', borderTop: '1px solid var(--border-default)' }}
          >
            <p className="m-0 max-w-xl text-[11px] leading-snug" style={{ color: 'var(--text-secondary)' }}>
              {selectedModel.description}
            </p>
            <div className="num flex items-center gap-3 text-[11px]">
              <span style={{ color: 'var(--text-secondary)' }}>
                Габариты:{' '}
                <strong style={{ color: 'var(--text-primary)', fontWeight: 500 }}>
                  {fmtNum(stats.dimensions.x)}×{fmtNum(stats.dimensions.y)}×{fmtNum(stats.dimensions.z)} мм
                </strong>
              </span>
            </div>
          </div>
        </div>

        {/* Правая часть: Live-смета */}
        <div className="flex flex-col justify-between p-3 lg:col-span-5" style={{ backgroundColor: 'var(--bg-panel)' }}>
          <div className="flex flex-col gap-3">
            {/* Материалы */}
            <div>
              <div className="mb-1.5 flex items-baseline justify-between">
                <span className="label !mb-0">Материал филамента</span>
                <span className="num text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  {fmtMoney(selectedMaterial.pricePerKg)}/кг · {selectedMaterial.densityGCm3.toFixed(2)} г/см³
                </span>
              </div>
              <div className="grid grid-cols-5 gap-1">
                {SHOWCASE_MATERIALS.map((mat) => {
                  const active = mat.type === selectedMaterial.type;
                  return (
                    <button
                      key={mat.type}
                      type="button"
                      onClick={() => setMaterialType(mat.type)}
                      className="num flex h-8 cursor-pointer items-center justify-center gap-1.5 text-xs font-medium"
                      style={{
                        backgroundColor: active ? 'var(--bg-input)' : 'var(--bg-base)',
                        border: `1px solid ${active ? 'var(--accent-primary)' : 'var(--border-default)'}`,
                        borderRadius: 'var(--radius-sm)',
                        color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                      }}
                    >
                      <span
                        className="inline-block h-2 w-2 shrink-0"
                        style={{ backgroundColor: mat.colorHex }}
                      />
                      <span>{mat.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Принтер */}
            <div>
              <div className="mb-1 flex items-baseline justify-between">
                <label className="label !mb-0" htmlFor="showcase-printer">
                  Принтер
                </label>
                <span className="num text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                  {selectedPrinter.powerWatts} Вт · {fmtMoney(selectedPrinter.purchasePrice)} / {selectedPrinter.lifespanHours} ч
                </span>
              </div>
              <select
                id="showcase-printer"
                className="field"
                value={selectedPrinter.id}
                onChange={(e) => setPrinterId(e.target.value)}
              >
                {SHOWCASE_PRINTERS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.buildX}×{p.buildY}×{p.buildZ} мм)
                  </option>
                ))}
              </select>
            </div>

            {/* Ползунки: Заполнение и Тираж */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <div className="mb-1 flex items-baseline justify-between">
                  <label className="label !mb-0" htmlFor="showcase-infill">
                    Заполнение
                  </label>
                  <span className="num text-xs font-medium" style={{ color: 'var(--text-primary)' }}>
                    {infill}%
                  </span>
                </div>
                <input
                  id="showcase-infill"
                  type="range"
                  min={15}
                  max={100}
                  step={5}
                  value={infill}
                  onChange={(e) => setInfill(Number(e.target.value))}
                />
              </div>

              <div>
                <div className="mb-1 flex items-baseline justify-between">
                  <label className="label !mb-0" htmlFor="showcase-qty">
                    Тираж
                  </label>
                  <span className="num text-xs font-medium" style={{ color: 'var(--text-primary)' }}>
                    {quantity} шт.
                  </span>
                </div>
                <input
                  id="showcase-qty"
                  type="range"
                  min={1}
                  max={50}
                  step={1}
                  value={quantity}
                  onChange={(e) => setQuantity(Number(e.target.value))}
                />
              </div>
            </div>

            {/* Моноширинная таблица сметы */}
            <div
              className="px-2.5 py-1.5"
              style={{
                backgroundColor: 'var(--bg-base)',
                border: '1px solid var(--border-default)',
                borderRadius: 'var(--radius-sm)',
              }}
            >
              <QuoteRow
                label="Вес модели (1 шт / тираж)"
                value={`${fmtGrams(quote.weightPerUnitG)} / ${fmtGrams(quote.totalWeightG)}`}
              />
              <QuoteRow
                label="Время печати (тираж)"
                value={`${fmtHours(quote.totalPrintHours)}`}
              />
              <div className="my-1" style={{ borderTop: '1px solid var(--border-default)' }} />
              <QuoteRow label="Пластик" value={fmtMoney(quote.materialCost)} />
              <QuoteRow label="Электричество (6,5 ₽/кВт·ч)" value={fmtMoney(quote.electricityCost)} />
              <QuoteRow label="Амортизация принтера" value={fmtMoney(quote.depreciationCost)} />
              <QuoteRow
                label={
                  hasSupports
                    ? `Надбавка на поддержки (+${fmtGrams(quote.supportsWeightG)})`
                    : 'Надбавка на поддержки (≤5%)'
                }
                value={fmtMoney(quote.supportsCost)}
                tone={hasSupports ? 'var(--status-warning)' : 'var(--text-secondary)'}
              />
              <QuoteRow label="Резерв на брак (5%)" value={fmtMoney(quote.defectReserveCost)} />
              <div className="my-1" style={{ borderTop: '1px solid var(--border-default)' }} />
              <QuoteRow label="Себестоимость партии" value={fmtMoney(quote.costPrice)} strong />
            </div>

            {/* Итоговая плашка */}
            <div
              className="px-3 py-2"
              style={{
                backgroundColor: 'var(--bg-input)',
                border: '1px solid var(--border-default)',
                borderRadius: 'var(--radius-sm)',
              }}
            >
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-[11px] uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
                  Итоговая цена (наценка 50%)
                </span>
                <span className="num text-lg font-semibold" style={{ color: 'var(--accent-primary)' }}>
                  {fmtMoney(quote.totalPrice)}
                </span>
              </div>
              <div className="mt-1 flex items-baseline justify-between gap-2 text-xs">
                <span style={{ color: 'var(--text-secondary)' }}>Цена за 1 шт.</span>
                <span className="num font-semibold" style={{ color: 'var(--text-primary)' }}>
                  {fmtMoney(quote.unitPrice)}
                </span>
              </div>
              <div className="mt-0.5 flex items-baseline justify-between gap-2 text-[11px]">
                <span style={{ color: 'var(--text-secondary)' }}>Прибыль · маржа</span>
                <span className="num" style={{ color: 'var(--status-ok)' }}>
                  {fmtMoney(quote.profit)} · {fmtPercent(quote.marginPercent)}
                </span>
              </div>
            </div>
          </div>

          <div className="mt-3 flex flex-col gap-1.5">
            {openError && (
              <div
                className="px-2 py-1 text-xs"
                style={{
                  color: 'var(--status-error)',
                  border: '1px solid var(--status-error)',
                  borderRadius: 'var(--radius-sm)',
                }}
              >
                {openError}
              </div>
            )}
            <button
              type="button"
              disabled={opening}
              onClick={() => void onOpenInCalculator()}
              className="btn btn-primary w-full"
            >
              {opening ? <Loader2 size={14} className="animate-spin" /> : <ArrowUpRight size={14} />}
              {opening ? 'Подготовка калькулятора...' : 'Открыть модель в 3D-калькуляторе'}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
