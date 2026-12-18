import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { MaterialType } from '../types/api';
import {
  analyzeMesh,
  computeOverhang,
  DEFAULT_OVERHANG_ANGLE_DEG,
  round,
  type MeshDimensions,
} from './meshMath';

export type SampleModelId = 'bracket' | 'enclosure' | 'gear' | 'shroud';

export interface SampleModelMeta {
  id: SampleModelId;
  name: string;
  shortName: string;
  filename: string;
  description: string;
  recommendedMaterial: MaterialType;
  basePrintHours: number;
  defaultInfill: number;
}

export interface SampleModelStats {
  dimensions: MeshDimensions;
  volumeCm3: number;
  triangles: number;
  overhangPercent: number;
}

export interface BuiltSampleModel {
  filename: string;
  geometry: THREE.BufferGeometry;
}

export const SAMPLE_MODELS: readonly SampleModelMeta[] = [
  {
    id: 'bracket',
    name: 'Силовой кронштейн',
    shortName: 'Кронштейн',
    filename: 'power_bracket_m6.stl',
    description: 'Г-образная несущая деталь с крепёжными отверстиями M6, рёбрами жёсткости и консольной аркой (>45°).',
    recommendedMaterial: 'PETG',
    basePrintHours: 3.4,
    defaultInfill: 35,
  },
  {
    id: 'enclosure',
    name: 'Корпус контроллера',
    shortName: 'Корпус',
    filename: 'controller_enclosure_v4.stl',
    description: 'Прямоугольный корпус с полостью, вырезами под USB-C, RJ45, вентиляцию и 4 стойками под винты M3.',
    recommendedMaterial: 'ABS',
    basePrintHours: 4.2,
    defaultInfill: 25,
  },
  {
    id: 'gear',
    name: 'Шестерня редуктора',
    shortName: 'Шестерня',
    filename: 'planetary_gear_z18.stl',
    description: 'Зубчатое колесо Z=18 (m=4) с 6 облегчающими отверстиями, утопленной перепонкой, ступицей и шпоночным пазом.',
    recommendedMaterial: 'PA',
    basePrintHours: 2.6,
    defaultInfill: 50,
  },
  {
    id: 'shroud',
    name: 'Ребристый кожух',
    shortName: 'Кожух',
    filename: 'cooling_shroud_fin16.stl',
    description: 'Высокий цилиндрический кожух охлаждения с 16 продольными рёбрами, усиливающими кольцами и фланцем.',
    recommendedMaterial: 'PLA',
    basePrintHours: 5.1,
    defaultInfill: 20,
  },
] as const;

export function getSampleModelMeta(id: string): SampleModelMeta | undefined {
  return SAMPLE_MODELS.find((m) => m.id === id);
}

// --- базовые 2D-контуры и нормализация ---

function roundedRectShape(w: number, h: number, r: number, cx = 0, cy = 0): THREE.Shape {
  const hw = w / 2;
  const hh = h / 2;
  const rad = Math.min(r, hw - 0.05, hh - 0.05);
  const s = new THREE.Shape();
  s.moveTo(cx - hw + rad, cy - hh);
  s.lineTo(cx + hw - rad, cy - hh);
  s.absarc(cx + hw - rad, cy - hh + rad, rad, -Math.PI / 2, 0, false);
  s.lineTo(cx + hw, cy + hh - rad);
  s.absarc(cx + hw - rad, cy + hh - rad, rad, 0, Math.PI / 2, false);
  s.lineTo(cx - hw + rad, cy + hh);
  s.absarc(cx - hw + rad, cy + hh - rad, rad, Math.PI / 2, Math.PI, false);
  s.lineTo(cx - hw, cy - hh + rad);
  s.absarc(cx - hw + rad, cy - hh + rad, rad, Math.PI, (3 * Math.PI) / 2, false);
  return s;
}

