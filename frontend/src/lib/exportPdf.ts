import type { Content, TDocumentDefinitions, TableCell } from 'pdfmake/interfaces';
import type { OrderStatus } from '../types/api';
import {
  downloadBlob,
  fmtDate,
  fmtGrams,
  fmtHours,
  fmtMoney,
  fmtNum,
  fmtPercent,
  ORDER_STATUS_META,
  sanitizeFilename,
} from './format';
import { parseSnapshot } from './snapshot';

interface PdfMakeRuntime {
  createPdf: (docDefinition: TDocumentDefinitions) => { getBlob: () => Promise<Blob> };
  addVirtualFileSystem?: (vfs: Record<string, string>) => void;
  vfs?: Record<string, string>;
}

let pdfMakePromise: Promise<PdfMakeRuntime> | null = null;

async function loadPdfMake(): Promise<PdfMakeRuntime> {
  if (!pdfMakePromise) {
    pdfMakePromise = Promise.all([
      import('pdfmake/build/pdfmake'),
      import('pdfmake/build/vfs_fonts'),
    ]).then(([pdfMakeMod, vfsMod]) => {
      const pdfMake = (
        (pdfMakeMod as unknown as { default?: PdfMakeRuntime }).default ??
        (pdfMakeMod as unknown as PdfMakeRuntime)
      );

      const vfsRaw = vfsMod as unknown as {
        default?: Record<string, string>;
        pdfMake?: { vfs?: Record<string, string> };
      };
      const vfs = vfsRaw.default ?? vfsRaw.pdfMake?.vfs ?? (vfsMod as unknown as Record<string, string>);

      if (typeof pdfMake.addVirtualFileSystem === 'function') {
        pdfMake.addVirtualFileSystem(vfs);
      } else {
        pdfMake.vfs = vfs;
      }

      return pdfMake;
    });
  }
  return pdfMakePromise;
}

export interface QuotePdfOptions {
  studioName: string;
  slug?: string;
  createdAt?: string | Date;
  status?: OrderStatus;
  clientName?: string;
  clientContact?: string;
  modelFilename: string;
  notes?: string;
  dimensions?: { x: number; y: number; z: number } | null;
  snapshot: Record<string, unknown>;
  /** true для клиентской публичной сметы (без внутренней себестоимости и маржи студии) */
  clientOnly?: boolean;
}

const BORDER_COLOR = '#CBD5E1';
const DARK_TEXT = '#0F172A';
const MUTED_TEXT = '#475569';
const ACCENT = '#1D4ED8';
const HEADER_BG = '#F1F5F9';

const gridLayout = {
  hLineWidth: () => 0.6,
  vLineWidth: () => 0.6,
  hLineColor: () => BORDER_COLOR,
  vLineColor: () => BORDER_COLOR,
  paddingLeft: () => 7,
  paddingRight: () => 7,
  paddingTop: () => 5,
  paddingBottom: () => 5,
};

function metaRow(label: string, value: string): TableCell[] {
  return [
    { text: label, fontSize: 8.5, color: MUTED_TEXT },
    { text: value, fontSize: 9, color: DARK_TEXT, bold: true },
  ];
}

