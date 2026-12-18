import { AlertTriangle, FileText, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api, ApiError } from '../lib/api';
import { exportQuotePdf } from '../lib/exportPdf';
import {
  fmtDate,
  fmtGrams,
  fmtHours,
  fmtMoney,
  fmtNum,
  fmtPercent,
  ORDER_STATUS_META,
} from '../lib/format';
import { parseSnapshot } from '../lib/snapshot';
import type { PublicQuoteResponse } from '../types/api';

function SpecCell({ label, value, swatch }: { label: string; value: string; swatch?: string | null }) {
  return (
    <div className="p-3" style={{ backgroundColor: 'var(--bg-panel)' }}>
      <div className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
        {label}
      </div>
      <div className="num mt-1 flex items-center gap-1.5 text-xs font-medium">
        {swatch && (
          <span
            className="inline-block h-2.5 w-2.5 shrink-0"
            style={{ backgroundColor: swatch, border: '1px solid var(--border-default)' }}
          />
        )}
        <span className="truncate" title={value}>
          {value}
        </span>
      </div>
    </div>
  );
}

export function PublicQuotePage() {
  const { slug } = useParams<{ slug: string }>();
  const [quote, setQuote] = useState<PublicQuoteResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);

  const loadQuote = useCallback(
    async (signal?: AbortSignal) => {
      if (!slug?.trim()) {
        setNotFound(true);
        setLoading(false);
        return;
      }
      setLoading(true);
      setNotFound(false);
      setError(null);
      try {
        const res = await api.quotes.publicBySlug(slug.trim(), signal);
        setQuote(res);
      } catch (e) {
        if (e instanceof DOMException && e.name === 'AbortError') return;
        if (e instanceof ApiError && e.status === 404) {
          setNotFound(true);
        } else {
          setError(e instanceof ApiError ? e.message : 'Не удалось загрузить смету.');
        }
      } finally {
        setLoading(false);
      }
    },
    [slug],
  );

  useEffect(() => {
    const ctrl = new AbortController();
    void loadQuote(ctrl.signal);
    return () => ctrl.abort();
  }, [loadQuote]);

  const handleDownloadPdf = async () => {
    if (!quote || pdfBusy) return;
    setPdfBusy(true);
    setPdfError(null);
    try {
      await exportQuotePdf({
        studioName: quote.studio_name,
        slug: quote.public_slug,
        createdAt: quote.created_at,
        status: quote.status,
        clientName: quote.client_name,
        modelFilename: quote.model_filename,
        notes: quote.notes,
        snapshot: quote.calculation_snapshot,
        clientOnly: true,
      });
    } catch {
      setPdfError('Не удалось сформировать PDF-файл.');
    } finally {
      setPdfBusy(false);
    }
  };

  return (
    <div className="min-h-[100dvh] w-full overflow-x-hidden" style={{ backgroundColor: 'var(--bg-base)' }}>
      {/* Верхняя полоса */}
      <header
        className="w-full"
        style={{ backgroundColor: 'var(--bg-panel)', borderBottom: '1px solid var(--border-default)' }}
      >
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-3">
          <div className="flex min-w-0 items-baseline gap-2.5">
            <span className="num text-[13px] font-semibold tracking-tight" style={{ color: 'var(--accent-primary)' }}>
              СМЕТА3D
            </span>
            {quote && (
              <span className="truncate text-xs" style={{ color: 'var(--text-secondary)' }}>
                {quote.studio_name}
              </span>
            )}
          </div>
          {slug && (
            <span className="num shrink-0 text-xs" style={{ color: 'var(--text-secondary)' }}>
              #{slug}
            </span>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 py-6 sm:py-10">
        {loading ? (
          <div className="panel num flex h-48 items-center justify-center text-xs" style={{ color: 'var(--text-secondary)' }}>
            ЗАГРУЗКА СМЕТЫ...
          </div>
        ) : notFound ? (
          <div className="panel mx-auto max-w-md p-6 text-center">
            <div
              className="mx-auto mb-3 flex h-10 w-10 items-center justify-center"
              style={{
                backgroundColor: 'var(--bg-input)',
                border: '1px solid var(--border-default)',
                borderRadius: 'var(--radius-sm)',
                color: 'var(--status-warning)',
              }}
            >
              <AlertTriangle size={18} />
            </div>
            <div className="num text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--status-warning)' }}>
              404 · Смета не найдена
            </div>
            <p className="mt-2 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              Ссылка <span className="num">/q/{slug}</span> недействительна, устарела или заказ был удалён студией.
              Уточните актуальную ссылку у менеджера.
            </p>
          </div>
        ) : error ? (
          <div className="panel mx-auto flex max-w-md flex-col items-center gap-3 p-6 text-center">
            <div className="text-xs" style={{ color: 'var(--status-error)' }}>
              {error}
            </div>
            <button type="button" className="btn" onClick={() => void loadQuote()}>
              <RefreshCw size={14} />
              Повторить
            </button>
          </div>
        ) : quote ? (
          (() => {
            const s = parseSnapshot(quote.calculation_snapshot);
            const statusMeta = ORDER_STATUS_META[quote.status];
            const unitPrice = s.totals.unitPrice || quote.total_price / s.inputs.quantity;
            return (
              <div className="flex flex-col gap-4">
                {/* Заголовок КП */}
                <section className="panel overflow-hidden">
                  <div
                    className="flex flex-wrap items-start justify-between gap-3 px-4 py-4"
                    style={{ borderBottom: '1px solid var(--border-default)' }}
                  >
                    <div className="min-w-0">
                      <div className="text-[11px] uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
                        Коммерческая смета на 3D-печать
                      </div>
                      <h1 className="mt-1 break-words text-lg font-semibold tracking-tight">{quote.studio_name}</h1>
                      <div className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
                        Клиент: <span style={{ color: 'var(--text-primary)' }}>{quote.client_name}</span>
                      </div>
                    </div>

                    <div className="flex flex-col items-start gap-1.5 sm:items-end">
                      <span
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium"
                        style={{
                          color: statusMeta.color,
                          backgroundColor: statusMeta.bg,
                          border: `1px solid ${statusMeta.border}`,
                          borderRadius: 'var(--radius-sm)',
                        }}
                      >
                        <span className="inline-block h-1.5 w-1.5" style={{ backgroundColor: statusMeta.color }} />
                        {statusMeta.label}
                      </span>
                      <div className="num text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                        Смета № {quote.public_slug} · от {fmtDate(quote.created_at)}
                      </div>
                    </div>
                  </div>

                  {/* Сетка параметров модели и печати */}
                  <div
                    className="grid grid-cols-1 gap-px sm:grid-cols-2 lg:grid-cols-3"
                    style={{ backgroundColor: 'var(--border-default)' }}
                  >
                    <SpecCell label="Файл модели" value={quote.model_filename} />
                    <SpecCell
                      label="Материал"
                      value={`${s.filament.name} (${s.filament.materialType})`}
                      swatch={s.filament.colorHex}
                    />
                    <SpecCell
                      label="Принтер"
                      value={
                        s.printer.nozzleDiameter
                          ? `${s.printer.name} · Ø${fmtNum(s.printer.nozzleDiameter)} мм`
                          : s.printer.name
                      }
                    />
                    <SpecCell label="Заполнение" value={fmtPercent(s.inputs.infillPercent)} />
                    <SpecCell label="Тираж" value={`${s.inputs.quantity} шт`} />
                    <SpecCell
                      label="Масса детали"
                      value={
                        s.inputs.quantity > 1
                          ? `${fmtGrams(s.metrics.weightPerUnitG)} / шт (${fmtGrams(s.metrics.totalWeightG)})`
                          : fmtGrams(s.metrics.weightPerUnitG)
                      }
                    />
                    <SpecCell
                      label="Время печати"
                      value={
                        s.inputs.quantity > 1
                          ? `${fmtHours(s.inputs.printHours)} / шт (${fmtHours(s.metrics.totalPrintHours)})`
                          : fmtHours(s.metrics.totalPrintHours)
                      }
                    />
                    {s.inputs.volumeCm3 !== null && (
                      <SpecCell label="Объём модели" value={`${fmtNum(s.inputs.volumeCm3)} см³`} />
                    )}
                    {s.inputs.laborHours > 0 && (
                      <SpecCell label="Постобработка" value={fmtHours(s.inputs.laborHours)} />
                    )}
                  </div>
                </section>

                {/* Заметка к заказу */}
                {quote.notes.trim() && (
                  <section className="panel overflow-hidden">
                    <div className="section-title">Комментарий к заказу</div>
                    <div className="whitespace-pre-wrap px-4 py-3 text-xs leading-relaxed">{quote.notes}</div>
                  </section>
                )}

                {/* Итоговая стоимость и скачивание PDF */}
                <section className="panel overflow-hidden">
                  <div className="section-title">Итоговая спецификация</div>
                  <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="grid grid-cols-2 gap-4 sm:flex sm:items-baseline sm:gap-8">
                      <div className="min-w-0">
                        <div className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
                          Итого к оплате
                        </div>
                        <div className="num mt-1 text-2xl font-semibold" style={{ color: 'var(--accent-primary)' }}>
                          {fmtMoney(quote.total_price)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
                          Цена за 1 шт
                        </div>
                        <div className="num mt-1 text-base font-semibold">{fmtMoney(unitPrice)}</div>
                      </div>
                    </div>

                    <div className="flex flex-col items-stretch gap-1.5 sm:items-end">
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={pdfBusy}
                        onClick={() => void handleDownloadPdf()}
                      >
                        <FileText size={14} />
                        {pdfBusy ? 'Формирование PDF...' : 'Скачать смету (PDF)'}
                      </button>
                      {pdfError && (
                        <span className="text-[11px]" style={{ color: 'var(--status-error)' }}>
                          {pdfError}
                        </span>
                      )}
                    </div>
                  </div>
                </section>

                <footer className="num text-center text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  Сформировано в Смета3D · {quote.studio_name}
                </footer>
              </div>
            );
          })()
        ) : null}
      </main>
    </div>
  );
}