function roundedRectPath(w: number, h: number, r: number, cx = 0, cy = 0): THREE.Path {
  const hw = w / 2;
  const hh = h / 2;
  const rad = Math.min(r, hw - 0.05, hh - 0.05);
  const p = new THREE.Path();
  p.moveTo(cx - hw + rad, cy - hh);
  p.lineTo(cx + hw - rad, cy - hh);
  p.absarc(cx + hw - rad, cy - hh + rad, rad, -Math.PI / 2, 0, false);
  p.lineTo(cx + hw, cy + hh - rad);
  p.absarc(cx + hw - rad, cy + hh - rad, rad, 0, Math.PI / 2, false);
  p.lineTo(cx - hw + rad, cy + hh);
  p.absarc(cx - hw + rad, cy + hh - rad, rad, Math.PI / 2, Math.PI, false);
  p.lineTo(cx - hw, cy - hh + rad);
  p.absarc(cx - hw + rad, cy - hh + rad, rad, Math.PI, (3 * Math.PI) / 2, false);
  return p;
}

function circlePath(cx: number, cy: number, r: number): THREE.Path {
  const p = new THREE.Path();
  p.absarc(cx, cy, r, 0, Math.PI * 2, false);
  return p;
}

function slotPath(cx: number, cy: number, length: number, width: number, vertical = false): THREE.Path {
  const w = vertical ? width : length;
  const h = vertical ? length : width;
  const r = Math.min(w, h) / 2 - 0.02;
  return roundedRectPath(w, h, r, cx, cy);
}

/**
 * Превращает замкнутую BufferGeometry в non-indexed position-only геометрию,
 * применяет матрицу и гарантирует внешнюю ориентацию нормалей (положительный знаковый объём).
 * Освобождает исходную геометрию.
 */
function bakeClosedPart(src: THREE.BufferGeometry, matrix?: THREE.Matrix4): THREE.BufferGeometry {
  const pos = src.getAttribute('position') as THREE.BufferAttribute;
  const index = src.getIndex();
  const count = index ? index.count : pos.count;
  const triCount = Math.floor(count / 3);

  const out = new Float32Array(triCount * 9);
  const v = new THREE.Vector3();
  let w = 0;

  for (let t = 0; t < triCount; t++) {
    for (let k = 0; k < 3; k++) {
      const vi = index ? index.getX(t * 3 + k) : t * 3 + k;
      v.fromBufferAttribute(pos, vi);
      if (matrix) v.applyMatrix4(matrix);
      out[w++] = v.x;
      out[w++] = v.y;
      out[w++] = v.z;
    }
  }
  src.dispose();

  // Проверка знакового объёма: если < 0, разворачиваем обход треугольников для внешних нормалей
  let signedVol6 = 0;
  for (let i = 0; i < out.length; i += 9) {
    const ax = out[i], ay = out[i + 1], az = out[i + 2];
    const bx = out[i + 3], by = out[i + 4], bz = out[i + 5];
    const cx = out[i + 6], cy = out[i + 7], cz = out[i + 8];
    signedVol6 += ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx);
  }
  if (signedVol6 < 0) {
    for (let i = 0; i < out.length; i += 9) {
      const bx = out[i + 3], by = out[i + 4], bz = out[i + 5];
      out[i + 3] = out[i + 6];
      out[i + 4] = out[i + 7];
      out[i + 5] = out[i + 8];
      out[i + 6] = bx;
      out[i + 7] = by;
      out[i + 8] = bz;
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(out, 3));
  return g;
}

/** Объединяет детали, ставит модель на стол (min.y = 0), центрирует X/Z и вычисляет плоские нормали. */
function finalizeParts(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = parts.length === 1 ? parts[0] : mergeGeometries(parts, false);
  if (parts.length > 1) parts.forEach((p) => p.dispose());
  if (!merged) throw new Error('Не удалось объединить геометрию инженерной модели.');

  merged.computeBoundingBox();
  const bb = merged.boundingBox!;
  const cx = (bb.min.x + bb.max.x) / 2;
  const cz = (bb.min.z + bb.max.z) / 2;
  merged.translate(-cx, -bb.min.y, -cz);
  merged.computeVertexNormals();
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

function extrudeUp(
  shape: THREE.Shape,
  height: number,
  yBottom: number,
  bevel = 0.8,
  curveSegments = 32,
): THREE.BufferGeometry {
  const innerDepth = Math.max(0.2, height - bevel * 2);
  const raw = new THREE.ExtrudeGeometry(shape, {
    depth: innerDepth,
    curveSegments,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: bevel > 0 ? 2 : 0,
  });
  const m = new THREE.Matrix4()
    .makeTranslation(0, yBottom + bevel, 0)
    .multiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2));
  return bakeClosedPart(raw, m);
}

