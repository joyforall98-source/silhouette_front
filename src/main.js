// ── 진행·조작·HUD ── 계산(sim.js)과 화면(view.js)을 잇고, 마우스·터치·키보드를 명령으로 바꾼다.
import { LEVELS, ITEMS, UNIT, WEATHER, FIELD } from './data.js';
import { createSim, STEP } from './sim.js';
import { createView, VIEWS } from './view.js';
import { audio } from './audio.js';

const $ = (id) => document.getElementById(id), INK = '#09080b', C = { friend: '#f3f0ea', enemy: '#b8ff3c', flare: '#f2a03d', hostile: '#ff7a63' }, DEG = Math.PI / 180;
const COARSE = matchMedia('(pointer:coarse)').matches, clamp = (v, a, b) => (v < a ? a : v > b ? b : v), fmt = (n) => Math.floor(n).toLocaleString('en-US');
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem('sf3_' + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('sf3_' + k, JSON.stringify(v)); } catch {} } };

let S = null, G = null, view = null, level = 0, speed = 1, paused = false, tab = 'units', hacked = store.get('hack', false), best = store.get('best', {}), quality = store.get('quality', 'auto');
let sel = [], hover = null, arm = null; // arm: 땅을 누르면 할 일. { k: 공습 } | { drop: 유닛 } | { move: 1 }
let texts = [], hitstop = 0, stopAt = -9, overT = 0, zoomWide = store.get('wide', false), viewI = 0;
const cv = $('cv'), ctx = cv.getContext('2d'), mm = $('mm'), mctx = mm.getContext('2d'); let W = 0, H = 0, DPR = 1, needResize = true;

// ── 알림
let bannerT = 0, hintT = 0;
function banner({ big = '', small = '', dur = 2.4, alert }) { const b = $('banner'); b.innerHTML = big + (small ? `<small>${small}</small>` : ''); b.classList.toggle('alert', !!alert); b.classList.add('show'); clearTimeout(bannerT); bannerT = setTimeout(() => b.classList.remove('show'), dur * 1000); }
function hint(s, dur) { const h = $('hint'); clearTimeout(hintT); h.hidden = !s; if (!s) return; h.textContent = s; if (dur) hintT = setTimeout(() => (h.hidden = true), dur * 1000); }

// ── 계산이 보내는 사건
function onEvent(k, d) {
  if (k === 'sfx') audio.play(d.k, d.x, d.z);
  else if (k === 'text') { if (texts.length < 60) texts.push({ ...d, t: 0 }); }
  else if (k === 'banner') { banner(d); if (d.big) audio.play('wave'); }
  else if (k === 'items') renderGrid(); else if (k === 'unlock') flashTab(d.tab);
  else if (k === 'over') gameOver();
  else {
    const near = view.event(k, d); if (k === 'shot' && d.hit && d.veh) audio.play('ping', d.tx, d.tz);
    if (k === 'boom' && d.r >= 50 && near > 0.3 && !view.Q.low && !view.Q.calm && G.t - stopAt > 1.2) { stopAt = G.t; hitstop = 0.06; } // 큰 폭발의 순간 정지
  }
}

