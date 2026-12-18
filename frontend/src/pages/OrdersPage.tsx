import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileText,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Modal } from '../components/ui/Modal';
import { api, ApiError } from '../lib/api';
import { exportOrdersCsv, exportQuoteCsv } from '../lib/exportCsv';
import { exportQuotePdf } from '../lib/exportPdf';
import {
  copyText,
  fmtDate,
  fmtDateTime,
  fmtGrams,
  fmtHours,
  fmtMoney,
  fmtNum,
  fmtPercent,
  ORDER_STATUS_META,
  ORDER_STATUSES,
} from '../lib/format';
import { parseSnapshot } from '../lib/snapshot';
import { useAuthStore } from '../store/useAuthStore';
import type { OrderResponse, OrderStatus } from '../types/api';

type StatusFilter = OrderStatus | 'all';

function StatusSelect({
  value,
  disabled,
  onChange,
}: {
  value: OrderStatus;
  disabled?: boolean;
  onChange: (next: OrderStatus) => void;
}) {
  const meta = ORDER_STATUS_META[value];
  return (
    <select
      aria-label="Статус заказа"
      disabled={disabled}
      value={value}
      onChange={(e) => onChange(e.target.value as OrderStatus)}
      className="cursor-pointer py-1 pl-2 pr-6 text-[11px] font-medium outline-none"
      style={{
        minHeight: 26,
        color: meta.color,
        backgroundColor: meta.bg,
        border: `1px solid ${meta.border}`,
        borderRadius: 'var(--radius-sm)',
        opacity: disabled ? 0.55 : 1,
        appearance: 'none',
        backgroundImage:
          "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='9' height='5'%3E%3Cpath d='M1 1l3.5 3.5L8 1' fill='none' stroke='%238B949E' stroke-width='1.4'/%3E%3C/svg%3E\")",
        backgroundPosition: 'right 6px center',
        backgroundRepeat: 'no-repeat',
      }}
    >
      {ORDER_STATUSES.map((st) => (
        <option key={st} value={st} style={{ backgroundColor: '#11141A', color: '#E6EDF3' }}>
          {ORDER_STATUS_META[st].label}
        </option>
      ))}
    </select>
  );
}

function DetailRow({ label, value, strong, color }: { label: string; value: string; strong?: boolean; color?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1 text-xs" style={{ fontWeight: strong ? 600 : 400 }}>
      <span style={{ color: strong ? 'var(--text-primary)' : 'var(--text-secondary)' }}>{label}</span>
      <span className="num text-right" style={{ color: color ?? 'var(--text-primary)' }}>
        {value}
      </span>
    </div>
  );
}