// ============================================================================
// 1. СИЛОВОЙ КРОНШТЕЙН (power_bracket_m6.stl)
// ============================================================================
function buildPowerBracket(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  // 1) Горизонтальная опорная плита (72 × 84 × 9 мм) с 4 отверстиями M6 и облегчающим пазом
  const baseShape = roundedRectShape(70, 82, 6);
  baseShape.holes.push(
    circlePath(-23, -29, 3.6),
    circlePath(23, -29, 3.6),
    circlePath(-23, 29, 3.6),
    circlePath(23, 29, 3.6),
    slotPath(0, -10, 22, 11, false),
  );
  parts.push(extrudeUp(baseShape, 9, 0, 1.0, 28));

  // 2) Вертикальная задняя несущая стойка (72 × 63 × 11 мм) с 3 монтажными отверстиями
  const backShape = new THREE.Shape();
  backShape.moveTo(-35.2, 9);
  backShape.lineTo(35.2, 9);
  backShape.lineTo(35.2, 63);
  backShape.lineTo(27.2, 71);
  backShape.lineTo(-27.2, 71);
  backShape.lineTo(-35.2, 63);
  backShape.closePath();
  backShape.holes.push(
    circlePath(-18, 28, 4.6),
    circlePath(18, 28, 4.6),
    circlePath(0, 56, 3.8),
  );
  const backGeo = new THREE.ExtrudeGeometry(backShape, {
    depth: 9.4,
    curveSegments: 28,
    bevelEnabled: true,
    bevelThickness: 0.8,
    bevelSize: 0.8,
    bevelSegments: 2,
  });
  parts.push(bakeClosedPart(backGeo, new THREE.Matrix4().makeTranslation(0, 0, -41.2)));

  // 3) Два боковых ребра жёсткости с треугольно-дуговым вырезом и облегчающими отверстиями
  const ribShape = new THREE.Shape();
  // Ось X профиля -> -Z модели, ось Y профиля -> +Y модели после rotateY(Math.PI/2)
  // Чтобы X_profile = z, сделаем rotateY(-Math.PI/2): (x, y, z) -> (-z, y, x)
  // Построим профиль ребра в координатах (z, y): z от -31 до +31, y от 9 до 66
  ribShape.moveTo(-31, 9);
  ribShape.lineTo(31, 9);
  ribShape.lineTo(31, 17);
  ribShape.lineTo(25, 22);
  ribShape.quadraticCurveTo(2, 34, -18, 65);
  ribShape.lineTo(-31, 65);
  ribShape.closePath();
  ribShape.holes.push(
    circlePath(-14, 24, 5.5),
    circlePath(6, 17, 3.4),
  );

  for (const xStart of [-34.6, 26.8]) {
    const ribRaw = new THREE.ExtrudeGeometry(ribShape, {
      depth: 6.6,
      curveSegments: 28,
      bevelEnabled: true,
      bevelThickness: 0.6,
      bevelSize: 0.6,
      bevelSegments: 2,
    });
    // rotateY(-Math.PI/2): x_new = -z_old, z_new = x_old. Но z_old в [-0.6..7.2],
    // поэтому rotateY(Math.PI/2): x_new = z_old, z_new = -x_old.
    // Чтобы z_new = +x_old, используем rotateY(-Math.PI/2) и сдвигаем по X на xStart + 7.2
    const m = new THREE.Matrix4()
      .makeTranslation(xStart + 7.2, 0, 0)
      .multiply(new THREE.Matrix4().makeRotationY(-Math.PI / 2));
    parts.push(bakeClosedPart(ribRaw, m));
  }

  // 4) Консольная арка-кронштейн с плоским горизонтальным нависанием и сводом арки (>45°)
  const archShape = new THREE.Shape();
  // Координаты (z, y): z от -31 (задняя стенка) до +32 (вылет консоли), y от 28 до 71
  archShape.moveTo(-31, 28);
  archShape.lineTo(-27, 28);
  // Арочный свод радиусом 17 мм с центром в (-10, 28) -> даёт крутое нависание свода
  archShape.absarc(-10, 28, 17, Math.PI, 0, true);
  // Нижняя горизонтальная плоскость консоли на высоте y = 45 (строго 90° нависание!)
  archShape.lineTo(7, 45);
  archShape.lineTo(32, 45);
  archShape.lineTo(32, 62);
  archShape.lineTo(22, 70);
  archShape.lineTo(-31, 70);
  archShape.closePath();

  // Поперечные отверстия под ось и штифт
  archShape.holes.push(
    circlePath(17, 57, 6.2),
    circlePath(-10, 57, 4.2),
  );

  const archRaw = new THREE.ExtrudeGeometry(archShape, {
    depth: 44.2,
    curveSegments: 40,
    bevelEnabled: true,
    bevelThickness: 0.9,
    bevelSize: 0.9,
    bevelSegments: 2,
  });
  // Центрируем арку по X: [-23..+23]
  const archMatrix = new THREE.Matrix4()
    .makeTranslation(22.1, 0, 0)
    .multiply(new THREE.Matrix4().makeRotationY(-Math.PI / 2));
  parts.push(bakeClosedPart(archRaw, archMatrix));

  // 5) Усиленные боковые фланцы-проушины вокруг отверстия оси на носу консоли
  const bossShape = new THREE.Shape();
  bossShape.absarc(17, 57, 10.2, 0, Math.PI * 2, false);
  bossShape.holes.push(circlePath(17, 57, 6.2));
  for (const xPos of [-23.0, 24.6]) {
    const bossRaw = new THREE.ExtrudeGeometry(bossShape, {
      depth: 1.6,
      curveSegments: 32,
      bevelEnabled: true,
      bevelThickness: 0.4,
      bevelSize: 0.4,
      bevelSegments: 1,
    });
    const m = new THREE.Matrix4()
      .makeTranslation(xPos, 0, 0)
      .multiply(new THREE.Matrix4().makeRotationY(-Math.PI / 2));
    parts.push(bakeClosedPart(bossRaw, m));
  }

  return finalizeParts(parts);
}

