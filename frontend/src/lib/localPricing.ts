import type { MaterialType } from '../types/api';

/**
 * Локальный клиентский расчёт сметы на 60 FPS без сетевых задержек.
 * Формулы 1-в-1 соответствуют backend/app/services/pricing.py.
 */

export interface ShowcasePrinterPreset {
  id: string;
  name: string;
  powerWatts: number;
  purchasePrice: number;
  lifespanHours: number;
  buildX: number;
  buildY: number;
  buildZ: number;
}

export interface ShowcaseMaterialPreset {
  type: MaterialType;
  label: string;
  fullName: string;
  densityGCm3: number;
  pricePerKg: number;
  colorHex: string;
  swatchHex: string;
  roughness: number;
  metalness: number;
}

export const SHOWCASE_PRINTERS: readonly ShowcasePrinterPreset[] = [
  {
    id: 'bambu-p2s',
    name: 'Bambu Lab P2S',
    powerWatts: 350,
    purchasePrice: 95000,
    lifespanHours: 4500,
    buildX: 256,
    buildY: 256,
    buildZ: 256,
  },
  {
    id: 'prusa-mk4s',
    name: 'Prusa MK4S',
    powerWatts: 250,
    purchasePrice: 115000,
    lifespanHours: 6000,
    buildX: 250,
    buildY: 210,
    buildZ: 220,
  },
  {
    id: 'creality-k1c',
    name: 'Creality K1C',
    powerWatts: 320,
    purchasePrice: 58000,
    lifespanHours: 3500,
    buildX: 220,
    buildY: 220,
    buildZ: 250,
  },
] as const;

export const SHOWCASE_MATERIALS: readonly ShowcaseMaterialPreset[] = [
  {
    type: 'PLA',
    label: 'PLA',
    fullName: 'BestFilament PLA Графит',
    densityGCm3: 1.24,
    pricePerKg: 1650,
    colorHex: '#8E9BAA',
    swatchHex: '#3B82F6',
    roughness: 0.62,
    metalness: 0.05,
  },
  {
    type: 'PETG',
    label: 'PETG',
    fullName: 'REC PETG Синий',
    densityGCm3: 1.27,
    pricePerKg: 1950,
    colorHex: '#3B82F6',
    swatchHex: '#22C55E',
    roughness: 0.24,
    metalness: 0.08,
  },
  {
    type: 'ABS',
    label: 'ABS',
    fullName: 'FDPlast ABS Графит',
    densityGCm3: 1.04,
    pricePerKg: 1550,
    colorHex: '#525B6B',
    swatchHex: '#F59E0B',
    roughness: 0.45,
    metalness: 0.06,
  },
  {
    type: 'PA',
    label: 'PA',
    fullName: 'Нейлон PA12 Инженерный',
    densityGCm3: 1.14,
    pricePerKg: 4200,
    colorHex: '#06B6D4',
    swatchHex: '#06B6D4',
    roughness: 0.52,
    metalness: 0.16,
  },
  {
    type: 'TPU',
    label: 'TPU',
    fullName: 'eSUN TPU 95A Оранжевый',
    densityGCm3: 1.21,
    pricePerKg: 3200,
    colorHex: '#F59E0B',
    swatchHex: '#A855F7',
    roughness: 0.78,
    metalness: 0.02,
  },
] as const;

export interface LocalPricingInput {
  volumeCm3: number;
  infillPercent: number;
  printHours: number;
  quantity: number;
  overhangPercent: number;
  includeSupports?: boolean;
  defectRatePercent?: number;
  laborHours?: number;
  markupPercent?: number;
  electricityRate?: number;
  laborRate?: number;
  printer: Pick<ShowcasePrinterPreset, 'powerWatts' | 'purchasePrice' | 'lifespanHours'>;
  material: Pick<ShowcaseMaterialPreset, 'densityGCm3' | 'pricePerKg'>;
}

export interface LocalPricingResult {
  weightPerUnitG: number;
  totalWeightG: number;
  supportsWeightG: number;
  totalPrintHours: number;
  materialCost: number;
  supportsCost: number;
  electricityCost: number;
  depreciationCost: number;
  laborCost: number;
  baseCost: number;
  defectReserveCost: number;
  costPrice: number;
  totalPrice: number;
  profit: number;
  marginPercent: number;
  unitPrice: number;
  unitCostPrice: number;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

export function calculateLocalQuote(input: LocalPricingInput): LocalPricingResult {
  const {
    volumeCm3,
    infillPercent,
    printHours,
    quantity,
    overhangPercent,
    includeSupports = true,
    defectRatePercent = 5,
    laborHours = 0,
    markupPercent = 50,
    electricityRate = 6.5,
    laborRate = 500,
    printer,
    material,
  } = input;

  const qty = Math.max(1, Math.floor(quantity));
  const effectiveFillFactor = 0.25 + 0.75 * (infillPercent / 100);
  const rawWeightPerUnit = Math.max(0, volumeCm3) * material.densityGCm3 * effectiveFillFactor;

  const weightPerUnitG = round2(rawWeightPerUnit);
  const baseWeightG = rawWeightPerUnit * qty;
  const totalWeightG = round2(baseWeightG);
  const totalPrintHours = round2(printHours * qty);

  const materialCost = round2((totalWeightG / 1000) * material.pricePerKg);

  let supportsWeightG = 0;
  let supportsCost = 0;
  if (includeSupports && overhangPercent > 5) {
    const rawSupportsWeightG = Math.min(
      baseWeightG * (overhangPercent / 100) * 0.4,
      baseWeightG * 0.45,
    );
    supportsWeightG = round2(rawSupportsWeightG);
    supportsCost = round2((supportsWeightG / 1000) * material.pricePerKg);
  }

  const electricityCost = round2((printer.powerWatts / 1000) * totalPrintHours * electricityRate);
  const depreciationCost = round2((printer.purchasePrice / printer.lifespanHours) * totalPrintHours);
  const laborCost = round2(laborHours * laborRate);

  const baseCost = round2(materialCost + supportsCost + electricityCost + depreciationCost + laborCost);
  const defectReserveCost = round2(baseCost * (defectRatePercent / 100));
  const costPrice = round2(baseCost + defectReserveCost);

  const totalPrice = round2(costPrice * (1 + markupPercent / 100));
  const profit = round2(totalPrice - costPrice);
  const marginPercent = totalPrice > 0 ? round2((profit / totalPrice) * 100) : 0;
  const unitPrice = round2(totalPrice / qty);
  const unitCostPrice = round2(costPrice / qty);

  return {
    weightPerUnitG,
    totalWeightG,
    supportsWeightG,
    totalPrintHours,
    materialCost,
    supportsCost,
    electricityCost,
    depreciationCost,
    laborCost,
    baseCost,
    defectReserveCost,
    costPrice,
    totalPrice,
    profit,
    marginPercent,
    unitPrice,
    unitCostPrice,
  };
}
