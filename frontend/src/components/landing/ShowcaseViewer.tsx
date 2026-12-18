import { Pause, Play, Scan, TriangleAlert } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { ShowcaseMaterialPreset } from '../../lib/localPricing';
import {
  analyzeMesh,
  computeOverhang,
  DEFAULT_OVERHANG_ANGLE_DEG,
  isOverhang,
  overhangThreshold,
  type MeshAnalysis,
} from '../../lib/meshMath';
import { buildSampleModel, type SampleModelId } from '../../lib/sampleModels';

const COLOR_BG = 0x0b0d10;
const COLOR_ACCENT = 0x3b82f6;
const COLOR_GRID_MAJOR = 0x334155;
const COLOR_GRID_MINOR = 0x1a202c;
const COLOR_FRAME = 0x2a3140;
const OVERHANG_MILD = new THREE.Color('#F59E0B');
const OVERHANG_SEVERE = new THREE.Color('#EF4444');
const LAYER_HEIGHT_MM = 0.2;
const SIM_DURATION_SEC = 7;

function disposeMaterial(mat: THREE.Material) {
  const m = mat as THREE.MeshStandardMaterial & THREE.MeshBasicMaterial;
  if (m.map) m.map.dispose();
  mat.dispose();
}

function disposeObject(root: THREE.Object3D) {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh | THREE.Line | THREE.LineSegments | THREE.LineLoop;
    if ('geometry' in mesh && mesh.geometry) mesh.geometry.dispose();
    if ('material' in mesh && mesh.material) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      mats.forEach(disposeMaterial);
    }
  });
}

function readableColor(hex: string): THREE.Color {
  const c = new THREE.Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  if (hsl.l < 0.24) c.setHSL(hsl.h, hsl.s, 0.24);
  return c;
}

function createStudioEnvTarget(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x0f141c);

  const panels: Array<{ pos: [number, number, number]; rot: [number, number, number]; size: [number, number]; color: number }> = [
    { pos: [0, 8, 0], rot: [Math.PI / 2, 0, 0], size: [12, 12], color: 0xf1f5f9 },
    { pos: [8, 4, 6], rot: [0, -Math.PI * 0.72, 0], size: [8, 6], color: 0xe2e8f0 },
    { pos: [-8, 3, -5], rot: [0, Math.PI * 0.32, 0], size: [8, 5], color: 0x94a3b8 },
    { pos: [0, -7, 0], rot: [-Math.PI / 2, 0, 0], size: [14, 14], color: 0x334155 },
  ];

  for (const p of panels) {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(p.size[0], p.size[1]),
      new THREE.MeshBasicMaterial({ color: p.color, side: THREE.DoubleSide }),
    );
    mesh.position.set(p.pos[0], p.pos[1], p.pos[2]);
    mesh.rotation.set(p.rot[0], p.rot[1], p.rot[2]);
    envScene.add(mesh);
  }

  const target = pmrem.fromScene(envScene, 0.04);
  disposeObject(envScene);
  pmrem.dispose();
  return target;
}

interface EngineState {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  resizeObserver: ResizeObserver;
  envTarget: THREE.WebGLRenderTarget;
  material: THREE.MeshStandardMaterial;
  slicePlane: THREE.Plane;
  mesh: THREE.Mesh | null;
  geometry: THREE.BufferGeometry | null;
  analysis: MeshAnalysis | null;
  sliceIndicator: THREE.LineLoop | null;
  rafId: number;
  needsRender: boolean;
  disposed: boolean;
  invalidate: () => void;
  fitCamera: () => void;
  updateSliceIndicator: (y: number | null) => void;
}

export interface ShowcaseViewerProps {
  modelId: SampleModelId;
  material: ShowcaseMaterialPreset;
}

