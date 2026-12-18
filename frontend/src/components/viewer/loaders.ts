import * as THREE from 'three';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { ThreeMFLoader } from 'three/examples/jsm/loaders/3MFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Загрузчики моделей. На выходе всегда одна non-indexed BufferGeometry только с атрибутами
 * `position` + `normal` (плоские нормали), в системе Y-up, стоящая на столе (min.y = 0),
 * отцентрованная по X и Z. Так расчёты, окраска нависаний и срез работают одинаково
 * для STL, 3MF и тестовой детали.
 */

export const ACCEPTED_EXTENSIONS = ['.stl', '.3mf'] as const;
export const ACCEPT_ATTR = '.stl,.3mf,model/stl,model/3mf,application/vnd.ms-package.3dmanufacturing-3dmodel+xml';
const MAX_FILE_BYTES = 300 * 1024 * 1024;

export interface LoadedModel {
  filename: string;
  geometry: THREE.BufferGeometry;
}

export class ModelLoadError extends Error {}

function extOf(name: string): string {
  const i = name.lastIndexOf('.');
  return i >= 0 ? name.slice(i).toLowerCase() : '';
}

export function isSupportedFile(file: File): boolean {
  return (ACCEPTED_EXTENSIONS as readonly string[]).includes(extOf(file.name));
}

/**
 * Копирует треугольники геометрии в новую position-only геометрию,
 * применяя матрицу. При отрицательном детерминанте (зеркалирование) меняет порядок
 * вершин, чтобы сохранить внешнюю ориентацию граней (важно для знака объёма и нормалей).
 */
function bakeTriangles(src: THREE.BufferGeometry, matrix?: THREE.Matrix4): THREE.BufferGeometry | null {
  const pos = src.getAttribute('position') as THREE.BufferAttribute | THREE.InterleavedBufferAttribute | undefined;
  if (!pos) return null;
  const index = src.getIndex();
  const count = index ? index.count : pos.count;
  const triCount = Math.floor(count / 3);
  if (triCount === 0) return null;

  const flip = matrix ? matrix.determinant() < 0 : false;
  const out = new Float32Array(triCount * 9);
  const v = new THREE.Vector3();
  let w = 0;

  for (let t = 0; t < triCount; t++) {
    const start = w;
    let valid = true;
    for (let k = 0; k < 3; k++) {
      const corner = flip ? [0, 2, 1][k] : k;
      const vi = index ? index.getX(t * 3 + corner) : t * 3 + corner;
      v.fromBufferAttribute(pos, vi);
      if (matrix) v.applyMatrix4(matrix);
      if (!Number.isFinite(v.x) || !Number.isFinite(v.y) || !Number.isFinite(v.z)) valid = false;
      out[w++] = v.x;
      out[w++] = v.y;
      out[w++] = v.z;
    }
    if (!valid) w = start; // отбрасываем битые треугольники
  }
  if (w === 0) return null;

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(w === out.length ? out : out.slice(0, w), 3));
  return g;
}

/**
 * Приводит геометрию к столу печати: Z-up -> Y-up (поворот −90° по X), min.y = 0, центр по X/Z.
 * Освобождает входную геометрию.
 */
