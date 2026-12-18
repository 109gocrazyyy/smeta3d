import type { MaterialType, OrderStatus } from '../types/api';

const nf = (min: number, max: number) =>
  new Intl.NumberFormat('ru-RU', { minimumFractionDigits: min, maximumFractionDigits: max });

const money = nf(2, 2);
const num1 = nf(0, 1);
const num2 = nf(0, 2);
const num3 = nf(0, 3);

const dateFmt = new Intl.DateTimeFormat('ru-RU', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

const dateTimeFmt = new Intl.DateTimeFormat('ru-RU', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

export const fmtMoney = (v: number): string => `${money.format(v)} ₽`;
export const fmtNum = (v: number): string => num2.format(v);
export const fmtGrams = (v: number): string => `${num1.format(v)} г`;
export const fmtKg = (v: number): string => `${num3.format(v)} кг`;
export const fmtPercent = (v: number): string => `${num1.format(v)} %`;
export const fmtHours = (v: number): string => `${num2.format(v)} ч`;

export function fmtDate(iso: string | Date): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  return Number.isNaN(d.getTime()) ? '—' : dateFmt.format(d);
}

export function fmtDateTime(iso: string | Date): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  return Number.isNaN(d.getTime()) ? '—' : dateTimeFmt.format(d);
}

export const ORDER_STATUSES: readonly OrderStatus[] = ['new', 'approved', 'printing', 'done', 'delivered', 'cancelled'];

export const ORDER_STATUS_META: Record<OrderStatus, { label: string; color: string; bg: string; border: string }> = {
  new: {
    label: 'Новый',
    color: '#60A5FA',
    bg: 'rgba(59, 130, 246, 0.12)',
    border: 'rgba(59, 130, 246, 0.35)',
  },
  approved: {
    label: 'Согласован',
    color: '#14B8A6',
    bg: 'rgba(20, 184, 166, 0.12)',
    border: 'rgba(20, 184, 166, 0.35)',
  },
  printing: {
    label: 'В печати',
    color: '#F59E0B',
    bg: 'rgba(245, 158, 11, 0.12)',
    border: 'rgba(245, 158, 11, 0.35)',
  },
  done: {
    label: 'Готов',
    color: '#22C55E',
    bg: 'rgba(34, 197, 94, 0.12)',
    border: 'rgba(34, 197, 94, 0.35)',
  },
  delivered: {
    label: 'Выдан',
    color: '#8B949E',
    bg: 'rgba(139, 148, 158, 0.12)',
    border: 'rgba(139, 148, 158, 0.35)',
  },
  cancelled: {
    label: 'Отменён',
    color: '#EF4444',
    bg: 'rgba(239, 68, 68, 0.12)',
    border: 'rgba(239, 68, 68, 0.35)',
  },
};

export const MATERIAL_TYPES: readonly MaterialType[] = ['PLA', 'PETG', 'ABS', 'TPU', 'ASA', 'PA'];

export const MATERIAL_COLORS: Record<string, string> = {
  PLA: '#3B82F6',
  PETG: '#22C55E',
  ABS: '#F59E0B',
  TPU: '#A855F7',
  ASA: '#EF4444',
  PA: '#06B6D4',
};

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  }
}

/** Безопасное скачивание Blob, совместимое с iOS Safari. */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Безопасное имя файла без запрещённых символов. */
export function sanitizeFilename(raw: string, fallback = 'smeta'): string {
  const cleaned = raw
    .trim()
    .replace(/\.[a-z0-9]+$/i, '')
    .replace(/[\\/:*?"<>|]+/g, '_')
    .replace(/\s+/g, '_');
  return cleaned || fallback;
}