export function ShowcaseViewer({ modelId, material }: ShowcaseViewerProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<EngineState | null>(null);
  const playRafRef = useRef(0);
  const animProgressRef = useRef(0);
  const lastReportedLayerRef = useRef(1);

  const [showOverhangs, setShowOverhangs] = useState(true);
  const [layer, setLayer] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [meta, setMeta] = useState<{
    filename: string;
    dims: { x: number; y: number; z: number };
    volumeCm3: number;
    triangles: number;
    overhangPercent: number;
  } | null>(null);

  const stopPlayback = useCallback(() => {
    if (playRafRef.current) {
      cancelAnimationFrame(playRafRef.current);
      playRafRef.current = 0;
    }
    setPlaying(false);
  }, []);

  // 1. Инициализация и полная очистка WebGL-сцены
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(COLOR_BG, 1);
    renderer.localClippingEnabled = true;

    const canvas = renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.touchAction = 'none';
    canvas.style.outline = 'none';
    host.appendChild(canvas);

    const scene = new THREE.Scene();
    const envTarget = createStudioEnvTarget(renderer);
    scene.environment = envTarget.texture;

    const camera = new THREE.PerspectiveCamera(38, 1, 0.5, 5000);
    scene.add(camera);

    // Инженерное студийное освещение
    scene.add(new THREE.HemisphereLight(0xe6edf3, 0x242a36, 1.35));
    const key = new THREE.DirectionalLight(0xffffff, 1.55);
    key.position.set(0.6, 1, 0.5);
    key.target.position.set(0, 0, -1);
    camera.add(key);
    camera.add(key.target);

    const rim = new THREE.DirectionalLight(0xbfd4f2, 0.55);
    rim.position.set(-1.1, 0.9, -1.0);
    scene.add(rim);

    const fill = new THREE.DirectionalLight(0xd6e4f5, 0.65);
    fill.position.set(-0.7, -1.0, -0.5);
    scene.add(fill);

    // CAD-сетка на плоскости стола y = 0
    const gridGroup = new THREE.Group();
    const gridSize = 180;
    const grid = new THREE.GridHelper(gridSize, 18, COLOR_GRID_MAJOR, COLOR_GRID_MINOR);
    grid.position.y = -0.05;
    gridGroup.add(grid);

    const h = gridSize / 2;
    const framePts = [
      new THREE.Vector3(-h, -0.02, -h),
      new THREE.Vector3(h, -0.02, -h),
      new THREE.Vector3(h, -0.02, h),
      new THREE.Vector3(-h, -0.02, h),
    ];
    const frameLine = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(framePts),
      new THREE.LineBasicMaterial({ color: COLOR_FRAME }),
    );
    gridGroup.add(frameLine);

    // Мини-оси X/Y/Z в переднем левом углу сетки
    const ox = -h;
    const oz = h;
    const axisLen = 22;
    const mkAxis = (dx: number, dy: number, dz: number, color: number) =>
      new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(ox, 0.06, oz),
          new THREE.Vector3(ox + dx, 0.06 + dy, oz + dz),
        ]),
        new THREE.LineBasicMaterial({ color }),
      );
    gridGroup.add(mkAxis(axisLen, 0, 0, 0xef4444));
    gridGroup.add(mkAxis(0, 0, -axisLen, 0x22c55e));
    gridGroup.add(mkAxis(0, axisLen, 0, 0x3b82f6));
    scene.add(gridGroup);

    const slicePlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 1e6);
    const stdMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      side: THREE.DoubleSide,
      roughness: 0.5,
      metalness: 0.06,
      envMapIntensity: 0.55,
      clippingPlanes: [slicePlane],
    });

    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.screenSpacePanning = true;
    controls.rotateSpeed = 0.8;
    controls.zoomSpeed = 1.1;
    controls.maxPolarAngle = Math.PI * 0.94;

    const state: EngineState = {
      renderer,
      scene,
      camera,
      controls,
      resizeObserver: null as unknown as ResizeObserver,
      envTarget,
      material: stdMat,
      slicePlane,
      mesh: null,
      geometry: null,
      analysis: null,
      sliceIndicator: null,
      rafId: 0,
      needsRender: true,
      disposed: false,
      invalidate: () => {
        state.needsRender = true;
      },
      fitCamera: () => {
        const bb = state.geometry?.boundingBox;
        const center = new THREE.Vector3(0, 25, 0);
        let radius = 65;
        if (bb) {
          bb.getCenter(center);
          const sz = new THREE.Vector3();
          bb.getSize(sz);
          radius = Math.max(sz.length() / 2, 10);
        }
        const vFov = THREE.MathUtils.degToRad(camera.fov);
        const hFov = 2 * Math.atan(Math.tan(vFov / 2) * camera.aspect);
        const fov = Math.min(vFov, hFov);
        const dist = (radius / Math.sin(fov / 2)) * 1.18;
        const dir = new THREE.Vector3(0.95, 0.72, 1.25).normalize();

        camera.position.copy(center).addScaledVector(dir, dist);
        camera.near = Math.max(0.1, dist / 200);
        camera.far = dist * 40 + 800;
        camera.updateProjectionMatrix();
        controls.target.copy(center);
        controls.minDistance = radius * 0.45;
        controls.maxDistance = dist * 6;
        controls.update();
        state.invalidate();
      },
      updateSliceIndicator: (y: number | null) => {
        if (state.sliceIndicator) {
          scene.remove(state.sliceIndicator);
          disposeObject(state.sliceIndicator);
          state.sliceIndicator = null;
        }
        const bb = state.geometry?.boundingBox;
        if (y == null || !bb) return;
        const m = 4;
        const pts = [
          new THREE.Vector3(bb.min.x - m, y, bb.min.z - m),
          new THREE.Vector3(bb.max.x + m, y, bb.min.z - m),
          new THREE.Vector3(bb.max.x + m, y, bb.max.z + m),
          new THREE.Vector3(bb.min.x - m, y, bb.max.z + m),
        ];
        const loop = new THREE.LineLoop(
          new THREE.BufferGeometry().setFromPoints(pts),
          new THREE.LineBasicMaterial({ color: COLOR_ACCENT }),
        );
        state.sliceIndicator = loop;
        scene.add(loop);
      },
    };

    controls.addEventListener('change', state.invalidate);

    const resize = () => {
      if (state.disposed) return;
      const w = Math.max(1, host.clientWidth);
      const hPx = Math.max(1, host.clientHeight);
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(w, hPx, false);
      camera.aspect = w / hPx;
      camera.updateProjectionMatrix();
      renderer.render(scene, camera);
      state.needsRender = false;
    };

    state.resizeObserver = new ResizeObserver(resize);
    state.resizeObserver.observe(host);
    resize();

    const loop = () => {
      if (state.disposed) return;
      state.rafId = requestAnimationFrame(loop);
      const moved = controls.update();
      if (moved || state.needsRender) {
        state.needsRender = false;
        renderer.render(scene, camera);
      }
    };
    state.rafId = requestAnimationFrame(loop);
    engineRef.current = state;

    return () => {
      if (playRafRef.current) {
        cancelAnimationFrame(playRafRef.current);
        playRafRef.current = 0;
      }
      state.disposed = true;
      cancelAnimationFrame(state.rafId);
      state.resizeObserver.disconnect();
      controls.removeEventListener('change', state.invalidate);
      controls.dispose();
      if (state.sliceIndicator) {
        scene.remove(state.sliceIndicator);
        disposeObject(state.sliceIndicator);
        state.sliceIndicator = null;
      }
      if (state.mesh) {
        scene.remove(state.mesh);
        state.mesh = null;
      }
      if (state.geometry) {
        state.geometry.dispose();
        state.geometry = null;
      }
      stdMat.dispose();
      scene.environment = null;
      envTarget.dispose();
      disposeObject(scene);
      scene.clear();
      renderer.renderLists.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
      engineRef.current = null;
    };
  }, []);

  // 2. Построение выбранной инженерной модели
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;

    stopPlayback();
    setLayer(null);
    engine.slicePlane.constant = 1e6;
    engine.updateSliceIndicator(null);

    if (engine.mesh) {
      engine.scene.remove(engine.mesh);
      engine.mesh = null;
    }
    if (engine.geometry) {
      engine.geometry.dispose();
      engine.geometry = null;
    }

    const built = buildSampleModel(modelId);
    if (!built) return;

    const analysis = analyzeMesh(built.geometry);
    const oh = computeOverhang(analysis, DEFAULT_OVERHANG_ANGLE_DEG);
    const count = built.geometry.getAttribute('position').count;
    built.geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count * 3), 3));

    const mesh = new THREE.Mesh(built.geometry, engine.material);
    engine.geometry = built.geometry;
    engine.analysis = analysis;
    engine.mesh = mesh;
    engine.scene.add(mesh);
    engine.fitCamera();

    setMeta({
      filename: built.filename,
      dims: analysis.dimensions,
      volumeCm3: analysis.volumeCm3,
      triangles: analysis.triangles,
      overhangPercent: oh.overhangPercent,
    });
  }, [modelId, stopPlayback]);

  // 3. Обновление PBR-материала и окраски нависаний >45°
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;

    engine.material.roughness = material.roughness;
    engine.material.metalness = material.metalness;
    engine.material.needsUpdate = true;

    const geo = engine.geometry;
    const analysis = engine.analysis;
    if (!geo || !analysis) {
      engine.invalidate();
      return;
    }

    const colorAttr = geo.getAttribute('color') as THREE.BufferAttribute;
    const arr = colorAttr.array as Float32Array;
    const base = readableColor(material.colorHex);
    const thr = overhangThreshold(DEFAULT_OVERHANG_ANGLE_DEG);
    const span = Math.max(1e-6, 1 - thr);
    const tmp = new THREE.Color();

    for (let t = 0; t < analysis.triangles; t++) {
      let c = base;
      if (showOverhangs && isOverhang(analysis, t, thr)) {
        const k = Math.min(1, (-analysis.normalY[t] - thr) / span);
        c = tmp.copy(OVERHANG_MILD).lerp(OVERHANG_SEVERE, 0.45 + 0.55 * k);
      }
      const o = t * 9;
      for (let v = 0; v < 9; v += 3) {
        arr[o + v] = c.r;
        arr[o + v + 1] = c.g;
        arr[o + v + 2] = c.b;
      }
    }
    colorAttr.needsUpdate = true;
    engine.invalidate();
  }, [modelId, material, showOverhangs]);

  // 4. Послойный срез и анимация Play
  const modelHeight = meta?.dims.z ?? 0;
  const totalLayers = Math.max(1, Math.ceil(modelHeight / LAYER_HEIGHT_MM - 1e-6));
  const currentLayer = layer == null ? totalLayers : Math.min(layer, totalLayers);
  const sliceMm = Math.min(currentLayer * LAYER_HEIGHT_MM, modelHeight);

  useEffect(() => {
    if (playing) return;
    const engine = engineRef.current;
    if (!engine) return;
    const y = currentLayer < totalLayers ? sliceMm : null;
    engine.slicePlane.constant = y == null ? 1e6 : y;
    engine.updateSliceIndicator(y);
    engine.invalidate();
  }, [currentLayer, totalLayers, sliceMm, playing]);

  useEffect(() => {
    if (!playing || modelHeight <= 0) return;
    let active = true;
    let lastTs: number | null = null;

    const tick = (ts: number) => {
      if (!active) return;
      const engine = engineRef.current;
      if (!engine) return;

      if (lastTs === null) lastTs = ts;
      const dt = Math.min(0.1, Math.max(0, (ts - lastTs) / 1000));
      lastTs = ts;

      const nextProgress = Math.min(1, animProgressRef.current + dt / SIM_DURATION_SEC);
      animProgressRef.current = nextProgress;

      if (nextProgress >= 1) {
        engine.slicePlane.constant = 1e6;
        engine.updateSliceIndicator(null);
        engine.invalidate();
        lastReportedLayerRef.current = totalLayers;
        setLayer(null);
        setPlaying(false);
        return;
      }

      const y = nextProgress * modelHeight;
      engine.slicePlane.constant = y;
      engine.updateSliceIndicator(y);
      engine.invalidate();

      const nextLayer = Math.max(1, Math.min(totalLayers, Math.ceil(nextProgress * totalLayers)));
      if (nextLayer !== lastReportedLayerRef.current) {
        lastReportedLayerRef.current = nextLayer;
        setLayer(nextLayer);
      }

      playRafRef.current = requestAnimationFrame(tick);
    };

    playRafRef.current = requestAnimationFrame(tick);
    return () => {
      active = false;
      if (playRafRef.current) {
        cancelAnimationFrame(playRafRef.current);
        playRafRef.current = 0;
      }
    };
  }, [playing, modelHeight, totalLayers]);

  const onTogglePlay = () => {
    if (modelHeight <= 0) return;
    if (playing) {
      stopPlayback();
      return;
    }
    if (layer == null || layer >= totalLayers) {
      animProgressRef.current = 0.02;
      lastReportedLayerRef.current = 1;
      setLayer(1);
    } else {
      animProgressRef.current = Math.min(0.99, Math.max(0.01, sliceMm / modelHeight));
      lastReportedLayerRef.current = currentLayer;
    }
    setPlaying(true);
  };

  return (
    <div
      className="relative h-[340px] w-full overflow-hidden sm:h-[420px] lg:h-[512px]"
      style={{ backgroundColor: 'var(--bg-base)', touchAction: 'none' }}
    >
      <div ref={hostRef} className="absolute inset-0" style={{ touchAction: 'none' }} />

      {/* Верхняя панель управления вьюпортом */}
      <div
        className="panel absolute left-2 top-2 flex flex-wrap items-center gap-1 p-1"
        style={{ touchAction: 'manipulation' }}
      >
        <button
          type="button"
          onClick={() => setShowOverhangs((v) => !v)}
          aria-pressed={showOverhangs}
          className="inline-flex h-7 cursor-pointer items-center gap-1.5 px-2 text-xs"
          style={{
            backgroundColor: showOverhangs ? 'var(--bg-input)' : 'transparent',
            border: `1px solid ${showOverhangs ? 'var(--status-warning)' : 'var(--border-default)'}`,
            borderRadius: 'var(--radius-sm)',
            color: showOverhangs ? 'var(--text-primary)' : 'var(--text-secondary)',
          }}
        >
          <TriangleAlert size={13} style={{ color: showOverhangs ? 'var(--status-warning)' : undefined }} />
          <span>Нависания</span>
          {meta && (
            <span className="num text-[11px]" style={{ color: meta.overhangPercent > 5 ? 'var(--status-warning)' : 'var(--text-secondary)' }}>
              {meta.overhangPercent.toFixed(1)}%
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => engineRef.current?.fitCamera()}
          title="Сброс камеры"
          aria-label="Сброс камеры"
          className="inline-flex h-7 cursor-pointer items-center gap-1 px-2 text-xs"
          style={{
            border: '1px solid var(--border-default)',
            borderRadius: 'var(--radius-sm)',
            color: 'var(--text-secondary)',
          }}
        >
          <Scan size={13} />
          <span className="hidden sm:inline">Вид</span>
        </button>
      </div>

      {/* Индикатор PBR материала справа сверху */}
      <div className="panel num pointer-events-none absolute right-2 top-2 hidden items-center gap-2 px-2 py-1 text-[11px] sm:flex">
        <span
          className="inline-block h-2.5 w-2.5 shrink-0"
          style={{ backgroundColor: material.colorHex, border: '1px solid var(--border-default)' }}
        />
        <span style={{ color: 'var(--text-primary)' }}>{material.label}</span>
        <span style={{ color: 'var(--text-secondary)' }}>
          R {material.roughness.toFixed(2)} · M {material.metalness.toFixed(2)}
        </span>
      </div>

      {/* Нижняя панель среза слоёв + компактная телеметрия */}
      <div
        className="absolute inset-x-2 bottom-2 flex flex-col gap-1.5"
        style={{ touchAction: 'manipulation' }}
      >
        {meta && (
          <div className="num pointer-events-none flex flex-wrap items-center justify-between gap-2 text-[10px]" style={{ color: 'var(--text-secondary)' }}>
            <span className="truncate">{meta.filename}</span>
            <div className="flex items-center gap-2.5">
              <span>
                {meta.dims.x.toFixed(1)}×{meta.dims.y.toFixed(1)}×{meta.dims.z.toFixed(1)} мм
              </span>
              <span>{meta.volumeCm3.toFixed(1)} см³</span>
              <span className="hidden sm:inline">{meta.triangles.toLocaleString('ru-RU')} треуг.</span>
            </div>
          </div>
        )}

        <div className="panel flex items-center gap-2 px-2 py-1.5">
          <button
            type="button"
            onClick={onTogglePlay}
            className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 px-2 text-xs font-medium"
            style={{
              backgroundColor: playing ? 'var(--accent-primary)' : 'var(--bg-input)',
              border: `1px solid ${playing ? 'var(--accent-primary)' : 'var(--border-default)'}`,
              borderRadius: 'var(--radius-sm)',
              color: playing ? '#fff' : 'var(--text-primary)',
            }}
            aria-label={playing ? 'Пауза среза слоёв' : 'Воспроизвести срез слоёв'}
          >
            {playing ? <Pause size={12} /> : <Play size={12} />}
            <span className="hidden sm:inline">{playing ? 'Пауза' : 'Срез слоёв'}</span>
          </button>

          <input
            type="range"
            min={1}
            max={totalLayers}
            step={1}
            value={currentLayer}
            onChange={(e) => {
              stopPlayback();
              const next = Number(e.target.value);
              setLayer(next >= totalLayers ? null : next);
            }}
            aria-label="Срез по слоям"
            className="flex-1"
          />

          <div className="num shrink-0 text-right text-[11px]" style={{ minWidth: 112 }}>
            <span style={{ color: currentLayer < totalLayers ? 'var(--accent-primary)' : 'var(--text-primary)' }}>
              {currentLayer}/{totalLayers}
            </span>
            <span style={{ color: 'var(--text-secondary)' }}> · {sliceMm.toFixed(1)} мм</span>
          </div>
        </div>
      </div>
    </div>
  );
}