export function normalizeGeometry(src: THREE.BufferGeometry, zUp: boolean): THREE.BufferGeometry {
  const g = bakeTriangles(src);
  src.dispose();
  if (!g) throw new ModelLoadError('Файл не содержит треугольников.');

  if (zUp) g.rotateX(-Math.PI / 2);

  g.computeBoundingBox();
  const bb = g.boundingBox!;
  const cx = (bb.min.x + bb.max.x) / 2;
  const cz = (bb.min.z + bb.max.z) / 2;
  g.translate(-cx, -bb.min.y, -cz);

  g.computeVertexNormals(); // для non-indexed — плоские нормали граней
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

function parseSTL(buffer: ArrayBuffer): THREE.BufferGeometry {
  const geometry = new STLLoader().parse(buffer);
  return normalizeGeometry(geometry, true);
}

/** Обходит всю иерархию 3MF и объединяет меши с учётом мировых матриц. */
function parse3MF(buffer: ArrayBuffer): THREE.BufferGeometry {
  const root = new ThreeMFLoader().parse(buffer);
  root.updateMatrixWorld(true);

  const parts: THREE.BufferGeometry[] = [];
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const baked = bakeTriangles(mesh.geometry, mesh.matrixWorld);
    if (baked) parts.push(baked);
    mesh.geometry.dispose();
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) {
      if (!m) continue;
      materials.add(m);
      const map = (m as THREE.MeshStandardMaterial).map;
      if (map) textures.add(map);
    }
  });
  materials.forEach((m) => m.dispose());
  textures.forEach((t) => t.dispose());

  if (parts.length === 0) throw new ModelLoadError('В 3MF-файле не найдено ни одного меша.');

  const merged = parts.length === 1 ? parts[0] : mergeGeometries(parts, false);
  if (parts.length > 1) parts.forEach((p) => p.dispose());
  if (!merged) throw new ModelLoadError('Не удалось объединить геометрию 3MF.');
  return normalizeGeometry(merged, true);
}

/** Загружает .stl / .3mf из File (кнопка или Drag-and-Drop). */
export async function loadModelFile(file: File): Promise<LoadedModel> {
  const ext = extOf(file.name);
  if (!(ACCEPTED_EXTENSIONS as readonly string[]).includes(ext)) {
    throw new ModelLoadError('Неподдерживаемый формат. Допустимы файлы .stl и .3mf.');
  }
  if (file.size === 0) throw new ModelLoadError('Файл пуст.');
  if (file.size > MAX_FILE_BYTES) throw new ModelLoadError('Файл слишком большой (максимум 300 МБ).');

  let buffer: ArrayBuffer;
  try {
    buffer = await file.arrayBuffer();
  } catch {
    throw new ModelLoadError('Не удалось прочитать файл.');
  }

  try {
    const geometry = ext === '.stl' ? parseSTL(buffer) : parse3MF(buffer);
    return { filename: file.name, geometry };
  } catch (e) {
    if (e instanceof ModelLoadError) throw e;
    throw new ModelLoadError(
      ext === '.stl' ? 'Не удалось разобрать STL-файл: файл повреждён.' : 'Не удалось разобрать 3MF-файл: файл повреждён или не является 3MF.',
    );
  }
}

/**
 * Процедурная тестовая деталь «Кронштейн-мост»:
 * корпус с арочным проёмом (свод арки — реальное нависание), горизонтальная полка-консоль
 * (плоское нависание), поперечное монтажное отверстие и фаски по всем рёбрам.
 * Строится сразу в Y-up и проходит через тот же конвейер нормализации.
 */
export function createTestPart(): LoadedModel {
  const W = 30; // полуширина корпуса
  const H = 40; // высота
  const ARCH_R = 17;
  const CH = 5; // верхние фаски профиля

  const s = new THREE.Shape();
  s.moveTo(-W, 0);
  s.lineTo(-ARCH_R, 0);
  s.absarc(0, 0, ARCH_R, Math.PI, 0, true); // свод арки через верх
  s.lineTo(W, 0);
  s.lineTo(W, 24);
  s.lineTo(W + 16, 24); // нижняя плоскость консоли — горизонтальное нависание
  s.lineTo(W + 16, 30);
  s.lineTo(W + 5, 35);
  s.lineTo(W - CH, H);
  s.lineTo(-W + CH, H);
  s.lineTo(-W, H - CH);
  s.lineTo(-W, 0);

  const hole = new THREE.Path();
  hole.absarc(-4, 29, 4.5, 0, Math.PI * 2, false);
  s.holes.push(hole);

  const extruded = new THREE.ExtrudeGeometry(s, {
    depth: 36,
    curveSegments: 48,
    bevelEnabled: true,
    bevelThickness: 1.5,
    bevelSize: 1.5,
    bevelSegments: 1,
  });

  return { filename: 'test_bracket.stl', geometry: normalizeGeometry(extruded, false) };
}
