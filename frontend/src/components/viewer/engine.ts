import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { isOverhang, overhangThreshold, type MeshAnalysis, type PlateBounds, type PlateLayout } from '../../lib/meshMath';

/**
 * Императивное ядро вьювера на чистом three.js (без React Three Fiber).
 * React-компонент Viewport3D только передаёт сюда состояние.
 *
 * Координаты сцены: Y — высота (Z печати), X — ширина, −Z — глубина (Y печати).
 */

const COLOR_BG = 0x0b0d10;
const COLOR_FRAME = 0x3a4150;
const COLOR_FRAME_ERROR = 0xef4444;
const COLOR_ACCENT = 0x3b82f6;
const COLOR_DIM_EXT = 0x64748b;
const COLOR_AXIS_X = 0xef4444;
const COLOR_AXIS_Y = 0x22c55e;
const COLOR_AXIS_Z = 0x3b82f6;

const OVERHANG_MILD = new THREE.Color('#F59E0B');
const OVERHANG_SEVERE = new THREE.Color('#EF4444');
export const DEFAULT_MODEL_COLOR = '#94A3B8';

export interface MaterialPbrPreset {
  roughness: number;
  metalness: number;
}

/** Параметры PBR-материала в зависимости от типа пластика. */
export const MATERIAL_PBR: Record<string, MaterialPbrPreset> = {
  PLA: { roughness: 0.62, metalness: 0.05 },
  PETG: { roughness: 0.24, metalness: 0.08 },
  ABS: { roughness: 0.45, metalness: 0.06 },
  ASA: { roughness: 0.45, metalness: 0.06 },
  TPU: { roughness: 0.78, metalness: 0.02 },
  PA: { roughness: 0.52, metalness: 0.16 },
};

const DEFAULT_PBR: MaterialPbrPreset = MATERIAL_PBR.PLA;

export interface BuildVolume {
  x: number;
  y: number;
  z: number;
}

export interface AppearanceOptions {
  baseColor: string;
  materialType?: string;
  showOverhangs: boolean;
  angleDeg: number;
}

interface DimensionSpriteRef {
  sprite: THREE.Sprite;
  aspect: number;
}

function disposeMaterial(mat: THREE.Material) {
  const m = mat as THREE.MeshStandardMaterial & THREE.MeshBasicMaterial & THREE.SpriteMaterial;
  if (m.map) m.map.dispose();
  if (m.roughnessMap) m.roughnessMap.dispose();
  if (m.metalnessMap) m.metalnessMap.dispose();
  if (m.normalMap) m.normalMap.dispose();
  if (m.bumpMap) m.bumpMap.dispose();
  mat.dispose();
}

function disposeObject(root: THREE.Object3D) {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh | THREE.LineSegments | THREE.Line | THREE.Sprite;
    if ('geometry' in mesh && mesh.geometry) mesh.geometry.dispose();
    if ('material' in mesh && mesh.material) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      mats.forEach(disposeMaterial);
    }
  });
}

