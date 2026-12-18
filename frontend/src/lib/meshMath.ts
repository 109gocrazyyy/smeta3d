import type { BufferGeometry } from 'three';

/**
 * Точная математика треугольного меша.
 *
 * Соглашение о координатах (после нормализации в loaders.ts):
 *   three.js X  -> X печати (ширина)
 *   three.js Z  -> Y печати (глубина)
 *   three.js Y  -> Z печати (высота над столом, стол = плоскость y = 0)
 * Все величины — в миллиметрах.
 */

/** Полигоны ниже этой высоты считаются лежащими на столе и не являются нависаниями. */
export const BED_CONTACT_EPS_MM = 0.25;
export const DEFAULT_OVERHANG_ANGLE_DEG = 45;

export interface MeshDimensions {
  /** Ширина, мм */
  x: number;
  /** Глубина, мм */
  y: number;
  /** Высота, мм */
  z: number;
}

/**
 * Предрасчёт по треугольникам, не зависящий от критического угла.
 * Позволяет пересчитывать нависания при движении ползунка за O(n) без аллокаций.
 */
export interface MeshAnalysis {
  triangles: number;
  dimensions: MeshDimensions;
  volumeMm3: number;
  volumeCm3: number;
  surfaceAreaMm2: number;
  /** Y-компонента единичной нормали грани (−1 — смотрит строго вниз). */
  normalY: Float32Array;
  /** Площадь грани, мм². */
  area: Float32Array;
  /** Максимальная высота вершины грани, мм. */
  maxY: Float32Array;
}

export interface OverhangResult {
  overhangAreaMm2: number;
  overhangPercent: number;
  overhangTriangles: number;
}

function getPositions(geometry: BufferGeometry): { pos: ArrayLike<number>; index: ArrayLike<number> | null; count: number } {
  const attr = geometry.getAttribute('position');
  if (!attr) throw new Error('Геометрия не содержит вершин.');
  const index = geometry.getIndex();
  const count = index ? index.count : attr.count;
  return { pos: attr.array as ArrayLike<number>, index: index ? (index.array as ArrayLike<number>) : null, count };
}

/** Полный однократный анализ меша (габариты, объём, площадь, данные для нависаний). */
export function analyzeMesh(geometry: BufferGeometry): MeshAnalysis {
  const { pos, index, count } = getPositions(geometry);
  const triangles = Math.floor(count / 3);

  const normalY = new Float32Array(triangles);
  const area = new Float32Array(triangles);
  const maxY = new Float32Array(triangles);

  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxYv = -Infinity, maxZ = -Infinity;
  let signedVolume6 = 0;
  let surface = 0;

  for (let t = 0; t < triangles; t++) {
    const i0 = (index ? index[t * 3] : t * 3) * 3;
    const i1 = (index ? index[t * 3 + 1] : t * 3 + 1) * 3;
    const i2 = (index ? index[t * 3 + 2] : t * 3 + 2) * 3;

    const ax = pos[i0], ay = pos[i0 + 1], az = pos[i0 + 2];
    const bx = pos[i1], by = pos[i1 + 1], bz = pos[i1 + 2];
    const cx = pos[i2], cy = pos[i2 + 1], cz = pos[i2 + 2];

    // Габариты
    if (ax < minX) minX = ax; if (ax > maxX) maxX = ax;
    if (bx < minX) minX = bx; if (bx > maxX) maxX = bx;
    if (cx < minX) minX = cx; if (cx > maxX) maxX = cx;
    if (ay < minY) minY = ay; if (ay > maxYv) maxYv = ay;
    if (by < minY) minY = by; if (by > maxYv) maxYv = by;
    if (cy < minY) minY = cy; if (cy > maxYv) maxYv = cy;
    if (az < minZ) minZ = az; if (az > maxZ) maxZ = az;
    if (bz < minZ) minZ = bz; if (bz > maxZ) maxZ = bz;
    if (cz < minZ) minZ = cz; if (cz > maxZ) maxZ = cz;

    // Ориентированный тетраэдр (0, a, b, c): a · (b × c)
    signedVolume6 += ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx);

    // Нормаль грани (b − a) × (c − a)
    const e1x = bx - ax, e1y = by - ay, e1z = bz - az;
    const e2x = cx - ax, e2y = cy - ay, e2z = cz - az;
    const nx = e1y * e2z - e1z * e2y;
    const ny = e1z * e2x - e1x * e2z;
    const nz = e1x * e2y - e1y * e2x;
    const len = Math.sqrt(nx * nx + ny * ny + nz * nz);

    const a = len * 0.5;
    area[t] = a;
    surface += a;
    normalY[t] = len > 0 ? ny / len : 0;
    maxY[t] = Math.max(ay, by, cy);
  }

  const volumeMm3 = signedVolume6 / 6;
  const empty = triangles === 0;

  return {
    triangles,
    dimensions: empty
      ? { x: 0, y: 0, z: 0 }
      : { x: maxX - minX, y: maxZ - minZ, z: maxYv - minY },
    volumeMm3,
    volumeCm3: Math.abs(volumeMm3) / 1000,
    surfaceAreaMm2: surface,
    normalY,
    area,
    maxY,
  };
}