// ============================================================================
// 2. КОРПУС КОНТРОЛЛЕРА (controller_enclosure_v4.stl)
// ============================================================================
function buildControllerEnclosure(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const W = 114;
  const D = 76;
  const R = 6;
  const T = 3.2; // толщина стенки

  // 1) Дно корпуса (114 × 76 × 3.2 мм)
  const floorShape = roundedRectShape(W - 0.8, D - 0.8, R - 0.4);
  parts.push(extrudeUp(floorShape, 3.2, 0, 0.4, 24));

  // 2) Боковые монтажные ушки с овальными пазами под винты M4
  for (const side of [-1, 1] as const) {
    const tab = roundedRectShape(12, 32, 4);
    tab.holes.push(slotPath(side * 1.4, 0, 8, 4.4, true));
    const raw = new THREE.ExtrudeGeometry(tab, {
      depth: 3.0,
      curveSegments: 20,
      bevelEnabled: true,
      bevelThickness: 0.4,
      bevelSize: 0.4,
      bevelSegments: 1,
    });
    const m = new THREE.Matrix4()
      .makeTranslation(side * (W / 2 + 4.4), 0.4, 0)
      .multiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2));
    parts.push(bakeClosedPart(raw, m));
  }

  // 3) Нижний сплошной пояс стенок (y = 3.2..9.0)
  const lowerWall = roundedRectShape(W, D, R);
  lowerWall.holes.push(roundedRectPath(W - T * 2, D - T * 2, R - T));
  parts.push(extrudeUp(lowerWall, 5.8, 3.2, 0.0, 24));

  // 4) Четыре скруглённые угловые колонны среднего пояса (y = 9.0..30.0)
  const midH = 21.0;
  const cxCorner = W / 2 - R; // 51
  const czCorner = D / 2 - R; // 32
  const rOut = R;
  const rIn = R - T;
  const cornerAngles: Array<{ cx: number; cy: number; a0: number; a1: number }> = [
    { cx: cxCorner, cy: czCorner, a0: 0, a1: Math.PI / 2 },
    { cx: -cxCorner, cy: czCorner, a0: Math.PI / 2, a1: Math.PI },
    { cx: -cxCorner, cy: -czCorner, a0: Math.PI, a1: (3 * Math.PI) / 2 },
    { cx: cxCorner, cy: -czCorner, a0: (3 * Math.PI) / 2, a1: Math.PI * 2 },
  ];
  for (const c of cornerAngles) {
    const s = new THREE.Shape();
    s.absarc(c.cx, c.cy, rOut, c.a0, c.a1, false);
    s.absarc(c.cx, c.cy, rIn, c.a1, c.a0, true);
    s.closePath();
    parts.push(extrudeUp(s, midH, 9.0, 0.0, 16));
  }

  // 5) Передняя стенка (z = +34.8..+38.0, x = -51..+51, y = 9..30) с вырезами USB-C, RJ45, клеммника и 3 LED
  const frontWall = new THREE.Shape();
  frontWall.moveTo(-cxCorner, 9.0);
  frontWall.lineTo(cxCorner, 9.0);
  frontWall.lineTo(cxCorner, 30.0);
  frontWall.lineTo(-cxCorner, 30.0);
  frontWall.closePath();
  frontWall.holes.push(
    slotPath(-37, 16.5, 10.5, 4.6, false),          // USB-C
    roundedRectPath(16, 13.5, 0.9, -15, 18.8),      // Ethernet RJ45
    roundedRectPath(26, 11.5, 1.0, 16, 18.5),       // Клеммник / окно индикации
    circlePath(36, 22.5, 1.7),                      // LED 1
    circlePath(41.5, 22.5, 1.7),                    // LED 2
    circlePath(47, 22.5, 1.7),                      // LED 3
  );
  const frontGeo = new THREE.ExtrudeGeometry(frontWall, { depth: T, curveSegments: 12, bevelEnabled: false });
  parts.push(bakeClosedPart(frontGeo, new THREE.Matrix4().makeTranslation(0, 0, D / 2 - T)));

  // 6) Задняя стенка (z = -38.0..-34.8) с 6 вентиляционными прорезями, DC-разъёмом и кабельным вводом
  const backWall = new THREE.Shape();
  backWall.moveTo(-cxCorner, 9.0);
  backWall.lineTo(cxCorner, 9.0);
  backWall.lineTo(cxCorner, 30.0);
  backWall.lineTo(-cxCorner, 30.0);
  backWall.closePath();
  for (let i = 0; i < 6; i++) {
    backWall.holes.push(slotPath(-38 + i * 8.2, 19.5, 13.5, 3.2, true));
  }
  backWall.holes.push(
    circlePath(21, 19.5, 4.8), // DC-разъём питания
    circlePath(38, 19.5, 6.0), // Гермоввод кабеля PG7
  );
  const backGeo = new THREE.ExtrudeGeometry(backWall, { depth: T, curveSegments: 10, bevelEnabled: false });
  parts.push(bakeClosedPart(backGeo, new THREE.Matrix4().makeTranslation(0, 0, -D / 2)));

  // 7) Левая и правая боковые стенки с вентиляционными прорезями
  const sideWall = new THREE.Shape();
  sideWall.moveTo(-czCorner, 9.0);
  sideWall.lineTo(czCorner, 9.0);
  sideWall.lineTo(czCorner, 30.0);
  sideWall.lineTo(-czCorner, 30.0);
  sideWall.closePath();
  for (let i = 0; i < 5; i++) {
    sideWall.holes.push(slotPath(-18 + i * 9, 19.5, 13.0, 3.0, true));
  }
  for (const xPos of [-W / 2 + T, W / 2]) {
    const sideGeo = new THREE.ExtrudeGeometry(sideWall, { depth: T, curveSegments: 10, bevelEnabled: false });
    const m = new THREE.Matrix4()
      .makeTranslation(xPos, 0, 0)
      .multiply(new THREE.Matrix4().makeRotationY(-Math.PI / 2));
    parts.push(bakeClosedPart(sideGeo, m));
  }

  // 8) Верхний замкнутый пояс со ступенькой под крышку (y = 30.0..36.0)
  const topWall = roundedRectShape(W - 0.8, D - 0.8, R - 0.4);
  topWall.holes.push(roundedRectPath(W - T * 2 + 0.8, D - T * 2 + 0.8, R - T + 0.2));
  parts.push(extrudeUp(topWall, 4.0, 30.0, 0.4, 24));

  const lipRing = roundedRectShape(W - 3.4, D - 3.4, R - 1.7);
  lipRing.holes.push(roundedRectPath(W - T * 2 + 0.4, D - T * 2 + 0.4, R - T + 0.2));
  parts.push(extrudeUp(lipRing, 2.2, 33.8, 0.25, 24));

  // 9) 4 угловые стойки под винты крышки M3 (высокие, y = 3.2..31.5)
  const cornerBossCoords: Array<[number, number]> = [
    [-46.5, -27.5],
    [46.5, -27.5],
    [-46.5, 27.5],
    [46.5, 27.5],
  ];
  for (const [bx, bz] of cornerBossCoords) {
    const boss = new THREE.Shape();
    boss.absarc(bx, -bz, 4.3, 0, Math.PI * 2, false);
    boss.holes.push(circlePath(bx, -bz, 1.65));
    parts.push(extrudeUp(boss, 28.3, 3.2, 0.35, 24));
  }

  // 10) 4 внутренние стойки крепления печатной платы PCB (низкие, y = 3.2..11.2)
  const pcbBossCoords: Array<[number, number]> = [
    [-33, -18],
    [33, -18],
    [-33, 18],
    [33, 18],
  ];
  for (const [bx, bz] of pcbBossCoords) {
    const boss = new THREE.Shape();
    boss.absarc(bx, -bz, 3.6, 0, Math.PI * 2, false);
    boss.holes.push(circlePath(bx, -bz, 1.6));
    parts.push(extrudeUp(boss, 8.0, 3.2, 0.3, 20));
  }

  return finalizeParts(parts);
}

