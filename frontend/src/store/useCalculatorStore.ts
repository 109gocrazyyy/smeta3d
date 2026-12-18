import { create } from 'zustand';
import { api, ApiError } from '../lib/api';
import type {
  FilamentPresetResponse,
  MaterialType,
  PrinterPresetResponse,
  QuoteCalculateRequest,
  QuoteCalculateResponse,
} from '../types/api';

export interface Dimensions {
  x: number;
  y: number;
  z: number;
}

export interface ModelGeometry {
  filename: string;
  volumeCm3: number | null;
  manualWeightG: number | null;
  dimensions: Dimensions;
  overhangPercent: number;
}

export interface PrintParams {
  infill: number;
  printHours: number;
  quantity: number;
  defectRate: number;
  laborHours: number;
  markupPercent: number;
}

/** Ключ localStorage для автосохранения черновика настроек калькулятора. */
export const CALC_DRAFT_KEY = 'smeta3d_calc_draft_v1';

interface CalcDraft {
  printerId: string | null;
  filamentId: string | null;
  infill: number;
  printHours: number;
  quantity: number;
  defectRate: number;
  laborHours: number;
  markupPercent: number;
  includeSupports: boolean;
}

const DRAFT_DEFAULTS: CalcDraft = {
  printerId: null,
  filamentId: null,
  infill: 20,
  printHours: 2,
  quantity: 1,
  defectRate: 5,
  laborHours: 0,
  markupPercent: 50,
  includeSupports: true,
};

const DRAFT_FIELDS = Object.keys(DRAFT_DEFAULTS) as Array<keyof CalcDraft>;

function pickNum(v: unknown, fallback: number, min: number, max: number, integer = false): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  const n = integer ? Math.round(v) : v;
  return Math.min(max, Math.max(min, n));
}

function pickId(v: unknown): string | null {
  return typeof v === 'string' && v.length > 0 && v.length <= 64 ? v : null;
}

/** Читает черновик из localStorage; любые ошибки (приватный режим, битый JSON) — тихий откат к значениям по умолчанию. */
function readDraft(): CalcDraft {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(CALC_DRAFT_KEY) : null;
    if (!raw) return { ...DRAFT_DEFAULTS };
    const d = JSON.parse(raw) as Record<string, unknown> | null;
    if (!d || typeof d !== 'object') return { ...DRAFT_DEFAULTS };
    return {
      printerId: pickId(d.printerId),
      filamentId: pickId(d.filamentId),
      infill: pickNum(d.infill, DRAFT_DEFAULTS.infill, 5, 100),
      printHours: pickNum(d.printHours, DRAFT_DEFAULTS.printHours, 0, 10000),
      quantity: pickNum(d.quantity, DRAFT_DEFAULTS.quantity, 1, 10000, true),
      defectRate: pickNum(d.defectRate, DRAFT_DEFAULTS.defectRate, 0, 100),
      laborHours: pickNum(d.laborHours, DRAFT_DEFAULTS.laborHours, 0, 1000),
      markupPercent: pickNum(d.markupPercent, DRAFT_DEFAULTS.markupPercent, 0, 1000),
      includeSupports: typeof d.includeSupports === 'boolean' ? d.includeSupports : DRAFT_DEFAULTS.includeSupports,
    };
  } catch {
    return { ...DRAFT_DEFAULTS };
  }
}

function writeDraft(state: CalcDraft): void {
  try {
    const draft: CalcDraft = {} as CalcDraft;
    for (const key of DRAFT_FIELDS) (draft as unknown as Record<string, unknown>)[key] = state[key];
    localStorage.setItem(CALC_DRAFT_KEY, JSON.stringify(draft));
  } catch {
    // квота / приватный режим Safari — черновик просто не сохраняется
  }
}