/**
 * Порог по нормали: грань нависает, если угол её поверхности от вертикали больше `angleDeg`,
 * т.е. нормаль смотрит вниз и −n.y > sin(angle).
 */
export function overhangThreshold(angleDeg: number): number {
  return Math.sin((angleDeg * Math.PI) / 180);
}

/** Является ли треугольник t критическим нависанием (выше стола и круче порога). */
export function isOverhang(analysis: MeshAnalysis, t: number, threshold: number, bedEps = BED_CONTACT_EPS_MM): boolean {
  return analysis.maxY[t] > bedEps && -analysis.normalY[t] > threshold;
}

/** Площадь и процент нависаний для заданного критического угла. */
export function computeOverhang(
  analysis: MeshAnalysis,
  angleDeg = DEFAULT_OVERHANG_ANGLE_DEG,
  bedEps = BED_CONTACT_EPS_MM,
): OverhangResult {
  const thr = overhangThreshold(angleDeg);
  let overhangArea = 0;
  let overhangTriangles = 0;
  for (let t = 0; t < analysis.triangles; t++) {
    if (isOverhang(analysis, t, thr, bedEps)) {
      overhangArea += analysis.area[t];
      overhangTriangles++;
    }
  }
  const total = analysis.surfaceAreaMm2;
  return {
    overhangAreaMm2: overhangArea,
    overhangPercent: total > 0 ? (overhangArea / total) * 100 : 0,
    overhangTriangles,
  };
}

/** Помещается ли деталь в рабочую область принтера (мм). */
export function fitsBuildVolume(d: MeshDimensions, build: { x: number; y: number; z: number }): boolean {
  const eps = 1e-3;
  return d.x <= build.x + eps && d.y <= build.y + eps && d.z <= build.z + eps;
}

/** Зазор между копиями детали на столе при раскладке тиража (мм). */
export const COPY_GAP_MM = 8;

export interface PlateBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  maxY: number;
}

export interface PlateLayout {
  cols: number;
  rows: number;
  copiesPerPlate: number;
  visibleCount: number;
  platesCount: number;
  usedCols: number;
  usedRows: number;
  positions: Array<{ x: number; z: number }>;
  bounds: PlateBounds;
}

/**
 * Рассчитывает сетку раскладки тиража на рабочем столе принтера (`build.x × build.y`)
 * с зазором `gap` мм и центрированием всей группы на столе.
 */
export function computePlateLayout(
  dims: MeshDimensions,
  build: { x: number; y: number; z: number },
  quantity: number,
  gap = COPY_GAP_MM,
): PlateLayout {
  const qty = Math.max(1, Math.floor(quantity || 1));
  const fits = fitsBuildVolume(dims, build);
  const eps = 1e-3;

  if (!fits) {
    return {
      cols: 1,
      rows: 1,
      copiesPerPlate: 1,
      visibleCount: 1,
      platesCount: qty,
      usedCols: 1,
      usedRows: 1,
      positions: [{ x: 0, z: 0 }],
      bounds: {
        minX: -dims.x / 2,
        maxX: dims.x / 2,
        minZ: -dims.y / 2,
        maxZ: dims.y / 2,
        maxY: dims.z,
      },
    };
  }

  const cols = dims.x > 0 ? Math.max(1, Math.floor((build.x + gap + eps) / (dims.x + gap))) : 1;
  const rows = dims.y > 0 ? Math.max(1, Math.floor((build.y + gap + eps) / (dims.y + gap))) : 1;
  const copiesPerPlate = Math.max(1, cols * rows);
  const visibleCount = Math.min(qty, copiesPerPlate);
  const platesCount = Math.ceil(qty / copiesPerPlate);

  let usedCols = Math.min(cols, Math.ceil(Math.sqrt(visibleCount)));
  let usedRows = Math.ceil(visibleCount / usedCols);
  if (usedRows > rows) {
    usedRows = rows;
    usedCols = Math.min(cols, Math.ceil(visibleCount / usedRows));
  }

  const stepX = dims.x + gap;
  const stepZ = dims.y + gap;
  const positions: Array<{ x: number; z: number }> = [];

  let minCX = Infinity;
  let maxCX = -Infinity;
  let minCZ = Infinity;
  let maxCZ = -Infinity;

  for (let i = 0; i < visibleCount; i++) {
    const r = Math.floor(i / usedCols);
    const c = i % usedCols;
    const x = (c - (usedCols - 1) / 2) * stepX;
    const z = (r - (usedRows - 1) / 2) * stepZ;
    positions.push({ x, z });
    if (x < minCX) minCX = x;
    if (x > maxCX) maxCX = x;
    if (z < minCZ) minCZ = z;
    if (z > maxCZ) maxCZ = z;
  }

  return {
    cols,
    rows,
    copiesPerPlate,
    visibleCount,
    platesCount,
    usedCols,
    usedRows,
    positions,
    bounds: {
      minX: minCX - dims.x / 2,
      maxX: maxCX + dims.x / 2,
      minZ: minCZ - dims.y / 2,
      maxZ: maxCZ + dims.y / 2,
      maxY: dims.z,
    },
  };
}

/** Округление для записи в стор/API. */
export function round(v: number, digits = 2): number {
  const k = 10 ** digits;
  return Math.round(v * k) / k;
}