function OrderDetailsDrawer({
  order,
  studioName,
  statusBusy,
  pdfBusy,
  copied,
  onClose,
  onStatusChange,
  onCopyLink,
  onDownloadPdf,
  onDownloadCsv,
  onDeleteRequest,
}: {
  order: OrderResponse;
  studioName: string;
  statusBusy: boolean;
  pdfBusy: boolean;
  copied: boolean;
  onClose: () => void;
  onStatusChange: (status: OrderStatus) => void;
  onCopyLink: () => void;
  onDownloadPdf: () => void;
  onDownloadCsv: () => void;
  onDeleteRequest: () => void;
}) {
  const s = parseSnapshot(order.calculation_snapshot);
  const publicUrl = `${window.location.origin}/q/${order.public_slug}`;
  const margin = order.total_price > 0 ? (order.profit / order.total_price) * 100 : 0;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      style={{ backgroundColor: 'rgba(0,0,0,0.68)' }}
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="flex h-[100dvh] w-full max-w-lg flex-col overflow-x-hidden"
        style={{ backgroundColor: 'var(--bg-panel)', borderLeft: '1px solid var(--border-default)' }}
      >
        <div
          className="flex items-center justify-between gap-2 px-4 py-3"
          style={{ borderBottom: '1px solid var(--border-default)' }}
        >
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="num text-xs font-semibold" style={{ color: 'var(--accent-primary)' }}>
                #{order.public_slug}
              </span>
              <span className="num text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                {fmtDateTime(order.created_at)}
              </span>
            </div>
            <div className="mt-0.5 truncate text-sm font-medium">{order.client_name}</div>
          </div>
          <div className="flex items-center gap-2">
            <StatusSelect value={order.status} disabled={statusBusy} onChange={onStatusChange} />
            <button
              type="button"
              onClick={onClose}
              aria-label="Закрыть"
              className="cursor-pointer p-1"
              style={{ color: 'var(--text-secondary)' }}
            >
              <X size={16} />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto">
          {/* Метаданные заказа */}
          <section style={{ borderBottom: '1px solid var(--border-default)' }}>
            <div className="section-title">Данные заказа</div>
            <div className="px-4 py-2">
              <DetailRow label="Клиент" value={order.client_name} />
              <DetailRow label="Контакт" value={order.client_contact || '—'} />
              <DetailRow label="Файл модели" value={order.model_filename} />
              <DetailRow label="Студия" value={studioName} />
            </div>
          </section>

          {/* Параметры печати из calculation_snapshot */}
          <section style={{ borderBottom: '1px solid var(--border-default)' }}>
            <div className="section-title">Оборудование и параметры</div>
            <div className="px-4 py-2">
              <DetailRow label="Принтер" value={s.printer.name} />
              <div className="flex items-baseline justify-between gap-3 py-1 text-xs">
                <span style={{ color: 'var(--text-secondary)' }}>Филамент</span>
                <span className="num flex items-center gap-1.5 text-right">
                  {s.filament.colorHex && (
                    <span
                      className="inline-block h-2.5 w-2.5 shrink-0"
                      style={{ backgroundColor: s.filament.colorHex, border: '1px solid var(--border-default)' }}
                    />
                  )}
                  {s.filament.name} ({s.filament.materialType})
                </span>
              </div>
              {s.inputs.volumeCm3 !== null && (
                <DetailRow label="Объём модели" value={`${fmtNum(s.inputs.volumeCm3)} см³`} />
              )}
              <DetailRow label="Заполнение" value={fmtPercent(s.inputs.infillPercent)} />
              <DetailRow label="Тираж" value={`${s.inputs.quantity} шт`} />
              <DetailRow
                label="Вес пластика"
                value={
                  s.inputs.quantity > 1
                    ? `${fmtGrams(s.metrics.weightPerUnitG)}/шт · ${fmtGrams(s.metrics.totalWeightG)}`
                    : fmtGrams(s.metrics.totalWeightG)
                }
              />
              <DetailRow
                label="Время печати"
                value={
                  s.inputs.quantity > 1
                    ? `${fmtHours(s.inputs.printHours)}/шт · ${fmtHours(s.metrics.totalPrintHours)}`
                    : fmtHours(s.metrics.totalPrintHours)
                }
              />
              {s.inputs.laborHours > 0 && (
                <DetailRow label="Постобработка" value={fmtHours(s.inputs.laborHours)} />
              )}
            </div>
          </section>

          {/* Финансовая разбивка */}
          <section style={{ borderBottom: '1px solid var(--border-default)' }}>
            <div className="section-title">Разбивка расчёта (снимок)</div>
            <div className="px-4 py-2">
              <DetailRow label="Пластик" value={fmtMoney(s.breakdown.materialCost)} />
              <DetailRow label="Электроэнергия" value={fmtMoney(s.breakdown.electricityCost)} />
              <DetailRow label="Амортизация принтера" value={fmtMoney(s.breakdown.depreciationCost)} />
              <DetailRow label="Труд / постобработка" value={fmtMoney(s.breakdown.laborCost)} />
              <DetailRow
                label={`Резерв на брак (${fmtPercent(s.inputs.defectRatePercent)})`}
                value={fmtMoney(s.breakdown.defectReserveCost)}
              />
              <div className="my-1.5" style={{ borderTop: '1px solid var(--border-default)' }} />
              <DetailRow label="Себестоимость" value={fmtMoney(order.cost_price)} strong />
              <DetailRow label="Себестоимость за 1 шт" value={fmtMoney(s.totals.unitCostPrice)} />
              <div className="my-1.5" style={{ borderTop: '1px solid var(--border-default)' }} />
              <DetailRow
                label="Цена клиенту"
                value={fmtMoney(order.total_price)}
                strong
                color="var(--accent-primary)"
              />
              <DetailRow label="Цена за 1 шт" value={fmtMoney(s.totals.unitPrice)} strong />
              <DetailRow
                label="Чистая прибыль"
                value={fmtMoney(order.profit)}
                strong
                color={order.profit < 0 ? 'var(--status-error)' : 'var(--status-ok)'}
              />
              <DetailRow
                label="Маржа"
                value={fmtPercent(margin)}
                strong
                color={margin < 0 ? 'var(--status-error)' : margin < 15 ? 'var(--status-warning)' : undefined}
              />
            </div>
          </section>

          {/* Заметка */}
          {order.notes && (
            <section style={{ borderBottom: '1px solid var(--border-default)' }}>
              <div className="section-title">Заметка</div>
              <div className="whitespace-pre-wrap px-4 py-2.5 text-xs" style={{ color: 'var(--text-primary)' }}>
                {order.notes}
              </div>
            </section>
          )}

          {/* Подтверждение клиентом и 3D-модель */}
          {(order.client_confirmed_at || order.has_3d_model || order.model_preset_id) && (
            <section style={{ borderBottom: '1px solid var(--border-default)' }}>
              <div className="section-title">Клиент и 3D-модель</div>
              <div className="px-4 py-2.5">
                {order.client_confirmed_at && (
                  <div
                    className="mb-2 px-2.5 py-2 text-xs"
                    style={{
                      backgroundColor: ORDER_STATUS_META.approved.bg,
                      border: `1px solid ${ORDER_STATUS_META.approved.border}`,
                      borderRadius: 'var(--radius-sm)',
                    }}
                  >
                    <div className="font-medium" style={{ color: ORDER_STATUS_META.approved.color }}>
                      Подтверждён клиентом
                    </div>
                    <div className="num mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                      {fmtDateTime(order.client_confirmed_at)}
                    </div>
                    {order.client_comment && (
                      <div className="mt-1.5 whitespace-pre-wrap break-words">{order.client_comment}</div>
                    )}
                  </div>
                )}
                {(order.has_3d_model || order.model_preset_id) && (
                  <DetailRow
                    label="3D-модель на смете"
                    value={
                      order.has_3d_model
                        ? `Файл .${order.model_format ?? 'stl'}`
                        : `Встроенная: ${order.model_preset_id}`
                    }
                  />
                )}
              </div>
            </section>
          )}

          {/* Публичная ссылка */}
          <section className="px-4 py-3">
            <div className="label">Публичная смета</div>
            <div className="flex flex-wrap gap-2 sm:flex-nowrap">
              <input
                readOnly
                className="field num min-w-0 flex-1"
                value={publicUrl}
                onFocus={(e) => e.currentTarget.select()}
              />
              <button type="button" className="btn shrink-0" onClick={onCopyLink}>
                {copied ? <Check size={14} style={{ color: 'var(--status-ok)' }} /> : <Copy size={14} />}
                {copied ? 'Скопировано' : 'Копировать'}
              </button>
              <a
                href={`/q/${order.public_slug}`}
                target="_blank"
                rel="noreferrer"
                className="btn shrink-0"
                title="Открыть публичную смету"
                aria-label="Открыть публичную смету"
              >
                <ExternalLink size={14} />
              </a>
            </div>
          </section>
        </div>

        <div
          className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"
          style={{ borderTop: '1px solid var(--border-default)' }}
        >
          <div className="flex items-center gap-2">
            <button type="button" className="btn btn-primary" disabled={pdfBusy} onClick={onDownloadPdf}>
              <FileText size={14} />
              {pdfBusy ? 'PDF...' : 'Скачать PDF'}
            </button>
            <button type="button" className="btn" onClick={onDownloadCsv}>
              <Download size={14} />
              CSV
            </button>
          </div>
          <button
            type="button"
            className="btn"
            style={{ color: 'var(--status-error)', borderColor: 'rgba(239, 68, 68, 0.35)' }}
            onClick={onDeleteRequest}
          >
            <Trash2 size={14} />
            Удалить
          </button>
        </div>
      </div>
    </div>
  );
}

