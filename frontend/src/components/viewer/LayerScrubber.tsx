import { ChevronDown, ChevronUp, Pause, Play } from 'lucide-react';
import { useCallback, useRef, type KeyboardEvent, type PointerEvent } from 'react';

export const LAYER_HEIGHTS = [0.12, 0.16, 0.2, 0.28] as const;
export const PLAY_SPEEDS = [1, 2, 4] as const;
export type PlaySpeed = (typeof PLAY_SPEEDS)[number];

interface Props {
  /** Текущий слой, 1..totalLayers */
  layer: number;
  totalLayers: number;
  layerHeight: number;
  /** Фактическая высота плоскости среза, мм */
  sliceMm: number;
  playing: boolean;
  playSpeed: PlaySpeed;
  onLayerChange: (layer: number) => void;
  onLayerHeightChange: (h: number) => void;
  onTogglePlay: () => void;
  onPlaySpeedChange: (speed: PlaySpeed) => void;
}

/**
 * Вертикальный слайдер слоёв в CAD-стиле с послойной анимацией печати.
 * Собственная реализация на pointer events стабильно работает в iOS Safari.
 */
export function LayerScrubber({
  layer,
  totalLayers,
  layerHeight,
  sliceMm,
  playing,
  playSpeed,
  onLayerChange,
  onLayerHeightChange,
  onTogglePlay,
  onPlaySpeedChange,
}: Props) {
  const trackRef = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);

  const clamp = useCallback((n: number) => Math.min(totalLayers, Math.max(1, Math.round(n))), [totalLayers]);

  const layerFromPointer = (clientY: number) => {
    const el = trackRef.current;
    if (!el) return layer;
    const r = el.getBoundingClientRect();
    const t = r.height > 0 ? 1 - (clientY - r.top) / r.height : 1;
    return clamp(1 + Math.min(1, Math.max(0, t)) * (totalLayers - 1));
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    e.currentTarget.focus();
    dragging.current = true;
    onLayerChange(layerFromPointer(e.clientY));
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragging.current) return;
    const next = layerFromPointer(e.clientY);
    if (next !== layer) onLayerChange(next);
  };
  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    dragging.current = false;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const big = Math.max(1, Math.round(totalLayers / 20));
    let next: number | null = null;
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') next = layer + 1;
    else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') next = layer - 1;
    else if (e.key === 'PageUp') next = layer + big;
    else if (e.key === 'PageDown') next = layer - big;
    else if (e.key === 'Home') next = 1;
    else if (e.key === 'End') next = totalLayers;
    if (next != null) {
      e.preventDefault();
      onLayerChange(clamp(next));
    }
  };

  const frac = totalLayers > 1 ? (layer - 1) / (totalLayers - 1) : 1;
  const isTop = layer >= totalLayers && !playing;

  return (
    <div
      className="panel pointer-events-auto flex h-full w-[90px] select-none flex-col"
      style={{ touchAction: 'none' }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="px-1.5 pt-1.5 text-[9px] uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
        Слой, мм
      </div>
      <div className="grid grid-cols-2 gap-px p-1.5">
        {LAYER_HEIGHTS.map((h) => {
          const active = Math.abs(h - layerHeight) < 1e-6;
          return (
            <button
              key={h}
              type="button"
              onClick={() => onLayerHeightChange(h)}
              className="num cursor-pointer py-0.5 text-[10px]"
              style={{
                border: `1px solid ${active ? 'var(--accent-primary)' : 'var(--border-default)'}`,
                borderRadius: 2,
                color: active ? 'var(--accent-primary)' : 'var(--text-secondary)',
                backgroundColor: active ? 'var(--bg-input)' : 'transparent',
              }}
            >
              {h.toFixed(2)}
            </button>
          );
        })}
      </div>

      {/* Симулятор печати: Play/Pause и скорость */}
      <div className="flex flex-col gap-1 px-1.5 pb-1.5" style={{ borderBottom: '1px solid var(--border-default)', marginBottom: 6 }}>
        <button
          type="button"
          onClick={onTogglePlay}
          aria-label={playing ? 'Пауза симуляции печати' : 'Запустить симуляцию печати'}
          title={playing ? 'Пауза' : 'Симуляция печати по слоям'}
          className="flex h-6 w-full cursor-pointer items-center justify-center gap-1 text-[10px] font-medium"
          style={{
            border: `1px solid ${playing ? 'var(--accent-primary)' : 'var(--border-default)'}`,
            borderRadius: 2,
            backgroundColor: playing ? 'var(--accent-primary)' : 'var(--bg-input)',
            color: playing ? '#ffffff' : 'var(--text-primary)',
          }}
        >
          {playing ? <Pause size={11} /> : <Play size={11} />}
          <span>{playing ? 'Пауза' : 'Печать'}</span>
        </button>
        <div className="grid grid-cols-3 gap-px">
          {PLAY_SPEEDS.map((s) => {
            const active = playSpeed === s;
            return (
              <button
                key={s}
                type="button"
                onClick={() => onPlaySpeedChange(s)}
                aria-label={`Скорость симуляции ${s}x`}
                aria-pressed={active}
                className="num cursor-pointer py-0.5 text-[10px]"
                style={{
                  border: `1px solid ${active ? 'var(--accent-primary)' : 'var(--border-default)'}`,
                  borderRadius: 2,
                  color: active ? 'var(--accent-primary)' : 'var(--text-secondary)',
                  backgroundColor: active ? 'var(--bg-input)' : 'transparent',
                }}
              >
                {s}x
              </button>
            );
          })}
        </div>
      </div>

      <button
        type="button"
        className="mx-1.5 flex cursor-pointer items-center justify-center py-0.5"
        style={{ border: '1px solid var(--border-default)', borderRadius: 2, color: 'var(--text-secondary)' }}
        onClick={() => onLayerChange(clamp(layer + 1))}
        aria-label="Слой выше"
        title="Слой выше"
      >
        <ChevronUp size={12} />
      </button>

      <div
        ref={trackRef}
        role="slider"
        tabIndex={0}
        aria-label="Высота среза"
        aria-orientation="vertical"
        aria-valuemin={1}
        aria-valuemax={totalLayers}
        aria-valuenow={layer}
        aria-valuetext={`Слой ${layer} из ${totalLayers}`}
        className="relative mx-auto my-2 w-8 flex-1 cursor-ns-resize outline-none"
        style={{ minHeight: 54, touchAction: 'none' }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onKeyDown={onKeyDown}
      >
        {/* Шкала */}
        <div className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2" style={{ backgroundColor: 'var(--border-default)' }} />
        <div
          className="absolute bottom-0 left-1/2 w-[3px] -translate-x-1/2"
          style={{ height: `${frac * 100}%`, backgroundColor: 'var(--accent-primary)' }}
        />
        {Array.from({ length: 11 }, (_, i) => (
          <div
            key={i}
            className="absolute left-1/2"
            style={{
              bottom: `${i * 10}%`,
              width: i % 5 === 0 ? 14 : 8,
              height: 1,
              transform: 'translateX(-50%)',
              backgroundColor: i % 5 === 0 ? '#3a4150' : 'var(--border-default)',
            }}
          />
        ))}
        {/* Ползунок */}
        <div
          className="absolute left-1/2"
          style={{
            bottom: `${frac * 100}%`,
            width: 26,
            height: 8,
            transform: 'translate(-50%, 50%)',
            backgroundColor: 'var(--bg-input)',
            border: '1px solid var(--accent-primary)',
            borderRadius: 2,
          }}
        />
      </div>

      <button
        type="button"
        className="mx-1.5 flex cursor-pointer items-center justify-center py-0.5"
        style={{ border: '1px solid var(--border-default)', borderRadius: 2, color: 'var(--text-secondary)' }}
        onClick={() => onLayerChange(clamp(layer - 1))}
        aria-label="Слой ниже"
        title="Слой ниже"
      >
        <ChevronDown size={12} />
      </button>

      <div className="num px-1.5 py-1.5 text-[10px] leading-tight" style={{ borderTop: '1px solid var(--border-default)', marginTop: 6 }}>
        <div style={{ color: 'var(--text-secondary)' }}>Слой</div>
        <div style={{ color: isTop ? 'var(--text-primary)' : 'var(--accent-primary)' }}>
          {layer} / {totalLayers}
        </div>
        <div className="mt-1" style={{ color: 'var(--text-secondary)' }}>Z, мм</div>
        <div>{sliceMm.toFixed(2)}</div>
      </div>
    </div>
  );
}
