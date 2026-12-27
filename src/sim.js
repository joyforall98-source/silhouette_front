// ── 전투 계산 ──
// 화면·소리·입력을 전혀 모르는 순수 계산이다(그래서 simtest.mjs가 화면 없이 돌릴 수 있다).
// 화면에 알릴 일은 emit(종류, 내용)으로 내보내고, 화면은 상태 G를 읽기만 한다.
// 좌표: x = 진격 방향(본부 0 → 적 진영 L.w), z = 앞뒤(-FIELD..FIELD), y = 높이(위가 +). 방향각 a의 앞쪽은 (cos a, sin a) = (x, z).
import { START_CR, BASE_HQ, INCOME, FIELD, LEVELS, ITEMS, UNIT, WEATHER, WX_BIAS } from './data.js';

export const STEP = 1 / 50;
const MINE_MAX = 40, E_MOVE = 1.2; // E_MOVE: 적 이동 속도의 기본 배율(사격 속도에는 붙지 않는다)
const PI2 = Math.PI * 2, clamp = (v, a, b) => (v < a ? a : v > b ? b : v), hyp = Math.hypot;
export const wrapA = (d) => { while (d > Math.PI) d -= PI2; while (d < -Math.PI) d += PI2; return d; };
const prune = (a, keep) => { let j = 0; for (let i = 0; i < a.length; i++) if (keep(a[i])) a[j++] = a[i]; a.length = j; };

// 땅 높이: 원본 지형 단면에 앞뒤 굴곡을 더한 것. 화면의 지형도 같은 함수를 쓴다.
export function groundOf(L) {
  const n = Math.ceil(L.w / 4) + 2, A = new Float32Array(n);
  for (let i = 0; i < n; i++) A[i] = L.alt(i * 4);
  return (x, z) => {
    const f = clamp(x / 4, 0, n - 2), i = f | 0;
    return A[i] + (A[i + 1] - A[i]) * (f - i) + 4.5 * Math.sin(x / 61 + z / 47) + 3.5 * Math.sin(z / 38 - x / 149);
  };
}

export function waveComposition(n) {
  return {
    grunt: 5 + 3 * n + Math.floor((n * n) / 12), armor: n >= 3 ? Math.floor((n - 1) / 2) : 0, flak: n >= 6 ? 1 + Math.floor((n - 6) / 3) : 0,
    launcher: n >= 8 ? 1 + Math.floor((n - 8) / 4) : 0, scout: n >= 5 ? 1 + Math.floor((n - 5) / 3) : 0, sapper: n >= 7 ? 1 + Math.floor((n - 7) / 3) : 0,
    heavy: n % 10 === 0 ? n / 10 : 0,
  };
}