// ============================================================================
// 3. ШЕСТЕРНЯ РЕДУКТОРА (planetary_gear_z18.stl)
// ============================================================================
function buildGearShape(
  teeth: number,
  rootR: number,
  pitchR: number,
  tipR: number,
): THREE.Shape {
  const shape = new THREE.Shape();
  const pitchAngle = (Math.PI * 2) / teeth;

  // Угловые доли на один шаг зуба (эвольвентный профиль)
  const aRootHalf = pitchAngle * 0.14;
  const aBaseHalf = pitchAngle * 0.22;
  const aPitchHalf = pitchAngle * 0.255;
  const aTipHalf = pitchAngle * 0.135;

  const pts: Array<[number, number]> = [];
  for (let i = 0; i < teeth; i++) {
    const c = i * pitchAngle;
    const prevMid = c - pitchAngle * 0.5;
    // Впадина между зубьями (2 точки для гладкого корня)
    pts.push([
      Math.cos(prevMid + aRootHalf * 0.65) * rootR,
      Math.sin(prevMid + aRootHalf * 0.65) * rootR,
    ]);
    // Левая сторона зуба: переход корня -> делительная окружность -> вершина
    pts.push([
      Math.cos(c - aBaseHalf - 0.045) * (rootR + 0.5),
      Math.sin(c - aBaseHalf - 0.045) * (rootR + 0.5),
    ]);
    pts.push([
      Math.cos(c - aPitchHalf) * (rootR + (pitchR - rootR) * 0.55),
      Math.sin(c - aPitchHalf) * (rootR + (pitchR - rootR) * 0.55),
    ]);
    pts.push([
      Math.cos(c - aPitchHalf * 0.92) * pitchR,
      Math.sin(c - aPitchHalf * 0.92) * pitchR,
    ]);
    pts.push([
      Math.cos(c - aTipHalf * 1.28) * (pitchR + (tipR - pitchR) * 0.62),
      Math.sin(c - aTipHalf * 1.28) * (pitchR + (tipR - pitchR) * 0.62),
    ]);
    // Вершина зуба
    pts.push([Math.cos(c - aTipHalf) * tipR, Math.sin(c - aTipHalf) * tipR]);
    pts.push([Math.cos(c + aTipHalf) * tipR, Math.sin(c + aTipHalf) * tipR]);
    // Правая сторона зуба
    pts.push([
      Math.cos(c + aTipHalf * 1.28) * (pitchR + (tipR - pitchR) * 0.62),
      Math.sin(c + aTipHalf * 1.28) * (pitchR + (tipR - pitchR) * 0.62),
    ]);
    pts.push([
      Math.cos(c + aPitchHalf * 0.92) * pitchR,
      Math.sin(c + aPitchHalf * 0.92) * pitchR,
    ]);
    pts.push([
      Math.cos(c + aPitchHalf) * (rootR + (pitchR - rootR) * 0.55),
      Math.sin(c + aPitchHalf) * (rootR + (pitchR - rootR) * 0.55),
    ]);
    pts.push([
      Math.cos(c + aBaseHalf + 0.045) * (rootR + 0.5),
      Math.sin(c + aBaseHalf + 0.045) * (rootR + 0.5),
    ]);
  }

  shape.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    shape.lineTo(pts[i][0], pts[i][1]);
  }
  shape.closePath();
  return shape;
}