/** Тёмные филаменты (чёрный и т.п.) осветляем, чтобы деталь читалась на тёмном фоне. */
export function readableModelColor(hex: string | undefined | null): THREE.Color {
  const c = new THREE.Color(DEFAULT_MODEL_COLOR);
  if (hex && /^#?[0-9a-f]{6}$/i.test(hex)) c.set(hex.startsWith('#') ? hex : `#${hex}`);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  if (hsl.l < 0.24) c.setHSL(hsl.h, hsl.s, 0.24);
  return c;
}

/** Лёгкая процедурная студийная карта окружения для выразительности PBR-материалов (PETG, PA, PLA). */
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

/**
 * Генерирует процедурную текстуру тёмного мелкозернистого PEI-стола с метрической сеткой,
 * контуром рабочей области, делениями и подписями осей X / Y.
 */
function createPeiBedTexture(buildX: number, buildY: number, maxAnisotropy: number): THREE.CanvasTexture {
  const maxDim = 1024;
  const aspect = buildX > 0 && buildY > 0 ? buildX / buildY : 1;
  const width = aspect >= 1 ? maxDim : Math.max(256, Math.round(maxDim * aspect));
  const height = aspect >= 1 ? Math.max(256, Math.round(maxDim / aspect)) : maxDim;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  // 1. Мелкозернистое порошковое PEI-покрытие (детерминированный шум без размытия)
  const img = ctx.createImageData(width, height);
  const data = img.data;
  let seed = 0x5f3759df;
  for (let i = 0; i < data.length; i += 4) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const n = (seed >>> 24) & 0xff;
    // Базовый цвет #11161E с мелкой фактурой и редкими микробликами PEI
    const grain = ((n % 17) - 8) * 0.7;
    const glint = n > 246 ? 11 : 0;
    data[i] = Math.max(8, Math.min(255, Math.round(17 + grain + glint)));
    data[i + 1] = Math.max(10, Math.min(255, Math.round(21 + grain + glint)));
    data[i + 2] = Math.max(14, Math.min(255, Math.round(28 + grain + glint * 1.1)));
    data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);

  const pxX = (mm: number) => (mm / buildX) * width;
  const pxY = (mm: number) => height - (mm / buildY) * height;

  // 2. Метрическая сетка: 10 мм — тонкая, 50 мм — основная
  const step = 10;
  ctx.lineWidth = 1;
  for (let mm = step; mm < buildX - 1e-4; mm += step) {
    const isMajor = Math.round(mm) % 50 === 0;
    const x = Math.round(pxX(mm)) + 0.5;
    ctx.strokeStyle = isMajor ? 'rgba(98, 118, 148, 0.55)' : 'rgba(54, 66, 86, 0.38)';
    ctx.lineWidth = isMajor ? 1.5 : 1;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }
  for (let mm = step; mm < buildY - 1e-4; mm += step) {
    const isMajor = Math.round(mm) % 50 === 0;
    const y = Math.round(pxY(mm)) + 0.5;
    ctx.strokeStyle = isMajor ? 'rgba(98, 118, 148, 0.55)' : 'rgba(54, 66, 86, 0.38)';
    ctx.lineWidth = isMajor ? 1.5 : 1;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }

  // Центральное перекрестие стола
  const cx = Math.round(width / 2) + 0.5;
  const cy = Math.round(height / 2) + 0.5;
  const cross = Math.max(8, Math.min(width, height) * 0.018);
  ctx.strokeStyle = 'rgba(139, 148, 158, 0.55)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(cx - cross, cy);
  ctx.lineTo(cx + cross, cy);
  ctx.moveTo(cx, cy - cross);
  ctx.lineTo(cx, cy + cross);
  ctx.stroke();

  // 3. Чёткий контур границ и угловые метки
  ctx.strokeStyle = '#3B4659';
  ctx.lineWidth = 3;
  ctx.strokeRect(1.5, 1.5, width - 3, height - 3);

  const corner = Math.max(18, Math.min(width, height) * 0.032);
  ctx.strokeStyle = '#64748B';
  ctx.lineWidth = 2.5;
  const corners: Array<[number, number, number, number]> = [
    [4, 4, 1, 1],
    [width - 4, 4, -1, 1],
    [4, height - 4, 1, -1],
    [width - 4, height - 4, -1, -1],
  ];
  for (const [x0, y0, sx, sy] of corners) {
    ctx.beginPath();
    ctx.moveTo(x0 + sx * corner, y0);
    ctx.lineTo(x0, y0);
    ctx.lineTo(x0, y0 + sy * corner);
    ctx.stroke();
  }

  // 4. Метрические подписи каждые 50 мм и маркировка осей X / Y
  const baseFont = Math.max(12, Math.round(Math.min(width, height) * 0.017));
  ctx.font = `600 ${baseFont}px "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace`;
  ctx.fillStyle = 'rgba(139, 148, 158, 0.78)';
  ctx.textBaseline = 'bottom';
  ctx.textAlign = 'center';
  for (let mm = 50; mm < buildX - 20; mm += 50) {
    ctx.fillText(String(mm), pxX(mm), height - 8);
  }
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  for (let mm = 50; mm < buildY - 20; mm += 50) {
    ctx.fillText(String(mm), 9, pxY(mm));
  }

  // Подписи осей X и Y у переднего левого угла (0, 0)
  const axisFont = Math.max(16, Math.round(Math.min(width, height) * 0.025));
  ctx.font = `700 ${axisFont}px "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace`;

  // X → вдоль переднего края
  ctx.fillStyle = '#EF4444';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  ctx.fillText('X →', 16, height - 10);

  // Y ↑ вдоль левого края
  ctx.fillStyle = '#22C55E';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText('Y ↑', 12, 12);

  // Маркировка листа PEI в правом переднем углу
  ctx.font = `600 ${baseFont}px "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace`;
  ctx.fillStyle = 'rgba(139, 148, 158, 0.62)';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'bottom';
  ctx.fillText(`PEI · ${Math.round(buildX)}×${Math.round(buildY)} мм`, width - 14, height - 10);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.min(8, Math.max(1, maxAnisotropy));
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/** Создаёт CAD-спрайт с моноширинной подписью размера в мм. */
function createDimensionLabel(axis: 'X' | 'Y' | 'Z', axisColor: string, valueMm: number): DimensionSpriteRef {
  const text = `${valueMm.toFixed(1)} мм`;
  const w = 256;
  const h = 56;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Строгая CAD-плашка без градиентов и скруглений > 4px
  ctx.fillStyle = '#11141A';
  ctx.fillRect(2, 2, w - 4, h - 4);
  ctx.strokeStyle = '#2A3140';
  ctx.lineWidth = 2;
  ctx.strokeRect(2, 2, w - 4, h - 4);

  // Цветная акцентная полоска слева по цвету оси
  ctx.fillStyle = axisColor;
  ctx.fillRect(2, 2, 6, h - 4);

  ctx.font = '700 24px "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = axisColor;
  ctx.fillText(axis, 20, h / 2 + 1);

  ctx.font = '600 24px "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillStyle = '#E6EDF3';
  ctx.textAlign = 'right';
  ctx.fillText(text, w - 16, h / 2 + 1);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;

  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.renderOrder = 25;
  return { sprite, aspect: w / h };
}

export class ViewerEngine {
  private readonly host: HTMLElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly controls: OrbitControls;
  private readonly resizeObserver: ResizeObserver;
  private readonly envTarget: THREE.WebGLRenderTarget;
  private rafId = 0;
  private needsRender = true;
  private disposed = false;

  private readonly material: THREE.MeshStandardMaterial;
  private readonly slicePlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 1e6);
  private geometry: THREE.BufferGeometry | null = null;
  private modelMesh: THREE.InstancedMesh | null = null;
  private analysis: MeshAnalysis | null = null;
  private layout: PlateLayout | null = null;

  private buildGroup: THREE.Group | null = null;
  private frameMaterial: THREE.LineBasicMaterial | null = null;
  private build: BuildVolume = { x: 220, y: 220, z: 250 };

  private sliceIndicator: THREE.LineLoop | null = null;
  private showDimensions = false;
  private dimensionsGroup: THREE.Group | null = null;
  private dimensionSprites: DimensionSpriteRef[] = [];

  private readonly tmpVec = new THREE.Vector3();

  constructor(host: HTMLElement) {
    this.host = host;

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
    this.renderer = renderer;

    this.envTarget = createStudioEnvTarget(renderer);
    this.scene.environment = this.envTarget.texture;

    this.camera = new THREE.PerspectiveCamera(40, 1, 0.5, 20000);
    this.scene.add(this.camera);

    // Освещение: полусфера + «головной» свет от камеры + контровой + подсветка снизу для контрастных нависаний
    this.scene.add(new THREE.HemisphereLight(0xe6edf3, 0x242a36, 1.35));
    const key = new THREE.DirectionalLight(0xffffff, 1.55);
    key.position.set(0.6, 1, 0.45);
    key.target.position.set(0, 0, -1);
    this.camera.add(key);
    this.camera.add(key.target);

    const rim = new THREE.DirectionalLight(0xbfd4f2, 0.5);
    rim.position.set(-1.2, 0.9, -1.0);
    this.scene.add(rim);

    const fill = new THREE.DirectionalLight(0xd6e4f5, 0.65);
    fill.position.set(-0.8, -1.0, -0.6);
    this.scene.add(fill);

    this.material = new THREE.MeshStandardMaterial({
      vertexColors: true,
      side: THREE.DoubleSide,
      metalness: DEFAULT_PBR.metalness,
      roughness: DEFAULT_PBR.roughness,
      envMapIntensity: 0.5,
      flatShading: false,
      clippingPlanes: [this.slicePlane],
    });

    const controls = new OrbitControls(this.camera, canvas);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.screenSpacePanning = true;
    controls.rotateSpeed = 0.8;
    controls.zoomSpeed = 1.1;
    controls.maxPolarAngle = Math.PI * 0.95;
    controls.addEventListener('change', this.invalidate);
    this.controls = controls;

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(host);
    this.resize();

    this.setBuildVolume(this.build, true);
    this.fitToView();
    this.loop();
  }

  invalidate = () => {
    this.needsRender = true;
  };

  private updateDimensionSpriteScales() {
    if (this.dimensionSprites.length === 0) return;
    const viewportH = Math.max(1, this.host.clientHeight);
    const tanHalfFov = Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2);
    const targetPx = 22;
    for (const item of this.dimensionSprites) {
      item.sprite.getWorldPosition(this.tmpVec);
      const dist = Math.max(1, this.camera.position.distanceTo(this.tmpVec));
      const worldH = (targetPx / viewportH) * 2 * dist * tanHalfFov;
      item.sprite.scale.set(worldH * item.aspect, worldH, 1);
    }
  }

  private renderScene() {
    this.updateDimensionSpriteScales();
    this.renderer.render(this.scene, this.camera);
  }

  private loop = () => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.loop);
    const changed = this.controls.update();
    if (changed || this.needsRender) {
      this.needsRender = false;
      this.renderScene();
    }
  };

  private resize() {
    const w = Math.max(1, this.host.clientWidth);
    const h = Math.max(1, this.host.clientHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    // Рендерим синхронно, чтобы не было «мигания» растянутого кадра
    this.renderScene();
    this.needsRender = false;
  }

  private clearModelMesh() {
    if (this.modelMesh) {
      this.scene.remove(this.modelMesh);
      this.modelMesh.dispose();
      this.modelMesh = null;
    }
  }

  private activeBounds(): PlateBounds | null {
    if (this.layout) return this.layout.bounds;
    const bb = this.geometry?.boundingBox;
    if (!bb) return null;
    return { minX: bb.min.x, maxX: bb.max.x, minZ: bb.min.z, maxZ: bb.max.z, maxY: bb.max.y };
  }

  private rebuildInstances() {
    this.clearModelMesh();
    if (!this.geometry || !this.analysis) {
      this.updateSliceIndicator();
      this.rebuildDimensions();
      this.invalidate();
      return;
    }

    const positions = this.layout?.positions.length ? this.layout.positions : [{ x: 0, z: 0 }];
    const mesh = new THREE.InstancedMesh(this.geometry, this.material, positions.length);
    const mat4 = new THREE.Matrix4();
    for (let i = 0; i < positions.length; i++) {
      mat4.makeTranslation(positions[i].x, 0, positions[i].z);
      mesh.setMatrixAt(i, mat4);
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingBox();
    mesh.computeBoundingSphere();

    this.modelMesh = mesh;
    this.scene.add(mesh);
    this.updateSliceIndicator();
    this.rebuildDimensions();
    this.invalidate();
  }

  /** Устанавливает модель. Предыдущая геометрия освобождается. Геометрия становится собственностью движка. */
  setModel(geometry: THREE.BufferGeometry | null, analysis: MeshAnalysis | null, layout: PlateLayout | null = null) {
    this.clearModelMesh();
    if (this.geometry && this.geometry !== geometry) {
      this.geometry.dispose();
    }
    this.geometry = geometry;
    this.analysis = analysis;
    this.layout = layout;

    if (geometry && analysis) {
      const count = geometry.getAttribute('position').count;
      if (!geometry.getAttribute('color')) {
        geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
      }
    }
    this.rebuildInstances();
  }

  /** Обновляет раскладку тиража на столе (общая геометрия и материал через InstancedMesh). */
  setLayout(layout: PlateLayout | null) {
    this.layout = layout;
    this.rebuildInstances();
  }

  /** Окраска граней и PBR-фактура материала по выбранному филаменту + подсветка нависаний. */
  updateAppearance({ baseColor, materialType, showOverhangs, angleDeg }: AppearanceOptions) {
    const pbr = (materialType && MATERIAL_PBR[materialType]) || DEFAULT_PBR;
    if (this.material.roughness !== pbr.roughness || this.material.metalness !== pbr.metalness) {
      this.material.roughness = pbr.roughness;
      this.material.metalness = pbr.metalness;
      this.material.needsUpdate = true;
    }

    const geo = this.geometry;
    const a = this.analysis;
    if (!geo || !a) {
      this.invalidate();
      return;
    }

    const attr = geo.getAttribute('color') as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    const base = readableModelColor(baseColor);
    const thr = overhangThreshold(angleDeg);
    const span = Math.max(1e-6, 1 - thr);
    const tmp = new THREE.Color();

    for (let t = 0; t < a.triangles; t++) {
      let c = base;
      if (showOverhangs && isOverhang(a, t, thr)) {
        const k = Math.min(1, (-a.normalY[t] - thr) / span);
        c = tmp.copy(OVERHANG_MILD).lerp(OVERHANG_SEVERE, 0.45 + 0.55 * k);
      }
      const o = t * 9;
      for (let v = 0; v < 9; v += 3) {
        arr[o + v] = c.r;
        arr[o + v + 1] = c.g;
        arr[o + v + 2] = c.b;
      }
    }
    attr.needsUpdate = true;
    this.invalidate();
  }

  setWireframe(on: boolean) {
    this.material.wireframe = on;
    this.material.needsUpdate = true;
    this.invalidate();
  }

  /** Включает или выключает 3D CAD-линейку габаритов вокруг модели. */
  setShowDimensions(on: boolean) {
    if (this.showDimensions === on) return;
    this.showDimensions = on;
    this.rebuildDimensions();
    this.invalidate();
  }

  private clearDimensions() {
    if (this.dimensionsGroup) {
      this.scene.remove(this.dimensionsGroup);
      disposeObject(this.dimensionsGroup);
      this.dimensionsGroup = null;
    }
    this.dimensionSprites = [];
  }

  private rebuildDimensions() {
    this.clearDimensions();
    if (!this.showDimensions || !this.geometry || !this.analysis) return;

    const b = this.activeBounds();
    if (!b) return;

    const spanX = Math.max(0, b.maxX - b.minX);
    const spanY = Math.max(0, b.maxZ - b.minZ);
    const spanZ = Math.max(0, b.maxY);
    const maxDim = Math.max(spanX, spanY, spanZ, 10);
    const pad = Math.max(6, Math.min(20, maxDim * 0.14));
    const tick = Math.max(1.6, pad * 0.28);
    const gap = Math.max(1.2, pad * 0.18);
    const yBed = 0.12;

    const group = new THREE.Group();
    const extPts: number[] = [];

    const addLineSegs = (pts: number[], color: number, opacity = 1) => {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      const mat = new THREE.LineBasicMaterial({
        color,
        transparent: opacity < 1,
        opacity,
        depthTest: false,
      });
      const segs = new THREE.LineSegments(geo, mat);
      segs.renderOrder = 15;
      group.add(segs);
    };

    // --- X (ширина): перед моделью ---
    const zDim = b.maxZ + pad;
    extPts.push(
      b.minX, yBed, b.maxZ + gap, b.minX, yBed, zDim + tick,
      b.maxX, yBed, b.maxZ + gap, b.maxX, yBed, zDim + tick,
    );
    addLineSegs(
      [
        b.minX, yBed, zDim, b.maxX, yBed, zDim,
        b.minX, yBed, zDim - tick * 0.65, b.minX, yBed, zDim + tick * 0.65,
        b.maxX, yBed, zDim - tick * 0.65, b.maxX, yBed, zDim + tick * 0.65,
      ],
      COLOR_AXIS_X,
    );
    const lblX = createDimensionLabel('X', '#EF4444', spanX);
    lblX.sprite.position.set((b.minX + b.maxX) / 2, yBed + tick * 0.7, zDim + tick * 1.45);
    group.add(lblX.sprite);
    this.dimensionSprites.push(lblX);

    // --- Y (глубина, вдоль оси Z в Three.js): справа от модели ---
    const xDim = b.maxX + pad;
    extPts.push(
      b.maxX + gap, yBed, b.minZ, xDim + tick, yBed, b.minZ,
      b.maxX + gap, yBed, b.maxZ, xDim + tick, yBed, b.maxZ,
    );
    addLineSegs(
      [
        xDim, yBed, b.minZ, xDim, yBed, b.maxZ,
        xDim - tick * 0.65, yBed, b.minZ, xDim + tick * 0.65, yBed, b.minZ,
        xDim - tick * 0.65, yBed, b.maxZ, xDim + tick * 0.65, yBed, b.maxZ,
      ],
      COLOR_AXIS_Y,
    );
    const lblY = createDimensionLabel('Y', '#22C55E', spanY);
    lblY.sprite.position.set(xDim + tick * 1.5, yBed + tick * 0.7, (b.minZ + b.maxZ) / 2);
    group.add(lblY.sprite);
    this.dimensionSprites.push(lblY);

    // --- Z (высота, вдоль оси Y в Three.js): вертикально слева спереди ---
    const xZDim = b.minX - pad;
    extPts.push(
      b.minX - gap, yBed, b.maxZ, xZDim - tick, yBed, b.maxZ,
      b.minX - gap, b.maxY, b.maxZ, xZDim - tick, b.maxY, b.maxZ,
    );
    addLineSegs(
      [
        xZDim, yBed, b.maxZ, xZDim, b.maxY, b.maxZ,
        xZDim - tick * 0.65, yBed, b.maxZ, xZDim + tick * 0.65, yBed, b.maxZ,
        xZDim - tick * 0.65, b.maxY, b.maxZ, xZDim + tick * 0.65, b.maxY, b.maxZ,
      ],
      COLOR_AXIS_Z,
    );
    const lblZ = createDimensionLabel('Z', '#3B82F6', spanZ);
    lblZ.sprite.position.set(xZDim - tick * 1.5, b.maxY / 2, b.maxZ);
    group.add(lblZ.sprite);
    this.dimensionSprites.push(lblZ);

    // Тонкие выносные линии
    addLineSegs(extPts, COLOR_DIM_EXT, 0.75);

    this.dimensionsGroup = group;
    this.scene.add(group);
  }

  /** Высота плоскости среза (мм) или null — показать модель целиком. */
  setSlice(y: number | null) {
    this.slicePlane.constant = y == null ? 1e6 : y;
    this.updateSliceIndicator(y);
    this.invalidate();
  }

  private updateSliceIndicator(y: number | null = this.slicePlane.constant < 1e5 ? this.slicePlane.constant : null) {
    if (this.sliceIndicator) {
      this.scene.remove(this.sliceIndicator);
      disposeObject(this.sliceIndicator);
      this.sliceIndicator = null;
    }
    const b = this.activeBounds();
    if (y == null || !b) return;
    const m = 3;
    const pts = [
      new THREE.Vector3(b.minX - m, y, b.minZ - m),
      new THREE.Vector3(b.maxX + m, y, b.minZ - m),
      new THREE.Vector3(b.maxX + m, y, b.maxZ + m),
      new THREE.Vector3(b.minX - m, y, b.maxZ + m),
    ];
    const line = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(pts),
      new THREE.LineBasicMaterial({ color: COLOR_ACCENT }),
    );
    this.sliceIndicator = line;
    this.scene.add(line);
  }

  /** Процедурный PEI-стол (строго односторонний — прозрачный снизу) и каркас рабочей области build_x × build_y × build_z (мм). */
  setBuildVolume(v: BuildVolume, force = false) {
    if (!force && v.x === this.build.x && v.y === this.build.y && v.z === this.build.z) return;
    this.build = { ...v };
    if (this.buildGroup) {
      this.scene.remove(this.buildGroup);
      disposeObject(this.buildGroup);
    }
    const g = new THREE.Group();
    const hx = v.x / 2;
    const hz = v.y / 2;

    // Плита PEI-стола (строго side: THREE.FrontSide — на 100% прозрачна при взгляде снизу!)
    const peiTexture = createPeiBedTexture(v.x, v.y, this.renderer.capabilities.getMaxAnisotropy());
    const bed = new THREE.Mesh(
      new THREE.PlaneGeometry(v.x, v.y),
      new THREE.MeshBasicMaterial({
        map: peiTexture,
        side: THREE.FrontSide,
        polygonOffset: true,
        polygonOffsetFactor: 1,
        polygonOffsetUnits: 1,
      }),
    );
    bed.rotation.x = -Math.PI / 2;
    bed.position.y = -0.02;
    g.add(bed);

    // Каркас рабочей области
    const box = new THREE.BoxGeometry(v.x, v.z, v.y);
    const edges = new THREE.EdgesGeometry(box);
    box.dispose();
    this.frameMaterial = new THREE.LineBasicMaterial({ color: COLOR_FRAME });
    const frame = new THREE.LineSegments(edges, this.frameMaterial);
    frame.position.y = v.z / 2;
    g.add(frame);

    // Оси принтера в переднем левом углу: X — красная, Y (глубина) — зелёная, Z (высота) — синяя
    const L = Math.max(10, Math.min(v.x, v.y) * 0.12);
    const ox = -hx;
    const oz = hz;
    const axis = (dx: number, dy: number, dz: number, color: number) => {
      const geo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(ox, 0.05, oz),
        new THREE.Vector3(ox + dx, 0.05 + dy, oz + dz),
      ]);
      return new THREE.Line(geo, new THREE.LineBasicMaterial({ color, depthTest: false }));
    };
    g.add(axis(L, 0, 0, COLOR_AXIS_X));
    g.add(axis(0, 0, -L, COLOR_AXIS_Y));
    g.add(axis(0, L, 0, COLOR_AXIS_Z));

    this.buildGroup = g;
    this.scene.add(g);
    this.invalidate();
  }

  setFits(fits: boolean) {
    if (!this.frameMaterial) return;
    this.frameMaterial.color.setHex(fits ? COLOR_FRAME : COLOR_FRAME_ERROR);
    this.invalidate();
  }

  /** Сброс камеры: вписать модель/группу (или стол, если модели нет) в кадр. */
  fitToView() {
    const center = new THREE.Vector3();
    let radius: number;
    const b = this.activeBounds();
    if (b) {
      const sx = b.maxX - b.minX;
      const sy = b.maxY;
      const sz = b.maxZ - b.minZ;
      center.set((b.minX + b.maxX) / 2, sy / 2, (b.minZ + b.maxZ) / 2);
      radius = Math.max(Math.sqrt(sx * sx + sy * sy + sz * sz) / 2, 1);
    } else {
      center.set(0, this.build.z / 4, 0);
      radius = Math.sqrt(this.build.x ** 2 + this.build.y ** 2 + (this.build.z / 2) ** 2) / 2;
    }
    const vFov = THREE.MathUtils.degToRad(this.camera.fov);
    const hFov = 2 * Math.atan(Math.tan(vFov / 2) * this.camera.aspect);
    const fov = Math.min(vFov, hFov);
    const dist = (radius / Math.sin(fov / 2)) * 1.15;
    const dir = new THREE.Vector3(0.85, 0.7, 1.25).normalize();

    this.camera.position.copy(center).addScaledVector(dir, dist);
    this.camera.near = Math.max(0.05, dist / 200);
    this.camera.far = dist * 50 + Math.max(this.build.x, this.build.y, this.build.z) * 4;
    this.camera.updateProjectionMatrix();
    this.controls.target.copy(center);
    this.controls.minDistance = radius * 0.2;
    this.controls.maxDistance = dist * 12;
    this.controls.update();
    this.invalidate();
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    this.resizeObserver.disconnect();
    this.controls.removeEventListener('change', this.invalidate);
    this.controls.dispose();
    this.clearModelMesh();
    this.clearDimensions();
    if (this.geometry) {
      this.geometry.dispose();
      this.geometry = null;
    }
    this.material.dispose();
    this.scene.environment = null;
    this.envTarget.dispose();
    disposeObject(this.scene);
    this.scene.clear();
    this.renderer.renderLists.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }
}
