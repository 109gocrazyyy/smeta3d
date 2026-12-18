import { Box, Grid3x3, Layers, Loader2, Ruler, Scan, TriangleAlert, Upload, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react';
import type * as THREE from 'three';
import { fmtNum } from '../../lib/format';
import {
  analyzeMesh,
  computeOverhang,
  computePlateLayout,
  DEFAULT_OVERHANG_ANGLE_DEG,
  fitsBuildVolume,
  round,
  type MeshAnalysis,
} from '../../lib/meshMath';
import { useCalculatorStore } from '../../store/useCalculatorStore';
import { buildSampleModel } from '../../lib/sampleModels';
import { DEFAULT_MODEL_COLOR, ViewerEngine, type BuildVolume } from './engine';
import { LayerScrubber, type PlaySpeed } from './LayerScrubber';
import { ACCEPT_ATTR, createTestPart, isSupportedFile, loadModelFile, ModelLoadError, type LoadedModel } from './loaders';

/** Рабочая область по умолчанию, если пресет принтера ещё не выбран. */
const FALLBACK_BUILD: BuildVolume = { x: 220, y: 220, z: 250 };

/** Базовая длительность полного цикла послойной симуляции на скорости 1x (сек). */
const BASE_SIM_DURATION_SEC = 8;

interface ViewerModel {
  filename: string;
  geometry: THREE.BufferGeometry;
  analysis: MeshAnalysis;
}

function pluralPlates(n: number): string {
  const mod100 = n % 100;
  const mod10 = n % 10;
  if (mod100 >= 11 && mod100 <= 19) return 'столов';
  if (mod10 === 1) return 'стол';
  if (mod10 >= 2 && mod10 <= 4) return 'стола';
  return 'столов';
}

function ToolButton({
  onClick,
  active,
  disabled,
  title,
  children,
}: {
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
  title: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
      className="inline-flex h-7 cursor-pointer items-center gap-1.5 px-2 text-xs disabled:cursor-not-allowed disabled:opacity-40"
      style={{
        backgroundColor: active ? 'var(--bg-input)' : 'transparent',
        border: `1px solid ${active ? 'var(--accent-primary)' : 'var(--border-default)'}`,
        borderRadius: 'var(--radius-sm)',
        color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
      }}
    >
      {children}
    </button>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="flex justify-between gap-3">
      <span style={{ color: 'var(--text-secondary)' }}>{label}</span>
      <span style={{ color: tone ?? 'var(--text-primary)' }}>{value}</span>
    </div>
  );
}

/**
 * Инженерный 3D-вьювер STL / 3MF на чистом three.js.
 * Нависания, рабочая область принтера, PEI-стол, раскладка тиража, послойная анимация, 3D-линейка габаритов.
 */
export function Viewport3D() {
  const rootRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const engineRef = useRef<ViewerEngine | null>(null);
  const loadTokenRef = useRef(0);
  const dragDepthRef = useRef(0);

  const playRafRef = useRef(0);
  const playSpeedRef = useRef<PlaySpeed>(1);
  const animProgressRef = useRef(0);
  const lastReportedLayerRef = useRef(1);

  const [model, setModel] = useState<ViewerModel | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);

  const [showOverhangs, setShowOverhangs] = useState(true);
  const [overhangAngle, setOverhangAngle] = useState(DEFAULT_OVERHANG_ANGLE_DEG);
  const [wireframe, setWireframe] = useState(false);
  const [showDimensions, setShowDimensions] = useState(false);
  const [layerHeight, setLayerHeight] = useState(0.2);
  /** null — модель показана целиком (верхний слой) */
  const [layer, setLayer] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [playSpeed, setPlaySpeed] = useState<PlaySpeed>(1);

  const printer = useCalculatorStore((s) => s.printers.find((p) => p.id === s.printerId));
  const filament = useCalculatorStore((s) => s.filaments.find((f) => f.id === s.filamentId));
  const quantity = useCalculatorStore((s) => s.quantity);
  const applyMesh = useCalculatorStore((s) => s.applyMesh);
  const setGeometry = useCalculatorStore((s) => s.setGeometry);
  const setActiveModelSource = useCalculatorStore((s) => s.setActiveModelSource);
  const pendingFile = useCalculatorStore((s) => s.pendingFile);
  const pendingPresetModelId = useCalculatorStore((s) => s.pendingPresetModelId);
  const setPendingFile = useCalculatorStore((s) => s.setPendingFile);
  const setPendingPresetModelId = useCalculatorStore((s) => s.setPendingPresetModelId);

  const filamentColor = filament?.color_hex;
  const filamentMaterial = filament?.material_type;

  const build: BuildVolume = useMemo(
    () => (printer ? { x: printer.build_x, y: printer.build_y, z: printer.build_z } : FALLBACK_BUILD),
    [printer],
  );

  const fits = model ? fitsBuildVolume(model.analysis.dimensions, build) : true;

  const plateLayout = useMemo(
    () => (model ? computePlateLayout(model.analysis.dimensions, build, quantity) : null),
    [model, build, quantity],
  );
  const plateLayoutRef = useRef(plateLayout);
  plateLayoutRef.current = plateLayout;

  const stopPlayback = useCallback(() => {
    if (playRafRef.current) {
      cancelAnimationFrame(playRafRef.current);
      playRafRef.current = 0;
    }
    setPlaying(false);
  }, []);

  // --- жизненный цикл движка ---
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const engine = new ViewerEngine(host);
    engineRef.current = engine;
    return () => {
      if (playRafRef.current) {
        cancelAnimationFrame(playRafRef.current);
        playRafRef.current = 0;
      }
      engineRef.current = null;
      engine.dispose();
    };
  }, []);

  // Смена модели: движок освобождает предыдущую геометрию
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.setModel(model?.geometry ?? null, model?.analysis ?? null, plateLayoutRef.current);
    engine.fitToView();
  }, [model]);

  // Живая раскладка тиража при изменении quantity или размеров стола
  useEffect(() => {
    if (!model) return;
    engineRef.current?.setLayout(plateLayout);
  }, [model, plateLayout]);

  // Окраска нависаний и PBR-материал выбранного пластика
  useEffect(() => {
    engineRef.current?.updateAppearance({
      baseColor: filamentColor ?? DEFAULT_MODEL_COLOR,
      materialType: filamentMaterial,
      showOverhangs,
      angleDeg: overhangAngle,
    });
  }, [model, filamentColor, filamentMaterial, showOverhangs, overhangAngle]);

  useEffect(() => {
    engineRef.current?.setWireframe(wireframe);
  }, [wireframe]);

  useEffect(() => {
    engineRef.current?.setShowDimensions(showDimensions);
  }, [showDimensions]);

  const overhang = useMemo(() => (model ? computeOverhang(model.analysis, overhangAngle) : null), [model, overhangAngle]);

  // Живая запись процента нависаний в калькулятор при движении ползунка угла
  useEffect(() => {
    if (!overhang) return;
    const pct = round(overhang.overhangPercent, 2);
    if (useCalculatorStore.getState().overhangPercent !== pct) setGeometry({ overhangPercent: pct });
  }, [overhang, setGeometry]);

  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.setBuildVolume(build);
    engine.setFits(fits);
    if (!model) engine.fitToView();
  }, [build, fits, model]);

  // Послойный срез
  const modelHeight = model?.analysis.dimensions.z ?? 0;
  const totalLayers = Math.max(1, Math.ceil(modelHeight / layerHeight - 1e-6));
  const currentLayer = layer == null ? totalLayers : Math.min(layer, totalLayers);
  const sliceMm = Math.min(currentLayer * layerHeight, modelHeight);

  useEffect(() => {
    if (playing) return;
    engineRef.current?.setSlice(model && currentLayer < totalLayers ? sliceMm : null);
  }, [model, currentLayer, totalLayers, sliceMm, playing]);

  // Анимация послойного роста детали через requestAnimationFrame
  useEffect(() => {
    if (!playing || !model || modelHeight <= 0) return;
    let active = true;
    let lastTs: number | null = null;

    const tick = (ts: number) => {
      if (!active) return;
      if (lastTs === null) lastTs = ts;
      const dt = Math.min(0.1, Math.max(0, (ts - lastTs) / 1000));
      lastTs = ts;

      const nextProgress = Math.min(1, animProgressRef.current + (dt * playSpeedRef.current) / BASE_SIM_DURATION_SEC);
      animProgressRef.current = nextProgress;

      if (nextProgress >= 1) {
        engineRef.current?.setSlice(null);
        lastReportedLayerRef.current = totalLayers;
        setLayer(null);
        setPlaying(false);
        return;
      }

      const mm = nextProgress * modelHeight;
      engineRef.current?.setSlice(mm);
      const nextLayer = Math.max(1, Math.min(totalLayers, Math.ceil(nextProgress * totalLayers)));
      if (nextLayer !== lastReportedLayerRef.current) {
        lastReportedLayerRef.current = nextLayer;
        setLayer(nextLayer);
      }

      playRafRef.current = requestAnimationFrame(tick);
    };

    engineRef.current?.setSlice(animProgressRef.current * modelHeight);
    playRafRef.current = requestAnimationFrame(tick);

    return () => {
      active = false;
      if (playRafRef.current) {
        cancelAnimationFrame(playRafRef.current);
        playRafRef.current = 0;
      }
    };
  }, [playing, model, modelHeight, totalLayers]);

  const onLayerChange = useCallback(
    (n: number) => {
      stopPlayback();
      setLayer(n >= totalLayers ? null : n);
    },
    [stopPlayback, totalLayers],
  );

  const onLayerHeightChange = (h: number) => {
    stopPlayback();
    if (layer != null) {
      const total = Math.max(1, Math.ceil(modelHeight / h - 1e-6));
      const next = Math.max(1, Math.round(sliceMm / h));
      setLayer(next >= total ? null : next);
    }
    setLayerHeight(h);
  };

  const onTogglePlay = useCallback(() => {
    if (!model || modelHeight <= 0) return;
    if (playing) {
      stopPlayback();
      return;
    }
    if (layer == null || layer >= totalLayers) {
      animProgressRef.current = 0;
      lastReportedLayerRef.current = 1;
      setLayer(1);
    } else {
      animProgressRef.current = Math.min(0.999, Math.max(0, sliceMm / modelHeight));
      lastReportedLayerRef.current = currentLayer;
    }
    setPlaying(true);
  }, [model, modelHeight, playing, stopPlayback, layer, totalLayers, sliceMm, currentLayer]);

  const onPlaySpeedChange = useCallback((speed: PlaySpeed) => {
    playSpeedRef.current = speed;
    setPlaySpeed(speed);
  }, []);

  // --- загрузка ---
  const acceptModel = useCallback(
    (loaded: LoadedModel) => {
      stopPlayback();
      const analysis = analyzeMesh(loaded.geometry);
      const oh = computeOverhang(analysis, overhangAngle);
      setModel({ filename: loaded.filename, geometry: loaded.geometry, analysis });
      setLayer(null);
      setError(null);
      applyMesh({
        filename: loaded.filename,
        volumeCm3: analysis.volumeCm3 > 0 ? round(analysis.volumeCm3, 3) : null,
        dimensions: {
          x: round(analysis.dimensions.x, 2),
          y: round(analysis.dimensions.y, 2),
          z: round(analysis.dimensions.z, 2),
        },
        overhangPercent: round(oh.overhangPercent, 2),
      });
    },
    [applyMesh, overhangAngle, stopPlayback],
  );

  const loadFile = useCallback(
    async (file: File) => {
      const token = ++loadTokenRef.current;
      setLoading(true);
      setError(null);
      // Даём браузеру отрисовать индикатор перед синхронным разбором файла
      await new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r, 0)));
      try {
        const loaded = await loadModelFile(file);
        if (token !== loadTokenRef.current || !engineRef.current) {
          loaded.geometry.dispose();
          return;
        }
        acceptModel(loaded);
        setActiveModelSource({ file, presetId: null });
      } catch (e) {
        if (token !== loadTokenRef.current) return;
        setError(e instanceof ModelLoadError ? e.message : 'Не удалось загрузить модель.');
      } finally {
        if (token === loadTokenRef.current) setLoading(false);
      }
    },
    [acceptModel, setActiveModelSource],
  );

  const loadTestPart = () => {
    loadTokenRef.current++;
    setLoading(false);
    try {
      acceptModel(createTestPart());
      setActiveModelSource({ file: null, presetId: null });
    } catch {
      setError('Не удалось построить тестовую деталь.');
    }
  };

  // Аккуратный подхват модели, переданной с главной страницы (Dropzone или Витрина 3D-кейсов)
  useEffect(() => {
    if (!engineRef.current) return;
    if (pendingFile) {
      const file = pendingFile;
      setPendingFile(null);
      void loadFile(file);
      return;
    }
    if (pendingPresetModelId) {
      const id = pendingPresetModelId;
      setPendingPresetModelId(null);
      loadTokenRef.current++;
      setLoading(false);
      try {
        const built = buildSampleModel(id);
        if (built) {
          acceptModel(built);
          setActiveModelSource({ file: null, presetId: id });
        }
      } catch {
        setError('Не удалось построить выбранную модель.');
      }
    }
  }, [pendingFile, pendingPresetModelId, setPendingFile, setPendingPresetModelId, loadFile, acceptModel, setActiveModelSource]);

  // --- Drag-and-Drop ---
  const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer.types).includes('Files');
  const onDragEnter = (e: DragEvent<HTMLDivElement>) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    dragDepthRef.current++;
    setDragActive(true);
  };
  const onDragOver = (e: DragEvent<HTMLDivElement>) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };
  const onDragLeave = (e: DragEvent<HTMLDivElement>) => {
    if (!hasFiles(e)) return;
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setDragActive(false);
  };
  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    dragDepthRef.current = 0;
    setDragActive(false);
    const files = Array.from(e.dataTransfer.files);
    const file = files.find(isSupportedFile) ?? files[0];
    if (file) void loadFile(file);
  };

  const dims = model?.analysis.dimensions;
  const showMultiPlateBadge = !!model && fits && !!plateLayout && quantity > plateLayout.copiesPerPlate;

  return (
    <div
      ref={rootRef}
      className="relative h-full min-h-[240px] w-full overflow-hidden"
      style={{ backgroundColor: 'var(--bg-base)', touchAction: 'none' }}
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      {/* Canvas three.js */}
      <div ref={hostRef} className="absolute inset-0" style={{ touchAction: 'none' }} />

      <input
        ref={fileInputRef}
        type="file"
        accept={ACCEPT_ATTR}
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void loadFile(f);
        }}
      />

      {/* Панель инструментов */}
      <div
        className="panel absolute left-2 top-2 flex max-w-[calc(100%-116px)] flex-wrap items-center gap-1 p-1"
        style={{ touchAction: 'manipulation' }}
      >
        <ToolButton title="Загрузить STL / 3MF" onClick={() => fileInputRef.current?.click()} disabled={loading}>
          <Upload size={13} />
          <span className="hidden sm:inline">Загрузить STL / 3MF</span>
        </ToolButton>
        <ToolButton title="Тестовая деталь" onClick={loadTestPart} disabled={loading}>
          <Box size={13} />
          <span className="hidden sm:inline">Тестовая деталь</span>
        </ToolButton>
        <div className="mx-0.5 h-5 w-px" style={{ backgroundColor: 'var(--border-default)' }} />
        <ToolButton title="Сброс камеры (вписать в окно)" onClick={() => engineRef.current?.fitToView()}>
          <Scan size={13} />
        </ToolButton>
        <ToolButton title="Каркас (Wireframe)" active={wireframe} onClick={() => setWireframe((v) => !v)} disabled={!model}>
          <Grid3x3 size={13} />
        </ToolButton>
        <ToolButton title="3D-линейка габаритов" active={showDimensions} onClick={() => setShowDimensions((v) => !v)} disabled={!model}>
          <Ruler size={13} style={{ color: showDimensions && model ? 'var(--accent-primary)' : undefined }} />
          <span className="hidden md:inline">Размеры</span>
        </ToolButton>
        <ToolButton title="Нависания" active={showOverhangs} onClick={() => setShowOverhangs((v) => !v)} disabled={!model}>
          <TriangleAlert size={13} style={{ color: showOverhangs && model ? 'var(--status-warning)' : undefined }} />
          <span className="hidden md:inline">Нависания</span>
        </ToolButton>
        {showOverhangs && model && (
          <label className="flex h-7 items-center gap-1.5 px-1.5" title="Критический угол нависания от вертикали">
            <input
              type="range"
              min={30}
              max={60}
              step={1}
              value={overhangAngle}
              onChange={(e) => setOverhangAngle(Number(e.target.value))}
              style={{ width: 72 }}
              aria-label="Критический угол нависания"
            />
            <span className="num w-7 text-right text-xs">{overhangAngle}°</span>
          </label>
        )}
      </div>

      {/* Предупреждение о габаритах */}
      {model && !fits && (
        <div
          className="num pointer-events-none absolute left-1/2 top-12 max-w-[calc(100%-16px)] -translate-x-1/2 truncate px-2.5 py-1 text-xs font-semibold"
          role="alert"
          style={{ backgroundColor: 'var(--status-error)', color: '#fff', borderRadius: 'var(--radius-sm)' }}
        >
          Не помещается в область печати · {fmtNum(build.x)}×{fmtNum(build.y)}×{fmtNum(build.z)} мм
        </div>
      )}

      {/* Инженерный бейдж раскладки на несколько столов */}
      {showMultiPlateBadge && plateLayout && (
        <div
          className="num pointer-events-none absolute left-1/2 top-12 flex max-w-[calc(100%-124px)] -translate-x-1/2 items-center gap-1.5 truncate px-2.5 py-1 text-xs"
          style={{
            backgroundColor: 'var(--bg-panel)',
            border: '1px solid var(--status-warning)',
            borderRadius: 'var(--radius-sm)',
            color: 'var(--text-primary)',
          }}
        >
          <Layers size={13} className="shrink-0" style={{ color: 'var(--status-warning)' }} />
          <span className="truncate">
            Потребуется {plateLayout.platesCount} {pluralPlates(plateLayout.platesCount)} печати (по {plateLayout.copiesPerPlate} шт. на стол)
          </span>
        </div>
      )}

      {/* Ошибка загрузки */}
      {error && (
        <div
          className="absolute left-2 top-12 flex max-w-[calc(100%-116px)] items-start gap-2 px-2 py-1.5 text-xs"
          role="alert"
          style={{ backgroundColor: 'var(--bg-panel)', border: '1px solid var(--status-error)', borderRadius: 'var(--radius-sm)', color: 'var(--status-error)' }}
        >
          <span>{error}</span>
          <button type="button" className="cursor-pointer" onClick={() => setError(null)} aria-label="Закрыть">
            <X size={12} />
          </button>
        </div>
      )}

      {/* Пустое состояние */}
      {!model && !loading && !dragActive && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-4">
          <div className="panel px-3 py-2 text-center">
            <div className="num text-xs" style={{ color: 'var(--accent-primary)' }}>3D-ВИДОВОЕ ОКНО</div>
            <div className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
              Перетащите файл .stl или .3mf в окно
              <br />
              или нажмите «Тестовая деталь».
            </div>
          </div>
        </div>
      )}

      {/* Загрузка */}
      {loading && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="panel num flex items-center gap-2 px-3 py-2 text-xs">
            <Loader2 size={13} className="animate-spin" style={{ color: 'var(--accent-primary)' }} />
            Разбор модели...
          </div>
        </div>
      )}

      {/* Drag-and-Drop */}
      {dragActive && (
        <div
          className="pointer-events-none absolute inset-2 flex items-center justify-center"
          style={{ border: '1px dashed var(--accent-primary)', borderRadius: 'var(--radius-sm)', backgroundColor: 'rgba(11,13,16,0.7)' }}
        >
          <div className="text-xs" style={{ color: 'var(--text-primary)' }}>
            Отпустите файл для загрузки (.stl, .3mf)
          </div>
        </div>
      )}

      {/* Слайдер слоёв и симулятор печати */}
      {model && (
        <div className="pointer-events-none absolute bottom-2 right-2 top-2 flex">
          <LayerScrubber
            layer={currentLayer}
            totalLayers={totalLayers}
            layerHeight={layerHeight}
            sliceMm={sliceMm}
            playing={playing}
            playSpeed={playSpeed}
            onLayerChange={onLayerChange}
            onLayerHeightChange={onLayerHeightChange}
            onTogglePlay={onTogglePlay}
            onPlaySpeedChange={onPlaySpeedChange}
          />
        </div>
      )}

      {/* Телеметрия модели */}
      <div className="pointer-events-none absolute bottom-2 left-2 flex max-w-[calc(100%-108px)] flex-col gap-1.5">
        {model && dims && (
          <div className="panel num w-[196px] max-w-full px-2 py-1.5 text-[11px] leading-[1.55]">
            <div className="mb-0.5 truncate" style={{ color: 'var(--text-primary)' }} title={model.filename}>
              {model.filename}
            </div>
            <Stat label="X, ширина" value={`${dims.x.toFixed(2)} мм`} tone={dims.x > build.x ? 'var(--status-error)' : undefined} />
            <Stat label="Y, глубина" value={`${dims.y.toFixed(2)} мм`} tone={dims.y > build.y ? 'var(--status-error)' : undefined} />
            <Stat label="Z, высота" value={`${dims.z.toFixed(2)} мм`} tone={dims.z > build.z ? 'var(--status-error)' : undefined} />
            <Stat label="Объём" value={`${model.analysis.volumeCm3.toFixed(2)} см³`} />
            <Stat label="Треугольники" value={model.analysis.triangles.toLocaleString('ru-RU')} />
            {overhang && (
              <Stat
                label={`Нависания >${overhangAngle}°`}
                value={`${overhang.overhangPercent.toFixed(1)} %`}
                tone={overhang.overhangPercent > 5 ? 'var(--status-warning)' : undefined}
              />
            )}
            {plateLayout && quantity > 1 && fits && (
              <Stat
                label="На столе"
                value={`${plateLayout.visibleCount} из ${quantity} шт`}
                tone={quantity > plateLayout.copiesPerPlate ? 'var(--status-warning)' : 'var(--accent-primary)'}
              />
            )}
          </div>
        )}
        <div className="num flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px]" style={{ color: 'var(--text-secondary)' }}>
          <span><span style={{ color: 'var(--status-error)' }}>X</span> ширина</span>
          <span><span style={{ color: 'var(--status-ok)' }}>Y</span> глубина</span>
          <span><span style={{ color: 'var(--accent-primary)' }}>Z</span> высота</span>
          <span>
            · стол {fmtNum(build.x)}×{fmtNum(build.y)}×{fmtNum(build.z)}
            {printer ? '' : ' (по умолч.)'}
          </span>
        </div>
      </div>
    </div>
  );
}
