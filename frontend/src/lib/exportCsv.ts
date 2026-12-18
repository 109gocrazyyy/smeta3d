import type { OrderResponse } from '../types/api';
import {
  downloadBlob,
  fmtDateTime,
  ORDER_STATUS_META,
  sanitizeFilename,
} from './format';
import { parseSnapshot } from './snapshot';

const UTF8_BOM = '\uFEFF';
const SEP = ';';

function csvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (str.includes(SEP) || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function csvNum(value: number | null | undefined, decimals = 2): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '';
  return value.toFixed(decimals).replace('.', ',');
}

function buildCsv(rows: (string | number | null | undefined)[][]): string {
  return UTF8_BOM + rows.map((row) => row.map(csvCell).join(SEP)).join('\r\n');
}

function saveCsv(content: string, filename: string): void {
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
  downloadBlob(blob, filename.endsWith('.csv') ? filename : `${filename}.csv`);
}

export interface QuoteCsvOptions {
  studioName?: string;
  slug?: string;
  createdAt?: string | Date;
  clientName?: string;
  modelFilename: string;
  dimensions?: { x: number; y: number; z: number } | null;
  snapshot: Record<string, unknown>;
}

/** Экспорт разбивки одного расчёта в CSV (UTF-8 BOM, разделитель ';'). */
export function exportQuoteCsv(opts: QuoteCsvOptions): void {
  const s = parseSnapshot(opts.snapshot);
  const dims = opts.dimensions ?? s.dimensions;
  const hasDims = dims && (dims.x > 0 || dims.y > 0 || dims.z > 0);
  const dateStr = fmtDateTime(opts.createdAt ?? new Date());

  const rows: (string | number | null | undefined)[][] = [
    ['Параметр', 'Значение'],
    ['Студия', opts.studioName || 'Смета3D'],
    ['Номер / код сметы', opts.slug || 'Предрасчёт'],
    ['Дата', dateStr],
    ...(opts.clientName ? [['Клиент', opts.clientName]] : []),
    ['Файл модели', opts.modelFilename || 'model.stl'],
    ...(hasDims
      ? [['Габариты (X×Y×Z), мм', `${csvNum(dims.x, 1)} × ${csvNum(dims.y, 1)} × ${csvNum(dims.z, 1)}`]]
      : []),
    ...(s.inputs.volumeCm3 !== null ? [['Объём модели, см³', csvNum(s.inputs.volumeCm3, 2)]] : []),
    ['Принтер', s.printer.name],
    ['Филамент', `${s.filament.name} (${s.filament.materialType})`],
    ['Заполнение, %', csvNum(s.inputs.infillPercent, 0)],
    ['Тираж, шт', s.inputs.quantity],
    ['Время печати (1 шт), ч', csvNum(s.inputs.printHours, 2)],
    ['Общее время печати, ч', csvNum(s.metrics.totalPrintHours, 2)],
    ['Вес (1 шт), г', csvNum(s.metrics.weightPerUnitG, 1)],
    ['Общий вес, г', csvNum(s.metrics.totalWeightG, 1)],
    ['Постобработка, ч', csvNum(s.inputs.laborHours, 2)],
    ['Резерв на брак, %', csvNum(s.inputs.defectRatePercent, 1)],
    ['Наценка, %', csvNum(s.inputs.markupPercent, 1)],
    [],
    ['Статья расчёта', 'Сумма, ₽'],
    ['Пластик', csvNum(s.breakdown.materialCost)],
    ...(s.metrics.supportsWeightG > 0 || s.breakdown.supportsCost > 0
      ? [[`Поддержки (+${csvNum(s.metrics.supportsWeightG, 1)} г)`, csvNum(s.breakdown.supportsCost)]]
      : []),
    ['Электроэнергия', csvNum(s.breakdown.electricityCost)],
    ['Амортизация принтера', csvNum(s.breakdown.depreciationCost)],
    ['Труд / постобработка', csvNum(s.breakdown.laborCost)],
    ['Базовая себестоимость', csvNum(s.breakdown.baseCost)],
    ['Резерв на брак', csvNum(s.breakdown.defectReserveCost)],
    ['Итого себестоимость', csvNum(s.totals.costPrice)],
    ['Себестоимость за 1 шт', csvNum(s.totals.unitCostPrice)],
    ['Итого цена клиенту', csvNum(s.totals.totalPrice)],
    ['Цена за 1 шт', csvNum(s.totals.unitPrice)],
    ['Чистая прибыль', csvNum(s.totals.profit)],
    ['Маржа, %', csvNum(s.totals.marginPercent, 1)],
  ];

  const base = sanitizeFilename(opts.slug ? `smeta_${opts.slug}` : `smeta_${opts.modelFilename || 'raschet'}`);
  saveCsv(buildCsv(rows), `${base}.csv`);
}

/** Экспорт таблицы заказов CRM в CSV (UTF-8 BOM, разделитель ';'). */
export function exportOrdersCsv(orders: OrderResponse[]): void {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const header = [
    'Код сметы',
    'Дата создания',
    'Статус',
    'Клиент',
    'Контакт',
    'Файл модели',
    'Принтер',
    'Филамент',
    'Материал',
    'Тираж, шт',
    'Общий вес, г',
    'Время печати, ч',
    'Себестоимость, ₽',
    'Цена клиенту, ₽',
    'Цена за 1 шт, ₽',
    'Прибыль, ₽',
    'Маржа, %',
    'Заметка',
    'Публичная ссылка',
  ];

  const rows: (string | number | null | undefined)[][] = [header];

  for (const order of orders) {
    const s = parseSnapshot(order.calculation_snapshot);
    const margin = order.total_price > 0 ? (order.profit / order.total_price) * 100 : 0;
    rows.push([
      order.public_slug,
      fmtDateTime(order.created_at),
      ORDER_STATUS_META[order.status]?.label ?? order.status,
      order.client_name,
      order.client_contact,
      order.model_filename,
      s.printer.name,
      s.filament.name,
      s.filament.materialType,
      s.inputs.quantity,
      csvNum(s.metrics.totalWeightG, 1),
      csvNum(s.metrics.totalPrintHours, 2),
      csvNum(order.cost_price),
      csvNum(order.total_price),
      csvNum(s.totals.unitPrice),
      csvNum(order.profit),
      csvNum(margin, 1),
      order.notes,
      origin ? `${origin}/q/${order.public_slug}` : `/q/${order.public_slug}`,
    ]);
  }

  const stamp = new Date().toISOString().slice(0, 10);
  saveCsv(buildCsv(rows), `zakazy_smeta3d_${stamp}.csv`);
}