function buildKeywayBorePath(shaftR: number, keyWidth: number, keyDepth: number): THREE.Path {
  const hw = keyWidth / 2;
  const alpha = Math.asin(hw / shaftR);
  const ix = Math.sqrt(shaftR * shaftR - hw * hw);
  const kx = shaftR + keyDepth;

  const p = new THREE.Path();
  p.moveTo(ix, -hw);
  p.lineTo(kx, -hw);
  p.lineTo(kx, hw);
  p.lineTo(ix, hw);
  p.absarc(0, 0, shaftR, alpha, Math.PI * 2 - alpha, false);
  p.closePath();
  return p;
}

function buildReducerGear(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  // 1) Внешний зубчатый обод (Z = 18, D_out = 80 мм, H = 18 мм) с фасками
  const rimShape = buildGearShape(18, 30.8, 35.6, 39.4);
  rimShape.holes.push(circlePath(0, 0, 27.2));
  parts.push(extrudeUp(rimShape, 18.0, 0, 0.6, 24));

  // 2) Утопленная перепонка диска (y = 4.0..14.0 мм) с 6 облегчающими отверстиями по кругу
  const webShape = new THREE.Shape();
  webShape.absarc(0, 0, 27.4, 0, Math.PI * 2, false);
  webShape.holes.push(circlePath(0, 0, 14.2));
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI * 2) / 6;
    webShape.holes.push(circlePath(Math.cos(a) * 20.8, Math.sin(a) * 20.8, 4.7));
  }
  parts.push(extrudeUp(webShape, 10.0, 4.0, 0.45, 36));

  // 3) Центральная ступица (y = 0..24 мм) с отверстием Ø14 мм и шпоночным пазом DIN 6885
  const hubShape = new THREE.Shape();
  hubShape.absarc(0, 0, 14.2, 0, Math.PI * 2, false);
  hubShape.holes.push(buildKeywayBorePath(7.0, 4.6, 2.4));
  parts.push(extrudeUp(hubShape, 24.0, 0, 0.6, 40));

  // 4) Верхний ступенчатый буртик ступицы (y = 24..28 мм) с тем же шпоночным пазом
  const collarShape = new THREE.Shape();
  collarShape.absarc(0, 0, 12.2, 0, Math.PI * 2, false);
  collarShape.holes.push(buildKeywayBorePath(7.0, 4.6, 2.4));
  parts.push(extrudeUp(collarShape, 4.2, 23.8, 0.5, 40));

  return finalizeParts(parts);
}

