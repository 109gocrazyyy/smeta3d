import { Pause, Play, RotateCcw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { API_BASE } from '../../lib/api';
import { buildSampleModel } from '../../lib/sampleModels';
import { DEFAULT_MODEL_COLOR, MATERIAL_PBR, readableModelColor } from './engine';
import { loadModelFile, ModelLoadError } from './loaders';

/**
 * Лёгкий автономный 3D-просмотр детали для публичной сметы /q/:slug.
 * Чистый three.js: OrbitControls, студийный свет, ResizeObserver, полная очистка WebGL-ресурсов.
 * Не зависит от Viewport3D и ViewerEngine (никаких слоёв, нависаний и PEI-стола).
 */

export interface PublicModelViewerProps {
  slug: string;
  /** ID встроенной модели из sampleModels.ts — приоритетный источник геометрии. */
  presetId: string | null;
  /** Есть ли у заказа загруженный файл (.stl / .3mf) на бэкенде. */
  hasModel: boolean;
  modelFormat: string | null;
  /** Цвет и тип филамента из calculation_snapshot. */
  colorHex: string | null;
  materialType: string | null;
  /** Tailwind-классы размера окна (на iPhone ~320px сверху, на десктопе выше). */
  className?: string;
}

interface ViewerControls {
  reset: () => void;
  setAutoRotate: (on: boolean) => void;
}

interface PartDims {
  x: number;
  y: number;
  z: number;
}

const BG_COLOR = 0x0b0d10;
const fmtMm = (v: number) => new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 }).format(v);

function disposeMesh(mesh: THREE.Mesh) {
  mesh.geometry.dispose();
  const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  mats.forEach((m) => m.dispose());
}

