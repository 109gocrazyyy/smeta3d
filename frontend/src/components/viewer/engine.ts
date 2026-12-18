import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { isOverhang, overhangThreshold, type MeshAnalysis } from '../../lib/meshMath';

/**
 * Императивное ядро вьювера на чистом three.js (без React Three Fiber).
 * React-компонент Viewport3D только передаёт сюда состояние.
 *
 * Координаты сцены: Y — высота (Z печати), X — ширина, −Z — глубина (Y печати).
 */

const COLOR_BG = 0x0b0d10;
const COLOR_GRID_MINOR = 0x222834;
const COLOR_GRID_MAJOR = 0x353e4f;
const COLOR_FRAME = 0x3a4150;
const COLOR_FRAME_ERROR = 0xef4444;
const COLOR_BED = 0x0f1216;
const COLOR_ACCENT = 0x3b82f6;
const OVERHANG_MILD = new THREE.Color('#F59E0B');
const OVERHANG_SEVERE = new THREE.Color('#EF4444');
export const DEFAULT_MODEL_COLOR = '#94A3B8';

export interface BuildVolume {
  x: number;
  y: number;
  z: number;
}

export interface ColorOptions {
  baseColor: string;
  showOverhangs: boolean;
  angleDeg: number;
}

function disposeObject(root: THREE.Object3D) {
  root.traverse((obj) => {
    const o = obj as THREE.Mesh | THREE.LineSegments;
    if (o.geometry) o.geometry.dispose();
    const mat = (o as THREE.Mesh).material;
    if (mat) (Array.isArray(mat) ? mat : [mat]).forEach((m) => m.dispose());
  });
}

