// 계산 자동 시험: node simtest.mjs  (화면 없이 기능마다 한 번씩 확인한다. 하나라도 어긋나면 멈춘다.)
import assert from 'node:assert/strict';
import { createSim, STEP, waveComposition } from './sim.js';
import { ITEMS, UNIT, LEVELS, FIELD, WEATHER } from './data.js';

let seed = 7; const rand = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
const make = (li = 0, o = {}) => { const ev = [], s = createSim(li, { rand, emit: (k, d) => ev.push([k, d]), ...o }); s.G.phaseT = 1e9; s.G.wx.dur = 1e9; s.ev = ev; return s; };
const run = (s, sec, stop) => { for (let i = 0; i < sec / STEP; i++) { s.update(STEP); if (stop && stop()) return true; } return false; };
const open = (s) => { for (const k in ITEMS) if (ITEMS[k].tab === 'rd') s.G.items[k].done = true; };
const clear = (s) => { for (const u of s.G.units) u.dead = true; s.update(STEP); };
const T = {
  '모든 유닛이 오류 없이 돌아간다 (맵 4개 × 날씨 6종)'() {
    for (let li = 0; li < LEVELS.length; li++) for (const wk in WEATHER) {
      const s = make(li); s.G.wx.kind = wk; s.G.wx.k = 1; for (const k in UNIT) s.addUnit(k, UNIT[k].side > 0 ? 900 : 1200, rand() * 200 - 100, k === 'pelican' ? { cargo: ['ranger', 'rocket'] } : {});
      run(s, 40); for (const u of s.G.units) assert.ok([u.x, u.y, u.z, u.a, u.ta, u.aim].every(Number.isFinite) && Math.abs(u.z) <= FIELD + 1, `${u.type} 위치`);
    }
  },
  '생산: 돈을 내고, 시간이 지나면 나오고, 취소하면 환불'() {
    const s = make(); const f = s.G.funds; assert.equal(s.order('ranger'), 'ok'); assert.equal(s.order('ranger'), 'ok'); assert.equal(s.G.funds, f - 120); assert.ok(s.cancel('ranger')); assert.equal(s.G.funds, f - 60);
    run(s, 1.5); assert.equal(s.G.units.length, 1); assert.equal(s.order('badger'), 'locked'); s.G.funds = 10; assert.equal(s.order('ranger'), 'poor');
  },
  '연구: 선행 연구와 효과'() {
    const s = make(0, { hacked: true }); assert.equal(s.order('rd_badger'), 'locked'); for (const k of ['rd_rocket', 'rd_fort', 'rd_drill', 'rd_bounty']) assert.equal(s.order(k), 'ok'); run(s, 11);
    assert.ok(s.isOpen('rocket') && s.isOpen('rd_badger')); assert.equal(s.G.hqMax, 250); assert.equal(s.G.hq, 250); assert.equal(s.G.buildMul, 0.7); assert.equal(s.G.bounty, 1.3); assert.equal(s.order('rd_fort'), 'none');
    for (const k in ITEMS) if (ITEMS[k].req) assert.ok(ITEMS[ITEMS[k].req], `${k} 선행 연구`);
  },
  '지뢰: 지나가면 터지고, 옆 지뢰로 번지고, 아군·땅속은 안 밟는다'() {
    const s = make(0, { hacked: true }); open(s); s.strike('mine', { x: 700, z: 0 }); run(s, 3); assert.equal(s.G.mines.length, 5);
    const zs = s.G.mines.map((m) => m.z); assert.ok(Math.max(...zs) - Math.min(...zs) > 120, '띠 모양');
    s.addUnit('ranger', 700, 0).halt = true; s.addUnit('mole', 700, 30); run(s, 2); assert.equal(s.G.mines.length, 5); clear(s);
    const a = s.addUnit('armor', 800, 0); assert.ok(run(s, 8, () => s.G.mines.length < 5)); run(s, 0.1); assert.ok(a.dead || a.hp < a.max);
    s.G.mines.length = 0; s.layMine(500, 0, 1); s.layMine(520, 0, 1); s.layMine(540, 0, 1); run(s, 1); s.explosion(500, s.G.h(500, 0), 0, 30, 10, 0); run(s, 1.5); assert.equal(s.G.mines.length, 0);
  },
  '땅굴: 땅속에서는 무적, 침투조는 적 뒤에서 셋이 나온다'() {
    const s = make(); const e = s.addUnit('grunt', 900, 0); e.halt = true; const b = s.addUnit('burrow', 500, 0); s.explosion(500, b.y, 0, 80, 999, -1); assert.equal(b.hp, b.max);
    assert.ok(run(s, 30, () => b.dead)); const o = s.G.units.filter((u) => u.side > 0); assert.equal(o.length, 3); assert.ok(o[0].x > e.x);
    const p = s.addUnit('burrow', 300, 0); s.setDrop(p, 420, 80); assert.ok(run(s, 10, () => p.dead)); assert.ok(Math.abs(p.x - 420) < 6 && Math.abs(p.z - 80) < 6);
  },
  '적 공병: 전선 뒤로 솟아 지뢰 둘'() { const s = make(); s.addUnit('ranger', 1000, 0).halt = true; const p = s.addUnit('sapper', 1500, 0); assert.ok(p.dig); assert.ok(run(s, 40, () => !p.dig)); assert.ok(p.x < 1000); assert.equal(s.G.mines.filter((m) => m.side < 0).length, 2); },
  '벙커버스터: 가장 튼튼한 적 밑에서 터진다'() { const s = make(); const g = s.addUnit('grunt', 700, 50), v = s.addUnit('heavy', 1100, -60), m = s.addUnit('mole', 300, 0); assert.ok(run(s, 20, () => m.dead)); assert.ok(v.hp < v.max - 300 && g.hp === g.max); },
  '수송 헬기: 지정한 곳에 다섯을 내리고 돌아간다'() { const s = make(); const p = s.addUnit('pelican', -60, 0, { cargo: ['ranger', 'ranger', 'rocket', 'ranger', 'ranger'] }); s.setDrop(p, 800, 60); assert.ok(run(s, 40, () => p.dead)); assert.equal(s.G.units.length, 5); assert.ok(s.ev.every(([k]) => k !== 'death')); },
  '공습 여섯 종이 목표를 때린다'() {
    for (const [k, n] of [['lance', 170 * 0.5], ['hail', 60], ['thunder', 300]]) { const s = make(0, { hacked: true }); open(s); const v = s.addUnit('heavy', 900, 40); v.halt = true; assert.equal(s.strike(k, { x: v.x, z: v.z, unit: k === 'lance' ? v : null }), 'ok'); run(s, 9); assert.ok(v.dead || v.max - v.hp > n, `${k}: ${v.max - v.hp}`); assert.equal(s.strike(k, { x: 1, z: 1 }), 'cool'); }
    const s = make(0, { hacked: true }); open(s); assert.equal(s.strike('falcon'), 'noair'); const a = s.addUnit('scout', 900, 0); assert.equal(s.strike('falcon'), 'ok'); assert.ok(run(s, 9, () => a.dead));
    assert.equal(s.strike('smoke', { x: 600, z: 0 }), 'ok'); run(s, 1.5); assert.equal(s.G.smokes.length, 1); const g = s.addUnit('grunt', 620, 0), r = s.addUnit('ranger', 560, 0); r.halt = true; r.cd = 1e9; run(s, 3); assert.equal(r.hp, r.max, '연막 안의 적은 쏘지 못한다'); run(s, 8); assert.equal(s.G.smokes.length, 0);
  },
  '명령: 정지, 전진, 이동 지점, 대형'() {
    const s = make(); const us = [0, 1, 2, 3].map((i) => s.addUnit('ranger', 300, i * 20)); s.command(us, 'halt'); run(s, 2); assert.ok(us.every((u) => Math.abs(u.x - 300) < 8));
    s.command(us, { x: 520, z: -70 }); run(s, 14); assert.ok(us.every((u) => Math.hypot(u.x - 520, u.z + 70) < 45 && u.halt && !u.order)); s.command(us, { x: 400, z: 0 }); run(s, 8); assert.ok(us.every((u) => u.x < 440), '물러나기'); s.command(us, 'go'); run(s, 3); assert.ok(us.every((u) => u.x > 440));
  },
  '날씨: 낙뢰, 바람에 밀리는 포탄, 사거리'() {
    const s = make(); Object.assign(s.G.wx, { kind: 'storm', k: 1 }); run(s, 30); assert.ok(s.ev.some(([k]) => k === 'bolt'));
    const go = (k) => { const s = make(0, { hacked: true }); open(s); Object.assign(s.G.wx, { kind: k, k: 1, dx: 1, dz: 0 }); s.addUnit('scout', 900, 0); let x = 0; s.G.shots.push({ k: 'bomb', x: 900, y: 300, z: 0, vx: 0, vy: 0, vz: 0, g: 260, t: 0, side: -1, dmg: 1, r: 1 }); const b = s.G.shots[0]; run(s, 5, () => { x = b.x; return b.dead; }); return x - 900; };
    assert.ok(Math.abs(go('clear')) < 1); assert.ok(go('wind') > 20);
    const f = make(); Object.assign(f.G.wx, { kind: 'fog', k: 1 }); const r = f.addUnit('ranger', 500, 0), e = f.addUnit('grunt', 700, 0); r.halt = true; e.dir = 0; run(f, 0.4); assert.ok(!r.target, '안개에서는 200 거리가 보이지 않는다');
  },
  '웨이브: 구성, 격퇴와 증원, 본부 피해와 패배'() {
    assert.equal(waveComposition(10).heavy, 1); assert.equal(waveComposition(4).scout, 0); assert.ok(waveComposition(7).sapper);
    const s = make(); s.G.phaseT = 0.1; run(s, 1); assert.equal(s.G.wave, 1); run(s, 20); assert.equal(s.G.units.filter((u) => u.side < 0).length, 8); clear(s); s.update(STEP); assert.equal(s.G.phase, 'break'); assert.ok(s.ev.some(([k, d]) => k === 'banner' && /격퇴/.test(d.small)));
    const l = make(); l.G.phaseT = 0.1; run(l, 60); assert.ok(l.ev.some(([k, d]) => k === 'banner' && /증원/.test(d.small)));
    const q = make(); q.G.hq = 10; q.addUnit('armor', 60, 0); run(q, 5); assert.ok(q.G.over && q.G.hq === 0 && q.ev.some(([k]) => k === 'over')); const w = make(); w.addUnit('ranger', w.G.L.w - 30, 0); const f = w.G.funds; run(w, 2); assert.ok(w.G.funds >= f + 20);
  },
};
for (const [n, f] of Object.entries(T)) { try { f(); console.log('통과  ' + n); } catch (e) { console.error('실패  ' + n + '\n' + e.stack); process.exit(1); } }
console.log(`\n${Object.keys(T).length}개 모두 통과`);