// ── 생산 카드
const grid = $('grid'), info = $('info'), btns = {}; let hoverItem = null, infoKey = '', pics = null;
const setIf = (o, k, v, f) => { if (o[k] !== v) { o[k] = v; f(v); } };
const MSG = { locked: (d) => `먼저 '${ITEMS[d.req].name}' 연구를 마쳐야 합니다.`, full: (d) => `대기열이 가득 찼습니다 (최대 ${d.max}).`, poor: (d) => `크레딧이 ${fmt(Math.ceil(d.cost - G.funds))} 부족합니다.`, cool: (d, k) => `${d.name} 재사용까지 ${Math.ceil(G.items[k].cool)}초 남았습니다.`, noair: () => '적 항공기가 없습니다.' };
function say(r, k) { if (MSG[r]) { hint(MSG[r](ITEMS[k], k), 1.8); audio.play('deny'); } else if (r === 'ok') audio.play('click'); }
function clickItem(k, cancel) {
  if (!G || G.over) return; const d = ITEMS[k];
  if (d.tab !== 'strikes') { if (cancel) S.cancel(k); else say(S.order(k), k); renderGrid(); return; }
  if (cancel || (arm && arm.k === k)) return disarm();
  if (!S.isOpen(k)) return say('locked', k); if (G.items[k].cool > 0) return say('cool', k); if (!G.hacked && G.funds < d.cost) return say('poor', k);
  if (k === 'falcon') { say(S.strike(k), k); renderGrid(); return; }
  setArm({ k }, (d.target === 'ground' ? '지상 목표나 지점을' : '공습할 지점을') + (COARSE ? ' 누르세요. 누른 채 밀면 위치를 맞출 수 있습니다.' : ' 클릭하세요. (Esc 취소)'));
}
function setArm(a, msg) { arm = a; hint(msg); renderGrid(); renderInfo(); } function disarm() { arm = null; hint(null); renderGrid(); renderInfo(); }
function art2d(k) { // 모형이 없는 두 연구만 손으로 그린다
  const c = pics[k].getContext('2d'); c.scale(2, 2); const g = c.createLinearGradient(0, 0, 0, 46); g.addColorStop(0, '#3a2747'); g.addColorStop(0.62, '#a4513f'); g.addColorStop(1, '#5c3230'); c.fillStyle = g; c.fillRect(0, 0, 92, 46); c.fillStyle = c.strokeStyle = '#f6efe2';
  if (k === 'rd_bounty') { c.font = "700 20px 'IBM Plex Mono',monospace"; c.textAlign = 'center'; c.fillText('+30%', 46, 30); } else { c.lineWidth = 3; c.beginPath(); c.arc(46, 25, 11, 0, 7); c.moveTo(46, 17); c.lineTo(46, 25); c.lineTo(52, 28); c.stroke(); c.fillRect(43, 9, 6, 3); }
}
function buildGrid() {
  if (!pics) { const ic = (k) => (ITEMS[k].icon || k), ks = [...new Set(Object.keys(ITEMS).map(ic))]; const src = view.icons(ks); pics = {}; for (const k in ITEMS) { const s = src[ic(k)], c = document.createElement('canvas'); c.width = s.width; c.height = s.height; c.getContext('2d').drawImage(s, 0, 0); pics[k] = c; } art2d('rd_bounty'); art2d('rd_drill'); }
  grid.innerHTML = ''; for (const k in btns) delete btns[k];
  for (const k in ITEMS) {
    if (ITEMS[k].tab !== tab) continue; const b = document.createElement('button'); b.className = 'item'; b.dataset.k = k; b.appendChild(pics[k]);
    b.insertAdjacentHTML('beforeend', `<span class="cool"></span><span class="nm">${ITEMS[k].name}</span><span class="cs"></span><span class="q" hidden title="취소하고 환불받기"></span><span class="pg"></span>`);
    b._ = { q: b.querySelector('.q'), pg: b.querySelector('.pg'), cool: b.querySelector('.cool'), cs: b.querySelector('.cs'), st: {} };
    b.onclick = (e) => clickItem(k, e.ctrlKey || e.metaKey || e.target === b._.q); b.oncontextmenu = (e) => { e.preventDefault(); if (!COARSE) clickItem(k, true); };
    b.onpointerenter = () => { hoverItem = k; renderInfo(); }; b.onpointerleave = () => { hoverItem = null; renderInfo(); }; grid.appendChild(b); btns[k] = b;
  }
  if (tab === 'units') { const c = document.createElement('div'); c.className = 'cmdcol'; c.innerHTML = '<button class="ghost">전군 전진</button><button class="ghost">전군 정지</button>'; grid.appendChild(c); [...c.children].forEach((b, i) => (b.onclick = () => { if (!G) return; S.command(G.units.filter((u) => u.side > 0), i ? 'halt' : 'go'); hint(i ? '모든 부대가 제자리를 지킵니다.' : '모든 부대가 전진합니다.', 1.2); renderInfo(); })); }
  renderGrid();
}
function renderGrid() {
  if (!G) return;
  for (const k in btns) {
    const b = btns[k], { st } = b._, it = G.items[k], d = ITEMS[k], open = S.isOpen(k), poor = open && !it.done && !G.hacked && G.funds < d.cost, on = !!arm && arm.k === k;
    setIf(st, 'cls', [open, it.done, on, poor].join(), () => { b.classList.toggle('locked', !open); b.classList.toggle('done', it.done); b.classList.toggle('armed', on); b.classList.toggle('poor', poor); b.setAttribute('aria-label', d.name + (open ? '' : ' (연구 필요)')); });
    setIf(st, 'q', it.q > 0 ? (d.tab === 'units' ? String(it.q) : '✕') : '', (v) => { b._.q.hidden = !v; b._.q.textContent = v; });
    setIf(st, 'pg', it.q > 0 ? Math.min(1, it.t / (d.time * (d.tab === 'units' ? G.buildMul : 1))).toFixed(3) : '0', (v) => (b._.pg.style.transform = `scaleX(${v})`));
    setIf(st, 'cool', d.cool && it.cool > 0 ? (it.cool / d.cool).toFixed(3) : '0', (v) => (b._.cool.style.transform = `scaleY(${v})`));
    setIf(st, 'cs', it.done ? '완료' : d.cool && it.cool > 0 ? Math.ceil(it.cool) + '초' : fmt(d.cost) + ' CR', (v) => (b._.cs.textContent = v));
  }
}
const status = (u) => (u.dig ? '땅속 이동 중' : u.type === 'pelican' ? { move: '비행 중', drop: '투하 중', exit: '귀환 중' }[u.state] : u.order ? '이동 중' : u.halt ? '대기' : '전진 중');
function renderInfo() {
  if (hoverItem) { infoKey = ''; const d = ITEMS[hoverItem], open = S ? S.isOpen(hoverItem) : !!d.open; info.innerHTML = `<b>${d.name}</b><span class="d">${open ? d.desc : MSG.locked(d)}</span><span>${d.cool ? `재사용 ${d.cool}초` : `${d.tab === 'rd' ? '연구' : '생산'} ${d.time}초`}</span>`; return; }
  sel = sel.filter((u) => !u.dead); const u = sel[0];
  if (!u) { infoKey = ''; info.innerHTML = !G ? '' : `<span class="d">${COARSE ? '카드를 누르면 생산합니다. 아군을 누르면 명령을 내릴 수 있고, 길게 누른 뒤 밀면 여러 유닛을 고릅니다.' : '카드에 마우스를 올리면 설명이 나옵니다. 아군을 클릭하거나 드래그해 고른 뒤, 땅을 우클릭하면 그 자리로 보냅니다.'}</span>`; return; }
  const one = sel.length === 1, drop = one && (u.type === 'pelican' || u.type === 'burrow'), halted = sel.filter((o) => o.halt).length, fwd = sel.filter((o) => !o.halt && !o.order).length, mv = sel.some(S.canMove), key = [sel.map((o) => o.id), halted, fwd, one && status(u), arm && Object.keys(arm)[0]].join('|');
  if (key === infoKey) { if (one) { info.querySelector('.ubar i').style.width = (100 * u.hp) / u.max + '%'; info.querySelector('.uhp').textContent = Math.ceil(u.hp) + '/' + u.max; } return; } infoKey = key;
  const cnt = {}; for (const o of sel) cnt[UNIT[o.type].name] = (cnt[UNIT[o.type].name] || 0) + 1;
  info.innerHTML = (one ? `<b>${UNIT[u.type].name}</b><span class="ubar"><i style="width:${(100 * u.hp) / u.max}%"></i></span><span class="uhp">${Math.ceil(u.hp)}/${u.max}</span><span class="d">${status(u)}</span>` : `<b>${sel.length}기 선택</b><span class="d">${Object.entries(cnt).map(([n, c]) => n + ' ' + c).join(' · ')}</span>`)
    + (drop ? (u.state === 'move' ? `<button class="ghost" data-a="drop">${u.dig ? '출현' : '투하'} 지점 지정</button>` : '') : `<button class="ghost" data-a="go" ${fwd < sel.length ? '' : 'disabled'}>전진</button><button class="ghost" data-a="halt" ${halted < sel.length ? '' : 'disabled'}>정지</button>${mv ? `<button class="ghost" data-a="move" ${arm && arm.move ? 'style="border-color:var(--flare)"' : ''}>이동 지점</button>` : ''}`);
}
info.onclick = (e) => {
  const a = e.target.dataset && e.target.dataset.a; if (!a || !G) return; const tail = COARSE ? ' 누르세요.' : ' 클릭하세요. (Esc 취소)';
  if (a === 'drop') setArm({ drop: sel[0] }, (sel[0].dig ? '땅굴 침투조가 솟아오를 지점을' : '수송 헬기가 병력을 내릴 지점을') + tail); else if (a === 'move') { if (arm && arm.move) disarm(); else setArm({ move: 1 }, '선택한 부대가 갈 곳을' + tail); } else orderSel(a);
};
function orderSel(a) { const n = S.command(sel, a); hint(`선택한 ${n}기가 ${a === 'halt' ? '제자리를 지킵니다' : '전진합니다'}.`, 1.2); renderInfo(); }
function moveSel(p) { const n = p ? S.command(sel, p) : 0; if (n) { audio.play('click'); hint(null); } renderInfo(); return n; }
function select(list) { sel = list; infoKey = ''; renderInfo(); }