export function createSim(li, { hacked = false, emit = () => {}, rand = Math.random } = {}) {
  const L = LEVELS[li], h = groundOf(L), rnd = (a, b) => a + rand() * (b - a);
  const items = {}; for (const k in ITEMS) items[k] = { q: 0, t: 0, cool: 0, done: false };
  const G = {
    L, li, h, items, hacked, units: [], shots: [], mines: [], smokes: [], flyby: [], queue: [],
    funds: START_CR, hq: BASE_HQ, hqMax: BASE_HQ, kills: 0, built: 0, bounty: 1, buildMul: 1,
    wave: 0, phase: 'break', phaseT: 3, spawnQ: [], waveT: 0, eHp: 1, eSpd: 1, t: 0, over: false, id: 1,
    wx: { kind: 'clear', k: 0, phase: 'hold', t: 0, dur: 45, next: 'clear', dx: 1, dz: 0, boltT: 4 },
    focus: { x: 300, w: 700 }, // 화면이 보고 있는 곳: 낙뢰와 미사일이 이 근처로 들어온다
  };
  G.wx.next = pickWeather('clear');

  // ── 날씨 (양쪽 군대에 똑같이 작용)
  function pickWeather(not) {
    const b = WX_BIAS[li]; let tot = 0; for (const k in b) if (k !== not) tot += b[k];
    let r = rand() * tot; for (const k in b) { if (k === not) continue; r -= b[k]; if (r <= 0) return k; } return 'clear';
  }
  const wx = (key) => (WEATHER[G.wx.kind][key] || 0) * G.wx.k, wxRange = () => 1 - wx('range'), wxAcc = () => 1 - wx('acc'), wxMove = () => 1 - wx('move');
  const wind = () => wx('wind') * 70; // 포탄에 걸리는 가속도의 크기. 방향은 (wx.dx, wx.dz)
  const wxRemain = () => { const w = G.wx; return w.phase === 'hold' ? w.dur - w.t + 5 : w.phase === 'out' ? w.k * 5 : w.dur + (1 - w.k) * 5; };
  function updateWeather(dt) {
    const w = G.wx; w.t += dt;
    if (w.phase === 'hold') { if (w.t >= w.dur) w.phase = 'out'; }
    else if (w.phase === 'out') {
      w.k = Math.max(0, w.k - dt / 5);
      if (w.k <= 0) {
        w.kind = w.next; w.next = pickWeather(w.kind); w.phase = 'in'; w.t = 0; w.dur = rnd(70, 120);
        const a = (rand() < 0.5 ? 0 : Math.PI) + rnd(-0.6, 0.6); w.dx = Math.cos(a); w.dz = Math.sin(a);
        emit('banner', { small: `기상 변화 · ${WEATHER[w.kind].name} · ${WEATHER[w.kind].fx}`, dur: 3.2 });
      }
    } else { w.k = Math.min(1, w.k + dt / 5); if (w.k >= 1) { w.phase = 'hold'; w.t = 0; } }
    if (WEATHER[w.kind].bolt && w.k > 0.5 && (w.boltT -= dt) <= 0) {
      w.boltT = rnd(5, 14);
      const x = clamp(G.focus.x + rnd(-0.5, 0.5) * G.focus.w, 40, L.w - 40), z = rnd(-FIELD, FIELD);
      emit('bolt', { x, y: h(x, z), z }); explosion(x, h(x, z), z, 40, 55, 0); emit('sfx', { k: 'thunder', x, z });
    }
  }

  // ── 유닛
  let laneN = Math.floor(rand() * 50);
  // 아군이 맡는 줄(z). 황금비로 흩어서 몇 기만 있어도 전선이 고르게 퍼진다.
  const nextLane = () => (((++laneN * 0.618034) % 1) * 2 - 1) * FIELD * 0.72;
  function addUnit(type, x, z, o = {}) {
    const d = UNIT[type], side = d.side, hp = side < 0 ? Math.round(d.hp * G.eHp) : d.hp, a = side > 0 ? 0 : Math.PI;
    const u = {
      id: G.id++, type, side, x, z, y: 0, hp, max: hp, air: !!d.air, veh: !!d.veh, dig: !!d.under, r: d.veh ? 22 : 6.5,
      a, ta: a, aim: 0, lane: z, cd: rand() * 0.5, scan: rand() * 0.3, target: null, sight: null, walk: rand() * 10, fireT: 0, recoil: 0, crouch: false,
      halt: false, order: null, off: rand() * 180, alt: 0, state: 'move', st: 0, moving: false, ...o,
    };
    if (u.air) { u.alt = type === 'hornet' ? rnd(100, 125) : type === 'pelican' ? 150 : rnd(160, 190); u.y = h(x, z) + u.alt; } else u.y = h(x, z);
    u.px = u.x; u.py = u.y; u.pz = u.z; u.pa = u.a; u.pta = u.ta;
    G.units.push(u); return u;
  }
  const mid = (u) => u.y + (u.air ? 0 : u.veh ? 11 : 15); // 겨누는 높이
  const dist = (a, b) => hyp(a.x - b.x, a.z - b.z, a.y - b.y);
  const foes = (u, o) => !o.dead && !o.dig && o.side !== u.side;
  const inSmoke = (u) => !u.air && G.smokes.some((s) => hyp(u.x - s.x, u.z - s.z) < s.r);
  const eMove = () => G.eSpd * E_MOVE, eMul = (u) => (u.side < 0 ? eMove() * (inSmoke(u) ? 0.35 : 1) : 1), eRate = (u) => (u.side < 0 ? G.eSpd : 1);
  function findTarget(u, range, wantAir, wantGround, forwardOnly) {
    let b = null, bd = range * wxRange();
    for (const o of G.units) {
      if (!foes(u, o) || (o.air ? !wantAir : !wantGround) || (forwardOnly && (o.x - u.x) * u.side < -40)) continue;
      const d = dist(u, o); if (d < bd) { bd = d; b = o; }
    }
    return b;
  }
  // 주기적으로 목표를 다시 고르고, 사거리 밖이라도 눈에 띄는 적(sight) 쪽 줄로 옮겨 가게 한다.
  function acquire(u, dt, every, range, air, ground, fwd) {
    u.scan -= dt;
    if (u.scan <= 0 || (u.target && u.target.dead)) {
      u.scan = every; u.target = findTarget(u, range, air, ground, fwd);
      u.sight = u.target || (ground ? findTarget(u, Math.max(460, range * 1.6), false, true, true) : null);
    }
    const t = u.target; return t && !t.dead && !t.dig && dist(u, t) <= range * wxRange() ? t : null;
  }
  const hqLoss = (u) => UNIT[u.type].breach;
  function damage(o, amt) {
    if (o.dead) return;
    o.hp -= amt; o.hitT = 0.12;
    if (o.hp > 0) return;
    o.dead = true;
    if (o.side < 0) { G.kills++; const cr = Math.round(UNIT[o.type].reward * G.bounty); G.funds += cr; emit('text', { x: o.x, y: o.y + (o.air ? 14 : 36), z: o.z, s: '+' + cr, c: 'flare' }); }
    emit('death', { u: o });
    if (o.veh || o.air) explosion(o.x, o.y + (o.air ? 0 : 8), o.z, o.air ? 38 : 32, 0, 0, { big: true });
  }
  // inf: 보병에게 주는 피해 배율(대전차 무기는 낮다). side 0은 양쪽 모두 다친다.
  function explosion(x, y, z, r, dmg, side, { big = false, inf = 1 } = {}) {
    emit('boom', { x, y, z, r, big: big || r > 60 });
    if (dmg > 0) {
      for (const o of G.units) {
        if (o.dead || o.dig || o.side === side) continue;
        const d = hyp(o.x - x, o.z - z, (o.air ? o.y : o.y + 10) - y);
        if (d < r) damage(o, dmg * (1 - d / (r * 1.6)) * (o.veh || o.air ? 1 : inf));
      }
      for (const m of G.mines) if (hyp(m.x - x, m.z - z) < r * 0.8) m.fuse = Math.min(m.fuse ?? 0.15, 0.15); // 연쇄 폭발
    }
    emit('sfx', { k: big || r > 60 ? 'boomBig' : 'boom', x, z });
  }
  function fireBullet(u, t, w, mul = 1) {
    const hit = rand() < (t.air ? w.air : w.acc) * wxAcc() * mul, k = u.air ? 16 : 13, s = hit ? 0 : 1;
    emit('shot', {
      side: u.side, hit, veh: t.veh, air: t.air, x: u.x + Math.cos(u.ta) * k, y: u.y + (u.air ? -6 : u.crouch ? 17 : 22), z: u.z + Math.sin(u.ta) * k,
      tx: t.x + s * rnd(-20, 20), ty: mid(t) + s * rnd(-10, 10), tz: t.z + s * rnd(-20, 20),
    });
    if (hit) damage(t, w.dmg * (t.veh ? w.veh || 1 : 1));
    emit('sfx', { k: 'shot', x: u.x, z: u.z });
  }
  const shoot = (o) => { o.t = 0; o.px = o.x; o.py = o.y; o.pz = o.z; G.shots.push(o); return o; };
  // (x,y,z)에서 T초 뒤 (tx,ty,tz)에 닿는 포물선
  const lob = (o, tx, ty, tz, T, g) => shoot({ ...o, vx: (tx - o.x) / T, vz: (tz - o.z) / T, vy: (ty - o.y + 0.5 * g * T * T) / T, g });

  // ── 이동: 땅 위 유닛은 (hx,hz) 쪽으로 몸을 돌리며 걷는다
  function walk(u, dt, spd, hx, hz) {
    const want = Math.atan2(hz, hx); u.a += clamp(wrapA(want - u.a), -(u.veh ? 1.8 : 7) * dt, (u.veh ? 1.8 : 7) * dt);
    spd *= wxMove() * (u.veh ? Math.max(0.15, Math.cos(wrapA(want - u.a))) : 1);
    const dx = u.veh ? Math.cos(u.a) : Math.cos(want), dz = u.veh ? Math.sin(u.a) : Math.sin(want);
    u.x += dx * spd * dt; u.z = clamp(u.z + dz * spd * dt, -FIELD, FIELD); u.walk += dt * spd * 0.32; u.moving = true;
  }
  // 전진: 맡은 줄을 따라가되, 앞에 적이 보이면 그 앞으로 비켜 선다. 적은 본부가 가까워지면 가운데로 모인다.
  function advance(u, dt, spd) {
    const tz = u.sight && !u.sight.dead ? u.sight.z * 0.7 + u.lane * 0.3 : u.side < 0 && u.x < 500 ? u.lane * 0.45 : u.lane;
    walk(u, dt, spd, u.side * 90, clamp(tz - u.z, -70, 70));
  }
  // 이동 명령: 도착하면 그 자리를 지킨다
  function follow(u, dt, spd) {
    const dx = u.order.x - u.x, dz = u.order.z - u.z, d = hyp(dx, dz);
    if (d < (u.veh ? 9 : 4) || (u.order.t += dt) > 90) { u.order = null; u.halt = true; return; }
    walk(u, dt, Math.min(spd, d * 4), dx, dz);
  }
  const go = (u, dt, spd) => { if (u.order) follow(u, dt, spd); else if (!u.halt) advance(u, dt, spd); };
  const aimAt = (u, t, dt, rate) => { // 상체·포탑을 목표로 돌리고, 아직 덜 돌아간 각도를 돌려준다
    const d = wrapA(Math.atan2(t.z - u.z, t.x - u.x) - u.ta); u.ta += clamp(d, -rate * dt, rate * dt);
    u.aim += (Math.atan2(mid(t) - (u.y + (u.veh ? 19 : u.crouch ? 17 : 22)), hyp(t.x - u.x, t.z - u.z)) - u.aim) * Math.min(1, dt * 8); return Math.abs(d);
  };
  const relax = (u, dt, rate) => { u.ta += clamp(wrapA(u.a - u.ta), -rate * dt, rate * dt); u.aim *= 1 - Math.min(1, dt * 4); };

  function rifleman(u, dt) {
    const d = UNIT[u.type], w = d.w, t = acquire(u, dt, 0.3, w.range, true, true, false), spd = d.speed * eMul(u);
    if (t) {
      u.crouch = !u.order; aimAt(u, t, dt, 9);
      if (!(u.side < 0 && inSmoke(u)) && (u.cd -= dt * eRate(u)) <= 0) { u.cd = w.rate * rnd(0.8, 1.3); fireBullet(u, t, w, u.order ? 0.6 : 1); u.fireT = 0.07; }
      if (u.order) follow(u, dt, spd); else u.a += clamp(wrapA(u.ta - u.a), -5 * dt, 5 * dt);
    } else { u.crouch = false; relax(u, dt, 6); go(u, dt, spd); }
  }
  function tank(u, dt) {
    const d = UNIT[u.type], w = d.w, heavy = u.type === 'heavy', t = acquire(u, dt, 0.4, w.range, false, true, true);
    if (t) {
      const left = aimAt(u, t, dt, heavy ? 1.6 : 2.4);
      if (!(u.side < 0 && inSmoke(u))) {
        u.cd -= dt * eRate(u);
        if (u.cd <= 0 && left < 0.08) {
          u.cd = w.rate; const k = heavy ? 44 : 34, c = Math.cos(u.ta), s = Math.sin(u.ta), o = { k: 'tankshell', x: u.x + c * k, y: u.y + (heavy ? 25 : 19), z: u.z + s * k, side: u.side, dmg: w.dmg, r: heavy ? 50 : 48 };
          const e = dist(u, t) * 0.02; lob(o, t.x + rnd(-e, e), mid(t) - 4, t.z + rnd(-e, e), Math.max(0.08, hyp(t.x - o.x, t.z - o.z) / 620), 120);
          emit('muzzle', { x: o.x, y: o.y, z: o.z, big: true, a: u.ta }); u.recoil = 0.25; emit('sfx', { k: 'cannon', x: u.x, z: u.z });
        }
      }
      if (u.order) follow(u, dt, d.speed);
    } else { relax(u, dt, 1.5); go(u, dt, d.speed * eMul(u)); }
  }
  const drift = (u, dt, tz, rate) => { u.z = clamp(u.z + clamp(tz - u.z, -rate * dt, rate * dt), -FIELD, FIELD); };
  const smoothH = (x, z) => Math.max(h(x - 60, z), h(x, z), h(x + 60, z));
  const flyTo = (u, dt, x, z, speed) => { // 땅속·공중 유닛의 직선 이동. 남은 거리를 돌려준다.
    const dx = x - u.x, dz = z - u.z, d = hyp(dx, dz); if (d < 1) return d;
    const s = Math.min(d, speed * dt); u.x += (dx / d) * s; u.z += (dz / d) * s; u.a += clamp(wrapA(Math.atan2(dz, dx) - u.a), -4 * dt, 4 * dt); return d - s;
  };
  const LOGIC = {
    ranger: rifleman, grunt: rifleman, badger: tank, heavy: tank,
    rocket(u, dt) { // 차량을 먼저 노리고, 없으면 보병
      const w = UNIT.rocket.w, R = w.range * wxRange(); u.scan -= dt;
      if (u.scan <= 0 || (u.target && u.target.dead)) {
        u.scan = 0.35; let b = null, bd = R * R; for (const o of G.units) { if (!foes(u, o) || o.air) continue; const d = dist(u, o); if (d <= R && d * d * (o.veh ? 0.4 : 1) < bd) { bd = d * d * (o.veh ? 0.4 : 1); b = o; } }
        u.target = b; u.sight = b || findTarget(u, 460, false, true, true);
      }
      const t = u.target;
      if (t && !t.dead && dist(u, t) <= R) {
        u.crouch = !u.order; const left = aimAt(u, t, dt, 7); u.cd -= dt;
        if (u.cd <= 0 && left < 0.15 && !u.order) {
          u.cd = w.rate; const x = u.x + Math.cos(u.ta) * 12, z = u.z + Math.sin(u.ta) * 12, y = u.y + 20; lob({ k: 'rocket', x, y, z, side: 1, dmg: w.dmg, r: 38 }, t.x, mid(t), t.z, hyp(t.x - x, t.z - z) / 360 + 0.05, 0);
          emit('muzzle', { x: u.x - Math.cos(u.ta) * 12, y, z: u.z - Math.sin(u.ta) * 12, big: true, a: u.ta + Math.PI }); emit('sfx', { k: 'missile', x: u.x, z: u.z });
        }
        if (u.order) follow(u, dt, UNIT.rocket.speed); else u.a += clamp(wrapA(u.ta - u.a), -5 * dt, 5 * dt);
      } else { u.crouch = false; relax(u, dt, 6); go(u, dt, UNIT.rocket.speed); }
    },
    hornet(u, dt) {
      const w = UNIT.hornet.w, t = acquire(u, dt, 0.3, w.range, true, true, true); u.tilt = u.tilt || 0; u.crouch = false;
      if (t) {
        aimAt(u, t, dt, 3.5); u.a = u.ta; u.tilt *= 1 - dt * 3;
        if ((u.cd -= dt) <= 0) { u.cd = w.rate; fireBullet(u, t, w); }
        if ((u.hf = (u.hf || 0) - dt) <= 0 && !t.air) { u.hf = 1.8; const c = Math.cos(u.a), s = Math.sin(u.a); shoot({ k: 'atgm', x: u.x + c * 8, y: u.y - 8, z: u.z + s * 8, vx: c * 120, vy: -40, vz: s * 120, side: 1, dmg: 110, r: 46, target: t }); emit('sfx', { k: 'missile', x: u.x, z: u.z }); }
      }
      if (u.order) { if (flyTo(u, dt, u.order.x, u.order.z, UNIT.hornet.speed) < 6) { u.order = null; u.halt = true; } u.tilt += (0.14 - u.tilt) * dt * 3; }
      else if (!t && !u.halt) { u.x += UNIT.hornet.speed * dt; u.a += clamp(wrapA(-u.a), -2 * dt, 2 * dt); drift(u, dt, u.lane, 30); u.tilt += (0.14 - u.tilt) * dt * 3; }
      else u.tilt *= 1 - dt * 3;
      if (!t) u.ta = u.a;
      u.y += (smoothH(u.x, u.z) + u.alt + Math.sin(G.t * 2 + u.id) * 3 - u.y) * Math.min(1, dt * 2);
    },
    pelican(u, dt) {
      u.alt += ((u.state === 'drop' ? 55 : 150) - u.alt) * Math.min(1, dt * 1.2); u.y += (smoothH(u.x, u.z) + u.alt - u.y) * Math.min(1, dt * 2.5); u.tilt = u.tilt || 0;
      if (u.state === 'move') {
        if (!u.drop) u.drop = { x: frontLine() + 120, z: u.lane };
        const d = hyp(u.drop.x - u.x, u.drop.z - u.z); u.tilt += (Math.min(0.14, d / 900) - u.tilt) * dt * 3;
        if (flyTo(u, dt, u.drop.x, u.drop.z, UNIT.pelican.speed * Math.min(1, d / 80 + 0.25)) < 6) { u.state = 'drop'; u.st = 0; }
      } else if (u.state === 'drop') {
        u.st += dt; u.tilt *= 1 - dt * 3;
        if (u.cargo.length && u.st > 1.2 + (5 - u.cargo.length) * 0.35) { const n = u.cargo.length, x = u.x + rnd(-10, 10), z = clamp(u.z + (n - 3) * 14, -FIELD, FIELD), r = addUnit(u.cargo.shift(), x, z); r.para = Math.max(6, u.y - r.y - 8); G.built++; }
        if (!u.cargo.length && u.st > 3) u.state = 'exit';
      } else { u.tilt += (0.14 - u.tilt) * dt * 3; if (flyTo(u, dt, -200, u.z, UNIT.pelican.speed) < 5 || u.x < -120) u.dead = true; }
    },
    armor(u, dt) { advance(u, dt, UNIT.armor.speed * eMul(u)); },
    flak(u, dt) {
      const w = UNIT.flak.w, t = acquire(u, dt, 0.3, w.range, true, false, false);
      if (t && !inSmoke(u)) {
        aimAt(u, t, dt, 5);
        if ((u.cd -= dt * G.eSpd) <= 0) {
          u.cd = w.rate; const hit = rand() < w.acc * wxAcc(), m = hit ? 0 : 30;
          emit('shot', { aa: true, side: -1, hit, air: true, x: u.x + Math.cos(u.ta) * 12, y: u.y + 30, z: u.z + Math.sin(u.ta) * 12, tx: t.x + rnd(-m, m), ty: t.y + rnd(-m, m) * 0.7, tz: t.z + rnd(-m, m) });
          if (hit) damage(t, w.dmg); emit('sfx', { k: 'aa', x: u.x, z: u.z });
        }
      } else { relax(u, dt, 2); u.aim += (0.6 - u.aim) * dt * 3; advance(u, dt, UNIT.flak.speed * eMul(u)); }
    },
    launcher(u, dt) {
      if (u.state === 'move') {
        u.raise = Math.max(0, (u.raise || 0) - dt);
        if (findTarget(u, 650, false, true, true) && !inSmoke(u)) { u.state = 'raise'; u.st = 0; } else advance(u, dt, UNIT.launcher.speed * eMul(u));
      } else if (u.state === 'raise') { u.st += dt * G.eSpd; u.raise = Math.min(1, u.st / 1.5); if (u.st >= 1.5) { u.state = 'fire'; u.st = 0; u.volley = 3; } }
      else if (u.state === 'fire') {
        u.st += dt;
        if (u.volley > 0 && u.st >= 0.35) {
          u.st = 0; u.volley--; const t = findTarget(u, 700, false, true, true), tx = (t ? t.x : u.x - 450) + rnd(-35, 35), tz = (t ? t.z : u.z) + rnd(-30, 30);
          lob({ k: 'erocket', x: u.x - 8, y: u.y + 30, z: u.z, side: -1, dmg: 60, r: 54 }, tx, h(tx, tz), tz, 1.8, 180); emit('sfx', { k: 'missile', x: u.x, z: u.z });
        }
        if (u.volley <= 0) { u.state = 'reload'; u.st = 0; }
      } else { u.st += dt * G.eSpd; u.raise = Math.max(0, 1 - u.st / 1.2); if (u.st >= 7) u.state = 'move'; }
    },
    scout(u, dt) { // 앞쪽 아군의 줄을 찾아가 폭탄을 떨어뜨린다
      u.x -= UNIT.scout.speed * eMove() * dt; u.y += (smoothH(u.x, u.z) + u.alt - u.y) * Math.min(1, dt * 1.5);
      if ((u.scan -= dt) <= 0) { u.scan = 0.4; let b = null, bd = 700; for (const o of G.units) if (o.side > 0 && !o.air && !o.dig && !o.dead) { const d = u.x - 30 - o.x; if (d > -10 && d + Math.abs(o.z - u.z) < bd) { bd = d + Math.abs(o.z - u.z); b = o; } } u.sight = b; }
      const z0 = u.z; if (u.sight && !u.sight.dead) drift(u, dt, u.sight.z, 60 * eMove()); u.tilt = (u.tilt || 0) + (clamp((u.z - z0) / dt / 80, -0.6, 0.6) - (u.tilt || 0)) * Math.min(1, dt * 4);
      if ((u.cd -= dt) <= 0) for (const o of G.units) if (o.side > 0 && !o.air && !o.dig && !o.dead && Math.abs(o.x - (u.x - 30)) < 25 && Math.abs(o.z - u.z) < 30) { u.cd = 2.2; shoot({ k: 'bomb', x: u.x, y: u.y - 6, z: u.z, vx: -40, vy: 0, vz: 0, g: 260, side: -1, dmg: 45, r: 40 }); break; }
    },
    // 적 땅굴 공병: 전선 뒤로 파고들어 솟아오르며 보급로에 지뢰 둘을 묻고 싸운다
    sapper(u, dt) {
      if (!u.dig) return rifleman(u, dt);
      u.x -= UNIT.sapper.speed * 1.6 * eMove() * dt; u.digging = true;
      if (u.x < Math.max(140, frontLine() - 120 - u.off)) { surface(u, 30); layMine(u.x - 24, u.z - 16, -1); layMine(u.x - 24, u.z + 16, -1); emit('text', { x: u.x, y: u.y + 46, z: u.z, s: '땅굴 침투!', c: 'enemy' }); emit('sfx', { k: 'alarm', x: u.x, z: u.z }); }
    },
    // 땅굴 침투조: 적 전열 뒤를 따라가되 되돌아가지 않는다. 직접 지정한 지점(dropSet)이 있으면 그곳이 우선.
    burrow(u, dt) {
      if (!u.dropSet) u.drop = { x: Math.max(u.x, Math.min(L.w - 150, enemyFront() + 160)), z: u.lane };
      if (hyp(u.drop.x - u.x, u.drop.z - u.z) > 4) { if (!u.halt) { flyTo(u, dt, u.drop.x, u.drop.z, UNIT.burrow.speed); u.digging = true; } return; }
      surface(u, 60); u.dead = true;
      for (const [k, o] of [['ranger', -14], ['rocket', 0], ['ranger', 14]]) { addUnit(k, u.x, clamp(u.z + o, -FIELD, FIELD)); G.built++; }
    },
    // 벙커버스터: 가장 튼튼한 적 하나를 끝까지 쫓아가 바로 밑에서 터진다
    mole(u, dt) {
      if (!u.target || u.target.dead || u.target.dig) {
        let b = null, bs = 0, bd = 1e9; for (const o of G.units) { if (!foes(u, o) || o.air) continue; const s = o.max * (o.veh ? 3 : 1), d = dist(u, o); if (s > bs || (s === bs && d < bd)) { bs = s; bd = d; b = o; } } u.target = b;
      }
      const t = u.target; if (!t) return;
      if (hyp(t.x - u.x, t.z - u.z) > 7) { if (!u.halt) { flyTo(u, dt, t.x, t.z, UNIT.mole.speed); u.digging = true; } }
      else { u.dead = true; explosion(t.x, h(t.x, t.z) + 4, t.z, 58, 400, 1, { big: true, inf: 0.5 }); emit('debris', { x: t.x, y: h(t.x, t.z) + 4, z: t.z, n: 16 }); }
    },
  };
  function surface(u, dmg) { u.dig = false; u.y = h(u.x, u.z); explosion(u.x, u.y + 4, u.z, 38, dmg, u.side); emit('debris', { x: u.x, y: u.y + 4, z: u.z, n: 10 }); }
  const frontLine = () => { let f = 260; for (const u of G.units) if (u.side > 0 && !u.air && !u.dig && !u.dead && u.x > f) f = u.x; return Math.min(L.w - 200, f); };
  const enemyFront = () => { let f = L.w - 150; for (const u of G.units) if (u.side < 0 && !u.air && !u.dig && !u.dead && u.x < f) f = u.x; return Math.max(frontLine() + 80, f); };

  // ── 지뢰
  function layMine(x, z, side) { let n = 0; for (const m of G.mines) if (m.side === side) n++; if (n < MINE_MAX) { z = clamp(z, -FIELD, FIELD); G.mines.push({ x, z, y: h(x, z), side, t: 0, id: G.id++ }); } }
  function updateMines(dt) {
    for (const m of G.mines) {
      m.t += dt;
      if (m.fuse == null && m.t > 0.6) for (const o of G.units) { if (o.dead || o.dig || o.air || o.para > 0 || o.side === m.side) continue; if (hyp(o.x - m.x, o.z - m.z) < (o.veh ? 26 : 17)) { m.fuse = 0; break; } } // [3D] 밟는 거리
      if (m.fuse != null && (m.fuse -= dt) <= 0) { m.dead = true; explosion(m.x, m.y + 2, m.z, 42, 180, m.side, { inf: 0.7 }); emit('debris', { x: m.x, y: m.y + 2, z: m.z, n: 6 }); }
    }
    prune(G.mines, (m) => !m.dead);
  }

  // ── 포탄·미사일
  const fly = (s, dt, windK = 1) => { const w = wind() * windK * dt; s.vx += w * G.wx.dx; s.vz += w * G.wx.dz; s.vy -= (s.g || 0) * dt; s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt; };
  function steer(s, dt, tx, ty, tz, sp, turn) { // 속도 방향을 목표 쪽으로 초당 turn 라디안까지 돌린다
    s.sp = Math.min(sp, (s.sp || 200) + sp * dt); const v = hyp(s.vx, s.vy, s.vz) || 1, dx = tx - s.x, dy = ty - s.y, dz = tz - s.z, d = hyp(dx, dy, dz) || 1;
    let ax = s.vx / v, ay = s.vy / v, az = s.vz / v; const bx = dx / d, by = dy / d, bz = dz / d, an = Math.acos(clamp(ax * bx + ay * by + az * bz, -1, 1)), k = an > 1e-4 ? Math.min(1, (turn * dt) / an) : 1;
    ax += (bx - ax) * k; ay += (by - ay) * k; az += (bz - az) * k; const n = hyp(ax, ay, az) || 1;
    s.vx = (ax / n) * s.sp; s.vy = (ay / n) * s.sp; s.vz = (az / n) * s.sp; s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
  }
  const nearestAir = (p) => { let b = null, bd = 1e9; for (const o of G.units) { if (o.dead || o.side > 0 || !o.air) continue; const d = hyp(o.x - p.x, o.z - p.z); if (d < bd) { bd = d; b = o; } } return b; };
  const under = (s) => s.y <= h(s.x, s.z);
  const blast = (s, r, dmg, side, o) => { s.dead = true; explosion(s.x, Math.max(s.y, h(s.x, s.z)), s.z, r, dmg, side, o); };
  const bumps = (s) => G.units.some((o) => !o.dead && !o.dig && !o.air && o.side !== s.side && hyp(o.x - s.x, o.z - s.z) < (o.veh ? 24 : 9) && s.y < o.y + (o.veh ? 26 : 30));
  const near = (s, t, r) => hyp(s.x - t.x, s.y - mid(t), s.z - t.z) < r;
  const SHOT = {
    tankshell(s, dt) { fly(s, dt, 0.5); if (bumps(s) || under(s) || s.t > 2.5) blast(s, s.r, s.dmg, s.side); },
    rocket(s, dt) { fly(s, dt); if (bumps(s) || under(s) || s.t > 2) blast(s, s.r, s.dmg, 1, { inf: 0.35 }); },
    atgm(s, dt) { const t = s.target; steer(s, dt, t.x, mid(t), t.z, 340, 3.2); if (under(s) || s.t > 4 || (!t.dead && near(s, t, 15))) blast(s, s.r, s.dmg, 1, { inf: 0.6 }); },
    erocket(s, dt) { fly(s, dt); if (under(s)) blast(s, s.r, s.dmg, -1); },
    bomb(s, dt) { fly(s, dt); if (under(s)) blast(s, s.r, s.dmg, s.side); },
    lance(s, dt) {
      if (s.target && s.target.dead) { s.tx = s.target.x; s.tz = s.target.z; s.target = null; }
      const t = s.target, x = t ? t.x : s.tx, z = t ? t.z : s.tz, y = t ? mid(t) : h(x, z) - 4; steer(s, dt, x, y, z, 560, s.t < 0.35 ? 0.6 : 4);
      if (under(s) || s.t > 9 || hyp(s.x - x, s.y - y, s.z - z) < 16) blast(s, 62, 170, 1, { big: true });
    },
    falcon(s, dt) {
      if (!s.target || s.target.dead) s.target = nearestAir(s);
      const t = s.target; if (s.t < 0.5) fly(s, dt, 0); else if (t) steer(s, dt, t.x, t.y, t.z, 720, 6); else steer(s, dt, s.x + s.vx, s.y + s.vy, s.z + s.vz, 600, 0);
      if (t && hyp(s.x - t.x, s.y - t.y, s.z - t.z) < 20) { s.dead = true; damage(t, 1e4); explosion(s.x, s.y, s.z, 30, 0, 1); } else if (s.t > 10 || s.y > 1200 || under(s)) blast(s, 30, 40, 1);
    },
    mortar(s, dt) { fly(s, dt); if (under(s)) blast(s, 56, 70, 1); },
    canister(s, dt) { fly(s, dt); if (under(s)) { s.dead = true; emit('muzzle', { x: s.x, y: h(s.x, s.z) + 4, z: s.z, big: true, a: 0 }); emit('sfx', { k: 'boom', x: s.x, z: s.z }); } },
    heavybomb(s, dt) { fly(s, dt); if (under(s)) blast(s, 85, 380, 1, { big: true }); },
    minelet(s, dt) { fly(s, dt); if (under(s)) { s.dead = true; layMine(s.x, s.z, 1); emit('puff', { x: s.x, y: h(s.x, s.z), z: s.z }); emit('sfx', { k: 'click', x: s.x, z: s.z }); } },
  };

  // ── 서로 겹치지 않게 밀어낸다 (차량이 보병을 밀어낸다)
  // ponytail: 모든 쌍을 비교한다. 지상 유닛 200기까지는 충분히 빠르고, 더 늘리면 x로 정렬해 이웃만 비교할 것.
  const grd = [];
  function separate(dt) {
    grd.length = 0; for (const u of G.units) if (!u.dead && !u.air && !u.dig && !(u.para > 0)) grd.push(u);
    const k = Math.min(1, dt * 7);
    for (let i = 0; i < grd.length; i++) for (let j = i + 1; j < grd.length; j++) {
      const a = grd[i], b = grd[j], R = a.r + b.r, dx = b.x - a.x; if (dx > R || dx < -R) continue;
      const dz = b.z - a.z, d2 = dx * dx + dz * dz; if (d2 >= R * R) continue;
      const d = Math.sqrt(d2) || 1, nx = d2 ? dx / d : 0, nz = d2 ? dz / d : a.id & 1 ? 1 : -1, p = (R - d) * k, wa = a.veh === b.veh ? 0.5 : a.veh ? 0.05 : 0.95;
      a.x -= nx * p * wa; a.z -= nz * p * wa; b.x += nx * p * (1 - wa); b.z += nz * p * (1 - wa);
    }
    for (const u of grd) { u.z = clamp(u.z, -FIELD, FIELD); u.y = h(u.x, u.z); }
  }

  // ── 웨이브
  function buildSpawnQueue(n) {
    const c = waveComposition(n), groups = []; let g = c.grunt;
    while (g > 0) { const k = Math.min(g, 3 + Math.floor(rand() * 3)); groups.push(Array(k).fill('grunt')); g -= k; }
    for (const k of ['armor', 'flak', 'launcher', 'scout', 'sapper']) for (let i = 0; i < c[k]; i++) groups.push([k]);
    for (let i = groups.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [groups[i], groups[j]] = [groups[j], groups[i]]; }
    for (let i = 0; i < c.heavy; i++) groups.push(['heavy']);
    const gap = Math.max(1.2, 4 - 0.08 * n), q = []; let t = 1.5;
    for (const gr of groups) { const z = rnd(-0.75, 0.75) * FIELD; gr.forEach((k, i) => q.push({ t: t + i * 0.35, k, z: z + (i - (gr.length - 1) / 2) * 17 })); t += gap * rnd(0.7, 1.3); }
    return q.sort((a, b) => a.t - b.t);
  }
  function startWave() {
    const n = ++G.wave; G.eHp = 1 + 0.035 * (n - 1); G.eSpd = Math.min(2.2, 1 + 0.025 * (n - 1)); G.spawnQ = buildSpawnQueue(n); G.waveT = 0; G.phase = 'spawn';
    emit('banner', { big: 'WAVE ' + n, small: `${n % 10 === 0 ? '중전차 출현 · ' : ''}적 체력 ×${G.eHp.toFixed(2)} · 속도 ×${eMove().toFixed(2)}`, alert: n % 10 === 0 });
  }
  const enemyCount = () => { let n = 0; for (const u of G.units) if (u.side < 0) n++; return n; };

  function update(dt) {
    G.t += dt; if (!G.hacked) G.funds += INCOME * dt;
    for (const u of G.units) { u.px = u.x; u.py = u.y; u.pz = u.z; u.pa = u.a; u.pta = u.ta; } for (const s of G.shots) { s.px = s.x; s.py = s.y; s.pz = s.z; }
    updateWeather(dt);
    if (G.phase === 'break') { if ((G.phaseT -= dt) <= 0) startWave(); }
    else if (G.phase === 'spawn') {
      G.waveT += dt; while (G.spawnQ.length && G.spawnQ[0].t <= G.waveT && enemyCount() < 90) { const s = G.spawnQ.shift(); addUnit(s.k, L.w - 5 - rand() * 20, clamp(s.z, -FIELD, FIELD)); }
      if (!G.spawnQ.length) { G.phase = 'fight'; G.phaseT = 0; }
    } else {
      G.phaseT += dt; const cleared = enemyCount() === 0; // 적이 하나도 없을 때만 '격퇴'. 35초가 먼저 지나면 증원으로 알린다.
      if (cleared || G.phaseT > 35) {
        const bonus = 40 + 10 * G.wave; G.funds += bonus; G.phase = 'break'; G.phaseT = 8;
        emit('banner', { small: cleared ? `웨이브 ${G.wave} 격퇴 · 보너스 +${bonus} CR · 8초 뒤 다음 웨이브` : `적 증원 접근 · 보급 +${bonus} CR · 8초 뒤 웨이브 ${G.wave + 1}`, dur: 2.6 }); if (cleared) emit('sfx', { k: 'win' });
      }
    }
    for (const k in items) { const it = items[k], d = ITEMS[k]; if (it.cool > 0) it.cool = Math.max(0, it.cool - dt); if (it.q > 0) { it.t += dt; if (it.t >= d.time * (d.tab === 'units' ? G.buildMul : 1)) { it.t = 0; it.q--; completeBuild(k); } } }
    for (const u of G.units) {
      if (u.dead) continue; u.moving = u.digging = false; if (u.fireT > 0) u.fireT -= dt; if (u.recoil > 0) u.recoil -= dt; if (u.hitT > 0) u.hitT -= dt;
      if (u.para > 0) { u.para = Math.max(0, u.para - 55 * dt); continue; } // 낙하산으로 내려오는 동안은 움직이지 않는다
      LOGIC[u.type](u, dt);
    }
    separate(dt); updateMines(dt);
    for (const u of G.units) {
      if (u.dead) continue;
      if (u.side < 0 && u.x < 15) { u.dead = true; const n = hqLoss(u); G.hq = Math.max(0, G.hq - n); emit('breach', { u, n }); emit('text', { x: 60, y: h(60, u.z) + 50, z: u.z, s: `-${n} 방어력`, c: 'hostile' }); emit('sfx', { k: 'alarm', x: u.x, z: u.z }); }
      if (u.side > 0 && u.x > L.w - 15 && u.type !== 'pelican') { u.dead = true; G.funds += 20; emit('text', { x: u.x - 40, y: u.y + 50, z: u.z, s: '+20 교란', c: 'friend' }); }
    }
    prune(G.units, (u) => !u.dead);
    for (const s of G.shots) { SHOT[s.k](s, dt); s.t += dt; } prune(G.shots, (s) => !s.dead);
    for (const q of G.queue) if (G.t >= q.at) { q.done = true; q.fire(); } prune(G.queue, (q) => !q.done);
    for (const f of G.flyby) { f.px = f.x; f.x += f.vx * dt; f.t += dt; f.step(f); } prune(G.flyby, (f) => f.t < f.life);
    for (const s of G.smokes) s.t += dt; prune(G.smokes, (s) => s.t < s.life);
    if (G.hq <= 0 && !G.over) { G.over = true; emit('over', {}); }
  }

  // ── 생산·연구·공습
  const isOpen = (k) => !!ITEMS[k].open || (ITEMS[k].req ? items[ITEMS[k].req].done : false), canPay = (c) => G.hacked || G.funds >= c, pay = (c) => { if (!G.hacked) G.funds -= c; };
  function completeBuild(k) {
    const d = ITEMS[k];
    if (d.tab === 'units') { G.built++; const z = nextLane(); if (k === 'pelican') addUnit(k, -60, z, { cargo: ['ranger', 'ranger', 'rocket', 'ranger', 'ranger'] }); else addUnit(k, 8, z * 0.4, { lane: z }); emit('sfx', { k: 'click' }); }
    else {
      items[k].done = true; if (k === 'rd_fort') { G.hqMax += 100; G.hq = G.hqMax; } if (k === 'rd_drill') G.buildMul = 0.7; if (k === 'rd_bounty') G.bounty = 1.3;
      emit('banner', { small: d.name + ' 완료', dur: 1.6 }); emit('sfx', { k: 'done' }); for (const j in ITEMS) if (ITEMS[j].req === k) emit('unlock', { tab: ITEMS[j].tab });
    }
    emit('items', {});
  }
  // 주문. 되돌려 주는 값: 'ok' | 'locked' | 'full' | 'poor' | 'none'
  function order(k) {
    const d = ITEMS[k], it = items[k]; if (!isOpen(k)) return 'locked'; if (d.tab === 'rd' && (it.done || it.q)) return 'none'; if (d.tab === 'units' && it.q >= d.max) return 'full'; if (!canPay(d.cost)) return 'poor';
    pay(d.cost); it.q++; return 'ok';
  }
  function cancel(k) { const it = items[k]; if (!it.q) return false; it.q--; if (!it.q) it.t = 0; if (!G.hacked) G.funds += ITEMS[k].cost; return true; }
  // 공습 발사. p: {x, z, unit}. 송골매는 지점이 필요 없다.
  function strike(k, p) {
    const d = ITEMS[k], it = items[k]; if (!isOpen(k)) return 'locked'; if (it.cool > 0) return 'cool'; if (!canPay(d.cost)) return 'poor'; if (k === 'falcon' && !nearestAir({ x: G.focus.x, z: 0 })) return 'noair';
    pay(d.cost); it.cool = d.cool; const high = (x, z) => h(x, z) + 420;
    if (k === 'lance') { const x = p.x - 640, z = clamp(p.z * 0.4, -60, 60); shoot({ k, x, y: h(p.x, p.z) + 300, z, vx: 260, vy: 30, vz: 0, side: 1, target: p.unit || null, tx: p.x, tz: p.z }); emit('sfx', { k: 'missile', x: p.x - 200, z }); }
    else if (k === 'falcon') { const x = Math.max(20, G.focus.x - G.focus.w * 0.6), z = 40; shoot({ k, x, y: h(x, z) + 10, z, vx: 180, vy: 420, vz: 0, side: 1 }); emit('sfx', { k: 'missile', x, z }); }
    else if (k === 'hail') for (let i = 0; i < 12; i++) { const a = rand() * PI2, r = Math.sqrt(rand()) * d.r, x = p.x + Math.cos(a) * r, z = clamp(p.z + Math.sin(a) * r, -FIELD - 20, FIELD + 20); G.queue.push({ at: G.t + 0.25 * i, fire: () => { lob({ k: 'mortar', x: x - 240, y: high(x, z), z, side: 1 }, x, h(x, z), z, 1.2, 200); if (rand() < 0.4) emit('sfx', { k: 'whistle', x, z }); } }); }
    else if (k === 'smoke') { for (let i = 0; i < 4; i++) { const a = (i / 4) * PI2 + 0.7, x = p.x + Math.cos(a) * d.r * 0.55, z = p.z + Math.sin(a) * d.r * 0.55; lob({ k: 'canister', x: x - 200, y: high(x, z), z, side: 1 }, x, h(x, z), z, 1, 200); } G.queue.push({ at: G.t + 1, fire: () => G.smokes.push({ x: p.x, z: p.z, r: d.r, t: 0, life: 9 }) }); }
    else if (k === 'mine') for (let i = 0; i < 5; i++) { const x = p.x + rnd(-9, 9), z = clamp(p.z + (i - 2) * 36, -FIELD, FIELD); lob({ k: 'minelet', x: x - 180, y: high(x, z), z, side: 1 }, x, h(x, z), z, 0.9 + i * 0.08, 200); } // [3D] 진격로를 가로막는 띠
    else if (k === 'thunder') {
      let top = 0; for (let x = p.x - 500; x <= p.x + 500; x += 100) top = Math.max(top, h(x, p.z)); const from = p.x - d.r - 80;
      G.flyby.push({ k: 'bomber', x: p.x - 1500, y: top + 270, z: p.z, vx: 520, t: 0, life: 6.5, n: 0, step(f) { while (f.n < 16 && f.x >= from + f.n * 58) { f.n++; for (const s of [-1, 1]) shoot({ k: 'heavybomb', x: f.x, y: f.y - 10, z: clamp(f.z + s * rnd(45, 85), -FIELD - 30, FIELD + 30), vx: 230, vy: -10, vz: 0, g: 240, side: 1 }); } } }); // [3D] 앞뒤 두 줄로 떨어뜨린다
      emit('sfx', { k: 'jet', x: p.x, z: p.z });
    }
    return 'ok';
  }
  // 선택한 유닛에 명령. halt: 정지, go: 전진, {x,z}: 그 자리로 이동(여럿이면 대형을 갖춘다)
  const canMove = (u) => !u.dead && u.type !== 'pelican' && !u.dig;
  function command(list, c) {
    const us = list.filter((u) => !u.dead);
    if (c === 'halt' || c === 'go') { for (const u of us) { u.halt = c === 'halt'; u.order = null; if (c === 'go') u.lane = u.z; } return us.length; }
    const mv = us.filter(canMove).sort((a, b) => a.veh - b.veh || a.z - b.z), gap = mv.some((u) => u.veh) ? 50 : 18, cols = Math.max(1, Math.min(mv.length, Math.floor((FIELD * 1.6) / gap)));
    mv.forEach((u, i) => { const row = Math.floor(i / cols), n = Math.min(cols, mv.length - row * cols); u.order = { x: clamp(c.x - row * gap, 30, L.w - 30), z: clamp(c.z + ((i % cols) - (n - 1) / 2) * gap, -FIELD, FIELD), t: 0 }; u.halt = false; });
    return mv.length;
  }
  const setDrop = (u, x, z) => { u.drop = { x: clamp(x, 80, L.w - 80), z: clamp(z, -FIELD, FIELD) }; u.dropSet = true; };

  return { G, update, order, cancel, strike, command, setDrop, addUnit, layMine, explosion, damage, isOpen, canMove, nearestAir, frontLine, enemyCount, wxRemain, wind, startWave };
}