export function OrdersPage() {
  const studioName = useAuthStore((u) => u.user?.studio_name ?? 'Смета3D');

  const [orders, setOrders] = useState<OrderResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [searchInput, setSearchInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');

  const [updatingIds, setUpdatingIds] = useState<Record<string, boolean>>({});
  const [pdfBusyId, setPdfBusyId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [selectedOrder, setSelectedOrder] = useState<OrderResponse | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<OrderResponse | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  // Debounce поиска 250 мс
  useEffect(() => {
    const t = setTimeout(() => setSearchQuery(searchInput.trim()), 250);
    return () => clearTimeout(t);
  }, [searchInput]);

  const fetchOrders = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError(null);
      try {
        const list = await api.orders.list(
          {
            status: statusFilter === 'all' ? undefined : statusFilter,
            search: searchQuery || undefined,
          },
          signal,
        );
        setOrders(list);
      } catch (e) {
        if (e instanceof DOMException && e.name === 'AbortError') return;
        setError(e instanceof ApiError ? e.message : 'Не удалось загрузить заказы.');
      } finally {
        setLoading(false);
      }
    },
    [statusFilter, searchQuery],
  );

  useEffect(() => {
    const ctrl = new AbortController();
    void fetchOrders(ctrl.signal);
    return () => ctrl.abort();
  }, [fetchOrders]);

  const handleStatusChange = async (order: OrderResponse, nextStatus: OrderStatus) => {
    if (order.status === nextStatus) return;
    setActionError(null);
    setUpdatingIds((prev) => ({ ...prev, [order.id]: true }));
    try {
      const updated = await api.orders.updateStatus(order.id, nextStatus);
      setOrders((prev) => {
        if (statusFilter !== 'all' && updated.status !== statusFilter) {
          return prev.filter((item) => item.id !== order.id);
        }
        return prev.map((item) => (item.id === order.id ? updated : item));
      });
      setSelectedOrder((prev) => (prev?.id === order.id ? updated : prev));
    } catch (e) {
      setActionError(e instanceof ApiError ? e.message : 'Не удалось обновить статус заказа.');
    } finally {
      setUpdatingIds((prev) => {
        const next = { ...prev };
        delete next[order.id];
        return next;
      });
    }
  };

  const handleCopyLink = async (order: OrderResponse) => {
    const url = `${window.location.origin}/q/${order.public_slug}`;
    if (await copyText(url)) {
      setCopiedId(order.id);
      setTimeout(() => {
        setCopiedId((cur) => (cur === order.id ? null : cur));
      }, 2000);
    }
  };

  const handleDownloadPdf = async (order: OrderResponse) => {
    if (pdfBusyId) return;
    setActionError(null);
    setPdfBusyId(order.id);
    try {
      await exportQuotePdf({
        studioName,
        slug: order.public_slug,
        createdAt: order.created_at,
        status: order.status,
        clientName: order.client_name,
        clientContact: order.client_contact,
        modelFilename: order.model_filename,
        notes: order.notes,
        snapshot: order.calculation_snapshot,
      });
    } catch {
      setActionError('Не удалось сформировать PDF по заказу.');
    } finally {
      setPdfBusyId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || deleteBusy) return;
    setDeleteBusy(true);
    setActionError(null);
    try {
      await api.orders.delete(deleteTarget.id);
      setOrders((prev) => prev.filter((item) => item.id !== deleteTarget.id));
      setSelectedOrder((prev) => (prev?.id === deleteTarget.id ? null : prev));
      setDeleteTarget(null);
    } catch (e) {
      setActionError(e instanceof ApiError ? e.message : 'Не удалось удалить заказ.');
    } finally {
      setDeleteBusy(false);
    }
  };

  const totalRevenue = orders.reduce((acc, o) => acc + (o.status === 'cancelled' ? 0 : o.total_price), 0);

  return (
    <div className="flex min-h-full w-full flex-col overflow-x-hidden md:h-full md:overflow-hidden">
      {/* Шапка */}
      <div
        className="flex shrink-0 flex-wrap items-center justify-between gap-3 px-4 py-3"
        style={{ backgroundColor: 'var(--bg-panel)', borderBottom: '1px solid var(--border-default)' }}
      >
        <div className="flex items-baseline gap-3">
          <h1 className="text-sm font-semibold uppercase tracking-wider">CRM заказов</h1>
          <span className="num text-xs" style={{ color: 'var(--text-secondary)' }}>
            {orders.length} шт · {fmtMoney(totalRevenue)}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            className="btn"
            disabled={loading}
            onClick={() => void fetchOrders()}
            title="Обновить список"
          >
            <RefreshCw size={14} />
            <span className="hidden sm:inline">Обновить</span>
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={orders.length === 0}
            onClick={() => exportOrdersCsv(orders)}
          >
            <Download size={14} />
            Экспорт таблицы (CSV)
          </button>
        </div>
      </div>

      {/* Панель поиска и фильтра статусов */}
      <div
        className="flex shrink-0 flex-col gap-2.5 px-4 py-2.5 lg:flex-row lg:items-center lg:justify-between"
        style={{ backgroundColor: 'var(--bg-base)', borderBottom: '1px solid var(--border-default)' }}
      >
        <div className="relative w-full lg:max-w-xs">
          <Search
            size={14}
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2"
            style={{ color: 'var(--text-secondary)' }}
          />
          <input
            type="search"
            className="field"
            style={{ paddingLeft: 30 }}
            placeholder="Поиск по клиенту, модели, коду..."
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
          />
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {(['all', ...ORDER_STATUSES] as const).map((st) => {
            const active = statusFilter === st;
            const label = st === 'all' ? 'Все' : ORDER_STATUS_META[st].label;
            const dotColor = st === 'all' ? null : ORDER_STATUS_META[st].color;
            return (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className="flex cursor-pointer items-center gap-1.5 px-2.5 py-1 text-xs"
                style={{
                  borderRadius: 'var(--radius-sm)',
                  backgroundColor: active ? 'var(--bg-input)' : 'transparent',
                  color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                  border: `1px solid ${active ? 'var(--border-default)' : 'transparent'}`,
                }}
              >
                {dotColor && (
                  <span className="inline-block h-1.5 w-1.5" style={{ backgroundColor: dotColor }} />
                )}
                {label}
              </button>
            );
          })}
        </div>
      </div>

      {actionError && (
        <div
          className="mx-4 mt-3 flex items-center justify-between gap-2 px-3 py-2 text-xs"
          style={{
            color: 'var(--status-error)',
            border: '1px solid var(--status-error)',
            borderRadius: 'var(--radius-sm)',
            backgroundColor: 'var(--bg-panel)',
          }}
        >
          <span>{actionError}</span>
          <button type="button" className="cursor-pointer" onClick={() => setActionError(null)}>
            <X size={14} />
          </button>
        </div>
      )}

      {/* Контент */}
      <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
        {loading && orders.length === 0 ? (
          <div className="num flex h-48 items-center justify-center text-xs" style={{ color: 'var(--text-secondary)' }}>
            ЗАГРУЗКА ЗАКАЗОВ...
          </div>
        ) : error ? (
          <div className="p-4">
            <div
              className="panel flex flex-col items-start gap-2 p-4 text-xs"
              style={{ borderColor: 'var(--status-error)' }}
            >
              <span style={{ color: 'var(--status-error)' }}>{error}</span>
              <button type="button" className="btn" onClick={() => void fetchOrders()}>
                Повторить
              </button>
            </div>
          </div>
        ) : orders.length === 0 ? (
          <div className="flex h-56 flex-col items-center justify-center gap-2 p-6 text-center">
            <div className="text-xs font-medium">Заказов не найдено</div>
            <div className="max-w-xs text-xs" style={{ color: 'var(--text-secondary)' }}>
              {searchQuery || statusFilter !== 'all'
                ? 'Попробуйте сбросить фильтр статуса или изменить поисковый запрос.'
                : 'Сохраните первый расчёт в Калькуляторе, чтобы он появился в CRM.'}
            </div>
            {(searchQuery || statusFilter !== 'all') && (
              <button
                type="button"
                className="btn mt-1"
                onClick={() => {
                  setSearchInput('');
                  setSearchQuery('');
                  setStatusFilter('all');
                }}
              >
                Сбросить фильтры
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Десктоп: плотная CAD-таблица */}
            <div className="hidden lg:block">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr
                    className="sticky top-0 z-10 text-[10px] uppercase tracking-wider"
                    style={{
                      backgroundColor: 'var(--bg-panel)',
                      color: 'var(--text-secondary)',
                      borderBottom: '1px solid var(--border-default)',
                    }}
                  >
                    <th className="px-3 py-2 font-semibold">Код / Дата</th>
                    <th className="px-3 py-2 font-semibold">Клиент</th>
                    <th className="px-3 py-2 font-semibold">Модель / Материал</th>
                    <th className="px-3 py-2 font-semibold">Статус</th>
                    <th className="px-3 py-2 text-right font-semibold">Тираж / Вес</th>
                    <th className="px-3 py-2 text-right font-semibold">Себест.</th>
                    <th className="px-3 py-2 text-right font-semibold">Итого</th>
                    <th className="px-3 py-2 text-right font-semibold">Прибыль</th>
                    <th className="px-3 py-2 text-right font-semibold">Действия</th>
                  </tr>
                </thead>
                <tbody>
                  {orders.map((order) => {
                    const snap = parseSnapshot(order.calculation_snapshot);
                    const isCopied = copiedId === order.id;
                    const isPdfBusy = pdfBusyId === order.id;
                    return (
                      <tr
                        key={order.id}
                        className="transition-colors hover:bg-[#161B22]/60"
                        style={{ borderBottom: '1px solid var(--border-default)' }}
                      >
                        <td className="px-3 py-2 align-middle">
                          <div className="num font-medium" style={{ color: 'var(--accent-primary)' }}>
                            {order.public_slug}
                          </div>
                          <div className="num text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                            {fmtDate(order.created_at)}
                          </div>
                        </td>
                        <td className="max-w-[180px] px-3 py-2 align-middle">
                          <div className="truncate font-medium">{order.client_name}</div>
                          <div className="truncate text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                            {order.client_contact || '—'}
                          </div>
                        </td>
                        <td className="max-w-[220px] px-3 py-2 align-middle">
                          <div className="num truncate">{order.model_filename}</div>
                          <div
                            className="mt-0.5 flex items-center gap-1.5 truncate text-[11px]"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            {snap.filament.colorHex && (
                              <span
                                className="inline-block h-2 w-2 shrink-0"
                                style={{
                                  backgroundColor: snap.filament.colorHex,
                                  border: '1px solid var(--border-default)',
                                }}
                              />
                            )}
                            <span className="truncate">
                              {snap.filament.materialType} · {snap.printer.name}
                            </span>
                          </div>
                        </td>
                        <td className="px-3 py-2 align-middle">
                          <StatusSelect
                            value={order.status}
                            disabled={!!updatingIds[order.id]}
                            onChange={(next) => void handleStatusChange(order, next)}
                          />
                        </td>
                        <td className="num px-3 py-2 text-right align-middle whitespace-nowrap">
                          <div>{snap.inputs.quantity} шт</div>
                          <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                            {fmtGrams(snap.metrics.totalWeightG)}
                          </div>
                        </td>
                        <td
                          className="num px-3 py-2 text-right align-middle whitespace-nowrap"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          {fmtMoney(order.cost_price)}
                        </td>
                        <td className="num px-3 py-2 text-right align-middle font-semibold whitespace-nowrap">
                          {fmtMoney(order.total_price)}
                        </td>
                        <td
                          className="num px-3 py-2 text-right align-middle whitespace-nowrap"
                          style={{ color: order.profit < 0 ? 'var(--status-error)' : 'var(--status-ok)' }}
                        >
                          {fmtMoney(order.profit)}
                        </td>
                        <td className="px-3 py-2 text-right align-middle whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              className="btn !h-7 !px-2"
                              title="Подробности заказа"
                              onClick={() => setSelectedOrder(order)}
                            >
                              <Eye size={13} />
                            </button>
                            <button
                              type="button"
                              className="btn !h-7 !px-2 text-[11px]"
                              title="Копировать публичную ссылку"
                              onClick={() => void handleCopyLink(order)}
                            >
                              {isCopied ? (
                                <>
                                  <Check size={13} style={{ color: 'var(--status-ok)' }} />
                                  <span style={{ color: 'var(--status-ok)' }}>Скопировано</span>
                                </>
                              ) : (
                                <Copy size={13} />
                              )}
                            </button>
                            <button
                              type="button"
                              className="btn !h-7 !px-2"
                              title="Скачать PDF"
                              disabled={isPdfBusy}
                              onClick={() => void handleDownloadPdf(order)}
                            >
                              <FileText size={13} />
                            </button>
                            <button
                              type="button"
                              className="btn !h-7 !px-2"
                              title="Удалить заказ"
                              style={{ color: 'var(--status-error)' }}
                              onClick={() => setDeleteTarget(order)}
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Мобильные и планшетные экраны: компактные карточки без горизонтального скролла */}
            <div className="flex flex-col gap-2.5 p-3 lg:hidden">
              {orders.map((order) => {
                const snap = parseSnapshot(order.calculation_snapshot);
                const isCopied = copiedId === order.id;
                const isPdfBusy = pdfBusyId === order.id;
                return (
                  <article key={order.id} className="panel overflow-hidden">
                    <div
                      className="flex items-center justify-between gap-2 px-3 py-2"
                      style={{ borderBottom: '1px solid var(--border-default)' }}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="num text-xs font-semibold" style={{ color: 'var(--accent-primary)' }}>
                            #{order.public_slug}
                          </span>
                          <span className="num text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                            {fmtDate(order.created_at)}
                          </span>
                        </div>
                        <div className="mt-0.5 truncate text-xs font-medium">{order.client_name}</div>
                      </div>
                      <StatusSelect
                        value={order.status}
                        disabled={!!updatingIds[order.id]}
                        onChange={(next) => void handleStatusChange(order, next)}
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 px-3 py-2 text-xs">
                      <div className="col-span-2 min-w-0">
                        <div className="num truncate">{order.model_filename}</div>
                        <div className="truncate text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                          {snap.filament.materialType} · {snap.printer.name} · {snap.inputs.quantity} шт ·{' '}
                          {fmtGrams(snap.metrics.totalWeightG)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] uppercase" style={{ color: 'var(--text-secondary)' }}>
                          Цена клиенту
                        </div>
                        <div className="num font-semibold">{fmtMoney(order.total_price)}</div>
                      </div>
                      <div className="text-right">
                        <div className="text-[10px] uppercase" style={{ color: 'var(--text-secondary)' }}>
                          Прибыль
                        </div>
                        <div
                          className="num font-medium"
                          style={{ color: order.profit < 0 ? 'var(--status-error)' : 'var(--status-ok)' }}
                        >
                          {fmtMoney(order.profit)}
                        </div>
                      </div>
                    </div>

                    <div
                      className="grid grid-cols-4 gap-1.5 px-3 py-2"
                      style={{ borderTop: '1px solid var(--border-default)', backgroundColor: 'var(--bg-base)' }}
                    >
                      <button
                        type="button"
                        className="btn min-w-0 !h-8 !gap-1 !px-1.5 text-[11px]"
                        onClick={() => setSelectedOrder(order)}
                      >
                        <Eye size={13} className="shrink-0" />
                        <span className="truncate">Детали</span>
                      </button>
                      <button
                        type="button"
                        className="btn min-w-0 !h-8 !gap-1 !px-1.5 text-[11px]"
                        onClick={() => void handleCopyLink(order)}
                      >
                        {isCopied ? (
                          <Check size={13} className="shrink-0" style={{ color: 'var(--status-ok)' }} />
                        ) : (
                          <Copy size={13} className="shrink-0" />
                        )}
                        <span className="truncate">{isCopied ? 'Скопир.' : 'Ссылка'}</span>
                      </button>
                      <button
                        type="button"
                        className="btn min-w-0 !h-8 !gap-1 !px-1.5 text-[11px]"
                        disabled={isPdfBusy}
                        onClick={() => void handleDownloadPdf(order)}
                      >
                        <FileText size={13} className="shrink-0" />
                        <span className="truncate">{isPdfBusy ? '...' : 'PDF'}</span>
                      </button>
                      <button
                        type="button"
                        className="btn min-w-0 !h-8 !gap-1 !px-1.5 text-[11px]"
                        style={{ color: 'var(--status-error)' }}
                        onClick={() => setDeleteTarget(order)}
                      >
                        <Trash2 size={13} className="shrink-0" />
                        <span className="truncate">Удал.</span>
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          </>
        )}
      </div>

      {selectedOrder && (
        <OrderDetailsDrawer
          order={selectedOrder}
          studioName={studioName}
          statusBusy={!!updatingIds[selectedOrder.id]}
          pdfBusy={pdfBusyId === selectedOrder.id}
          copied={copiedId === selectedOrder.id}
          onClose={() => setSelectedOrder(null)}
          onStatusChange={(next) => void handleStatusChange(selectedOrder, next)}
          onCopyLink={() => void handleCopyLink(selectedOrder)}
          onDownloadPdf={() => void handleDownloadPdf(selectedOrder)}
          onDownloadCsv={() =>
            exportQuoteCsv({
              studioName,
              slug: selectedOrder.public_slug,
              createdAt: selectedOrder.created_at,
              clientName: selectedOrder.client_name,
              modelFilename: selectedOrder.model_filename,
              snapshot: selectedOrder.calculation_snapshot,
            })
          }
          onDeleteRequest={() => setDeleteTarget(selectedOrder)}
        />
      )}

      {deleteTarget && (
        <Modal title="Удалить заказ" onClose={() => !deleteBusy && setDeleteTarget(null)}>
          <div className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            Вы уверены, что хотите удалить заказ{' '}
            <span className="num font-semibold" style={{ color: 'var(--text-primary)' }}>
              #{deleteTarget.public_slug}
            </span>{' '}
            ({deleteTarget.client_name} — <span className="num">{deleteTarget.model_filename}</span>)? Публичная
            ссылка перестанет работать.
          </div>
          <div className="mt-4 grid grid-cols-2 gap-2">
            <button
              type="button"
              className="btn"
              disabled={deleteBusy}
              onClick={() => setDeleteTarget(null)}
            >
              Отмена
            </button>
            <button
              type="button"
              className="btn"
              disabled={deleteBusy}
              style={{
                backgroundColor: 'var(--status-error)',
                borderColor: 'var(--status-error)',
                color: '#fff',
              }}
              onClick={() => void handleConfirmDelete()}
            >
              {deleteBusy ? 'Удаление...' : 'Удалить'}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