// ── 상단 상태 줄
const TOP = {}, put = (id, v, p = 'textContent') => setIf(TOP, id + p, v, (x) => ($(id)[p] = x));
function renderTop() {
  put('sFunds', G.hacked ? '∞ CR' : fmt(G.funds) + ' CR'); put('hackBadge', !G.hacked, 'hidden'); setIf(TOP, 'hp', (G.hq / G.hqMax).toFixed(3), (v) => { $('hpBar').style.transform = `scaleX(${v})`; $('hpBar').classList.toggle('low', v < 0.3); });
  put('sHpTxt', Math.ceil(G.hq) + '/' + G.hqMax); put('sWave', G.phase === 'break' ? `${G.wave + 1} · ${Math.ceil(G.phaseT)}초` : String(G.wave)); put('sPower', '×' + G.eHp.toFixed(2)); put('sKills', fmt(G.kills));
  const w = WEATHER[G.wx.kind]; put('sWx', w.name); put('sWxNext', `날씨 · 다음 ${WEATHER[G.wx.next].name} ${Math.max(0, Math.ceil(S.wxRemain()))}초`); put('wxStat', w.fx, 'title');
}
function flashTab(t) { const b = document.querySelector(`#tabs [data-tab="${t}"]`); if (t !== tab && b && !b.querySelector('.dot')) b.insertAdjacentHTML('beforeend', '<i class="dot"></i>'); }
function setTab(t) { tab = t; document.querySelectorAll('#tabs button').forEach((x) => { const on = x.dataset.tab === t; x.setAttribute('aria-selected', on); if (on) x.querySelector('.dot')?.remove(); }); buildGrid(); }
document.querySelectorAll('#tabs button').forEach((b) => (b.onclick = () => G && setTab(b.dataset.tab)));