// ============================================================================
// 4. РЕБРИСТЫЙ КОЖУХ ОХЛАЖДЕНИЯ (cooling_shroud_fin16.stl)
// ============================================================================
function buildCoolingShroud(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  // 1) Нижний монтажный фланец (68 × 68 × 8 мм, скруглённые углы R=12) с 4 отверстиями M5 и центральным каналом
  const flangeShape = roundedRectShape(66.8, 66.8, 12);
  flangeShape.holes.push(
    circlePath(0, 0, 18.8),
    circlePath(-23.5, -23.5, 2.9),
    circlePath(23.5, -23.5, 2.9),
    circlePath(-23.5, 23.5, 2.9),
    circlePath(23.5, 23.5, 2.9),
  );
  parts.push(extrudeUp(flangeShape, 8.0, 0, 0.65, 36));

  // 2) Точёный полый цилиндрический корпус с верхним диффузором и буртиком (THREE.LatheGeometry, y = 8..94 мм)
  const lathePts: THREE.Vector2[] = [
    new THREE.Vector2(18.5, 8.0),
    new THREE.Vector2(26.4, 8.0),
    new THREE.Vector2(26.4, 68.0),
    new THREE.Vector2(29.8, 70.6), // верхний фланец-нависание
    new THREE.Vector2(29.8, 76.5),
    new THREE.Vector2(27.8, 77.6),
    new THREE.Vector2(27.8, 80.2),
    new THREE.Vector2(22.8, 91.5), // коническое сопло
    new THREE.Vector2(21.6, 94.0),
    new THREE.Vector2(19.6, 94.0),
    new THREE.Vector2(18.5, 91.6),
    new THREE.Vector2(18.5, 8.0),
  ];
  const barrelRaw = new THREE.LatheGeometry(lathePts, 64);
  parts.push(bakeClosedPart(barrelRaw));

  // 3) 16 продольных радиальных рёбер охлаждения (y = 8..68 мм) с вырезами под кольца жёсткости
  const finShape = new THREE.Shape();
  finShape.moveTo(26.2, 8.0);
  finShape.lineTo(35.0, 8.0);
  finShape.lineTo(35.0, 26.2);
  finShape.lineTo(33.2, 26.2);
  finShape.lineTo(33.2, 29.2);
  finShape.lineTo(35.0, 29.2);
  finShape.lineTo(35.0, 47.2);
  finShape.lineTo(33.2, 47.2);
  finShape.lineTo(33.2, 50.2);
  finShape.lineTo(35.0, 50.2);
  finShape.lineTo(35.0, 59.5);
  finShape.lineTo(26.2, 68.0);
  finShape.closePath();

  const finCount = 16;
  const finDepth = 1.6;
  const finBevel = 0.35;
  for (let i = 0; i < finCount; i++) {
    const angle = (i * Math.PI * 2) / finCount;
    const finRaw = new THREE.ExtrudeGeometry(finShape, {
      depth: finDepth,
      curveSegments: 8,
      bevelEnabled: true,
      bevelThickness: finBevel,
      bevelSize: finBevel,
      bevelSegments: 1,
    });
    const m = new THREE.Matrix4()
      .makeRotationY(angle)
      .multiply(new THREE.Matrix4().makeTranslation(0, 0, -finDepth / 2));
    parts.push(bakeClosedPart(finRaw, m));
  }

  // 4) Два кольцевых бандажа на рёбрах охлаждения (LatheGeometry, y = 26.4..29.0 и y = 47.4..50.0)
  for (const yRing of [26.4, 47.4]) {
    const ringPts: THREE.Vector2[] = [
      new THREE.Vector2(31.6, yRing),
      new THREE.Vector2(34.6, yRing),
      new THREE.Vector2(35.0, yRing + 0.5),
      new THREE.Vector2(35.0, yRing + 2.1),
      new THREE.Vector2(34.6, yRing + 2.6),
      new THREE.Vector2(31.6, yRing + 2.6),
      new THREE.Vector2(31.6, yRing),
    ];
    parts.push(bakeClosedPart(new THREE.LatheGeometry(ringPts, 64)));
  }

  return finalizeParts(parts);
}