/** Генерирует строгий инженерный/коммерческий PDF-бланк сметы и скачивает его через Blob. */
export async function exportQuotePdf(opts: QuotePdfOptions): Promise<void> {
  const pdfMake = await loadPdfMake();
  const s = parseSnapshot(opts.snapshot);
  const dims = opts.dimensions ?? s.dimensions;
  const hasDims = dims && (dims.x > 0 || dims.y > 0 || dims.z > 0);
  const dateStr = fmtDate(opts.createdAt ?? new Date());
  const studio = opts.studioName.trim() || 'Студия 3D-печати';
  const modelName = opts.modelFilename.trim() || 'model.stl';

  const leftRows: TableCell[][] = [
    ...(opts.clientName ? [metaRow('Клиент', opts.clientName)] : []),
    ...(opts.clientContact ? [metaRow('Контакт', opts.clientContact)] : []),
    metaRow('Модель', modelName),
    ...(hasDims
      ? [metaRow('Габариты (X×Y×Z)', `${fmtNum(dims.x)} × ${fmtNum(dims.y)} × ${fmtNum(dims.z)} мм`)]
      : []),
    ...(s.inputs.volumeCm3 !== null ? [metaRow('Объём модели', `${fmtNum(s.inputs.volumeCm3)} см³`)] : []),
    metaRow(
      'Масса пластика',
      s.inputs.quantity > 1
        ? `${fmtGrams(s.metrics.weightPerUnitG)} / шт (${fmtGrams(s.metrics.totalWeightG)} итого)`
        : fmtGrams(s.metrics.weightPerUnitG),
    ),
  ];

  const printerLabel = s.printer.nozzleDiameter
    ? `${s.printer.name} (сопло ${fmtNum(s.printer.nozzleDiameter)} мм)`
    : s.printer.name;

  const rightRows: TableCell[][] = [
    metaRow('Принтер', printerLabel),
    metaRow('Материал', `${s.filament.name} · ${s.filament.materialType}`),
    metaRow('Заполнение', `${fmtNum(s.inputs.infillPercent)} %`),
    metaRow('Тираж', `${s.inputs.quantity} шт`),
    metaRow(
      'Время печати',
      s.inputs.quantity > 1
        ? `${fmtHours(s.inputs.printHours)} / шт (${fmtHours(s.metrics.totalPrintHours)} итого)`
        : fmtHours(s.inputs.printHours),
    ),
    ...(s.inputs.laborHours > 0 ? [metaRow('Постобработка', fmtHours(s.inputs.laborHours))] : []),
  ];

  const tableBlock: Content = opts.clientOnly
    ? {
        table: {
          headerRows: 1,
          widths: [24, '*', 56, 86, 92],
          body: [
            [
              { text: '№', style: 'th', alignment: 'center' },
              { text: 'Наименование позиции / параметры изготовления', style: 'th' },
              { text: 'Кол-во', style: 'th', alignment: 'right' },
              { text: 'Цена за 1 шт', style: 'th', alignment: 'right' },
              { text: 'Сумма', style: 'th', alignment: 'right' },
            ],
            [
              { text: '1', fontSize: 9, alignment: 'center', color: MUTED_TEXT },
              {
                stack: [
                  { text: `3D-печать детали «${modelName}»`, fontSize: 9.5, bold: true, color: DARK_TEXT },
                  {
                    text: `Материал: ${s.filament.name} (${s.filament.materialType}), заполнение ${fmtNum(s.inputs.infillPercent)}%, масса ${fmtGrams(s.metrics.weightPerUnitG)}/шт`,
                    fontSize: 8.5,
                    color: MUTED_TEXT,
                    margin: [0, 2, 0, 0],
                  },
                ],
              },
              { text: `${s.inputs.quantity} шт`, fontSize: 9, alignment: 'right' },
              { text: fmtMoney(s.totals.unitPrice), fontSize: 9, alignment: 'right' },
              { text: fmtMoney(s.totals.totalPrice), fontSize: 9.5, bold: true, alignment: 'right' },
            ],
          ],
        },
        layout: gridLayout,
      }
    : {
        table: {
          headerRows: 1,
          widths: ['*', 155, 96],
          body: [
            [
              { text: 'Статья себестоимости и ценообразования', style: 'th' },
              { text: 'База расчёта', style: 'th' },
              { text: 'Сумма', style: 'th', alignment: 'right' },
            ],
            [
              { text: 'Расход пластика', fontSize: 9 },
              {
                text:
                  s.filament.pricePerKg !== null
                    ? `${fmtGrams(s.metrics.totalWeightG)} × ${fmtMoney(s.filament.pricePerKg)}/кг`
                    : fmtGrams(s.metrics.totalWeightG),
                fontSize: 8.5,
                color: MUTED_TEXT,
              },
              { text: fmtMoney(s.breakdown.materialCost), fontSize: 9, alignment: 'right' },
            ],
            ...(s.metrics.supportsWeightG > 0 || s.breakdown.supportsCost > 0
              ? [
                  [
                    { text: `Поддержки (+${fmtGrams(s.metrics.supportsWeightG)})`, fontSize: 9 },
                    {
                      text: `Нависания ${fmtPercent(s.inputs.overhangPercent)}`,
                      fontSize: 8.5,
                      color: MUTED_TEXT,
                    },
                    { text: fmtMoney(s.breakdown.supportsCost), fontSize: 9, alignment: 'right' as const },
                  ],
                ]
              : []),
            [
              { text: 'Электроэнергия', fontSize: 9 },
              {
                text:
                  s.printer.powerWatts !== null
                    ? `${fmtNum(s.printer.powerWatts)} Вт · ${fmtHours(s.metrics.totalPrintHours)}`
                    : fmtHours(s.metrics.totalPrintHours),
                fontSize: 8.5,
                color: MUTED_TEXT,
              },
              { text: fmtMoney(s.breakdown.electricityCost), fontSize: 9, alignment: 'right' },
            ],
            [
              { text: 'Амортизация оборудования', fontSize: 9 },
              { text: s.printer.name, fontSize: 8.5, color: MUTED_TEXT },
              { text: fmtMoney(s.breakdown.depreciationCost), fontSize: 9, alignment: 'right' },
            ],
            [
              { text: 'Труд и постобработка', fontSize: 9 },
              { text: fmtHours(s.inputs.laborHours), fontSize: 8.5, color: MUTED_TEXT },
              { text: fmtMoney(s.breakdown.laborCost), fontSize: 9, alignment: 'right' },
            ],
            [
              { text: 'Резерв на технологический брак', fontSize: 9 },
              { text: fmtPercent(s.inputs.defectRatePercent), fontSize: 8.5, color: MUTED_TEXT },
              { text: fmtMoney(s.breakdown.defectReserveCost), fontSize: 9, alignment: 'right' },
            ],
            [
              { text: 'Итого себестоимость', fontSize: 9, bold: true, fillColor: HEADER_BG },
              {
                text: `За 1 шт: ${fmtMoney(s.totals.unitCostPrice)}`,
                fontSize: 8.5,
                color: MUTED_TEXT,
                fillColor: HEADER_BG,
              },
              { text: fmtMoney(s.totals.costPrice), fontSize: 9, bold: true, alignment: 'right', fillColor: HEADER_BG },
            ],
            [
              { text: 'Наценка студии (прибыль)', fontSize: 9 },
              {
                text: `Наценка ${fmtPercent(s.inputs.markupPercent)} · маржа ${fmtPercent(s.totals.marginPercent)}`,
                fontSize: 8.5,
                color: MUTED_TEXT,
              },
              { text: fmtMoney(s.totals.profit), fontSize: 9, alignment: 'right' },
            ],
          ],
        },
        layout: gridLayout,
      };

  const docContent: Content[] = [
    // Шапка бланка
    {
      columns: [
        {
          width: '*',
          stack: [
            { text: studio.toUpperCase(), fontSize: 14, bold: true, color: DARK_TEXT },
            {
              text: opts.clientOnly ? 'КОММЕРЧЕСКАЯ СМЕТА НА 3D-ПЕЧАТЬ' : 'ИНЖЕНЕРНАЯ СМЕТА НА 3D-ПЕЧАТЬ',
              fontSize: 8.5,
              color: MUTED_TEXT,
              margin: [0, 3, 0, 0],
            },
          ],
        },
        {
          width: 'auto',
          alignment: 'right',
          stack: [
            {
              text: opts.slug ? `Смета № ${opts.slug}` : 'Предварительный расчёт',
              fontSize: 10.5,
              bold: true,
              color: DARK_TEXT,
            },
            { text: `Дата: ${dateStr}`, fontSize: 8.5, color: MUTED_TEXT, margin: [0, 2, 0, 0] },
            ...(opts.status
              ? [
                  {
                    text: `Статус: ${ORDER_STATUS_META[opts.status]?.label ?? opts.status}`,
                    fontSize: 8.5,
                    color: ACCENT,
                    bold: true,
                    margin: [0, 2, 0, 0] as [number, number, number, number],
                  },
                ]
              : []),
          ],
        },
      ],
    },
    {
      canvas: [{ type: 'line', x1: 0, y1: 0, x2: 515, y2: 0, lineWidth: 1.2, lineColor: DARK_TEXT }],
      margin: [0, 10, 0, 14],
    },

    // Параметры модели и оборудования
    {
      columns: [
        {
          width: '*',
          stack: [
            { text: 'ДАННЫЕ ЗАКАЗА И МОДЕЛИ', style: 'sectionLabel' },
            {
              table: { widths: [86, '*'], body: leftRows },
              layout: gridLayout,
            },
          ],
        },
        { width: 12, text: '' },
        {
          width: '*',
          stack: [
            { text: 'ОБОРУДОВАНИЕ И ПАРАМЕТРЫ', style: 'sectionLabel' },
            {
              table: { widths: [86, '*'], body: rightRows },
              layout: gridLayout,
            },
          ],
        },
      ],
      margin: [0, 0, 0, 14],
    },

    // Таблица стоимости
    {
      text: opts.clientOnly ? 'СПЕЦИФИКАЦИЯ РАБОТ' : 'РАСЧЁТ СЕБЕСТОИМОСТИ И ЦЕНЫ',
      style: 'sectionLabel',
    },
    tableBlock,

    // Итоговый блок
    {
      margin: [0, 14, 0, 0],
      table: {
        widths: ['*', 'auto'],
        body: [
          [
            {
              stack: [
                { text: 'ЦЕНА ЗА 1 ЕДИНИЦУ', fontSize: 8, color: MUTED_TEXT },
                { text: fmtMoney(s.totals.unitPrice), fontSize: 12, bold: true, color: DARK_TEXT, margin: [0, 2, 0, 0] },
                { text: `Тираж: ${s.inputs.quantity} шт`, fontSize: 8.5, color: MUTED_TEXT, margin: [0, 2, 0, 0] },
              ],
              fillColor: '#F8FAFC',
            },
            {
              alignment: 'right',
              stack: [
                { text: 'ИТОГО К ОПЛАТЕ', fontSize: 8, color: MUTED_TEXT },
                { text: fmtMoney(s.totals.totalPrice), fontSize: 16, bold: true, color: ACCENT, margin: [0, 2, 0, 0] },
              ],
              fillColor: '#F8FAFC',
            },
          ],
        ],
      },
      layout: {
        hLineWidth: () => 1,
        vLineWidth: () => 1,
        hLineColor: () => DARK_TEXT,
        vLineColor: () => DARK_TEXT,
        paddingLeft: () => 10,
        paddingRight: () => 10,
        paddingTop: () => 8,
        paddingBottom: () => 8,
      },
    },
  ];

  if (opts.notes?.trim()) {
    docContent.push(
      { text: 'КОММЕНТАРИЙ К ЗАКАЗУ', style: 'sectionLabel', margin: [0, 14, 0, 4] },
      {
        table: {
          widths: ['*'],
          body: [[{ text: opts.notes.trim(), fontSize: 9, color: DARK_TEXT }]],
        },
        layout: gridLayout,
      },
    );
  }

  const publicUrl =
    opts.slug && typeof window !== 'undefined' ? `${window.location.origin}/q/${opts.slug}` : null;

  const docDefinition: TDocumentDefinitions = {
    pageSize: 'A4',
    pageMargins: [40, 36, 40, 42],
    defaultStyle: {
      font: 'Roboto',
      fontSize: 9,
      color: DARK_TEXT,
    },
    styles: {
      sectionLabel: {
        fontSize: 8,
        bold: true,
        color: MUTED_TEXT,
        margin: [0, 0, 0, 5],
      },
      th: {
        fontSize: 8.5,
        bold: true,
        color: DARK_TEXT,
        fillColor: HEADER_BG,
      },
    },
    footer: (currentPage, pageCount) => ({
      margin: [40, 8, 40, 0],
      columns: [
        {
          text: publicUrl ? `Смета3D · ${publicUrl}` : `Смета3D · ${studio}`,
          fontSize: 7.5,
          color: MUTED_TEXT,
        },
        {
          text: `Стр. ${currentPage} из ${pageCount}`,
          fontSize: 7.5,
          color: MUTED_TEXT,
          alignment: 'right',
        },
      ],
    }),
    content: docContent,
  };

  const blob = await pdfMake.createPdf(docDefinition).getBlob();
  const base = sanitizeFilename(opts.slug ? `smeta_${opts.slug}` : `smeta_${modelName}`);
  downloadBlob(blob, `${base}.pdf`);
}