// ── 카메라 조작
const NEAR = 400, WIDE = 820;
function syncEye() { $('eye').hidden = !G; $('bNear').setAttribute('aria-pressed', !zoomWide); $('bWide').setAttribute('aria-pressed', zoomWide); [...$('views').children].forEach((b, i) => b.setAttribute('aria-pressed', i === viewI)); }
function setZoom(w) { zoomWide = w; view.goal.dist = w ? WIDE : NEAR; store.set('wide', w); syncEye(); }
function setView(i) { viewI = i; view.goal.pitch = VIEWS[i].pitch * DEG; view.goal.yaw = VIEWS[i].yaw * DEG; syncEye(); }
VIEWS.forEach((v, i) => { const b = document.createElement('button'); b.textContent = v.name; b.title = '보는 각도 (V)'; b.onclick = () => setView(i); $('views').appendChild(b); });
$('bNear').onclick = () => setZoom(false); $('bWide').onclick = () => setZoom(true); $('bFront').onclick = toFront;
function toFront() { if (!G) return; let f = 0, e = 1e9; for (const u of G.units) if (!u.air && !u.dig) { if (u.side > 0) f = Math.max(f, u.x); else e = Math.min(e, u.x); } view.goal.x = f ? (e < 1e9 && e - f < 700 ? (f + e) / 2 : f + 60) : 260; view.goal.z = 0; }
// 화면에서 (dx, dy) 픽셀만큼 땅을 끌어당긴다
function drag(dx, dy) { const g = view.goal, k = (2 * g.dist * view.fit * Math.tan(21 * DEG)) / H, s = Math.sin(g.yaw), c = Math.cos(g.yaw), f = (dy * k) / Math.max(0.3, Math.sin(g.pitch)), r = -dx * k; g.x = clamp(g.x + c * r - s * f, 40, G.L.w - 40); g.z = clamp(g.z - s * r - c * f, -FIELD, FIELD); view.cam.x = g.x; view.cam.z = g.z; }
function turn(da, dp) { const g = view.goal; g.yaw += da; g.pitch += dp; }
const zoomBy = (k) => { view.goal.dist = clamp(view.goal.dist * k, ...view.ZOOM); zoomWide = view.goal.dist > 600; syncEye(); };

// ── 마우스·터치. 마우스: 왼쪽 드래그 = 상자 선택, 오른쪽 드래그 = 이동, 가운데 드래그 = 회전, 오른쪽 클릭 = 이동 명령.
// 터치: 한 손가락 = 이동, 길게 누른 뒤 = 상자 선택, 두 손가락 = 확대·회전·이동. 조준 중에는 누른 채 밀어 위치를 맞추고 떼면 실행.
const P = { x: 0, y: 0, in: false, down: false, drag: false, mode: '', bx: 0, by: 0, type: 'mouse', btn: 0, add: false, held: false, vx: 0, vy: 0, t: 0 }, touches = new Map(); let pressT = 0, two = null, cursor = '';
const at = (e) => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
const pair = () => { const [a, b] = [...touches.values()]; return { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, d: Math.hypot(a[0] - b[0], a[1] - b[1]), a: Math.atan2(b[1] - a[1], b[0] - a[0]) }; };
cv.addEventListener('pointerdown', (e) => {
  if (!G || G.over) return; try { cv.setPointerCapture(e.pointerId); } catch {} const [x, y] = at(e); touches.set(e.pointerId, [x, y]); clearTimeout(pressT); P.vx = P.vy = 0;
  if (touches.size === 2) { P.mode = 'two'; P.drag = true; P.held = false; two = pair(); return; } if (touches.size > 2) return;
  const touch = e.pointerType !== 'mouse'; Object.assign(P, { x, y, bx: x, by: y, in: true, down: true, drag: false, type: e.pointerType, btn: e.button, add: e.shiftKey, held: false, t: e.timeStamp, mode: e.button === 1 ? 'turn' : e.button === 2 ? 'pan' : arm ? 'aim' : touch ? 'pan' : 'box' });
  if (touch && !arm) pressT = setTimeout(() => { if (P.down && !P.drag && touches.size === 1) { P.mode = 'box'; P.held = true; P.bx = P.x; P.by = P.y; navigator.vibrate?.(15); } }, 380);
});
cv.addEventListener('pointermove', (e) => {
  const [x, y] = at(e), ox = P.x, oy = P.y; if (touches.has(e.pointerId)) touches.set(e.pointerId, [x, y]); P.in = true; P.type = e.pointerType; if (!G) return;
  if (P.mode === 'two' && touches.size >= 2) { const n = pair(); drag(n.x - two.x, n.y - two.y); if (two.d > 20 && n.d > 20) zoomBy(two.d / n.d); let da = n.a - two.a; if (da > Math.PI) da -= 2 * Math.PI; if (da < -Math.PI) da += 2 * Math.PI; turn(da, 0); two = n; return; }
  P.x = x; P.y = y; if (!P.down) return; if (!P.drag && Math.hypot(x - P.bx, y - P.by) > (P.type === 'mouse' ? 5 : 9)) P.drag = true; if (!P.drag) return;
  if (P.mode === 'pan') { drag(x - ox, y - oy); const dt = Math.max(1, e.timeStamp - P.t); P.vx = P.vx * 0.6 + ((x - ox) / dt) * 0.4; P.vy = P.vy * 0.6 + ((y - oy) / dt) * 0.4; P.t = e.timeStamp; } else if (P.mode === 'turn') turn((ox - x) * 0.005, (y - oy) * 0.004);
});
const lift = (e, cancel) => {
  touches.delete(e.pointerId); clearTimeout(pressT); if (P.mode === 'two') { if (touches.size === 1) { const [a] = touches.values(); Object.assign(P, { mode: 'pan', x: a[0], y: a[1], drag: true, vx: 0, vy: 0 }); } else if (!touches.size) P.down = false; return; }
  if (!P.down) return; const { mode, drag: dg } = P; P.down = P.held = false; if (cancel || !G || G.over) { P.vx = P.vy = 0; return; } [P.x, P.y] = at(e);
  if (mode === 'pan' && dg) { if (P.type === 'mouse' || e.timeStamp - P.t > 80) P.vx = P.vy = 0; return; } P.vx = P.vy = 0; if (mode === 'turn') return;
  if (mode === 'aim') return fireAt(P.x, P.y);
  if (mode === 'box' && dg) { const x0 = Math.min(P.bx, P.x) - 6, x1 = Math.max(P.bx, P.x) + 6, y0 = Math.min(P.by, P.y) - 6, y1 = Math.max(P.by, P.y) + 6, hit = G.units.filter((u) => { if (u.side < 0 || u.dead) return false; const p = view.project(u.x, view.midY(u), u.z); return p.ok && p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1; }); return select(P.add || e.shiftKey ? [...new Set([...sel, ...hit])] : hit); }
  if (P.btn === 2) { if (arm) disarm(); else if (sel.some(S.canMove)) moveSel(view.pickGround(P.x, P.y)); return; }
  const u = view.pickUnit(P.x, P.y, 1, { r: P.type === 'mouse' ? 26 : 38 }); select(!u ? [] : e.shiftKey ? [...new Set([...sel, u])] : [u]);
};
cv.addEventListener('pointerup', (e) => lift(e)); cv.addEventListener('pointercancel', (e) => lift(e, true)); cv.addEventListener('pointerleave', () => (P.in = false)); cv.addEventListener('contextmenu', (e) => e.preventDefault()); cv.addEventListener('mousedown', (e) => { if (e.button === 1) e.preventDefault(); });
cv.addEventListener('wheel', (e) => { if (!G) return; e.preventDefault(); if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) drag(-(e.deltaX || e.deltaY), 0); else zoomBy(Math.exp(clamp(e.deltaY, -120, 120) * 0.0016)); }, { passive: false });
// 조준점: 랜스는 가까운 적에게 달라붙는다
function aimPoint(x, y) { const p = view.pickGround(x, y); if (!p) return null; p.z = clamp(p.z, -FIELD, FIELD); p.x = clamp(p.x, 10, G.L.w - 10); const d = arm.k && ITEMS[arm.k]; if (d && d.target === 'ground') { const u = view.pickUnit(x, y, -1, { ground: true, r: 34 }); if (u) return { x: u.x, z: u.z, unit: u, r: 0, kind: arm.k }; } return { ...p, unit: null, r: d ? d.r || 0 : 0, kind: arm.k }; }
function fireAt(x, y) {
  const p = aimPoint(x, y); if (!p) return; if (arm.k) { const r = S.strike(arm.k, p); say(r, arm.k); if (r === 'ok') { arm = null; hint(null); renderGrid(); renderInfo(); } else disarm(); return; }
  if (arm.drop) { if (!arm.drop.dead) S.setDrop(arm.drop, p.x, p.z); arm = null; hint('지점을 지정했습니다.', 1.2); renderInfo(); return; } arm = null; hint(null); moveSel(p); renderGrid();
}
const mmGo = (e) => { const r = mm.getBoundingClientRect(); view.goal.x = ((e.clientX - r.left) / r.width) * G.L.w; view.goal.z = ((e.clientY - r.top) / r.height - 0.5) * 2 * FIELD; };
mm.onpointerdown = (e) => { if (!G) return; mm.setPointerCapture(e.pointerId); mm._d = 1; mmGo(e); }; mm.onpointermove = (e) => { if (mm._d && G) mmGo(e); }; mm.onpointerup = mm.onpointercancel = () => (mm._d = 0);

