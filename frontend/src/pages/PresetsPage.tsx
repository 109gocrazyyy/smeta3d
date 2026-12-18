import { Layers, Pencil, Plus, Star, Trash2 } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { Modal } from '../components/ui/Modal';
import { NumField } from '../components/ui/NumField';
import { api, ApiError } from '../lib/api';
import { fmtMoney, fmtNum, MATERIAL_TYPES } from '../lib/format';
import { useCalculatorStore } from '../store/useCalculatorStore';
import type {
  FilamentPresetCreate,
  FilamentPresetResponse,
  MaterialType,
  PrinterPresetCreate,
  PrinterPresetResponse,
} from '../types/api';

type TabKey = 'printers' | 'filaments';

const HEX_RE = /^#[0-9A-Fa-f]{6}$/;

const MATERIAL_DEFAULT_DENSITY: Record<MaterialType, number> = {
  PLA: 1.24,
  PETG: 1.27,
  ABS: 1.04,
  TPU: 1.21,
  ASA: 1.07,
  PA: 1.14,
};

function PrinterModal({
  initial,
  onClose,
  onSaved,
}: {
  initial: PrinterPresetResponse | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [name, setName] = useState(initial?.name ?? '');
  const [powerWatts, setPowerWatts] = useState<number | null>(initial?.power_watts ?? 250);
  const [purchasePrice, setPurchasePrice] = useState<number | null>(initial?.purchase_price ?? 65000);
  const [lifespanHours, setLifespanHours] = useState<number | null>(initial?.lifespan_hours ?? 4000);
  const [nozzleDiameter, setNozzleDiameter] = useState<number | null>(initial?.nozzle_diameter ?? 0.4);
  const [buildX, setBuildX] = useState<number | null>(initial?.build_x ?? 256);
  const [buildY, setBuildY] = useState<number | null>(initial?.build_y ?? 256);
  const [buildZ, setBuildZ] = useState<number | null>(initial?.build_z ?? 256);
  const [isDefault, setIsDefault] = useState(initial?.is_default ?? false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = name.trim();
    if (!cleaned) {
      setError('Укажите название принтера.');
      return;
    }
    if (!powerWatts || powerWatts <= 0) {
      setError('Мощность должна быть больше 0 Вт.');
      return;
    }
    if (purchasePrice === null || purchasePrice < 0) {
      setError('Стоимость должна быть не меньше 0 ₽.');
      return;
    }
    if (!lifespanHours || lifespanHours <= 0) {
      setError('Ресурс должен быть больше 0 часов.');
      return;
    }
    if (!nozzleDiameter || nozzleDiameter <= 0.05 || nozzleDiameter > 5) {
      setError('Диаметр сопла должен быть от 0.1 до 5.0 мм.');
      return;
    }
    if (!buildX || buildX <= 0 || !buildY || buildY <= 0 || !buildZ || buildZ <= 0) {
      setError('Укажите корректную область печати X × Y × Z (мм).');
      return;
    }

    const payload: PrinterPresetCreate = {
      name: cleaned,
      power_watts: Math.round(powerWatts),
      purchase_price: purchasePrice,
      lifespan_hours: Math.round(lifespanHours),
      nozzle_diameter: nozzleDiameter,
      build_x: buildX,
      build_y: buildY,
      build_z: buildZ,
      is_default: isDefault,
    };

    setBusy(true);
    setError(null);
    try {
      if (initial) {
        await api.presets.updatePrinter(initial.id, payload);
      } else {
        await api.presets.createPrinter(payload);
      }
      await onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Не удалось сохранить пресет принтера.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={initial ? 'Редактировать принтер' : 'Новый принтер'} onClose={() => !busy && onClose()}>
      <form onSubmit={(e) => void onSubmit(e)} className="flex flex-col gap-3">
        <div>
          <label className="label" htmlFor="p-name">Название</label>
          <input
            id="p-name"
            className="field"
            required
            maxLength={255}
            placeholder="Например: Bambu Lab P1S"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="label" htmlFor="p-power">Мощность</label>
            <NumField id="p-power" value={powerWatts} integer max={20000} suffix="Вт" onChange={setPowerWatts} />
          </div>
          <div>
            <label className="label" htmlFor="p-nozzle">Сопло</label>
            <NumField id="p-nozzle" value={nozzleDiameter} max={5} suffix="мм" onChange={setNozzleDiameter} />
          </div>
          <div>
            <label className="label" htmlFor="p-price">Стоимость</label>
            <NumField id="p-price" value={purchasePrice} max={100_000_000} suffix="₽" onChange={setPurchasePrice} />
          </div>
          <div>
            <label className="label" htmlFor="p-life">Ресурс</label>
            <NumField id="p-life" value={lifespanHours} integer max={200000} suffix="ч" onChange={setLifespanHours} />
          </div>
        </div>

        <div>
          <span className="label">Область печати (X × Y × Z), мм</span>
          <div className="grid grid-cols-3 gap-2">
            <NumField value={buildX} max={5000} placeholder="X" suffix="мм" onChange={setBuildX} />
            <NumField value={buildY} max={5000} placeholder="Y" suffix="мм" onChange={setBuildY} />
            <NumField value={buildZ} max={5000} placeholder="Z" suffix="мм" onChange={setBuildZ} />
          </div>
        </div>

        <label className="flex cursor-pointer items-center gap-2 text-xs select-none">
          <input
            type="checkbox"
            checked={isDefault}
            onChange={(e) => setIsDefault(e.target.checked)}
            style={{ accentColor: 'var(--accent-primary)' }}
          />
          <span>Использовать по умолчанию в калькуляторе</span>
        </label>

        {error && (
          <div
            className="px-2.5 py-1.5 text-xs"
            style={{
              color: 'var(--status-error)',
              border: '1px solid var(--status-error)',
              borderRadius: 'var(--radius-sm)',
            }}
          >
            {error}
          </div>
        )}

        <div className="grid grid-cols-2 gap-2 pt-1">
          <button type="button" className="btn" disabled={busy} onClick={onClose}>
            Отмена
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Сохранение...' : 'Сохранить'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function FilamentModal({
  initial,
  onClose,
  onSaved,
}: {
  initial: FilamentPresetResponse | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [name, setName] = useState(initial?.name ?? '');
  const [materialType, setMaterialType] = useState<MaterialType>(initial?.material_type ?? 'PLA');
  const [density, setDensity] = useState<number | null>(initial?.density_g_cm3 ?? 1.24);
  const [pricePerKg, setPricePerKg] = useState<number | null>(initial?.price_per_kg ?? 1800);
  const [colorHex, setColorHex] = useState(initial?.color_hex ?? '#3B82F6');
  const [isDefault, setIsDefault] = useState(initial?.is_default ?? false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleMaterialChange = (next: MaterialType) => {
    setMaterialType(next);
    if (!initial) {
      setDensity(MATERIAL_DEFAULT_DENSITY[next]);
    }
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = name.trim();
    const normalizedColor = colorHex.trim().toUpperCase();

    if (!cleaned) {
      setError('Укажите название филамента.');
      return;
    }
    if (!density || density <= 0.1 || density > 20) {
      setError('Плотность должна быть от 0.11 до 20.0 г/см³.');
      return;
    }
    if (pricePerKg === null || pricePerKg < 0) {
      setError('Цена за кг должна быть не меньше 0 ₽.');
      return;
    }
    if (!HEX_RE.test(normalizedColor)) {
      setError('Цвет должен быть в формате HEX, например #3B82F6.');
      return;
    }

    const payload: FilamentPresetCreate = {
      name: cleaned,
      material_type: materialType,
      density_g_cm3: density,
      price_per_kg: pricePerKg,
      color_hex: normalizedColor,
      is_default: isDefault,
    };

    setBusy(true);
    setError(null);
    try {
      if (initial) {
        await api.presets.updateFilament(initial.id, payload);
      } else {
        await api.presets.createFilament(payload);
      }
      await onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Не удалось сохранить пресет филамента.');
    } finally {
      setBusy(false);
    }
  };

  const validColor = HEX_RE.test(colorHex.trim()) ? colorHex.trim() : '#3B82F6';

  return (
    <Modal title={initial ? 'Редактировать филамент' : 'Новый филамент'} onClose={() => !busy && onClose()}>
      <form onSubmit={(e) => void onSubmit(e)} className="flex flex-col gap-3">
        <div>
          <label className="label" htmlFor="f-name">Название</label>
          <input
            id="f-name"
            className="field"
            required
            maxLength={255}
            placeholder="Например: eSUN PLA+ Чёрный"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="label" htmlFor="f-mat">Тип пластика</label>
            <select
              id="f-mat"
              className="field"
              value={materialType}
              onChange={(e) => handleMaterialChange(e.target.value as MaterialType)}
            >
              {MATERIAL_TYPES.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="f-dens">Плотность</label>
            <NumField id="f-dens" value={density} max={20} suffix="г/см³" onChange={setDensity} />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="label" htmlFor="f-price">Цена за 1 кг</label>
            <NumField id="f-price" value={pricePerKg} max={1_000_000} suffix="₽" onChange={setPricePerKg} />
          </div>
          <div>
            <label className="label" htmlFor="f-color">Цвет (HEX)</label>
            <div className="flex items-center gap-2">
              <label
                className="relative block h-8 w-8 shrink-0 cursor-pointer overflow-hidden"
                style={{
                  backgroundColor: validColor,
                  border: '1px solid var(--border-default)',
                  borderRadius: 'var(--radius-sm)',
                }}
                title="Выбрать цвет"
              >
                <input
                  type="color"
                  aria-label="Выбор цвета филамента"
                  value={validColor}
                  onChange={(e) => setColorHex(e.target.value.toUpperCase())}
                  className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                />
              </label>
              <input
                id="f-color"
                className="field num uppercase"
                maxLength={7}
                placeholder="#3B82F6"
                value={colorHex}
                onChange={(e) => setColorHex(e.target.value.toUpperCase())}
              />
            </div>
          </div>
        </div>

        <label className="flex cursor-pointer items-center gap-2 text-xs select-none">
          <input
            type="checkbox"
            checked={isDefault}
            onChange={(e) => setIsDefault(e.target.checked)}
            style={{ accentColor: 'var(--accent-primary)' }}
          />
          <span>Использовать по умолчанию в калькуляторе</span>
        </label>

        {error && (
          <div
            className="px-2.5 py-1.5 text-xs"
            style={{
              color: 'var(--status-error)',
              border: '1px solid var(--status-error)',
              borderRadius: 'var(--radius-sm)',
            }}
          >
            {error}
          </div>
        )}

        <div className="grid grid-cols-2 gap-2 pt-1">
          <button type="button" className="btn" disabled={busy} onClick={onClose}>
            Отмена
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Сохранение...' : 'Сохранить'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function PresetsPage() {
  const printers = useCalculatorStore((s) => s.printers);
  const filaments = useCalculatorStore((s) => s.filaments);
  const loading = useCalculatorStore((s) => s.presetsLoading);
  const loadError = useCalculatorStore((s) => s.presetsError);
  const loadPresets = useCalculatorStore((s) => s.loadPresets);

  const [tab, setTab] = useState<TabKey>('printers');
  const [actionError, setActionError] = useState<string | null>(null);
  const [seedBusy, setSeedBusy] = useState(false);
  const [seedNotice, setSeedNotice] = useState<string | null>(null);

  const [printerModal, setPrinterModal] = useState<{ open: boolean; item: PrinterPresetResponse | null }>({
    open: false,
    item: null,
  });
  const [filamentModal, setFilamentModal] = useState<{ open: boolean; item: FilamentPresetResponse | null }>({
    open: false,
    item: null,
  });
  const [deleteTarget, setDeleteTarget] = useState<{ kind: TabKey; id: string; name: string } | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  useEffect(() => {
    void loadPresets();
  }, [loadPresets]);

  const handleSeedDefaults = async () => {
    if (seedBusy) return;
    setSeedBusy(true);
    setActionError(null);
    setSeedNotice(null);
    try {
      const res = await api.presets.seedDefaults();
      await loadPresets();
      if (res.printers_added === 0 && res.filaments_added === 0) {
        setSeedNotice('Все базовые пресеты уже загружены.');
      } else {
        setSeedNotice(
          `Загружены базовые пресеты: принтеров +${res.printers_added}, филаментов +${res.filaments_added}.`,
        );
      }
    } catch (e) {
      setActionError(e instanceof ApiError ? e.message : 'Не удалось загрузить базовые пресеты.');
    } finally {
      setSeedBusy(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || deleteBusy) return;
    setDeleteBusy(true);
    setActionError(null);
    try {
      if (deleteTarget.kind === 'printers') {
        await api.presets.deletePrinter(deleteTarget.id);
      } else {
        await api.presets.deleteFilament(deleteTarget.id);
      }
      await loadPresets();
      setDeleteTarget(null);
    } catch (e) {
      setActionError(e instanceof ApiError ? e.message : 'Не удалось удалить пресет.');
    } finally {
      setDeleteBusy(false);
    }
  };

  return (
    <div className="flex min-h-full w-full flex-col overflow-x-hidden md:h-full md:overflow-hidden">
      {/* Шапка */}
      <div
        className="flex shrink-0 flex-wrap items-center justify-between gap-3 px-4 py-3"
        style={{ backgroundColor: 'var(--bg-panel)', borderBottom: '1px solid var(--border-default)' }}
      >
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-sm font-semibold uppercase tracking-wider">База пресетов</h1>
          <div
            className="inline-grid grid-cols-2"
            style={{ border: '1px solid var(--border-default)', borderRadius: 'var(--radius-sm)' }}
          >
            {(
              [
                ['printers', `Принтеры (${printers.length})`],
                ['filaments', `Филаменты (${filaments.length})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                className="cursor-pointer px-3 py-1 text-xs"
                style={{
                  backgroundColor: tab === key ? 'var(--bg-input)' : 'transparent',
                  color: tab === key ? 'var(--text-primary)' : 'var(--text-secondary)',
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="btn"
            disabled={seedBusy}
            onClick={() => void handleSeedDefaults()}
          >
            <Layers size={14} />
            {seedBusy ? 'Загрузка...' : 'Загрузить базовые пресеты'}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() =>
              tab === 'printers'
                ? setPrinterModal({ open: true, item: null })
                : setFilamentModal({ open: true, item: null })
            }
          >
            <Plus size={14} />
            {tab === 'printers' ? 'Добавить принтер' : 'Добавить филамент'}
          </button>
        </div>
      </div>

      {seedNotice && (
        <div
          className="mx-4 mt-3 flex items-center justify-between gap-2 px-3 py-2 text-xs"
          style={{
            color: 'var(--text-primary)',
            border: '1px solid var(--accent-primary)',
            borderRadius: 'var(--radius-sm)',
            backgroundColor: 'var(--bg-panel)',
          }}
        >
          <span className="num">{seedNotice}</span>
          <button type="button" className="btn !h-7" onClick={() => setSeedNotice(null)}>
            Скрыть
          </button>
        </div>
      )}

      {(loadError || actionError) && (
        <div
          className="mx-4 mt-3 flex items-center justify-between gap-2 px-3 py-2 text-xs"
          style={{
            color: 'var(--status-error)',
            border: '1px solid var(--status-error)',
            borderRadius: 'var(--radius-sm)',
            backgroundColor: 'var(--bg-panel)',
          }}
        >
          <span>{actionError ?? loadError}</span>
          <button type="button" className="btn !h-7" onClick={() => void loadPresets()}>
            Повторить
          </button>
        </div>
      )}

      {/* Список */}
      <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto p-4">
        {loading && printers.length === 0 && filaments.length === 0 ? (
          <div className="num flex h-48 items-center justify-center text-xs" style={{ color: 'var(--text-secondary)' }}>
            ЗАГРУЗКА ПРЕСЕТОВ...
          </div>
        ) : tab === 'printers' ? (
          printers.length === 0 ? (
            <div className="panel flex h-44 flex-col items-center justify-center gap-2.5 p-6 text-center">
              <div className="text-xs font-medium">Список принтеров пуст</div>
              <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                Добавьте хотя бы один 3D-принтер для расчёта стоимости печати.
              </div>
              <button
                type="button"
                className="btn mt-1"
                disabled={seedBusy}
                onClick={() => void handleSeedDefaults()}
              >
                <Layers size={14} />
                {seedBusy ? 'Загрузка...' : 'Загрузить базовые пресеты'}
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
              {printers.map((p) => {
                const amortPerHour = p.lifespan_hours > 0 ? p.purchase_price / p.lifespan_hours : 0;
                return (
                  <article key={p.id} className="panel flex flex-col justify-between overflow-hidden">
                    <div
                      className="flex items-start justify-between gap-2 px-3 py-2.5"
                      style={{ borderBottom: '1px solid var(--border-default)' }}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-xs font-semibold">{p.name}</span>
                          {p.is_default && (
                            <span
                              className="inline-flex shrink-0 items-center gap-1 px-1.5 py-0.5 text-[10px] uppercase"
                              style={{
                                color: 'var(--accent-primary)',
                                backgroundColor: 'rgba(59, 130, 246, 0.12)',
                                border: '1px solid rgba(59, 130, 246, 0.35)',
                                borderRadius: 'var(--radius-sm)',
                              }}
                            >
                              <Star size={10} />
                              По умолч.
                            </span>
                          )}
                        </div>
                        <div className="num mt-0.5 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                          Область: {fmtNum(p.build_x)} × {fmtNum(p.build_y)} × {fmtNum(p.build_z)} мм
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          className="btn !h-7 !px-2"
                          title="Редактировать"
                          onClick={() => setPrinterModal({ open: true, item: p })}
                        >
                          <Pencil size={13} />
                        </button>
                        <button
                          type="button"
                          className="btn !h-7 !px-2"
                          title="Удалить"
                          style={{ color: 'var(--status-error)' }}
                          onClick={() => setDeleteTarget({ kind: 'printers', id: p.id, name: p.name })}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-x-3 gap-y-2 p-3 text-xs">
                      <div>
                        <div className="text-[10px] uppercase" style={{ color: 'var(--text-secondary)' }}>
                          Мощность
                        </div>
                        <div className="num">{fmtNum(p.power_watts)} Вт</div>
                      </div>
                      <div>
                        <div className="text-[10px] uppercase" style={{ color: 'var(--text-secondary)' }}>
                          Сопло
                        </div>
                        <div className="num">{fmtNum(p.nozzle_diameter)} мм</div>
                      </div>
                      <div>
                        <div className="text-[10px] uppercase" style={{ color: 'var(--text-secondary)' }}>
                          Стоимость
                        </div>
                        <div className="num">{fmtMoney(p.purchase_price)}</div>
                      </div>
                      <div>
                        <div className="text-[10px] uppercase" style={{ color: 'var(--text-secondary)' }}>
                          Ресурс / Аморт.
                        </div>
                        <div className="num">
                          {fmtNum(p.lifespan_hours)} ч · {fmtMoney(amortPerHour)}/ч
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )
        ) : filaments.length === 0 ? (
          <div className="panel flex h-44 flex-col items-center justify-center gap-2.5 p-6 text-center">
            <div className="text-xs font-medium">Список филаментов пуст</div>
            <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
              Добавьте хотя бы один филамент, чтобы рассчитывать расход и стоимость материала.
            </div>
            <button
              type="button"
              className="btn mt-1"
              disabled={seedBusy}
              onClick={() => void handleSeedDefaults()}
            >
              <Layers size={14} />
              {seedBusy ? 'Загрузка...' : 'Загрузить базовые пресеты'}
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {filaments.map((f) => (
              <article key={f.id} className="panel flex flex-col justify-between overflow-hidden">
                <div
                  className="flex items-start justify-between gap-2 px-3 py-2.5"
                  style={{ borderBottom: '1px solid var(--border-default)' }}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      className="block h-6 w-6 shrink-0"
                      title={f.color_hex}
                      style={{
                        backgroundColor: f.color_hex,
                        border: '1px solid var(--border-default)',
                        borderRadius: 'var(--radius-sm)',
                      }}
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-xs font-semibold">{f.name}</span>
                        {f.is_default && (
                          <span
                            className="inline-flex shrink-0 items-center gap-1 px-1.5 py-0.5 text-[10px] uppercase"
                            style={{
                              color: 'var(--accent-primary)',
                              backgroundColor: 'rgba(59, 130, 246, 0.12)',
                              border: '1px solid rgba(59, 130, 246, 0.35)',
                              borderRadius: 'var(--radius-sm)',
                            }}
                          >
                            <Star size={10} />
                            По умолч.
                          </span>
                        )}
                      </div>
                      <div className="num mt-0.5 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                        {f.material_type} · {f.color_hex}
                      </div>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      className="btn !h-7 !px-2"
                      title="Редактировать"
                      onClick={() => setFilamentModal({ open: true, item: f })}
                    >
                      <Pencil size={13} />
                    </button>
                    <button
                      type="button"
                      className="btn !h-7 !px-2"
                      title="Удалить"
                      style={{ color: 'var(--status-error)' }}
                      onClick={() => setDeleteTarget({ kind: 'filaments', id: f.id, name: f.name })}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 p-3 text-xs">
                  <div>
                    <div className="text-[10px] uppercase" style={{ color: 'var(--text-secondary)' }}>
                      Тип
                    </div>
                    <div className="num font-medium">{f.material_type}</div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase" style={{ color: 'var(--text-secondary)' }}>
                      Плотность
                    </div>
                    <div className="num">{fmtNum(f.density_g_cm3)} г/см³</div>
                  </div>
                  <div className="text-right">
                    <div className="text-[10px] uppercase" style={{ color: 'var(--text-secondary)' }}>
                      Цена / кг
                    </div>
                    <div className="num font-semibold" style={{ color: 'var(--accent-primary)' }}>
                      {fmtMoney(f.price_per_kg)}
                    </div>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>

      {printerModal.open && (
        <PrinterModal
          initial={printerModal.item}
          onClose={() => setPrinterModal({ open: false, item: null })}
          onSaved={loadPresets}
        />
      )}

      {filamentModal.open && (
        <FilamentModal
          initial={filamentModal.item}
          onClose={() => setFilamentModal({ open: false, item: null })}
          onSaved={loadPresets}
        />
      )}

      {deleteTarget && (
        <Modal title="Удалить пресет" onClose={() => !deleteBusy && setDeleteTarget(null)}>
          <div className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            Удалить {deleteTarget.kind === 'printers' ? 'принтер' : 'филамент'}{' '}
            <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
              «{deleteTarget.name}»
            </span>
            ? Существующие заказы в CRM сохранят снимок расчёта без изменений.
          </div>
          <div className="mt-4 grid grid-cols-2 gap-2">
            <button type="button" className="btn" disabled={deleteBusy} onClick={() => setDeleteTarget(null)}>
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
