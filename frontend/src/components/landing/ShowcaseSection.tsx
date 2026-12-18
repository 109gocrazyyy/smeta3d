import { ArrowRight, ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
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
import { useAnimatedNumber } from './useAnimatedNumber';

const ShowcaseViewer = lazy(() =>
  import('./ShowcaseViewer').then((m) => ({ default: m.ShowcaseViewer })),
);

const MODEL_HIGHLIGHTS: Record<SampleModelId, string> = {
  bracket: 'Консольная арка >45°',
  enclosure: 'Вырезы USB-C и RJ45',
  gear: 'Профиль Z=18 · шпонка',
  shroud: '16 рёбер охлаждения',
};

const PRINTER_SHORT_LABELS: Record<string, string> = {
  'bambu-p2s': 'Bambu Lab P2S',
  'prusa-mk4s': 'Prusa MK4S',
  'creality-k1c': 'Creality K1C',
};

function ViewerPlaceholder() {
  return (
    <div className="lp-podium-backdrop flex h-[440px] w-full items-center justify-center lg:h-[560px]">
      <div className="num flex items-center gap-2 rounded-full border border-white/10 bg-black/50 px-4 py-2 text-xs text-[#86868B] backdrop-blur-md">
        <Loader2 size={14} className="animate-spin text-[#3B82F6]" />
        <span>Загрузка студийного 3D-подиума...</span>
      </div>
    </div>
  );
}

function BreakdownRow({
  label,
  value,
  muted,
  warn,
}: {
  label: string;
  value: string;
  muted?: boolean;
  warn?: boolean;
}) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1.5 text-[12px]">
      <span className={muted ? 'text-[#6E6E73]' : 'text-[#86868B]'}>{label}</span>
      <span
        className="num whitespace-nowrap font-medium"
        style={{ color: warn ? '#FBBF24' : muted ? '#86868B' : '#E5E7EB' }}
      >
        {value}
      </span>
    </div>
  );
}