// 글자판은 자리(e.code)로 읽어 한글 입력 상태에서도 듣는다
const keys = {};
addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return; keys[e.code] = true; if (e.code === 'Escape' && !$('ovHelp').hidden) return showHelp(false); if (!G || G.over) return;
  if (e.code === 'Space') { e.preventDefault(); if (!e.repeat) togglePause(); } else if (e.code === 'Escape') { if (arm) disarm(); else select([]); } if (e.repeat || paused) return;
  if (e.code === 'KeyH' && sel.length) orderSel(sel.some((u) => !u.halt) ? 'halt' : 'go'); else if (e.code === 'KeyZ') setZoom(!zoomWide); else if (e.code === 'KeyV') setView((viewI + 1) % VIEWS.length); else if (e.code === 'KeyF') toFront();
});
addEventListener('keyup', (e) => (keys[e.code] = false)); addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
function steer(dt) {
  const K = (a, b) => (keys[a] || keys[b] ? 1 : 0); let x = K('ArrowRight', 'KeyD') - K('ArrowLeft', 'KeyA'); const y = K('ArrowUp', 'KeyW') - K('ArrowDown', 'KeyS'), r = K('KeyE') - K('KeyQ'), px = H * 1.05 * dt;
  if (P.in && !P.down && P.type === 'mouse' && !paused) x += P.x < 22 ? -1 : P.x > W - 22 ? 1 : 0; if (x || y) { drag(-x * px, y * px * 0.6); P.vx = P.vy = 0; } if (r) turn(r * dt * 1.3, 0);
  if (!P.down && (P.vx || P.vy)) { drag(P.vx * dt * 1000, P.vy * dt * 1000); const k = Math.pow(0.02, dt); P.vx *= k; P.vy *= k; if (Math.hypot(P.vx, P.vy) < 0.02) P.vx = P.vy = 0; }
}

