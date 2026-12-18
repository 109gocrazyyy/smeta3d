import type { Dimensions } from '../store/useCalculatorStore';
import type { MaterialType, PrinterPresetResponse } from '../types/api';
import { fmtNum } from './format';

export type AdvisorSeverity = 'critical' | 'warning' | 'tip';

export type AdvisorChamber = 'Открытая' | 'Закрытая';

export interface MaterialPrintProfile {
  material: string;
  nozzleTemp: string;
  bedTemp: string;
  cooling: string;
  chamber: AdvisorChamber;
  drying: string;
  dryingRequired: boolean;
}

export type PrintAdvisorAction =
  | {
      type: 'select_printer';
      label: string;
      printerId: string;
    }
  | {
      type: 'set_supports';
      label: string;
      includeSupports: boolean;
    }
  | {
      type: 'set_infill';
      label: string;
      infill: number;
    }
  | {
      type: 'set_defect_rate';
      label: string;
      defectRate: number;
    };

export interface PrintAdvisorRecommendation {
  id: string;
  severity: AdvisorSeverity;
  title: string;
  description: string;
  action?: PrintAdvisorAction;
}

export interface PrintAdvisorParams {
  dimensions: Dimensions;
  overhangPercent: number;
  printer: PrinterPresetResponse | null | undefined;
  printers: readonly PrinterPresetResponse[];
  materialType: MaterialType | string | null | undefined;
  infill: number;
  quantity: number;
  includeSupports: boolean;
  defectRate: number;
}

export interface PrintAdvisorReport {
  profile: MaterialPrintProfile;
  recommendations: PrintAdvisorRecommendation[];
}

export const DEFAULT_BUILD_VOLUME: Readonly<Dimensions> = {
  x: 256,
  y: 256,
  z: 256,
};

const SEVERITY_ORDER: Record<AdvisorSeverity, number> = {
  critical: 0,
  warning: 1,
  tip: 2,
};

const ENCLOSED_REQUIRED_MATERIALS = new Set(['ABS', 'ASA', 'PA', 'PC']);

const MATERIAL_PROFILES: Record<string, MaterialPrintProfile> = {
  PLA: {
    material: 'PLA',
    nozzleTemp: '200–215°C',
    bedTemp: '55–60°C',
    cooling: '100%',
    chamber: 'Открытая',
    drying: 'Не нужна',
    dryingRequired: false,
  },
  PETG: {
    material: 'PETG',
    nozzleTemp: '235–250°C',
    bedTemp: '75–85°C',
    cooling: '30–50%',
    chamber: 'Открытая',
    drying: '65°C · 4 ч',
    dryingRequired: true,
  },
  ABS: {
    material: 'ABS',
    nozzleTemp: '245–265°C',
    bedTemp: '100–110°C',
    cooling: '0–20%',
    chamber: 'Закрытая',
    drying: '65°C · 4 ч',
    dryingRequired: true,
  },
  ASA: {
    material: 'ASA',
    nozzleTemp: '250–270°C',
    bedTemp: '100–110°C',
    cooling: '0–20%',
    chamber: 'Закрытая',
    drying: '65°C · 4 ч',
    dryingRequired: true,
  },
  TPU: {
    material: 'TPU',
    nozzleTemp: '220–235°C',
    bedTemp: '40–50°C',
    cooling: '50–80%',
    chamber: 'Открытая',
    drying: '55°C · 4 ч',
    dryingRequired: true,
  },
  PA: {
    material: 'PA',
    nozzleTemp: '265–290°C',
    bedTemp: '80–100°C',
    cooling: '0–20%',
    chamber: 'Закрытая',
    drying: '80°C · 8 ч',
    dryingRequired: true,
  },
  PC: {
    material: 'PC',
    nozzleTemp: '270–300°C',
    bedTemp: '100–115°C',
    cooling: '0–10%',
    chamber: 'Закрытая',
    drying: '80°C · 6 ч',
    dryingRequired: true,
  },
};

const FALLBACK_PROFILE: MaterialPrintProfile = {
  material: 'FDM',
  nozzleTemp: '210–240°C',
  bedTemp: '60–80°C',
  cooling: '50–100%',
  chamber: 'Открытая',
  drying: 'По паспорту',
  dryingRequired: false,
};

