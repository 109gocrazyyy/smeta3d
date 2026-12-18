import { useRef } from 'react';
import { useCalculatorStore } from '../../store/useCalculatorStore';

/**
 * Контейнер под Three.js-рендерер (Шаг 4).
 * Движок монтируется в `containerRef`, читает/пишет геометрию через useCalculatorStore.
 * Требования AGENTS.md: ResizeObserver, touch-action: none, dispose() на unmount.
 */
export function ViewportSlot() {
  const containerRef = useRef<HTMLDivElement>(null);
  const filename = useCalculatorStore((s) => s.filename);

  return (
    <div
      ref={containerRef}
      data-viewport-root
      className="grid-bg relative h-full min-h-[220px] w-full overflow-hidden"
      style={{ touchAction: 'none' }}
    >
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-4">
        <div className="panel px-3 py-2 text-center">
          <div className="num text-xs" style={{ color: 'var(--accent-primary)' }}>
            3D-ВИДОВОЕ ОКНО
          </div>
          <div className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
            Рендерер STL / 3MF будет подключён на следующем шаге.
            <br />
            Параметры модели можно задать вручную ниже.
          </div>
          {filename && (
            <div className="num mt-1 truncate text-[11px]" style={{ color: 'var(--text-secondary)' }}>
              {filename}
            </div>
          )}
        </div>
      </div>
      {/* Оси-ориентиры */}
      <div className="num pointer-events-none absolute bottom-2 left-2 text-[10px]" style={{ color: 'var(--text-secondary)' }}>
        <span style={{ color: 'var(--status-error)' }}>X</span>{' '}
        <span style={{ color: 'var(--status-ok)' }}>Y</span>{' '}
        <span style={{ color: 'var(--accent-primary)' }}>Z</span>
      </div>
    </div>
  );
}