// ── 3D 위에 겹치는 표시: 체력 막대, 떠오르는 숫자, 선택 상자
function overlay() {
  const c = ctx; c.setTransform(DPR, 0, 0, DPR, 0, 0); c.clearRect(0, 0, W, H); const near = 420 / view.cam.dist / view.fit;
  for (const u of G.units) {
    if (u.dead || (u.dig && u.side < 0) || !(u.hp < u.max || u === hover || sel.includes(u))) continue; const y = u.y + (u.para || 0) + (u.dig ? 14 : u.air ? 26 : u.veh ? (u.type === 'heavy' ? 48 : 38) : u.crouch ? 32 : 37), p = view.project(u.vx ?? u.x, y, u.vz ?? u.z); if (!p.ok || p.x < -30 || p.x > W + 30 || p.y < 0) continue;
    const w = (u.veh || u.air ? 34 : 20) * clamp(near, 0.55, 1.3), h = 3; c.fillStyle = 'rgba(10,9,12,.78)'; c.fillRect(p.x - w / 2 - 1, p.y - 1, w + 2, h + 2); c.fillStyle = u.side > 0 ? C.friend : C.enemy; c.fillRect(p.x - w / 2, p.y, w * Math.max(0, u.hp / u.max), h);
  }
  c.font = `600 ${Math.round(14 * clamp(near, 0.8, 1.2))}px 'IBM Plex Mono','IBM Plex Sans KR',monospace`; c.textAlign = 'center'; c.lineWidth = 3; c.strokeStyle = 'rgba(10,9,12,.7)'; c.lineJoin = 'round';
  for (const t of texts) { const p = view.project(t.x, t.y + t.t * 20, t.z); if (!p.ok) continue; c.globalAlpha = Math.max(0, 1 - t.t / 1.6); c.strokeText(t.s, p.x, p.y); c.fillStyle = C[t.c]; c.fillText(t.s, p.x, p.y); } c.globalAlpha = 1;
  if (P.down && P.drag && P.mode === 'box') { const x = Math.min(P.bx, P.x), y = Math.min(P.by, P.y), w = Math.abs(P.x - P.bx), h = Math.abs(P.y - P.by); c.fillStyle = 'rgba(242,160,61,.12)'; c.fillRect(x, y, w, h); c.strokeStyle = C.flare; c.lineWidth = 1; c.setLineDash([5, 3]); c.strokeRect(x + 0.5, y + 0.5, w, h); c.setLineDash([]); }
  else if (P.held && !P.drag) { c.strokeStyle = C.flare; c.lineWidth = 2; c.setLineDash([5, 4]); c.beginPath(); c.arc(P.x, P.y, 28, 0, 7); c.stroke(); c.setLineDash([]); }
}
// 미니맵: 위에서 본 전장. 왼쪽이 본부
let mmBase = null;
function minimap() {
  const c = mctx, w = mm.width, h = mm.height; if (!w) return; const X = (x) => (x / G.L.w) * w, Y = (z) => (z / FIELD / 2 + 0.5) * h;
  if (!mmBase || mmBase.G !== G || mmBase.width !== w || mmBase.height !== h) { mmBase = document.createElement('canvas'); mmBase.G = G; mmBase.width = w; mmBase.height = h; const b = mmBase.getContext('2d'), sx = Math.max(2, w / 160), sy = Math.max(2, h / 16); for (let x = 0; x < w; x += sx) for (let y = 0; y < h; y += sy) { const gx = (x / w) * G.L.w, gz = (y / h - 0.5) * 2 * FIELD, v = clamp(G.h(gx, gz) / 150, 0, 1), l = clamp(1 + (G.h(gx - 12, gz) - G.h(gx + 12, gz)) * -0.03, 0.7, 1.35); b.fillStyle = `rgb(${(38 + v * 62) * l},${(27 + v * 33) * l},${(38 + v * 26) * l})`; b.fillRect(x, y, sx + 1, sy + 1); } }
  c.drawImage(mmBase, 0, 0); c.fillStyle = 'rgba(210,204,216,.4)'; for (const s of G.smokes) { c.beginPath(); c.ellipse(X(s.x), Y(s.z), X(s.r), Y(s.r) - h / 2, 0, 0, 7); c.fill(); }
  c.fillStyle = C.friend; c.fillRect(0, h * 0.3, 3 * DPR, h * 0.4); for (const m of G.mines) { c.fillStyle = m.side > 0 ? 'rgba(243,240,234,.6)' : 'rgba(184,255,60,.5)'; c.fillRect(X(m.x), Y(m.z), DPR, DPR); }
  for (const u of G.units) { if (u.dead || (u.dig && u.side < 0)) continue; c.fillStyle = u.side > 0 ? C.friend : C.enemy; const r = (u.type === 'heavy' ? 4 : u.veh || u.air ? 3 : 1.8) * DPR; c.fillRect(X(u.x) - r / 2, Y(u.z) - r / 2, r, r); }
  const q = [[0, H * 0.45], [W, H * 0.45], [W, H], [0, H]].map(([x, y]) => view.pickGround(x, y)); if (q.every(Boolean)) { c.strokeStyle = C.flare; c.lineWidth = 1.5 * DPR; c.beginPath(); q.forEach((p, i) => c[i ? 'lineTo' : 'moveTo'](X(p.x), clamp(Y(p.z), 1, h - 1))); c.closePath(); c.stroke(); }
}