function normalizeMaterial(raw: string | null | undefined): string {
  if (!raw) return '';
  const upper = raw.trim().toUpperCase();
  if (upper.startsWith('PA')) return 'PA';
  if (upper.startsWith('PC')) return 'PC';
  if (upper.startsWith('TPU') || upper.startsWith('TPE')) return 'TPU';
  if (upper.startsWith('PETG')) return 'PETG';
  if (upper.startsWith('ASA')) return 'ASA';
  if (upper.startsWith('ABS')) return 'ABS';
  if (upper.startsWith('PLA')) return 'PLA';
  return upper;
}

export function getMaterialProfile(materialType: string | null | undefined): MaterialPrintProfile {
  const key = normalizeMaterial(materialType);
  if (key && MATERIAL_PROFILES[key]) {
    return MATERIAL_PROFILES[key];
  }
  return key ? { ...FALLBACK_PROFILE, material: key } : FALLBACK_PROFILE;
}

export function getPrinterBuildVolume(printer: PrinterPresetResponse | null | undefined): Dimensions {
  const bx = printer?.build_x;
  const by = printer?.build_y;
  const bz = printer?.build_z;
  return {
    x: typeof bx === 'number' && Number.isFinite(bx) && bx > 0 ? bx : DEFAULT_BUILD_VOLUME.x,
    y: typeof by === 'number' && Number.isFinite(by) && by > 0 ? by : DEFAULT_BUILD_VOLUME.y,
    z: typeof bz === 'number' && Number.isFinite(bz) && bz > 0 ? bz : DEFAULT_BUILD_VOLUME.z,
  };
}

/**
 * Проверяет, помещается ли модель в рабочую область принтера.
 * Учитывает допустимый поворот на 90° вокруг оси Z в плоскости стола.
 */
export function fitsBuildVolume(model: Dimensions, build: Dimensions): { fits: boolean; needsZRotation: boolean } {
  const fitsDirect = model.x <= build.x && model.y <= build.y && model.z <= build.z;
  if (fitsDirect) return { fits: true, needsZRotation: false };
  const fitsRotated = model.y <= build.x && model.x <= build.y && model.z <= build.z;
  if (fitsRotated) return { fits: true, needsZRotation: true };
  return { fits: false, needsZRotation: false };
}

/**
 * Определяет наличие закрытой термокамеры у принтера по явному флагу (если появится) или модели.
 */
export function isEnclosedPrinter(printer: PrinterPresetResponse | null | undefined): boolean {
  if (!printer) return false;
  const maybeFlag = (printer as PrinterPresetResponse & { is_enclosed?: boolean }).is_enclosed;
  if (typeof maybeFlag === 'boolean') return maybeFlag;

  const name = printer.name.toLowerCase();

  // Явно открытые модели (дрыгостолы и открытые рамы)
  if (
    /\ba1\b/.test(name) ||
    /\bp1p\b/.test(name) ||
    /\bmk[34]s?\b/.test(name) ||
    /\bprusa\s+mini\b/.test(name) ||
    /\bender[\s-]?3\b/.test(name) ||
    /\bneptune\b/.test(name) ||
    /\bcr[\s-]?10\b/.test(name) ||
    /\bsv0[67]\b/.test(name) ||
    /открыт|open[\s-]?frame/.test(name)
  ) {
    return false;
  }

  // Закрытые CoreXY / термокамерные модели
  return (
    /\b(p1s|p2s|x1|x1c|x1e|h2d)\b/.test(name) ||
    /\b(k1|k1c|k1\s*max|k2|k2\s*plus)\b/.test(name) ||
    /\bcore\s*one\b/.test(name) ||
    /\bvoron\b/.test(name) ||
    /\bqidi\b|\bq1\s*pro\b|\bplus\s*4\b/.test(name) ||
    /\bcentauri\s*carbon\b/.test(name) ||
    /\bkobra\s*s1\b/.test(name) ||
    /\b(ad5m|adventurer\s*5m)\s*pro\b/.test(name) ||
    /\b(raise3d|ultimaker|markforged|sermoon)\b/.test(name) ||
    /закрыт|камер|enclosed|chamber|corexy/.test(name)
  );
}