interface CalculatorState extends ModelGeometry, PrintParams {
  printerId: string | null;
  filamentId: string | null;
  includeSupports: boolean;
  printers: PrinterPresetResponse[];
  filaments: FilamentPresetResponse[];
  presetsLoading: boolean;
  presetsError: string | null;
  result: QuoteCalculateResponse | null;
  calcLoading: boolean;
  calcError: string | null;

  /** Счётчик загрузок модели во вьювер (меняется при каждом новом файле / тестовой детали). */
  meshRevision: number;

  /** Текущий источник модели во вьювере: пользовательский файл или встроенная модель (для сохранения заказа). */
  activeFile: File | null;
  activePresetModelId: string | null;

  /** Отложенная передача файла или встроенной 3D-модели с главной страницы в калькулятор. */
  pendingFile: File | null;
  pendingPresetModelId: string | null;
  pendingMaterialType: MaterialType | null;
  pendingPrinterName: string | null;

  /** Точка входа для Three.js-движка: обновление геометрии модели. */
  setGeometry: (patch: Partial<ModelGeometry>) => void;
  /** Новая модель из вьювера: пишет параметры и сбрасывает ручной вес, чтобы смета пересчиталась по объёму. */
  applyMesh: (geometry: Omit<ModelGeometry, 'manualWeightG'>) => void;
  setParams: (patch: Partial<PrintParams>) => void;
  setIncludeSupports: (include: boolean) => void;
  setPrinterId: (id: string) => void;
  setFilamentId: (id: string) => void;
  setActiveModelSource: (source: { file: File | null; presetId: string | null }) => void;
  setPendingFile: (file: File | null) => void;
  setPendingPresetModelId: (id: string | null) => void;
  setPendingPresetsPreference: (pref: { materialType?: MaterialType | null; printerName?: string | null }) => void;
  clearPendingModel: () => void;
  loadPresets: () => Promise<void>;
  calculate: (signal?: AbortSignal) => Promise<void>;
}

/** Собирает тело запроса /quotes/calculate или null, если данных недостаточно. */
export function buildCalcRequest(s: CalculatorState): QuoteCalculateRequest | null {
  if (!s.printerId || !s.filamentId) return null;
  const hasVolume = s.volumeCm3 != null && s.volumeCm3 > 0;
  const hasWeight = s.manualWeightG != null && s.manualWeightG > 0;
  if (!hasVolume && !hasWeight) return null;
  if (!(s.printHours > 0) || s.quantity < 1) return null;
  return {
    printer_id: s.printerId,
    filament_id: s.filamentId,
    volume_cm3: hasVolume ? s.volumeCm3 : null,
    manual_weight_g: hasWeight ? s.manualWeightG : null,
    infill_percent: s.infill,
    print_hours: s.printHours,
    quantity: s.quantity,
    defect_rate_percent: s.defectRate,
    labor_hours: s.laborHours,
    markup_percent: s.markupPercent,
    overhang_percent: s.overhangPercent,
    include_supports: s.includeSupports,
  };
}

const initialDraft = readDraft();