/** Строит свежую нормализованную геометрию одной из 4 инженерных моделей (вызывающий обязан освободить geometry.dispose()). */
export function buildSampleModel(id: string): BuiltSampleModel | null {
  const meta = getSampleModelMeta(id);
  if (!meta) return null;

  let geometry: THREE.BufferGeometry;
  switch (meta.id) {
    case 'bracket':
      geometry = buildPowerBracket();
      break;
    case 'enclosure':
      geometry = buildControllerEnclosure();
      break;
    case 'gear':
      geometry = buildReducerGear();
      break;
    case 'shroud':
      geometry = buildCoolingShroud();
      break;
  }

  return { filename: meta.filename, geometry };
}

const statsCache = new Map<SampleModelId, SampleModelStats>();

/** Возвращает точные геометрические метрики модели (кэшируются на сессию, временная геометрия сразу освобождается). */
export function getSampleModelStats(id: SampleModelId): SampleModelStats {
  const cached = statsCache.get(id);
  if (cached) return cached;

  const built = buildSampleModel(id);
  if (!built) {
    return {
      dimensions: { x: 0, y: 0, z: 0 },
      volumeCm3: 0,
      triangles: 0,
      overhangPercent: 0,
    };
  }
  const analysis = analyzeMesh(built.geometry);
  const oh = computeOverhang(analysis, DEFAULT_OVERHANG_ANGLE_DEG);
  built.geometry.dispose();

  const stats: SampleModelStats = {
    dimensions: {
      x: round(analysis.dimensions.x, 2),
      y: round(analysis.dimensions.y, 2),
      z: round(analysis.dimensions.z, 2),
    },
    volumeCm3: round(analysis.volumeCm3, 2),
    triangles: analysis.triangles,
    overhangPercent: round(oh.overhangPercent, 1),
  };
  statsCache.set(id, stats);
  return stats;
}
