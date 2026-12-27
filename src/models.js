// ── 3D 모형 ── 외부 파일 없이 도형을 이어 붙여 만든다. 앞쪽이 +X, 바닥이 y = 0, 길이 단위는 계산과 같다.
// 색은 명암(0~1)만 정하고, 편 색(흰색·형광)은 그릴 때 곱한다. 배열을 주면 그 색이 곱해진다.
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const AMBER = [1.6, 0.75, 0.2];
class Kit {
  constructor() { this.g = []; }
  // geo를 [위치, 회전, 크기]로 놓고 색 c를 입힌다
  add(geo, c = 1, p = [0, 0, 0], r = [0, 0, 0], s = [1, 1, 1]) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone(); for (const k of Object.keys(g.attributes)) if (k !== 'position') g.deleteAttribute(k);
    g.applyMatrix4(new T.Matrix4().compose(new T.Vector3(...p), new T.Quaternion().setFromEuler(new T.Euler(...r)), new T.Vector3(...s)));
    const n = g.attributes.position.count, C = new Float32Array(n * 3), [a, b, d] = Array.isArray(c) ? c : [c, c, c];
    for (let i = 0; i < n; i++) { C[i * 3] = a; C[i * 3 + 1] = b; C[i * 3 + 2] = d; }
    g.setAttribute('color', new T.BufferAttribute(C, 3)); this.g.push(g); return this;
  }
  box(w, h, d, x, y, z, c = 1, r) { return this.add(new T.BoxGeometry(w, h, d), c, [x, y, z], r); }
  // 원기둥. 축: 'x' | 'y' | 'z'
  cyl(r1, r2, len, axis, x, y, z, c = 1, n = 10) { return this.add(new T.CylinderGeometry(r1, r2, len, n), c, [x, y, z], axis === 'x' ? [0, 0, -Math.PI / 2] : axis === 'z' ? [Math.PI / 2, 0, 0] : [0, 0, 0]); }
  // 옆모습 다각형을 두께 d로 뽑는다. bevel로 모서리를 깎아 석양이 걸리게 한다.
  side(pts, d, z = 0, c = 1, bevel = 0.8) {
    const g = new T.ExtrudeGeometry(new T.Shape(pts.map(([x, y]) => new T.Vector2(x, y))), { depth: Math.max(0.1, d - bevel * 2), bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 1 });
    return this.add(g, c, [0, 0, z - d / 2 + bevel]);
  }
  mirror(f) { for (const s of [-1, 1]) f(s); return this; }
  done(smooth) { const g = mergeGeometries(this.g); g.computeVertexNormals(); if (smooth) g.userData.smooth = 1; g.computeBoundingSphere(); return g; }
}
const kit = () => new Kit();