export function ShowcaseSection() {
  const navigate = useNavigate();
  const sectionRef = useRef<HTMLElement>(null);
  const inViewRef = useRef(false);

  const [modelId, setModelId] = useState<SampleModelId>('bracket');
  const [materialType, setMaterialType] = useState<MaterialType>('PETG');
  const [printerId, setPrinterId] = useState<string>(SHOWCASE_PRINTERS[0].id);
  const [infill, setInfill] = useState<number>(35);
  const [quantity, setQuantity] = useState<number>(4);
  const [opening, setOpening] = useState(false);
  const [openError, setOpenError] = useState<string | null>(null);

  const selectedIndex = useMemo(
    () => Math.max(0, SAMPLE_MODELS.findIndex((m) => m.id === modelId)),
    [modelId],
  );
  const selectedModel = SAMPLE_MODELS[selectedIndex] ?? SAMPLE_MODELS[0];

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

  // Предрасчёт базовой цены (1 шт.) и веса для карточек карусели
  const cardPreviews = useMemo(() => {
    const defaultPrinter = SHOWCASE_PRINTERS[0];
    return Object.fromEntries(
      SAMPLE_MODELS.map((m) => {
        const mStats = allStats[m.id];
        const mat =
          SHOWCASE_MATERIALS.find((item) => item.type === m.recommendedMaterial) ??
          SHOWCASE_MATERIALS[0];
        const preview = calculateLocalQuote({
          volumeCm3: mStats.volumeCm3,
          infillPercent: m.defaultInfill,
          printHours: m.basePrintHours,
          quantity: 1,
          overhangPercent: mStats.overhangPercent,
          includeSupports: true,
          defectRatePercent: 5,
          laborHours: 0,
          markupPercent: 50,
          electricityRate: 6.5,
          laborRate: 500,
          printer: defaultPrinter,
          material: mat,
        });
        return [
          m.id,
          {
            unitPrice: preview.unitPrice,
            weightG: preview.weightPerUnitG,
          },
        ];
      }),
    ) as Record<SampleModelId, { unitPrice: number; weightG: number }>;
  }, [allStats]);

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

  // Живые анимированные цифры конфигуратора
  const animTotalPrice = useAnimatedNumber(quote.totalPrice, 340);
  const animUnitPrice = useAnimatedNumber(quote.unitPrice, 340);
  const animTotalWeightG = useAnimatedNumber(quote.totalWeightG, 300);
  const animUnitWeightG = useAnimatedNumber(quote.weightPerUnitG, 300);
  const animCostPrice = useAnimatedNumber(quote.costPrice, 320);
  const animProfit = useAnimatedNumber(quote.profit, 320);

  const onSelectModel = useCallback((id: SampleModelId) => {
    const next = SAMPLE_MODELS.find((m) => m.id === id);
    setModelId(id);
    if (next) {
      setMaterialType(next.recommendedMaterial);
      setInfill(next.defaultInfill);
    }
  }, []);

  const stepSlide = useCallback(
    (delta: number) => {
      const nextIdx = (selectedIndex + delta + SAMPLE_MODELS.length) % SAMPLE_MODELS.length;
      onSelectModel(SAMPLE_MODELS[nextIdx].id);
    },
    [selectedIndex, onSelectModel],
  );

  // Отслеживаем видимость секции для безопасной клавиатурной навигации ← / →
  useEffect(() => {
    const node = sectionRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') {
      inViewRef.current = true;
      return;
    }
    const obs = new IntersectionObserver(
      (entries) => {
        inViewRef.current = entries.some((e) => e.isIntersecting);
      },
      { threshold: 0.2 },
    );
    obs.observe(node);
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!inViewRef.current) return;
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      e.preventDefault();
      stepSlide(e.key === 'ArrowRight' ? 1 : -1);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [stepSlide]);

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
  const infillPct = ((infill - 15) / (100 - 15)) * 100;
  const qtyPct = ((quantity - 1) / (50 - 1)) * 100;

  return (
    <section
      ref={sectionRef}
      id="showcase"
      className="lp-anchor mx-auto w-full max-w-[1280px] px-4 py-20 sm:px-6 sm:py-28 lg:px-8"
    >
      {/* Заголовок секции + управление слайдером */}
      <div className="mb-8 flex flex-col justify-between gap-6 md:flex-row md:items-end">
        <div className="max-w-2xl">
          <div className="num text-[11px] font-medium uppercase tracking-[0.14em] text-[#3B82F6]">
            Студийная 3D-витрина · Live-конфигуратор
          </div>
          <h2 className="lp-display-gradient mt-3 text-3xl font-semibold leading-[1.08] tracking-[-0.03em] sm:text-4xl lg:text-[44px]">
            Инженерная точность в каждом слое.
          </h2>
          <p className="mt-3 text-[15px] leading-relaxed text-[#86868B] sm:text-[16px]">
            Выберите деталь, смените филамент и тираж — PBR-фактура, анализ нависаний и смета
            пересчитываются мгновенно прямо в браузере.
          </p>
        </div>

        {/* Стрелки навигации ← / → и индикатор слайда */}
        <div className="flex shrink-0 items-center gap-3 self-start md:self-end">
          <span className="num text-[12px] text-[#86868B]">
            <strong className="font-semibold text-[#F5F5F7]">0{selectedIndex + 1}</strong> / 0
            {SAMPLE_MODELS.length}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => stepSlide(-1)}
              aria-label="Предыдущая модель"
              className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border border-white/[0.12] bg-[#111216] text-[#F5F5F7] transition-all hover:border-white/[0.26] hover:bg-white/[0.08] active:scale-95"
            >
              <ChevronLeft size={18} />
            </button>
            <button
              type="button"
              onClick={() => stepSlide(1)}
              aria-label="Следующая модель"
              className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border border-white/[0.12] bg-[#111216] text-[#F5F5F7] transition-all hover:border-white/[0.26] hover:bg-white/[0.08] active:scale-95"
            >
              <ChevronRight size={18} />
            </button>
          </div>
        </div>
      </div>

      {/* Главная сцена: студийный 3D-подиум слева + Apple-конфигуратор справа */}
      <div className="lp-surface overflow-hidden rounded-[24px]">
        <div className="grid grid-cols-1 lg:grid-cols-12">
          {/* Левая часть: бесшовный студийный 3D-подиум */}
          <div className="flex flex-col border-b border-white/[0.08] lg:col-span-7 lg:border-b-0 lg:border-r">
            <Suspense fallback={<ViewerPlaceholder />}>
              <ShowcaseViewer modelId={selectedModel.id} material={selectedMaterial} />
            </Suspense>

            {/* Лаконичная подпись модели под подиумом */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] bg-[#0B0C10] px-5 py-3.5 sm:px-6">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[13px] font-medium text-[#F5F5F7]">
                    {selectedModel.name}
                  </span>
                  <span className="whitespace-nowrap rounded-full border border-white/[0.08] bg-white/[0.04] px-2.5 py-0.5 text-[10px] text-[#86868B]">
                    {MODEL_HIGHLIGHTS[selectedModel.id]}
                  </span>
                </div>
                <p className="mt-0.5 text-[12px] leading-snug text-[#86868B]">
                  {selectedModel.description}
                </p>
              </div>
              <div className="num flex shrink-0 items-center gap-3 text-[11px] text-[#86868B]">
                <span>
                  {fmtNum(stats.dimensions.x)}×{fmtNum(stats.dimensions.y)}×
                  {fmtNum(stats.dimensions.z)} мм
                </span>
                <span className="hidden text-white/20 sm:inline">|</span>
                <span className="hidden sm:inline">
                  {stats.triangles.toLocaleString('ru-RU')} треуг.
                </span>
              </div>
            </div>
          </div>

          {/* Правая часть: Live-смета в стиле конфигуратора Apple */}
          <div className="flex flex-col justify-between p-5 sm:p-7 lg:col-span-5">
            <div className="flex flex-col gap-6">
              {/* 1. Выбор материала — тактильные круглые свотчи цветов */}
              <div>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[12px] font-medium text-[#F5F5F7]">Филамент</span>
                  <span className="num text-[11px] text-[#86868B]">
                    {fmtMoney(selectedMaterial.pricePerKg)}/кг ·{' '}
                    {selectedMaterial.densityGCm3.toFixed(2)} г/см³
                  </span>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-3.5">
                  {SHOWCASE_MATERIALS.map((mat) => {
                    const active = mat.type === selectedMaterial.type;
                    return (
                      <button
                        key={mat.type}
                        type="button"
                        onClick={() => setMaterialType(mat.type)}
                        aria-label={`${mat.label} — ${mat.fullName}`}
                        aria-pressed={active}
                        className="group flex cursor-pointer flex-col items-center gap-1.5 focus:outline-none"
                      >
                        <span
                          className="relative flex h-9 w-9 items-center justify-center rounded-full transition-all duration-200"
                          style={{
                            boxShadow: active
                              ? '0 0 0 2px #111216, 0 0 0 4px #3B82F6'
                              : '0 0 0 1px rgba(255,255,255,0.16)',
                            transform: active ? 'scale(1.06)' : undefined,
                          }}
                        >
                          <span
                            className="h-7 w-7 rounded-full transition-transform group-hover:scale-105"
                            style={{
                              backgroundColor: mat.colorHex,
                              backgroundImage:
                                'radial-gradient(circle at 30% 26%, rgba(255,255,255,0.42) 0%, rgba(255,255,255,0.06) 44%, rgba(0,0,0,0.34) 100%)',
                            }}
                          />
                        </span>
                        <span
                          className="num text-[10px] font-medium transition-colors"
                          style={{ color: active ? '#F5F5F7' : '#86868B' }}
                        >
                          {mat.label}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="mt-2.5 text-[12px] text-[#86868B]">
                  {selectedMaterial.fullName}
                </div>
              </div>

              {/* 2. Принтер — сегментированный контрол */}
              <div>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[12px] font-medium text-[#F5F5F7]">Принтер</span>
                  <span className="num text-[11px] text-[#86868B]">
                    {selectedPrinter.powerWatts} Вт · {selectedPrinter.buildX}×
                    {selectedPrinter.buildY}×{selectedPrinter.buildZ} мм
                  </span>
                </div>

                <div
                  className="mt-2.5 grid grid-cols-3 gap-1 rounded-[12px] border border-white/[0.08] bg-[#08090C] p-1"
                  role="radiogroup"
                  aria-label="Выбор 3D-принтера"
                >
                  {SHOWCASE_PRINTERS.map((p) => {
                    const active = p.id === selectedPrinter.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => setPrinterId(p.id)}
                        className="cursor-pointer rounded-[9px] px-2 py-2 text-center text-[11px] font-medium transition-all sm:text-[12px]"
                        style={{
                          backgroundColor: active ? '#1D2028' : 'transparent',
                          color: active ? '#F5F5F7' : '#86868B',
                          boxShadow: active
                            ? 'inset 0 1px 0 rgba(255,255,255,0.1), 0 2px 8px rgba(0,0,0,0.45)'
                            : 'none',
                        }}
                      >
                        <span className="block truncate">
                          {PRINTER_SHORT_LABELS[p.id] ?? p.name}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 3. Тонкие кастомные ползунки Заполнение и Тираж */}
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <div className="mb-1.5 flex items-baseline justify-between gap-2">
                    <label
                      htmlFor="showcase-infill"
                      className="text-[12px] font-medium text-[#F5F5F7]"
                    >
                      Заполнение
                    </label>
                    <span className="num text-[13px] font-semibold text-[#F5F5F7]">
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
                    className="lp-range"
                    style={{ '--lp-progress': `${infillPct}%` } as CSSProperties}
                  />
                </div>

                <div>
                  <div className="mb-1.5 flex items-baseline justify-between gap-2">
                    <label
                      htmlFor="showcase-qty"
                      className="text-[12px] font-medium text-[#F5F5F7]"
                    >
                      Тираж
                    </label>
                    <span className="num text-[13px] font-semibold text-[#F5F5F7]">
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
                    className="lp-range"
                    style={{ '--lp-progress': `${qtyPct}%` } as CSSProperties}
                  />
                </div>
              </div>

              {/* 4. Живые анимированные цифры итоговой сметы */}
              <div className="rounded-[18px] border border-white/[0.08] bg-[#08090C] p-4 sm:p-5">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-[12px] font-medium text-[#86868B]">
                    Итого за партию ({quantity} шт.)
                  </span>
                  <span className="num rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-400">
                    Маржа {fmtPercent(quote.marginPercent)} · +{fmtMoney(animProfit)}
                  </span>
                </div>

                <div className="num mt-2 text-3xl font-semibold tracking-[-0.03em] text-[#F5F5F7] sm:text-[36px]">
                  {fmtMoney(animTotalPrice)}
                </div>

                <div className="mt-3 grid grid-cols-3 gap-2 border-t border-white/[0.08] pt-3">
                  <div>
                    <div className="text-[10px] uppercase tracking-wider text-[#6E6E73]">
                      За 1 шт.
                    </div>
                    <div className="num mt-0.5 text-[13px] font-semibold text-[#F5F5F7]">
                      {fmtMoney(animUnitPrice)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase tracking-wider text-[#6E6E73]">
                      Вес тиража
                    </div>
                    <div className="num mt-0.5 text-[13px] font-semibold text-[#F5F5F7]">
                      {fmtGrams(animTotalWeightG)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase tracking-wider text-[#6E6E73]">
                      Время печати
                    </div>
                    <div className="num mt-0.5 text-[13px] font-semibold text-[#F5F5F7]">
                      {fmtHours(quote.totalPrintHours)}
                    </div>
                  </div>
                </div>

                {/* Детализация себестоимости */}
                <div className="mt-3 border-t border-white/[0.06] pt-2">
                  <BreakdownRow
                    label={`Пластик (${fmtGrams(animUnitWeightG)} / шт.)`}
                    value={fmtMoney(quote.materialCost)}
                  />
                  <BreakdownRow
                    label="Электричество и амортизация"
                    value={fmtMoney(quote.electricityCost + quote.depreciationCost)}
                  />
                  <BreakdownRow
                    label={
                      hasSupports
                        ? `Поддержки (+${fmtGrams(quote.supportsWeightG)}) и брак 5%`
                        : 'Резерв на брак 5%'
                    }
                    value={fmtMoney(quote.supportsCost + quote.defectReserveCost)}
                    warn={hasSupports}
                  />
                  <BreakdownRow
                    label="Себестоимость партии"
                    value={fmtMoney(animCostPrice)}
                    muted
                  />
                </div>
              </div>
            </div>

            {/* Крупная кнопка перехода в калькулятор с передачей детали и параметров */}
            <div className="mt-5 flex flex-col gap-2">
              {openError && (
                <div
                  role="alert"
                  className="rounded-[12px] border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300"
                >
                  {openError}
                </div>
              )}

              <button
                type="button"
                disabled={opening}
                onClick={() => void onOpenInCalculator()}
                className="group inline-flex min-h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-[#3B82F6] px-4 py-2.5 text-[13px] font-semibold text-white shadow-[0_8px_30px_rgba(59,130,246,0.3)] transition-all hover:bg-[#2563EB] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60 sm:px-5 sm:text-[14px]"
              >
                {opening ? (
                  <>
                    <Loader2 size={16} className="animate-spin" />
                    <span>Открываем 3D-калькулятор...</span>
                  </>
                ) : (
                  <>
                    <span>Открыть эту деталь в 3D-калькуляторе</span>
                    <ArrowRight
                      size={16}
                      className="transition-transform group-hover:translate-x-0.5"
                    />
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Визуальная карусель 4 кейсов под подиумом */}
      <div
        className="mt-4 grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4"
        role="tablist"
        aria-label="Выбор 3D-кейса"
      >
        {SAMPLE_MODELS.map((m, idx) => {
          const active = m.id === selectedModel.id;
          const preview = cardPreviews[m.id];
          return (
            <button
              key={m.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onSelectModel(m.id)}
              className="group relative flex cursor-pointer flex-col justify-between overflow-hidden rounded-[18px] p-3.5 text-left transition-all duration-200 sm:p-4"
              style={{
                backgroundColor: active ? '#161820' : '#111216',
                border: active
                  ? '1px solid rgba(255, 255, 255, 0.28)'
                  : '1px solid rgba(255, 255, 255, 0.08)',
                boxShadow: active
                  ? 'inset 0 1px 0 rgba(255, 255, 255, 0.14), 0 16px 40px -20px rgba(59, 130, 246, 0.35)'
                  : 'inset 0 1px 0 rgba(255, 255, 255, 0.05)',
              }}
            >
              {/* Тонкая световая полоса активного слайда сверху */}
              <span
                className="pointer-events-none absolute inset-x-4 top-0 h-[2px] rounded-full transition-opacity duration-300"
                style={{
                  background:
                    'linear-gradient(90deg, rgba(59,130,246,0) 0%, #3B82F6 50%, rgba(59,130,246,0) 100%)',
                  opacity: active ? 1 : 0,
                }}
              />

              <div>
                <div className="flex items-center justify-between gap-2">
                  <span
                    className="num text-[11px] font-semibold"
                    style={{ color: active ? '#3B82F6' : '#6E6E73' }}
                  >
                    0{idx + 1}
                  </span>
                  <span
                    className="num rounded-full border px-2 py-0.5 text-[10px] font-medium"
                    style={{
                      borderColor: active ? 'rgba(59, 130, 246, 0.4)' : 'rgba(255, 255, 255, 0.08)',
                      backgroundColor: active
                        ? 'rgba(59, 130, 246, 0.12)'
                        : 'rgba(255, 255, 255, 0.03)',
                      color: active ? '#93C5FD' : '#86868B',
                    }}
                  >
                    {m.recommendedMaterial}
                  </span>
                </div>

                <div
                  className="mt-2.5 text-[13px] font-semibold leading-snug sm:text-[14px]"
                  style={{ color: active ? '#F5F5F7' : '#D1D5DB' }}
                >
                  {m.name}
                </div>

                <div className="mt-1 text-[11px] leading-snug text-[#86868B]">
                  {MODEL_HIGHLIGHTS[m.id]}
                </div>
              </div>

              <div className="num mt-3.5 flex items-baseline justify-between gap-2 border-t border-white/[0.06] pt-2.5 text-[11px]">
                <span className="font-semibold text-[#F5F5F7]">
                  {fmtMoney(preview.unitPrice)}
                </span>
                <span className="text-[#86868B]">{fmtGrams(preview.weightG)}</span>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