// ── 진행
function togglePause(v) { if (!G || G.over) return; paused = v ?? !paused; audio.muted = paused; $('ovPause').hidden = !paused; $('bPause').setAttribute('aria-pressed', paused); if (paused) $('bResume').focus(); }
function setSpeed(s) { speed = s; $('b1x').setAttribute('aria-pressed', s === 1); $('b2x').setAttribute('aria-pressed', s === 2); if (paused) togglePause(false); }
$('bPause').onclick = () => togglePause(); $('b1x').onclick = () => setSpeed(1); $('b2x').onclick = () => setSpeed(2); $('bResume').onclick = () => togglePause(false);
$('bSound').onclick = () => { audio.on = !audio.on; $('bSound').textContent = audio.on ? '소리 켬' : '소리 끔'; audio.init(); };
const bk = (i, h) => (h ? 'H' : 'L') + i;
function saveRun() { const k = bk(level, G.hacked), w = Math.max(1, G.wave); if (!best[k] || w > best[k]) { best[k] = w; store.set('best', best); } }
function show(id) { for (const o of ['ovMenu', 'ovOver', 'ovPause']) $(o).hidden = o !== id; $('app').classList.toggle('menu', id === 'ovMenu'); }
function start(li) {
  audio.init(); audio.muted = false; level = li; S = createSim(li, { hacked, emit: onEvent }); G = S.G; window.sf3 = { S, G, view }; /* 브라우저 콘솔에서 시험할 때 쓰는 손잡이 */ sel = []; texts = []; arm = hover = null; hitstop = 0; stopAt = -9; paused = false; overT = 0; view.setWorld(G); show(null); setSpeed(1);
  Object.assign(view.goal, { x: 250, z: 0 }); setView(0); setZoom(zoomWide); resize(); view.snap(); document.querySelectorAll('#tabs .dot').forEach((d) => d.remove()); setTab('units'); renderInfo(); renderTop(); hint(null); banner({ big: '준비', small: '첫 웨이브까지 3초', dur: 2.2 });
}
function gameOver() { saveRun(); overT = 0.001; audio.play('lose'); hint(null); arm = null; for (let i = 0; i < 5; i++) setTimeout(() => G && G.over && view.event('boom', { x: -10 + Math.random() * 50, y: G.h(0, 0) + 16 + Math.random() * 20, z: Math.random() * 90 - 45, r: 44 + i * 8, big: true }), i * 420); Object.assign(view.goal, { x: 90, z: 0, dist: 330 }); }
function showOver() { $('rWave').textContent = G.wave; $('rKills').textContent = fmt(G.kills); $('rBuilt').textContent = fmt(G.built); $('rBest').textContent = best[bk(level, G.hacked)] || G.wave; $('ovSub').textContent = `${G.L.name}에서 ${G.wave}번째 웨이브까지 버텼습니다${G.hacked ? ' (HACKED 모드)' : ''}. 본부 방어력이 모두 소진되었습니다.`; show('ovOver'); $('bRetry').focus(); }
function toMenu() { S = G = null; paused = false; sel = []; arm = null; show('ovMenu'); $('eye').hidden = true; hint(null); ctx.clearRect(0, 0, cv.width, cv.height); audio.ambience(null, false); renderMaps(); demo(); needResize = true; }
$('bMenu').onclick = () => (G && !G.over ? togglePause(true) : toMenu()); $('bQuit').onclick = () => { if (G && !G.over) saveRun(); toMenu(); }; $('bBack').onclick = toMenu; $('bRetry').onclick = $('bStart').onclick = () => start(level);
function showHelp(v) { $('ovHelp').hidden = !v; $(v ? 'bHelpClose' : 'bHow').focus(); } $('bHow').onclick = () => showHelp(true); $('bHelpClose').onclick = () => showHelp(false); $('ovHelp').onclick = (e) => { if (e.target === e.currentTarget) showHelp(false); };
$('bHack').onclick = () => { hacked = !hacked; store.set('hack', hacked); renderMaps(); };
const QN = { auto: '자동', high: '높음', low: '낮음' }; function setQuality(q) { quality = q; store.set('quality', q); document.querySelectorAll('.qual').forEach((b) => (b.textContent = '화질: ' + QN[q])); view.setLow(q === 'low' || (q === 'auto' && COARSE)); ema = 16; slow = 0; needResize = true; }
document.querySelectorAll('.qual').forEach((b) => (b.onclick = () => setQuality({ auto: 'high', high: 'low', low: 'auto' }[quality])));
function renderMaps() {
  const box = $('maps'); box.innerHTML = '';
  LEVELS.forEach((L, i) => {
    const b = document.createElement('button'); b.className = 'map'; b.setAttribute('aria-pressed', i === level); const c = document.createElement('canvas'); c.width = 320; c.height = 128; const x = c.getContext('2d'), g = x.createLinearGradient(0, 0, 0, 128); g.addColorStop(0, '#3a2440'); g.addColorStop(0.7, '#c9573f'); g.addColorStop(1, '#f2a24d'); x.fillStyle = g; x.fillRect(0, 0, 320, 128); x.fillStyle = INK; x.beginPath(); x.moveTo(0, 128); for (let p = 0; p <= 320; p += 4) x.lineTo(p, 118 - L.alt((p / 320) * L.w) * 0.42); x.lineTo(320, 128); x.fill();
    const r = best[bk(i, hacked)]; b.appendChild(c); b.insertAdjacentHTML('beforeend', `<div><b>${L.name}</b><span>${L.diff} · 전장 길이 ${(L.w / 1000).toFixed(1)}km${r ? ` · 최고 ${r}웨이브` : ''}</span></div>`); b.onclick = () => { level = i; renderMaps(); demo(); }; b.ondblclick = () => start(i); box.appendChild(b);
  });
  const r = best[bk(level, hacked)]; $('bestTxt').textContent = r ? `${LEVELS[level].name} ${hacked ? 'HACKED ' : ''}최고 기록: ${r}웨이브` : hacked ? '크레딧 무한. 기록은 일반 모드와 따로 저장됩니다.' : '10웨이브마다 적 중전차가 나타납니다.'; $('bHack').setAttribute('aria-pressed', hacked);
}
// 메뉴 뒤 배경: 고른 맵을 천천히 훑는다
let stage = null; function demo() { if (stage && stage.li === level) return; stage = createSim(level).G; view.setWorld(stage); Object.assign(view.goal, { x: stage.L.w * 0.3, z: -20, dist: 620, yaw: -0.35, pitch: 0.2 }); view.snap(); }