/** Тёмные филаменты (чёрный и т.п.) осветляем, чтобы деталь читалась на тёмном фоне. */
export function readableModelColor(hex: string | undefined | null): THREE.Color {
  const c = new THREE.Color(DEFAULT_MODEL_COLOR);
  if (hex && /^#?[0-9a-f]{6}$/i.test(hex)) c.set(hex.startsWith('#') ? hex : `#${hex}`);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  if (hsl.l < 0.28) c.setHSL(hsl.h, hsl.s, 0.28);
  return c;
}

export class ViewerEngine {
  private readonly host: HTMLElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly controls: OrbitControls;
  private readonly resizeObserver: ResizeObserver;
  private rafId = 0;
  private needsRender = true;
  private disposed = false;

  private readonly material: THREE.MeshStandardMaterial;
  private readonly slicePlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 1e6);
  private mesh: THREE.Mesh | null = null;
  private analysis: MeshAnalysis | null = null;

  private buildGroup: THREE.Group | null = null;
  private frameMaterial: THREE.LineBasicMaterial | null = null;
  private build: BuildVolume = { x: 220, y: 220, z: 250 };

  private sliceIndicator: THREE.LineLoop | null = null;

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

    this.camera = new THREE.PerspectiveCamera(40, 1, 0.5, 20000);
    this.scene.add(this.camera);

    // Освещение: полусфера + «головной» свет от камеры + слабая подсветка снизу для нависаний
    this.scene.add(new THREE.HemisphereLight(0xe6edf3, 0x1a1d24, 1.4));
    const key = new THREE.DirectionalLight(0xffffff, 1.6);
    key.position.set(0.6, 1, 0.4);
    key.target.position.set(0, 0, -1);
    this.camera.add(key);
    this.camera.add(key.target);
    const fill = new THREE.DirectionalLight(0x9fb0c8, 0.45);
    fill.position.set(-1, -0.6, -0.8);
    this.scene.add(fill);

    this.material = new THREE.MeshStandardMaterial({
      vertexColors: true,
      side: THREE.DoubleSide,
      metalness: 0.05,
      roughness: 0.65,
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

  private loop = () => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.loop);
    const changed = this.controls.update();
    if (changed || this.needsRender) {
      this.needsRender = false;
      this.renderer.render(this.scene, this.camera);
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
    this.renderer.render(this.scene, this.camera);
    this.needsRender = false;
  }

  /** Устанавливает модель. Предыдущая геометрия освобождается. Геометрия становится собственностью движка. */
  setModel(geometry: THREE.BufferGeometry | null, analysis: MeshAnalysis | null) {
    if (this.mesh) {
      this.scene.remove(this.mesh);
      if (this.mesh.geometry !== geometry) this.mesh.geometry.dispose();
      this.mesh = null;
    }
    this.analysis = analysis;
    if (geometry && analysis) {
      const count = geometry.getAttribute('position').count;
      if (!geometry.getAttribute('color')) {
        geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
      }
      this.mesh = new THREE.Mesh(geometry, this.material);
      this.scene.add(this.mesh);
    }
    this.updateSliceIndicator();
    this.invalidate();
  }

  /** Окраска граней через vertexColors: обычные — цвет модели, нависания — от янтарного к красному. */
  updateColors({ baseColor, showOverhangs, angleDeg }: ColorOptions) {
    const mesh = this.mesh;
    const a = this.analysis;
    if (!mesh || !a) return;
    const attr = mesh.geometry.getAttribute('color') as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    const base = readableModelColor(baseColor);
    const thr = overhangThreshold(angleDeg);
    const span = Math.max(1e-6, 1 - thr);
    const tmp = new THREE.Color();

    for (let t = 0; t < a.triangles; t++) {
      let c = base;
      if (showOverhangs && isOverhang(a, t, thr)) {
        const k = Math.min(1, (-a.normalY[t] - thr) / span);
        c = tmp.copy(OVERHANG_MILD).lerp(OVERHANG_SEVERE, 0.35 + 0.65 * k);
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
    const geo = this.mesh?.geometry;
    if (y == null || !geo?.boundingBox) return;
    const bb = geo.boundingBox;
    const m = 3;
    const pts = [
      new THREE.Vector3(bb.min.x - m, y, bb.min.z - m),
      new THREE.Vector3(bb.max.x + m, y, bb.min.z - m),
      new THREE.Vector3(bb.max.x + m, y, bb.max.z + m),
      new THREE.Vector3(bb.min.x - m, y, bb.max.z + m),
    ];
    const line = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(pts),
      new THREE.LineBasicMaterial({ color: COLOR_ACCENT }),
    );
    this.sliceIndicator = line;
    this.scene.add(line);
  }

  /** Сетка стола и каркас рабочей области build_x × build_y × build_z (мм). */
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

    // Плита стола (односторонняя: прозрачна при взгляде снизу, чтобы не перекрывать дно и нависания)
    const bed = new THREE.Mesh(
      new THREE.PlaneGeometry(v.x, v.y),
      new THREE.MeshBasicMaterial({
        color: COLOR_BED,
        side: THREE.FrontSide,
        polygonOffset: true,
        polygonOffsetFactor: 1,
        polygonOffsetUnits: 1,
      }),
    );
    bed.rotation.x = -Math.PI / 2;
    bed.position.y = -0.02;
    g.add(bed);

    // Сетка: 10 мм — тонкая, 50 мм — основная (полупрозрачная, на y = -0.01 без z-fighting с дном модели)
    const minor: number[] = [];
    const major: number[] = [];
    const step = 10;
    const gridY = -0.01;
    for (let x = -hx; x <= hx + 1e-6; x += step) {
      const isMajor = Math.abs(Math.round((x + hx) / step) % 5) === 0;
      (isMajor ? major : minor).push(x, gridY, -hz, x, gridY, hz);
    }
    for (let z = -hz; z <= hz + 1e-6; z += step) {
      const isMajor = Math.abs(Math.round((z + hz) / step) % 5) === 0;
      (isMajor ? major : minor).push(-hx, gridY, z, hx, gridY, z);
    }
    const mkLines = (arr: number[], color: number, opacity: number) => {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
      return new THREE.LineSegments(
        geo,
        new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false }),
      );
    };
    g.add(mkLines(minor, COLOR_GRID_MINOR, 0.45));
    g.add(mkLines(major, COLOR_GRID_MAJOR, 0.65));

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
    const ox = -hx, oz = hz;
    const axis = (dx: number, dy: number, dz: number, color: number) => {
      const geo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(ox, 0.05, oz),
        new THREE.Vector3(ox + dx, 0.05 + dy, oz + dz),
      ]);
      return new THREE.Line(geo, new THREE.LineBasicMaterial({ color, depthTest: false }));
    };
    g.add(axis(L, 0, 0, 0xef4444));
    g.add(axis(0, 0, -L, 0x22c55e));
    g.add(axis(0, L, 0, 0x3b82f6));

    this.buildGroup = g;
    this.scene.add(g);
    this.invalidate();
  }

  setFits(fits: boolean) {
    if (!this.frameMaterial) return;
    this.frameMaterial.color.setHex(fits ? COLOR_FRAME : COLOR_FRAME_ERROR);
    this.invalidate();
  }

  /** Сброс камеры: вписать модель (или стол, если модели нет) в кадр. */
  fitToView() {
    const center = new THREE.Vector3();
    let radius: number;
    const geo = this.mesh?.geometry;
    if (geo?.boundingSphere) {
      center.copy(geo.boundingSphere.center);
      radius = Math.max(geo.boundingSphere.radius, 1);
    } else {
      center.set(0, this.build.z / 4, 0);
      radius = Math.sqrt(this.build.x ** 2 + this.build.y ** 2 + (this.build.z / 2) ** 2) / 2;
    }
    const vFov = THREE.MathUtils.degToRad(this.camera.fov);
    const hFov = 2 * Math.atan(Math.tan(vFov / 2) * this.camera.aspect);
    const fov = Math.min(vFov, hFov);
    const dist = (radius / Math.sin(fov / 2)) * 1.1;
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
    if (this.mesh) {
      this.mesh.geometry.dispose();
      this.scene.remove(this.mesh);
      this.mesh = null;
    }
    this.material.dispose();
    disposeObject(this.scene);
    this.scene.clear();
    this.renderer.renderLists.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }
}