function tracked(k, L, H, W, tw) { // 궤도와 바퀴
  k.mirror((s) => {
    k.side([[-L, H * 0.45], [-L + 5, 0], [L - 6, 0], [L, H * 0.55], [L - 4, H], [-L + 3, H]], tw, s * W, 0.2, 0.5);
    for (let i = 0; i < 6; i++) k.cyl(H * 0.3, H * 0.3, 1.2, 'z', -L + 8 + (i * (2 * L - 16)) / 5, H * 0.36, s * (W + tw / 2 + 0.2), 0.55, 8);
    k.box(L * 1.9, 1.2, tw + 1.5, 0, H + 0.8, s * W, 0.8);
  });
}
function truckBase(k, L, wheels) {
  k.box(L * 2 - 4, 3, 13, -1, 9, 0, 0.45); k.mirror((s) => { for (const x of wheels) { k.cyl(5, 5, 4, 'z', x, 5, s * 9.5, 0.16, 12); k.cyl(2.2, 2.2, 4.4, 'z', x, 5, s * 9.6, 0.6, 8); } });
  k.side([[L - 18, 9], [L - 18, 25], [L - 9, 25], [L - 3, 17], [L, 15], [L, 9]], 20, 0, 1); k.box(5, 5, 16.6, L - 5.6, 20.4, 0, 0.12, [0, 0, 0.66]); k.box(5, 5, 20.4, L - 13, 20.5, 0, 0.15);
  k.mirror((s) => k.box(1, 2, 3, L + 0.2, 12.5, s * 6.5, [2.2, 1.7, 1]));
}
function rocketBody(len, r, c = 1, tip = AMBER) { // 미사일: 길이 len, 중심이 원점
  const k = kit(); k.cyl(r, r, len * 0.74, 'x', -len * 0.08, 0, 0, c, 8).add(new T.ConeGeometry(r, len * 0.26, 8), tip, [len * 0.42, 0, 0], [0, 0, -Math.PI / 2]);
  for (let i = 0; i < 4; i++) { const a = (i * Math.PI) / 2 + 0.78; k.box(len * 0.2, r * 1.9, 0.5, -len * 0.36, Math.sin(a) * r * 1.5, Math.cos(a) * r * 1.5, c * 0.7, [-a + Math.PI / 2, 0, 0]); } return k.done();
}
function blades(n, R, w, y = 0) { const k = kit(); for (let i = 0; i < n; i++) k.box(R, 0.5, w, 0, y, 0, 0.35).g[i].applyMatrix4(new T.Matrix4().makeTranslation(R / 2, 0, 0)).applyMatrix4(new T.Matrix4().makeRotationY((i * Math.PI * 2) / n)); k.cyl(1.4, 1.8, 2.4, 'y', 0, y - 0.6, 0, 0.5, 8); return k.done(); }