// ── 반복
let last = performance.now(), acc = 0, tick = 0, ema = 16, slow = 0, still = 0; // still: 멈춘 화면을 그린 시간(초)
for (const t of ['pointerdown', 'pointermove', 'wheel', 'keydown']) addEventListener(t, () => (still = 0), { capture: true, passive: true });
 const UI = { sel: [], aim: null };
function resize() { needResize = false; still = 0; const r = cv.getBoundingClientRect(); if (r.width < 10 || r.height < 10) return; W = r.width; H = r.height; DPR = Math.min(view.Q.low ? 1.5 : 2, devicePixelRatio || 1); const fit = (el, b) => { const w = Math.round(b.width * DPR), h = Math.round(b.height * DPR); if (el.width !== w || el.height !== h) { el.width = w; el.height = h; } }; fit(cv, r); const m = mm.getBoundingClientRect(); if (m.width) fit(mm, m); view.resize(W, H); }
function frame(now) {
  requestAnimationFrame(frame); if (!G && now - last < 30) return; // 메뉴 뒤 배경은 초당 30장이면 충분
  const raw = Math.min(100, now - last), dt = raw / 1000; last = now; if (needResize) resize(); if (!W) return;
  if (!G) { view.goal.x = (stage.L.w * (0.5 + 0.3 * Math.sin(now / 38000))); view.render({ dtSim: dt, dtReal: dt, alpha: 1, ui: UI }); return; }
  const live = !G.over && !paused; let sim = 0;
  if (live && quality === 'auto' && view.Q.scale === 1) { ema += (raw - ema) * 0.05; if (ema > 25) { if ((slow += dt) > 2) { view.setLow(true, view.Q.low ? 0.75 : 1); needResize = true; slow = 0; ema = 16; } } else slow = 0; } // 2초 넘게 느리면 가벼운 화질로, 그래도 느리면 해상도까지 낮춘다 (다시 올리지는 않는다)
  if (live || G.over) { if (hitstop > 0) hitstop -= dt; else sim = dt * (G.over ? 0.35 : speed); }
  if (live) { acc += sim; let n = 0; while (acc >= STEP && n < 12) { S.update(STEP); acc -= STEP; n++; } if (n >= 12) acc = 0; } if (!G) return;
  if (!paused) steer(dt); for (const t of texts) t.t += sim; texts = texts.filter((t) => t.t < 1.6);
  if (P.in && !P.down && P.type === 'mouse' && !paused) { hover = view.pickUnit(P.x, P.y, 1, { r: 24 }) || view.pickUnit(P.x, P.y, -1, { r: 24 }); const c = arm ? 'crosshair' : hover && hover.side > 0 ? 'pointer' : 'default'; if (c !== cursor) cv.style.cursor = cursor = c; } else if (!P.in) hover = null;
  if (sel.some((u) => u.dead)) { sel = sel.filter((u) => !u.dead); renderInfo(); } if (arm && ((arm.drop && (arm.drop.dead || arm.drop.state !== 'move')) || (arm.move && !sel.length))) disarm();
  UI.sel = sel; UI.aim = arm && P.in && (P.type === 'mouse' || P.down) && P.mode !== 'two' ? aimPoint(P.x, P.y) : null; if (UI.aim && arm.k) UI.aim.bad = !G.hacked && G.funds < ITEMS[arm.k].cost;
  // 일시정지하고 2초 동안 조작이 없으면 같은 장면을 다시 그리지 않는다 (누르거나 움직이면 바로 다시 그린다)
  still = paused ? still + dt : 0; if (still < 2) { view.render({ dtSim: sim, dtReal: dt, alpha: clamp(acc / STEP, 0, 1), ui: UI }); overlay(); }
  if (tick++ % 6 === 0) { const span = view.spanX(); G.focus.x = view.cam.x; G.focus.w = clamp(span, 300, 1600); Object.assign(audio.ear, { x: view.cam.x, z: view.cam.z, yaw: view.cam.yaw, span: clamp(span, 350, 1600) }); audio.ambience(G.wx, live); renderTop(); renderGrid(); if (sel.length && !hoverItem) renderInfo(); minimap(); }
  $('vig').style.opacity = view.alarm.toFixed(2); if (overT) { overT += dt; if (overT > 2.6) { overT = 0; showOver(); } }
}
new ResizeObserver(() => (needResize = true)).observe($('field')); document.addEventListener('visibilitychange', () => { if (document.hidden && G && !G.over) togglePause(true); });

try { view = createView($('gl'), { low: quality === 'low' || (quality === 'auto' && COARSE) }); } catch (e) { console.error(e); }
if (view) { setQuality(quality); demo(); renderMaps(); renderInfo(); requestAnimationFrame(frame); }
else { $('bStart').disabled = true; document.querySelector('#ovMenu .sheet p').innerHTML = '이 기기의 브라우저에서는 3D 화면을 열 수 없습니다. 브라우저 설정에서 그래픽(하드웨어) 가속을 켜거나, <a style="color:var(--flare)" href="2d/">2D판</a>을 이용해 주세요.'; }
