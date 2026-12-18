import { Layers, Pause, Play, RotateCcw, TriangleAlert } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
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

const COLOR_ACCENT = 0x3b82f6;
const OVERHANG_MILD = new THREE.Color('#F59E0B');
const OVERHANG_SEVERE = new THREE.Color('#EF4444');
const LAYER_HEIGHT_MM = 0.2;
const SIM_DURATION_SEC = 7;
const ENTRANCE_DURATION_MS = 460;

function disposeMaterial(mat: THREE.Material) {
  const m = mat as THREE.MeshStandardMaterial & THREE.MeshBasicMaterial;
  if (m.map) m.map.dispose();
  if (m.alphaMap) m.alphaMap.dispose();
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

/** Студийная карта отражений с титановыми софтбоксами и синим контровым акцентом */
function createStudioEnvTarget(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x090c12);

  const panels: Array<{
    pos: [number, number, number];
    rot: [number, number, number];
    size: [number, number];
    color: number;
  }> = [
    // Верхний главный софтбокс
    { pos: [0, 9, 0], rot: [Math.PI / 2, 0, 0], size: [14, 10], color: 0xf8fafc },
    // Правый передний ключевой софтбокс
    { pos: [9, 5, 7], rot: [0, -Math.PI * 0.72, 0], size: [8, 6], color: 0xe2e8f0 },
    // Левый задний контровой rim-софтбокс (холодный синий #60A5FA)
    { pos: [-9, 4, -7], rot: [0, Math.PI * 0.26, 0], size: [10, 5], color: 0x60a5fa },
    // Правый задний стальной rim-софтбокс (#E2E8F0)
    { pos: [8, 3, -8], rot: [0, -Math.PI * 0.24, 0], size: [9, 4], color: 0xcbd5e1 },
    // Мягкий отражатель снизу
    { pos: [0, -7, 0], rot: [-Math.PI / 2, 0, 0], size: [14, 14], color: 0x1e293b },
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

  const target = pmrem.fromScene(envScene, 0.035);
  disposeObject(envScene);
  pmrem.dispose();
  return target;
}

/** Создаёт тёмный радиальный подиум-сетку с мягким градиентным основанием */
function createRadialPodium(): THREE.Group {
  const group = new THREE.Group();

  // Мягкий радиальный градиентный диск под деталью (без жёсткой границы)
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const half = size / 2;
    const grad = ctx.createRadialGradient(half, half, 4, half, half, half);
    grad.addColorStop(0, 'rgba(148, 163, 184, 0.14)');
    grad.addColorStop(0.32, 'rgba(59, 130, 246, 0.055)');
    grad.addColorStop(0.68, 'rgba(30, 41, 59, 0.035)');
    grad.addColorStop(1, 'rgba(8, 9, 12, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const discTexture = new THREE.CanvasTexture(canvas);
  const discMesh = new THREE.Mesh(
    new THREE.CircleGeometry(108, 72),
    new THREE.MeshBasicMaterial({
      map: discTexture,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  discMesh.rotation.x = -Math.PI / 2;
  discMesh.position.y = -0.1;
  group.add(discMesh);

  // Концентрические окружности подиума с затуханием к краям
  const rings: Array<{ radius: number; opacity: number; color: number }> = [
    { radius: 22, opacity: 0.3, color: 0x94a3b8 },
    { radius: 42, opacity: 0.25, color: 0x64748b },
    { radius: 62, opacity: 0.2, color: 0x64748b },
    { radius: 82, opacity: 0.14, color: 0x475569 },
    { radius: 102, opacity: 0.08, color: 0x475569 },
  ];

  const segments = 96;
  for (const r of rings) {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i < segments; i++) {
      const a = (i / segments) * Math.PI * 2;
      pts.push(new THREE.Vector3(Math.cos(a) * r.radius, -0.05, Math.sin(a) * r.radius));
    }
    const loop = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(pts),
      new THREE.LineBasicMaterial({
        color: r.color,
        transparent: true,
        opacity: r.opacity,
        depthWrite: false,
      }),
    );
    group.add(loop);
  }

  // Деликатные радиальные лучи (каждые 45°)
  const spokePts: THREE.Vector3[] = [];
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    const inner = i % 2 === 0 ? 12 : 22;
    const outer = 102;
    spokePts.push(
      new THREE.Vector3(Math.cos(a) * inner, -0.04, Math.sin(a) * inner),
      new THREE.Vector3(Math.cos(a) * outer, -0.04, Math.sin(a) * outer),
    );
  }
  const spokes = new THREE.LineSegments(
    new THREE.BufferGeometry().setFromPoints(spokePts),
    new THREE.LineBasicMaterial({
      color: 0x64748b,
      transparent: true,
      opacity: 0.11,
      depthWrite: false,
    }),
  );
  group.add(spokes);

  return group;
}

interface EngineState {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  resizeObserver: ResizeObserver;
  visibilityObserver: IntersectionObserver | null;
  envTarget: THREE.WebGLRenderTarget;
  material: THREE.MeshStandardMaterial;
  slicePlane: THREE.Plane;
  mesh: THREE.Mesh | null;
  geometry: THREE.BufferGeometry | null;
  analysis: MeshAnalysis | null;
  sliceIndicator: THREE.LineLoop | null;
  rafId: number;
  needsRender: boolean;
  inView: boolean;
  disposed: boolean;
  entranceStartTs: number | null;
  invalidate: () => void;
  fitCamera: (resumeAutoRotate?: boolean) => void;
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

  const [showOverhangs, setShowOverhangs] = useState(false);
  const [sliceOpen, setSliceOpen] = useState(false);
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

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(0x000000, 0);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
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

    const camera = new THREE.PerspectiveCamera(35, 1, 0.5, 5000);
    scene.add(camera);

    // 3-точечный студийный свет: мягкий Ambient + Key + контрастный Rim-light (#60A5FA / #E2E8F0)
    scene.add(new THREE.AmbientLight(0xd8e2ee, 0.54));
    scene.add(new THREE.HemisphereLight(0xf1f5f9, 0x0b0f18, 0.58));

    // Основной ключевой направленный свет (рисует объём фасок и рёбер)
    const keyLight = new THREE.DirectionalLight(0xffffff, 2.05);
    keyLight.position.set(105, 155, 120);
    scene.add(keyLight);

    // Мягкий направленный свет на камере, чтобы передний план не проваливался в тень
    const camFill = new THREE.DirectionalLight(0xe2e8f0, 0.48);
    camFill.position.set(0.4, 0.85, 0.9);
    camFill.target.position.set(0, 0, -1);
    camera.add(camFill);
    camera.add(camFill.target);

    // Контрастный контровой rim-light (#60A5FA) — подсвечивает зубья шестерни и контур детали
    const blueRim = new THREE.DirectionalLight(0x60a5fa, 2.0);
    blueRim.position.set(-120, 95, -125);
    scene.add(blueRim);

    // Вторичный стальной контровой свет (#E2E8F0) с противоположной кромки
    const steelRim = new THREE.DirectionalLight(0xe2e8f0, 1.35);
    steelRim.position.set(115, 65, -130);
    scene.add(steelRim);

    // Тёмная радиальная сетка-подиум под деталью
    const podiumGroup = createRadialPodium();
    scene.add(podiumGroup);

    const slicePlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 1e6);
    const stdMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      side: THREE.DoubleSide,
      roughness: 0.45,
      metalness: 0.08,
      envMapIntensity: 0.88,
      clippingPlanes: [slicePlane],
    });

    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.enablePan = false;
    controls.rotateSpeed = 0.75;
    controls.zoomSpeed = 0.95;
    controls.maxPolarAngle = Math.PI * 0.485;
    controls.minPolarAngle = 0.16;
    controls.autoRotate = true;
    controls.autoRotateSpeed = 0.85;

    const pauseAutoRotate = () => {
      controls.autoRotate = false;
    };
    controls.addEventListener('start', pauseAutoRotate);

    const state: EngineState = {
      renderer,
      scene,
      camera,
      controls,
      resizeObserver: null as unknown as ResizeObserver,
      visibilityObserver: null,
      envTarget,
      material: stdMat,
      slicePlane,
      mesh: null,
      geometry: null,
      analysis: null,
      sliceIndicator: null,
      rafId: 0,
      needsRender: true,
      inView: true,
      disposed: false,
      entranceStartTs: null,
      invalidate: () => {
        state.needsRender = true;
      },
      fitCamera: (resumeAutoRotate = false) => {
        const bb = state.geometry?.boundingBox;
        const center = new THREE.Vector3(0, 26, 0);
        let radius = 62;
        if (bb) {
          bb.getCenter(center);
          const sz = new THREE.Vector3();
          bb.getSize(sz);
          radius = Math.max(sz.length() / 2, 10);
        }
        const vFov = THREE.MathUtils.degToRad(camera.fov);
        const hFov = 2 * Math.atan(Math.tan(vFov / 2) * camera.aspect);
        const fov = Math.min(vFov, hFov);
        const dist = (radius / Math.sin(fov / 2)) * 1.24;
        const dir = new THREE.Vector3(0.95, 0.56, 1.32).normalize();

        camera.position.copy(center).addScaledVector(dir, dist);
        camera.near = Math.max(0.1, dist / 200);
        camera.far = dist * 40 + 800;
        camera.updateProjectionMatrix();
        controls.target.copy(center);
        controls.minDistance = radius * 0.65;
        controls.maxDistance = dist * 3.2;
        if (resumeAutoRotate) {
          controls.autoRotate = true;
        }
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

    if (typeof IntersectionObserver !== 'undefined') {
      state.visibilityObserver = new IntersectionObserver(
        (entries) => {
          state.inView = entries.some((e) => e.isIntersecting);
          if (state.inView) state.invalidate();
        },
        { threshold: 0.02 },
      );
      state.visibilityObserver.observe(host);
    }

    const loop = (now: number) => {
      if (state.disposed) return;
      state.rafId = requestAnimationFrame(loop);
      if (!state.inView) return;

      let animatingEntrance = false;
      if (state.entranceStartTs !== null && state.mesh) {
        const t = Math.min(1, (now - state.entranceStartTs) / ENTRANCE_DURATION_MS);
        const eased = 1 - (1 - t) ** 3;
        const s = 0.88 + 0.12 * eased;
        state.mesh.scale.setScalar(s);
        state.mesh.rotation.y = (1 - eased) * -0.34;
        state.mesh.position.y = (1 - eased) * 5.0;
        animatingEntrance = true;
        if (t >= 1) {
          state.mesh.scale.setScalar(1);
          state.mesh.rotation.y = 0;
          state.mesh.position.y = 0;
          state.entranceStartTs = null;
        }
      }

      const moved = controls.update();
      if (moved || animatingEntrance || state.needsRender) {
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
      state.visibilityObserver?.disconnect();
      controls.removeEventListener('start', pauseAutoRotate);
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

  // 2. Построение выбранной инженерной модели + плавная анимация появления (scale-in + поворот)
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;

    stopPlayback();
    setSliceOpen(false);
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
    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (!reducedMotion) {
      mesh.scale.setScalar(0.88);
      mesh.rotation.y = -0.34;
      mesh.position.y = 5.0;
      engine.entranceStartTs = performance.now();
    } else {
      engine.entranceStartTs = null;
    }

    engine.geometry = built.geometry;
    engine.analysis = analysis;
    engine.mesh = mesh;
    engine.scene.add(mesh);
    engine.fitCamera(true);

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
  const sliceProgressPct = totalLayers > 1 ? ((currentLayer - 1) / (totalLayers - 1)) * 100 : 100;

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

  const onToggleSliceMode = () => {
    if (sliceOpen) {
      stopPlayback();
      setSliceOpen(false);
      setLayer(null);
    } else {
      setSliceOpen(true);
      if (layer == null && totalLayers > 4) {
        setLayer(Math.max(1, Math.round(totalLayers * 0.62)));
      }
    }
  };

  const onTogglePlay = () => {
    if (modelHeight <= 0) return;
    if (playing) {
      stopPlayback();
      return;
    }
    setSliceOpen(true);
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

  const onResetView = () => {
    engineRef.current?.fitCamera(true);
  };

  return (
    <div
      className="lp-podium-backdrop relative h-[440px] w-full overflow-hidden lg:h-[560px]"
      style={{ touchAction: 'none' }}
    >
      <div ref={hostRef} className="absolute inset-0 cursor-grab active:cursor-grabbing" style={{ touchAction: 'none' }} />

      {/* Деликатная верхняя телеметрия (не отвлекает от 3D-детали) */}
      <div className="pointer-events-none absolute inset-x-4 top-4 flex items-start justify-between gap-3">
        {meta && (
          <div className="num flex flex-col gap-0.5 rounded-[12px] border border-white/[0.08] bg-black/45 px-3 py-1.5 text-[11px] backdrop-blur-md">
            <span className="font-medium text-[#F5F5F7]">{meta.filename}</span>
            <span className="text-[10px] text-[#86868B]">
              {meta.dims.x.toFixed(0)}×{meta.dims.y.toFixed(0)}×{meta.dims.z.toFixed(0)} мм ·{' '}
              {meta.volumeCm3.toFixed(1)} см³
            </span>
          </div>
        )}

        <div className="num hidden items-center gap-2 rounded-full border border-white/[0.08] bg-black/45 px-3 py-1.5 text-[11px] backdrop-blur-md sm:flex">
          <span
            className="inline-block h-2.5 w-2.5 rounded-full ring-1 ring-white/25"
            style={{ backgroundColor: material.colorHex }}
          />
          <span className="font-medium text-[#F5F5F7]">{material.label}</span>
          <span className="text-[#86868B]">
            R {material.roughness.toFixed(2)} · M {material.metalness.toFixed(2)}
          </span>
        </div>
      </div>

      {/* Плавающая нижняя стеклянная док-панель управления */}
      <div
        className="pointer-events-none absolute inset-x-3 bottom-4 flex flex-col items-center gap-2 sm:inset-x-4"
        style={{ touchAction: 'manipulation' }}
      >
        {/* Выдвижная капсула послойного среза с кнопкой Play и слайдером */}
        {sliceOpen && (
          <div className="pointer-events-auto flex w-full max-w-[440px] items-center gap-2.5 rounded-full border border-white/10 bg-black/70 px-2.5 py-1.5 shadow-[0_14px_40px_rgba(0,0,0,0.7)] backdrop-blur-md">
            <button
              type="button"
              onClick={onTogglePlay}
              className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors"
              style={{
                backgroundColor: playing ? '#3B82F6' : 'rgba(255,255,255,0.1)',
                color: '#F5F5F7',
              }}
              aria-label={playing ? 'Пауза симуляции слоёв' : 'Воспроизвести срез слоёв'}
              title={playing ? 'Пауза' : 'Запустить печать по слоям'}
            >
              {playing ? <Pause size={12} /> : <Play size={12} className="translate-x-[0.5px]" />}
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
              className="lp-range flex-1"
              style={{ '--lp-progress': `${sliceProgressPct}%` } as CSSProperties}
            />

            <div className="num shrink-0 pr-1 text-right text-[11px] whitespace-nowrap">
              <span className={currentLayer < totalLayers ? 'text-[#3B82F6]' : 'text-[#F5F5F7]'}>
                {currentLayer}/{totalLayers}
              </span>
              <span className="text-[#86868B]"> · {sliceMm.toFixed(1)} мм</span>
            </div>
          </div>
        )}

        {/* Главная минималистичная капсула-тулбар */}
        <div className="pointer-events-auto inline-flex max-w-full items-center gap-1 rounded-full border border-white/10 bg-black/60 p-1 shadow-[0_14px_44px_rgba(0,0,0,0.72)] backdrop-blur-md">
          <button
            type="button"
            onClick={() => setShowOverhangs((v) => !v)}
            aria-pressed={showOverhangs}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3 text-[12px] font-medium transition-colors"
            style={{
              backgroundColor: showOverhangs ? 'rgba(245, 158, 11, 0.16)' : 'transparent',
              color: showOverhangs ? '#FBBF24' : '#D1D5DB',
            }}
          >
            <TriangleAlert size={13} className="shrink-0" />
            <span>Нависания</span>
            {meta && (
              <span
                className="num hidden text-[11px] sm:inline"
                style={{ color: showOverhangs ? '#FBBF24' : '#86868B' }}
              >
                {meta.overhangPercent.toFixed(1)}%
              </span>
            )}
          </button>

          <span className="h-4 w-px bg-white/10" aria-hidden="true" />

          <button
            type="button"
            onClick={onToggleSliceMode}
            aria-pressed={sliceOpen}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3 text-[12px] font-medium transition-colors"
            style={{
              backgroundColor: sliceOpen ? 'rgba(59, 130, 246, 0.22)' : 'transparent',
              color: sliceOpen ? '#93C5FD' : '#D1D5DB',
            }}
          >
            <Layers size={13} className="shrink-0" />
            <span>Срез слоёв</span>
          </button>

          <span className="h-4 w-px bg-white/10" aria-hidden="true" />

          <button
            type="button"
            onClick={onResetView}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3 text-[12px] font-medium text-[#D1D5DB] transition-colors hover:bg-white/[0.08] hover:text-[#F5F5F7]"
            title="Сбросить ракурс и возобновить вращение"
            aria-label="Сброс вида"
          >
            <RotateCcw size={13} className="shrink-0" />
            <span className="hidden sm:inline">Сброс вида</span>
          </button>
        </div>
      </div>
    </div>
  );
}