export function buildModels() {
  const M = {};
  { const k = kit(); tracked(k, 27, 10, 12.5, 7); // 경전차 배저
    k.side([[-24, 5], [-26, 11], [-21, 15.5], [16, 15.5], [28, 9.5], [23, 4]], 19); k.box(9, 1.4, 12, -17, 16, 0, 0.5); k.mirror((s) => k.box(1.2, 2, 2.6, 25.5, 11.4, s * 6, [2, 1.6, 1])); M.badger = k.done();
    M.badgerTurret = kit().side([[-14, 0], [-16, 4], [-10, 8], [7, 8], [14, 3.6], [13, 0]], 18).cyl(3.4, 3.6, 1.6, 'y', -4, 8.6, 3, 0.7).cyl(0.25, 0.25, 15, 'y', -12, 14, -5, 0.4, 4).box(6, 4, 12, -15, 3, 0, 0.75).done();
    M.badgerGun = kit().cyl(1.5, 1.8, 25, 'x', 12.5, 0, 0, 0.9, 8).cyl(2.3, 2.3, 4, 'x', 24, 0, 0, 0.7, 8).box(4, 5, 7, 0, 0, 0, 0.8).done(); }
  { const k = kit(); tracked(k, 36, 13, 17, 9); // 적 중전차: 더 크고 옆 장갑판이 있다
    k.side([[-33, 6], [-35, 15], [-28, 21], [20, 21], [37, 13], [31, 5]], 27).mirror((s) => { for (let i = 0; i < 5; i++) k.box(12, 9, 1.4, -26 + i * 13, 10.5, s * 22.4, 0.85 - (i % 2) * 0.12); }); k.box(12, 1.6, 18, -24, 21.6, 0, 0.4); k.mirror((s) => k.cyl(1.6, 1.6, 9, 'x', -36, 17, s * 8, 0.3, 6)); M.heavy = k.done();
    M.heavyTurret = kit().side([[-20, 0], [-24, 6], [-15, 12], [9, 12], [20, 5], [18, 0]], 26).cyl(4.4, 4.8, 3, 'y', -5, 13, 5, 0.7).box(10, 1.2, 1.4, 1, 16, 5, 0.3).cyl(0.3, 0.3, 20, 'y', -18, 21, -7, 0.4, 4).box(8, 6, 18, -23, 5, 0, 0.7).box(3, 3, 3, 12, 8.5, -8, [2, 0.5, 0.2]).done();
    M.heavyGun = kit().cyl(2.2, 2.7, 33, 'x', 16, 0, 0, 0.9, 8).cyl(3.4, 3.4, 6, 'x', 31, 0, 0, 0.6, 8).box(6, 8, 11, 0, 0, 0, 0.8).done(); }
  { const k = kit(); truckBase(k, 27, [-19, -7, 17]); k.side([[-26, 10], [-25, 26], [6, 26], [8, 10]], 21); for (let i = 0; i < 3; i++) k.box(5, 2.4, 21.6, -20 + i * 9, 20.5, 0, 0.14); k.box(30, 1.2, 15, -10, 26.6, 0, 0.7); M.armor = k.done(); }
  { const k = kit(); truckBase(k, 25, [-17, -6, 16]); k.box(28, 2, 19, -10, 11, 0, 0.7).cyl(7, 8, 5, 'y', -10, 14, 0, 0.6); M.flak = k.done();
    M.flakTurret = kit().side([[-7, 0], [-7, 8], [2, 9], [6, 3], [6, 0]], 13).box(4, 5, 4, -4, 8, 0, 0.6).done(); const g = kit(); g.mirror((s) => { g.cyl(0.9, 1.1, 24, 'x', 12, 0, s * 3.4, 0.7, 6); g.cyl(1.6, 1.6, 3, 'x', 23, 0, s * 3.4, 0.4, 6); }).box(7, 5, 11, -1, 0, 0, 0.85); M.flakGun = g.done(); }
  { const k = kit(); truckBase(k, 32, [-25, -14, 4, 22]); k.box(42, 2, 19, -11, 11, 0, 0.7); M.launcher = k.done();
    const g = kit().box(36, 11, 17, -18, 6, 0, 0.9); for (let i = 0; i < 3; i++) for (const y of [3.4, 8.6]) g.cyl(2.1, 2.1, 1, 'x', 0.3, y, (i - 1) * 5.4, 0.08, 8); M.launcherPod = g.done(); }
  { const k = kit(); // 공격 헬기 호넷
    k.side([[-14, -4], [-15, 3], [-4, 7], [6, 6], [15, 0], [14, -4], [4, -6]], 9).side([[-13, 0], [-38, 1.4], [-38, 3.4], [-13, 4.4]], 4, 0, 0.9, 0.5).side([[-37, 1], [-44, 12], [-40, 12], [-33, 3]], 1.6, 0, 0.9, 0).box(3, 1, 12, -36, 3, 0, 0.8);
    k.side([[4, 1], [5, 5.6], [11, 2.6], [14, -0.4]], 7.4, 0, 0.12, 0.3).box(8, 1.2, 26, -2, -1, 0, 0.8).mirror((s) => { k.cyl(1.9, 1.9, 10, 'x', -1, -3, s * 11, 0.4, 8); k.cyl(0.6, 0.6, 24, 'x', 0, -10, s * 6, 0.4, 5); k.box(0.8, 5, 0.8, 6, -7.4, s * 5.4, 0.4); k.box(0.8, 5, 0.8, -7, -7.4, s * 5.4, 0.4); }).cyl(1, 1, 8, 'x', 14, -6, 0, 0.3, 6).box(4, 4, 4, 0, 8, 0, 0.6); M.hornet = k.done(); }
  { const k = kit(); // 수송 헬기 펠리컨: 회전날개 둘
    k.side([[-30, -8], [-34, 3], [-30, 7], [22, 7], [31, 3], [34, -3], [30, -8]], 17, 0, 1, 1.6).side([[-34, 4], [-38, 20], [-26, 20], [-20, 6]], 7, 0, 0.9, 0.6).side([[18, 6], [20, 13], [28, 13], [30, 4]], 7, 0, 0.9, 0.6).side([[25, 0], [24, 5.4], [30, 2.6], [32.6, 0]], 15, 0, 0.12, 0.3);
    for (let i = 0; i < 4; i++) k.box(4, 3.4, 17.6, -18 + i * 10, 2, 0, 0.16); k.mirror((s) => { k.box(16, 4, 4, -14, -7, s * 9, 0.7); for (const x of [-18, 18]) k.cyl(2.6, 2.6, 2, 'z', x, -10.4, s * 7, 0.18, 8); }); M.pelican = k.done(); }
  { const k = kit(); // 적 정찰기
    k.side([[-24, 1], [-23, 3], [6, 5], [15, 2], [15, -3], [4, -5], [-10, -3]], 7, 0, 1, 1).box(11, 1.2, 62, 2, 4.8, 0, 0.95).box(7, 1, 22, -21, 2.4, 0, 0.9).side([[-24, 2], [-27, 12], [-22, 12], [-16, 3]], 1.2, 0, 0.9, 0).side([[0, 4], [1, 7.6], [7, 7], [10, 4]], 5.4, 0, 0.12, 0.3).mirror((s) => { k.cyl(2, 2, 1.6, 'z', 6, -9, s * 6, 0.2, 8); k.box(0.8, 6, 0.8, 5, -6, s * 4.4, 0.4); }); M.scout = k.done(); }
  { const k = kit(); // 폭격기
    k.side([[-52, 0], [-48, 6], [40, 6], [56, 0], [46, -6], [-40, -5]], 13, 0, 1, 2.4); k.mirror((s) => { const w = new T.Shape([[14, 0], [-14, 72], [-26, 72], [-16, 0]].map(([x, y]) => new T.Vector2(x, y * s))), g = new T.ExtrudeGeometry(w, { depth: 2.4, bevelEnabled: false }); k.add(g, 0.9, [4, 2, 0], [Math.PI / 2, 0, 0]); for (const z of [24, 44]) k.cyl(3.2, 2.6, 16, 'x', 2 - z * 0.36, -2.4, s * z, 0.6, 8); k.box(10, 1.2, 24, -46, 5, s * 12, 0.85); }).side([[-52, 4], [-60, 24], [-50, 24], [-36, 6]], 2, 0, 0.9, 0).side([[34, 4], [38, 8], [44, 7], [49, 3]], 9, 0, 0.12, 0.4); M.bomber = k.done(); }
  M.rotor = blades(4, 27, 2.6); M.rotorBig = blades(3, 34, 3); M.prop = kit().box(1, 21, 1.8, 0, 0, 0, 0.3).cyl(1.5, 1, 3, 'x', 1, 0, 0, 0.5, 6).done(); M.tailRotor = kit().box(9, 1.2, 0.5, 0, 0, 0, 0.35).box(1.2, 9, 0.5, 0, 0, 0, 0.35).done();
  { const k = kit().side([[-20, -6], [-20, 6], [3, 7], [3, -7]], 14, 0, 0.9, 1.4).add(new T.ConeGeometry(8, 16, 9), 0.6, [11, 0, 0], [0, 0, -Math.PI / 2]); for (let i = 0; i < 3; i++) k.cyl(7.4 - i * 2, 7.8 - i * 2, 1.4, 'x', 5 + i * 4, 0, 0, 0.3, 9); k.mirror((s) => { for (let i = 0; i < 3; i++) k.box(3.6, 3.6, 0.8, -15 + i * 6, 1, s * 7.2, AMBER); }); M.burrow = k.done(); }
  { const k = kit().cyl(3.6, 3.6, 24, 'x', -4, 0, 0, 0.95, 10).add(new T.ConeGeometry(4.2, 14, 10), AMBER, [15, 0, 0], [0, 0, -Math.PI / 2]); for (let i = 0; i < 4; i++) { const a = (i * Math.PI) / 2; k.box(7, 7, 0.8, -15, Math.sin(a) * 4.4, Math.cos(a) * 4.4, 0.6, [-a + Math.PI / 2, 0, 0]); } M.mole = k.done(); }
  M.mine = kit().cyl(5.4, 6, 2, 'y', 0, 1, 0, 0.75, 12).cyl(2.6, 3.4, 1.4, 'y', 0, 2.6, 0, 0.5, 10).done(); M.lamp = kit().cyl(1, 1, 1, 'y', 0, 0.5, 0, [2.6, 1.1, 0.25], 6).done();
  M.missile = rocketBody(24, 1.9); M.bigMissile = rocketBody(40, 3); M.shell = kit().cyl(1.3, 1.3, 9, 'x', 0, 0, 0, [2.2, 1.5, 0.8], 6).done();
  M.bomb = kit().add(new T.SphereGeometry(1, 8, 6), 0.8, [0, 0, 0], [0, 0, 0], [6.5, 2.8, 2.8]).box(4, 5, 0.6, -6, 0, 0, 0.5).box(4, 0.6, 5, -6, 0, 0, 0.5).done();
  M.chute = kit().add(new T.SphereGeometry(15, 10, 4, 0, Math.PI * 2, 0, 1.15), 1, [0, 28, 0]).done(); // 낙하산
  M.chunk = kit().add(new T.TetrahedronGeometry(1), 1).done(); M.box = kit().box(1, 1, 1, 0, 0, 0).done();
  // 병사 부품: 팔다리는 y축 방향 길이 1의 막대, 나머지는 실제 크기
  M.limb = kit().cyl(0.42, 0.5, 1, 'y', 0, 0.5, 0, 1, 6).done(); M.torso = kit().side([[-2.4, 0], [-2.9, 5], [-2.2, 10], [2, 10.4], [2.9, 5.5], [2.2, 0]], 7.4, 0, 1, 0.7).box(3, 6.4, 5.4, -4, 6.4, 0, 0.62).box(5.6, 1.4, 7.8, 0, 0.8, 0, 0.4).done();
  M.head = kit().add(new T.IcosahedronGeometry(2.7, 1), 0.86).done(); M.helmet = kit().add(new T.SphereGeometry(3.7, 9, 4, 0, Math.PI * 2, 0, Math.PI * 0.52), 0.95, [-0.2, 0.3, 0]).cyl(4.1, 4.3, 0.7, 'y', -0.2, 0.5, 0, 0.8, 9).done();
  M.cap = kit().cyl(3.5, 3, 2.4, 'y', -0.2, 2.4, 0, 0.9, 8).box(4, 0.7, 5, 3.2, 1.6, 0, 0.55).done(); // 적 보병의 챙 모자
  M.rifle = kit().box(9, 1.7, 1.2, 1, 0, 0, 0.3).box(5, 2.4, 1.1, -5.4, -0.7, 0, 0.42).cyl(0.42, 0.42, 9, 'x', 9.5, 0.3, 0, 0.22, 5).box(1.2, 3.4, 0.9, 1.6, -2, 0, 0.22).done();
  M.tube = kit().cyl(1.9, 1.9, 27, 'x', 0, 0, 0, 0.55, 9).cyl(2.7, 1.9, 4, 'x', 14.4, 0, 0, 0.4, 9).cyl(1.9, 2.8, 4, 'x', -14.4, 0, 0, 0.3, 9).box(1.2, 3.6, 1.2, 2, -2.6, 0, 0.3).done();
  { const k = kit(); // 본부 벙커와 방어선
    k.side([[-46, -14], [-44, 26], [-6, 26], [14, 10], [16, -14]], 84, 0, 0.92, 2.5).side([[-38, 24], [-36, 38], [-16, 38], [-10, 24]], 40, 0, 0.85, 1.6).box(4, 5, 60, 2, 15.6, 0, 0.05, [0, 0, 0.66]).box(3, 4, 30, -12.4, 32, 0, 0.05, [0, 0, 0.4]).box(2, 20, 14, 16, 4, 0, 0.12); k.mirror((s) => { k.box(2, 14, 1.6, 17, 4, s * 8, 0.6); k.box(1, 2, 2, 17.4, 13, s * 8, [2.6, 1.2, 0.4]); k.cyl(6, 6, 34, 'y', -48, 2, s * 46, 0.7, 8); }); k.cyl(0.6, 0.8, 54, 'y', -30, 62, 12, 0.5, 5).cyl(0.35, 0.35, 34, 'y', -24, 52, -14, 0.5, 4).cyl(0.35, 0.35, 26, 'y', -32, 48, -10, 0.5, 4); M.hq = k.done(); }
  { const k = kit(); for (let r = 0; r < 2; r++) for (let i = 0; i < 6 - r; i++) k.add(new T.SphereGeometry(1, 6, 4), 0.72 + ((i * 7 + r * 3) % 4) * 0.06, [r * 0.6, 2.4 + r * 4, (i - (5 - r) / 2) * 9.4], [0, 0, 0], [4.4, 2.9, 5.2]); M.sandbag = k.done(); }
  // 자연물 (맵 색을 곱한다)
  { const k = kit().cyl(1.4, 2.4, 14, 'y', 0, 7, 0, 0.42, 6); for (let i = 0; i < 4; i++) k.add(new T.ConeGeometry(15 - i * 3.2, 21 - i * 1.5, 7), 0.72 + i * 0.13, [0, 20 + i * 11.5, 0], [0, i * 0.7, (i % 2 ? 1 : -1) * 0.04]); M.pine = k.done(); }
  { const k = kit().cyl(1.8, 3, 24, 'y', 0, 12, 0, 0.42, 6); [[0, 37, 0, 15], [-10, 30, 4, 10], [10, 31, -3, 11], [2, 30, 10, 10], [-2, 45, -4, 10]].forEach(([x, y, z, r], i) => k.add(new T.IcosahedronGeometry(r, 1), 0.74 + (i % 3) * 0.13, [x, y, z], [i, i * 2, 0], [1, 0.85, 1])); M.round = k.done(); }
  { const k = kit(), b = (x, y, z, X, Y, Z, r) => { const d = new T.Vector3(X - x, Y - y, Z - z), l = d.length(), q = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), d.normalize()), e = new T.Euler().setFromQuaternion(q); k.add(new T.CylinderGeometry(r * 0.55, r, l, 5), 0.8, [(x + X) / 2, (y + Y) / 2, (z + Z) / 2], [e.x, e.y, e.z]); }; b(0, 0, 0, 2, 30, 1, 2.6); b(2, 30, 1, 0, 46, -2, 1.5); b(1, 18, 0, 13, 32, 5, 1.4); b(2, 26, 1, -11, 40, -4, 1.4); b(13, 32, 5, 17, 43, 4, 0.8); b(-11, 40, -4, -13, 50, -9, 0.8); b(13, 32, 5, 22, 35, 9, 0.7); b(2, 30, 1, 7, 42, 8, 0.9); M.dead = k.done(); }
  { const k = kit(); for (let i = 0; i < 11; i++) { const a = i * 2.4, r = 1 + (i % 4) * 1.5, l = 18 + ((i * 5) % 9), t = 0.12 + (i % 3) * 0.07; k.add(new T.ConeGeometry(0.6, l, 3), 0.8 + (i % 3) * 0.14, [Math.cos(a) * (r + l * t * 0.4), l / 2, Math.sin(a) * (r + l * t * 0.4)], [Math.sin(a) * t, 0, -Math.cos(a) * t]); if (i % 3 === 0) k.cyl(1.2, 1.2, 6, 'y', Math.cos(a) * (r + l * t * 0.8), l - 1, Math.sin(a) * (r + l * t * 0.8), 0.45, 6); } M.reed = k.done(); }
  M.rock = kit().add(new T.DodecahedronGeometry(8, 0), 1, [0, 2, 0], [0.3, 0.6, 0.2], [1.3, 0.75, 1]).add(new T.DodecahedronGeometry(4.5, 0), 0.86, [9, 1, 5], [1, 0.2, 0.5]).done();
  { const g = new T.BufferGeometry(), P = [], C = []; for (let i = 0; i < 5; i++) { const a = i * 1.26, c = Math.cos(a), s = Math.sin(a), h = 5 + ((i * 3) % 4), l = 1.6 + (i % 2); P.push(-s * 0.55, 0, c * 0.55, s * 0.55, 0, -c * 0.55, c * l, h, s * l); C.push(0.55, 0.55, 0.55, 0.55, 0.55, 0.55, 1.1, 1.1, 1.1); } g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('color', new T.Float32BufferAttribute(C, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(P.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); M.grass = g; } // 풀: 위를 보는 법선이라 땅과 같은 밝기
  return M;
}