export function PublicModelViewer({
  slug,
  presetId,
  hasModel,
  modelFormat,
  colorHex,
  materialType,
  className = 'h-[320px]',
}: PublicModelViewerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const controlsRef = useRef<ViewerControls | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dims, setDims] = useState<PartDims | null>(null);
  const [rotating, setRotating] = useState(true);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let cancelled = false;
    let rafId = 0;
    const abort = new AbortController();

    setLoading(true);
    setError(null);
    setDims(null);
    setRotating(true);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
    } catch {
      setLoading(false);
      setError('Ваш браузер не поддерживает WebGL, 3D-просмотр недоступен.');
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(BG_COLOR, 1);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    const canvas = renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.touchAction = 'none';
    container.appendChild(canvas);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(BG_COLOR);

    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 5000);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    roomEnv.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (m.isMesh) disposeMesh(m);
    });
    pmrem.dispose();

    // Студийный свет: полусфера + ключевой + заполняющий + контровой
    scene.add(new THREE.HemisphereLight(0xcbd5e1, 0x1e293b, 0.45));
    const key = new THREE.DirectionalLight(0xffffff, 1.5);
    const fill = new THREE.DirectionalLight(0x93b4ff, 0.5);
    const rim = new THREE.DirectionalLight(0xffffff, 0.6);
    scene.add(key, fill, rim);

    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.autoRotate = true;
    controls.autoRotateSpeed = 1.4;
    controls.enablePan = false;
    controls.screenSpacePanning = true;

    const objs: { part: THREE.Mesh | null; grid: THREE.GridHelper | null } = { part: null, grid: null };
    const home = { pos: new THREE.Vector3(), target: new THREE.Vector3() };

    const resize = () => {
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w === 0 || h === 0) return;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(container);
    resize();

    controlsRef.current = {
      reset: () => {
        camera.position.copy(home.pos);
        controls.target.copy(home.target);
        controls.update();
      },
      setAutoRotate: (on) => {
        controls.autoRotate = on;
      },
    };

    const placePart = (geometry: THREE.BufferGeometry) => {
      geometry.computeBoundingBox();
      geometry.computeBoundingSphere();
      const bb = geometry.boundingBox!;
      const size = new THREE.Vector3();
      bb.getSize(size);

      const pbr = MATERIAL_PBR[materialType ?? ''] ?? MATERIAL_PBR.PLA;
      const material = new THREE.MeshStandardMaterial({
        color: readableModelColor(colorHex ?? DEFAULT_MODEL_COLOR),
        roughness: pbr.roughness,
        metalness: pbr.metalness,
        envMapIntensity: 0.65,
      });
      objs.part = new THREE.Mesh(geometry, material);
      scene.add(objs.part);

      const maxDim = Math.max(size.x, size.y, size.z, 1);
      objs.grid = new THREE.GridHelper(maxDim * 2.6, 26, 0x2d3340, 0x1c212b);
      objs.grid.position.y = -0.05;
      scene.add(objs.grid);

      const center = new THREE.Vector3(0, size.y / 2, 0);
      const radius = Math.max(size.length() / 2, 1);
      const dist = (radius / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2))) * 1.1;
      const dir = new THREE.Vector3(1, 0.8, 1.15).normalize();
      home.pos.copy(center).addScaledVector(dir, dist);
      home.target.copy(center);
      camera.position.copy(home.pos);
      camera.near = Math.max(dist / 200, 0.05);
      camera.far = dist * 20;
      camera.updateProjectionMatrix();
      controls.target.copy(center);
      controls.minDistance = radius * 0.8;
      controls.maxDistance = dist * 3;
      controls.maxPolarAngle = Math.PI * 0.495;
      controls.update();

      const k = dist;
      key.position.set(k * 0.8, k * 1.2, k * 0.9);
      fill.position.set(-k, k * 0.4, k * 0.3);
      rim.position.set(-k * 0.3, k * 0.8, -k);

      // Печать: X = ширина, Y = глубина (сцена −Z), Z = высота (сцена Y)
      setDims({ x: size.x, y: size.z, z: size.y });
    };

    const loadGeometry = async (): Promise<THREE.BufferGeometry | null> => {
      if (presetId) {
        const built = buildSampleModel(presetId);
        if (built) return built.geometry;
      }
      if (!hasModel) return null;

      const res = await fetch(`${API_BASE}/quotes/public/${encodeURIComponent(slug)}/model`, {
        signal: abort.signal,
      });
      if (!res.ok) throw new ModelLoadError('3D-модель недоступна.');
      const fmt = (res.headers.get('X-Model-Format') ?? modelFormat ?? 'stl').toLowerCase() === '3mf' ? '3mf' : 'stl';
      const buffer = await res.arrayBuffer();
      const loaded = await loadModelFile(new File([buffer], `model.${fmt}`));
      return loaded.geometry;
    };

    (async () => {
      try {
        const geometry = await loadGeometry();
        if (cancelled) {
          geometry?.dispose();
          return;
        }
        if (geometry) placePart(geometry);
        else setError('3D-модель не найдена.');
      } catch (e) {
        if (cancelled || (e instanceof DOMException && e.name === 'AbortError')) return;
        setError(e instanceof ModelLoadError ? e.message : 'Не удалось загрузить 3D-модель.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    const tick = () => {
      rafId = requestAnimationFrame(tick);
      controls.update();
      renderer.render(scene, camera);
    };
    tick();

    return () => {
      cancelled = true;
      abort.abort();
      cancelAnimationFrame(rafId);
      ro.disconnect();
      controls.dispose();
      controlsRef.current = null;
      if (objs.part) {
        scene.remove(objs.part);
        disposeMesh(objs.part);
      }
      if (objs.grid) {
        scene.remove(objs.grid);
        objs.grid.geometry.dispose();
        (Array.isArray(objs.grid.material) ? objs.grid.material : [objs.grid.material]).forEach((m) => m.dispose());
      }
      envTarget.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      if (canvas.parentElement === container) container.removeChild(canvas);
    };
  }, [slug, presetId, hasModel, modelFormat, colorHex, materialType]);

  const toggleRotate = () => {
    const next = !rotating;
    setRotating(next);
    controlsRef.current?.setAutoRotate(next);
  };

  return (
    <div
      className={`relative w-full overflow-hidden ${className}`}
      style={{
        backgroundColor: 'var(--bg-base)',
        borderBottom: '1px solid var(--border-default)',
      }}
    >
      <div ref={containerRef} className="absolute inset-0" style={{ touchAction: 'none' }} />

      {/* Компактный тулбар */}
      <div
        className="absolute left-2 right-2 top-2 flex items-center justify-between gap-2"
        style={{ pointerEvents: 'none' }}
      >
        <div className="flex gap-1" style={{ pointerEvents: 'auto' }}>
          <button
            type="button"
            className="btn !px-2 !py-1"
            title="Сбросить камеру"
            aria-label="Сбросить камеру"
            onClick={() => controlsRef.current?.reset()}
          >
            <RotateCcw size={13} />
          </button>
          <button
            type="button"
            className="btn !px-2 !py-1"
            title={rotating ? 'Остановить вращение' : 'Включить вращение'}
            aria-label={rotating ? 'Остановить вращение' : 'Включить вращение'}
            aria-pressed={rotating}
            onClick={toggleRotate}
          >
            {rotating ? <Pause size={13} /> : <Play size={13} />}
          </button>
        </div>
        {dims && (
          <div
            className="num px-2 py-1 text-[11px]"
            style={{
              backgroundColor: 'var(--bg-panel)',
              border: '1px solid var(--border-default)',
              borderRadius: 'var(--radius-sm)',
              color: 'var(--text-primary)',
            }}
          >
            <span style={{ color: 'var(--text-secondary)' }}>X×Y×Z </span>
            {fmtMm(dims.x)}×{fmtMm(dims.y)}×{fmtMm(dims.z)} мм
          </div>
        )}
      </div>

      {(loading || error) && (
        <div className="absolute inset-0 flex items-center justify-center p-4" style={{ pointerEvents: 'none' }}>
          <div
            className="num px-3 py-2 text-xs"
            style={{
              backgroundColor: 'var(--bg-panel)',
              border: '1px solid var(--border-default)',
              borderRadius: 'var(--radius-sm)',
              color: error ? 'var(--status-warning)' : 'var(--text-secondary)',
            }}
          >
            {error ?? 'ЗАГРУЗКА 3D-МОДЕЛИ...'}
          </div>
        </div>
      )}
    </div>
  );
}