function volumeScore(b: Dimensions): number {
  return b.x * b.y * b.z;
}

function fmtDim(d: Dimensions): string {
  return `${fmtNum(d.x)}×${fmtNum(d.y)}×${fmtNum(d.z)} мм`;
}

function pickBestCandidate(
  candidates: readonly PrinterPresetResponse[],
  preferEnclosed: boolean,
): PrinterPresetResponse | undefined {
  if (candidates.length === 0) return undefined;
  return [...candidates].sort((a, b) => {
    if (preferEnclosed) {
      const encDiff = Number(isEnclosedPrinter(b)) - Number(isEnclosedPrinter(a));
      if (encDiff !== 0) return encDiff;
    }
    const volDiff = volumeScore(getPrinterBuildVolume(b)) - volumeScore(getPrinterBuildVolume(a));
    if (volDiff !== 0) return volDiff;
    return Number(b.is_default) - Number(a.is_default);
  })[0];
}

export function analyzePrintSetup(params: PrintAdvisorParams): PrintAdvisorReport {
  const {
    dimensions,
    overhangPercent,
    printer,
    printers,
    materialType,
    infill,
    quantity,
    includeSupports,
    defectRate,
  } = params;

  const material = normalizeMaterial(materialType);
  const profile = getMaterialProfile(materialType);
  const needsEnclosure = ENCLOSED_REQUIRED_MATERIALS.has(material);
  const recommendations: PrintAdvisorRecommendation[] = [];

  const hasDimensions = dimensions.x > 0 || dimensions.y > 0 || dimensions.z > 0;
  const currentBuild = getPrinterBuildVolume(printer);

  // 1. Проверка габаритов (Build Volume)
  if (hasDimensions) {
    const fit = fitsBuildVolume(dimensions, currentBuild);
    if (!fit.fits) {
      const fittingPrinters = printers.filter(
        (p) => p.id !== printer?.id && fitsBuildVolume(dimensions, getPrinterBuildVolume(p)).fits,
      );
      const larger = pickBestCandidate(fittingPrinters, needsEnclosure);
      const printerLabel = printer ? printer.name : 'выбранного принтера';

      recommendations.push({
        id: 'build-volume-exceeded',
        severity: 'critical',
        title: 'Модель не помещается на стол',
        description: larger
          ? `Габариты детали ${fmtDim(dimensions)} превышают область печати ${printerLabel} (${fmtDim(currentBuild)}). В базе подходит ${larger.name} (${fmtDim(getPrinterBuildVolume(larger))}).`
          : `Габариты детали ${fmtDim(dimensions)} превышают область печати ${printerLabel} (${fmtDim(currentBuild)}). Требуется разрезка на части или масштабирование.`,
        action: larger
          ? {
              type: 'select_printer',
              label: `Выбрать ${larger.name}`,
              printerId: larger.id,
            }
          : undefined,
      });
    } else if (fit.needsZRotation) {
      recommendations.push({
        id: 'build-volume-rotate-z',
        severity: 'tip',
        title: 'Поверните модель на 90° по Z',
        description: `Деталь ${fmtDim(dimensions)} помещается на стол ${fmtDim(currentBuild)} при повороте на 90° в плоскости XY.`,
      });
    }
  }

  // 2. Подбор принтера под инженерный термопластик
  if (needsEnclosure && printer && !isEnclosedPrinter(printer)) {
    const enclosedCandidates = printers.filter((p) => {
      if (p.id === printer.id || !isEnclosedPrinter(p)) return false;
      return !hasDimensions || fitsBuildVolume(dimensions, getPrinterBuildVolume(p)).fits;
    });
    const fallbackEnclosed =
      enclosedCandidates.length > 0
        ? enclosedCandidates
        : printers.filter((p) => p.id !== printer.id && isEnclosedPrinter(p));
    const recommended = pickBestCandidate(fallbackEnclosed, true);

    recommendations.push({
      id: 'enclosure-required',
      severity: 'warning',
      title: `Для ${material} нужна закрытая камера`,
      description: recommended
        ? `${printer.name} имеет открытую раму — при печати ${material} возможны коробление и расслоение. Рекомендуется ${recommended.name} с закрытой камерой.`
        : `${printer.name} имеет открытую раму — при печати ${material} высок риск усадки и деламинации без термокамеры.`,
      action: recommended
        ? {
            type: 'select_printer',
            label: `Выбрать ${recommended.name}`,
            printerId: recommended.id,
          }
        : undefined,
    });
  }

  // 3. Нависания и поддержки
  if (overhangPercent > 12 && !includeSupports) {
    recommendations.push({
      id: 'overhangs-enable-supports',
      severity: 'warning',
      title: 'Нависания без учёта поддержек',
      description: `Доля нависающих граней ${fmtNum(overhangPercent)}% (> 12%). Без поддержек высок риск провисания и брака, а смета занизит расход пластика.`,
      action: {
        type: 'set_supports',
        label: 'Включить поддержки',
        includeSupports: true,
      },
    });
  } else if (overhangPercent < 3 && includeSupports) {
    recommendations.push({
      id: 'overhangs-disable-supports',
      severity: 'tip',
      title: 'Поддержки не требуются',
      description: `Нависания составляют ${fmtNum(overhangPercent)}% (< 3%). Отключение поддержек сэкономит пластик, время печати и постобработку.`,
      action: {
        type: 'set_supports',
        label: 'Отключить поддержки',
        includeSupports: false,
      },
    });
  }

  // 4. Заполнение
  if (infill > 60) {
    recommendations.push({
      id: 'infill-too-high',
      severity: 'tip',
      title: 'Избыточное заполнение',
      description:
        'Свыше 60% заполнения слабо повышает прочность и усиливает усадку — выгоднее 35% и 4–5 периметров.',
      action: {
        type: 'set_infill',
        label: 'Поставить 35%',
        infill: 35,
      },
    });
  } else if (infill < 15) {
    recommendations.push({
      id: 'infill-too-low',
      severity: 'tip',
      title: 'Риск хрупкости верхних слоёв',
      description: `Заполнение ${fmtNum(infill)}% (< 15%) недостаточно поддерживает горизонтальные перекрытия — возможны провалы и хрупкость оболочки.`,
      action: {
        type: 'set_infill',
        label: 'Поставить 15%',
        infill: 15,
      },
    });
  }

  // 5. Нюансы пластика и серийного тиража
  if (material === 'TPU') {
    recommendations.push({
      id: 'material-tpu-extruder',
      severity: 'tip',
      title: 'Режим подачи TPU',
      description:
        'Для гибкого TPU нужен экструдер Direct Drive, низкая скорость печати (25–40 мм/с) и минимальный ретракт.',
    });
  } else if (material === 'PETG') {
    recommendations.push({
      id: 'material-petg-drying',
      severity: 'tip',
      title: 'Обязательная сушка PETG',
      description:
        'PETG активно впитывает влагу — перед печатью просушите катушку при 60–65°C в течение 4–6 ч во избежание нитей и потери прочности.',
    });
  } else if (material === 'PA') {
    recommendations.push({
      id: 'material-pa-drying',
      severity: 'tip',
      title: 'Обязательная сушка нейлона (PA)',
      description:
        'Полиамид крайне гигроскопичен: сушите 6–8 ч при 80°C и печатайте напрямую из сушильного бокса.',
    });
  } else if (material === 'PLA') {
    recommendations.push({
      id: 'material-pla-thermal',
      severity: 'tip',
      title: 'Размягчение PLA выше 55°C',
      description:
        'PLA теряет форму при температуре выше 55°C — не используйте для деталей в авто, на солнце и вблизи нагревателей.',
    });
  }

  if (quantity >= 10 && defectRate < 5) {
    recommendations.push({
      id: 'batch-defect-reserve',
      severity: 'tip',
      title: 'Низкий резерв брака для серии',
      description: `При тираже ${fmtNum(quantity)} шт. (>= 10) рекомендуется заложить резерв на брак не менее 5% для страховки сбоев на длинной серии.`,
      action: {
        type: 'set_defect_rate',
        label: 'Поставить 5%',
        defectRate: 5,
      },
    });
  }

  recommendations.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);

  return { profile, recommendations };
}
