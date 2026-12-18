/** Типизированное представление calculation_snapshot из бэкенда (pricing.py). */
export interface ParsedSnapshot {
  inputs: {
    volumeCm3: number | null;
    manualWeightG: number | null;
    infillPercent: number;
    printHours: number;
    quantity: number;
    defectRatePercent: number;
    laborHours: number;
    markupPercent: number;
    electricityRate: number | null;
    laborRate: number | null;
    overhangPercent: number;
    includeSupports: boolean;
  };
  printer: {
    name: string;
    powerWatts: number | null;
    purchasePrice: number | null;
    lifespanHours: number | null;
    nozzleDiameter: number | null;
    buildX: number | null;
    buildY: number | null;
    buildZ: number | null;
  };
  filament: {
    name: string;
    materialType: string;
    densityGCm3: number | null;
    pricePerKg: number | null;
    colorHex: string | null;
  };
  metrics: {
    weightPerUnitG: number;
    totalWeightG: number;
    supportsWeightG: number;
    weightSource: string;
    totalPrintHours: number;
  };
  breakdown: {
    materialCost: number;
    supportsCost: number;
    electricityCost: number;
    depreciationCost: number;
    laborCost: number;
    baseCost: number;
    defectReserveCost: number;
  };
  totals: {
    costPrice: number;
    totalPrice: number;
    profit: number;
    marginPercent: number;
    unitPrice: number;
    unitCostPrice: number;
  };
  dimensions: { x: number; y: number; z: number } | null;
}

type Rec = Record<string, unknown>;

const asRec = (v: unknown): Rec => (v && typeof v === 'object' ? (v as Rec) : {});

const asNum = (v: unknown, fallback = 0): number => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
  return Number.isFinite(n) ? n : fallback;
};

const asOptNum = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};

const asStr = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v : fallback);

export function parseSnapshot(raw: Record<string, unknown> | null | undefined): ParsedSnapshot {
  const root = asRec(raw);
  const inputs = asRec(root.inputs);
  const printer = asRec(root.printer);
  const filament = asRec(root.filament);
  const metrics = asRec(root.metrics);
  const breakdown = asRec(root.breakdown);
  const totals = asRec(root.totals);
  const dims = asRec(root.dimensions);

  const dx = asOptNum(dims.x);
  const dy = asOptNum(dims.y);
  const dz = asOptNum(dims.z);
  const hasDims = dx !== null && dy !== null && dz !== null && (dx > 0 || dy > 0 || dz > 0);

  const quantity = Math.max(1, Math.round(asNum(inputs.quantity, 1)));
  const totalPrice = asNum(totals.total_price, 0);
  const costPrice = asNum(totals.cost_price, 0);

  return {
    inputs: {
      volumeCm3: asOptNum(inputs.volume_cm3),
      manualWeightG: asOptNum(inputs.manual_weight_g),
      infillPercent: asNum(inputs.infill_percent, 20),
      printHours: asNum(inputs.print_hours, 0),
      quantity,
      defectRatePercent: asNum(inputs.defect_rate_percent, 0),
      laborHours: asNum(inputs.labor_hours, 0),
      markupPercent: asNum(inputs.markup_percent, 0),
      electricityRate: asOptNum(inputs.electricity_rate),
      laborRate: asOptNum(inputs.labor_rate),
      overhangPercent: asNum(inputs.overhang_percent, 0),
      includeSupports: typeof inputs.include_supports === 'boolean' ? inputs.include_supports : true,
    },
    printer: {
      name: asStr(printer.name, 'Не указан'),
      powerWatts: asOptNum(printer.power_watts),
      purchasePrice: asOptNum(printer.purchase_price),
      lifespanHours: asOptNum(printer.lifespan_hours),
      nozzleDiameter: asOptNum(printer.nozzle_diameter),
      buildX: asOptNum(printer.build_x),
      buildY: asOptNum(printer.build_y),
      buildZ: asOptNum(printer.build_z),
    },
    filament: {
      name: asStr(filament.name, 'Не указан'),
      materialType: asStr(filament.material_type, '—'),
      densityGCm3: asOptNum(filament.density_g_cm3),
      pricePerKg: asOptNum(filament.price_per_kg),
      colorHex: asStr(filament.color_hex) || null,
    },
    metrics: {
      weightPerUnitG: asNum(metrics.weight_per_unit_g, 0),
      totalWeightG: asNum(metrics.total_weight_g, 0),
      supportsWeightG: asNum(metrics.supports_weight_g, 0),
      weightSource: asStr(metrics.weight_source, 'volume_estimate'),
      totalPrintHours: asNum(metrics.total_print_hours, asNum(inputs.print_hours, 0) * quantity),
    },
    breakdown: {
      materialCost: asNum(breakdown.material_cost, 0),
      supportsCost: asNum(breakdown.supports_cost, 0),
      electricityCost: asNum(breakdown.electricity_cost, 0),
      depreciationCost: asNum(breakdown.depreciation_cost, 0),
      laborCost: asNum(breakdown.labor_cost, 0),
      baseCost: asNum(breakdown.base_cost, 0),
      defectReserveCost: asNum(breakdown.defect_reserve_cost, 0),
    },
    totals: {
      costPrice,
      totalPrice,
      profit: asNum(totals.profit, totalPrice - costPrice),
      marginPercent: asNum(totals.margin_percent, totalPrice > 0 ? ((totalPrice - costPrice) / totalPrice) * 100 : 0),
      unitPrice: asNum(totals.unit_price, totalPrice / quantity),
      unitCostPrice: asNum(totals.unit_cost_price, costPrice / quantity),
    },
    dimensions: hasDims ? { x: dx, y: dy, z: dz } : null,
  };
}