export const useCalculatorStore = create<CalculatorState>((set, get) => ({
  filename: '',
  volumeCm3: null,
  manualWeightG: null,
  dimensions: { x: 0, y: 0, z: 0 },
  overhangPercent: 0,

  printerId: initialDraft.printerId,
  filamentId: initialDraft.filamentId,
  includeSupports: initialDraft.includeSupports,
  infill: initialDraft.infill,
  printHours: initialDraft.printHours,
  quantity: initialDraft.quantity,
  defectRate: initialDraft.defectRate,
  laborHours: initialDraft.laborHours,
  markupPercent: initialDraft.markupPercent,

  printers: [],
  filaments: [],
  presetsLoading: false,
  presetsError: null,
  result: null,
  calcLoading: false,
  calcError: null,

  meshRevision: 0,

  activeFile: null,
  activePresetModelId: null,

  pendingFile: null,
  pendingPresetModelId: null,
  pendingMaterialType: null,
  pendingPrinterName: null,

  setGeometry: (patch) => set(patch),
  applyMesh: (geometry) => set((s) => ({ ...geometry, manualWeightG: null, meshRevision: s.meshRevision + 1 })),
  setParams: (patch) => set(patch),
  setIncludeSupports: (include) => set({ includeSupports: include }),
  setPrinterId: (id) => set({ printerId: id }),
  setFilamentId: (id) => set({ filamentId: id }),
  setActiveModelSource: ({ file, presetId }) => set({ activeFile: file, activePresetModelId: presetId }),
  setPendingFile: (file) => set({ pendingFile: file }),
  setPendingPresetModelId: (id) => set({ pendingPresetModelId: id }),
  setPendingPresetsPreference: (pref) =>
    set((s) => ({
      pendingMaterialType: pref.materialType !== undefined ? pref.materialType : s.pendingMaterialType,
      pendingPrinterName: pref.printerName !== undefined ? pref.printerName : s.pendingPrinterName,
    })),
  clearPendingModel: () => set({ pendingFile: null, pendingPresetModelId: null }),

  loadPresets: async () => {
    set({ presetsLoading: true, presetsError: null });
    try {
      const [printers, filaments] = await Promise.all([api.presets.printers(), api.presets.filaments()]);
      const s = get();
      let nextPrinterId =
        s.printerId && printers.some((p) => p.id === s.printerId)
          ? s.printerId
          : (printers.find((p) => p.is_default) ?? printers[0])?.id ?? null;
      if (s.pendingPrinterName) {
        const needle = s.pendingPrinterName.trim().toLowerCase();
        const matched =
          printers.find((p) => p.name.trim().toLowerCase() === needle) ??
          printers.find((p) => p.name.toLowerCase().includes(needle));
        if (matched) nextPrinterId = matched.id;
      }

      let nextFilamentId =
        s.filamentId && filaments.some((f) => f.id === s.filamentId)
          ? s.filamentId
          : (filaments.find((f) => f.is_default) ?? filaments[0])?.id ?? null;
      if (s.pendingMaterialType) {
        const matched = filaments.find((f) => f.material_type === s.pendingMaterialType);
        if (matched) nextFilamentId = matched.id;
      }

      set({
        printers,
        filaments,
        presetsLoading: false,
        printerId: nextPrinterId,
        filamentId: nextFilamentId,
        pendingPrinterName: null,
        pendingMaterialType: null,
      });
    } catch (e) {
      set({
        presetsLoading: false,
        presetsError: e instanceof ApiError ? e.message : 'Не удалось загрузить пресеты.',
      });
    }
  },

  calculate: async (signal) => {
    const req = buildCalcRequest(get());
    if (!req) {
      set({ result: null, calcError: null, calcLoading: false });
      return;
    }
    set({ calcLoading: true, calcError: null });
    try {
      const result = await api.quotes.calculate(req, signal);
      set({ result, calcLoading: false });
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return;
      set({
        calcLoading: false,
        calcError: e instanceof ApiError ? e.message : 'Ошибка расчёта.',
      });
    }
  },
}));

// --- Автосохранение черновика настроек в localStorage (debounce 300 мс + сброс при уходе со страницы) ---
let draftTimer: ReturnType<typeof setTimeout> | null = null;

function flushDraft(): void {
  if (draftTimer !== null) {
    clearTimeout(draftTimer);
    draftTimer = null;
  }
  writeDraft(useCalculatorStore.getState());
}

useCalculatorStore.subscribe((state, prev) => {
  if (DRAFT_FIELDS.every((key) => state[key] === prev[key])) return;
  if (draftTimer !== null) clearTimeout(draftTimer);
  draftTimer = setTimeout(flushDraft, 300);
});

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => {
    if (draftTimer !== null) flushDraft();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && draftTimer !== null) flushDraft();
  });
}
