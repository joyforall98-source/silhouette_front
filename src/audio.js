// ── 소리 ── 모두 합성음이다. 화면 가운데(ear)를 기준으로 좌우 위치와 거리를 준다.
let AC = null, noiseBuf = null, bus = null, amb = null; const last = {};
export const audio = { on: true, muted: false, ear: { x: 0, z: 0, span: 700, yaw: 0 }, init, play, ambience };
const GAP = { shot: 0.035, aa: 0.05, boom: 0.06, boomBig: 0.1, cannon: 0.05, missile: 0.1, whistle: 0.2, alarm: 0.6, jet: 1, thunder: 1, click: 0.03, deny: 0.2, ping: 0.09 };
const FAR = { boom: 1, boomBig: 1, cannon: 1, thunder: 1, jet: 1 }; // 멀어도 먹먹하게 들리는 소리

function init() {
  if (AC) { if (AC.state === 'suspended') AC.resume(); return; }
  try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch { return; }
  noiseBuf = AC.createBuffer(1, AC.sampleRate * 2, AC.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  bus = AC.createDynamicsCompressor(); bus.connect(AC.destination); // 폭발이 겹쳐도 소리가 찢어지지 않게
  const s = AC.createBufferSource(), f = AC.createBiquadFilter(), g = AC.createGain(); s.buffer = noiseBuf; s.loop = true; f.type = 'lowpass'; f.frequency.value = 300; g.gain.value = 0; s.connect(f); f.connect(g); g.connect(bus); s.start(); amb = { f, g };
}
// 배경음: 늘 약한 바람, 비와 강풍에서 커진다
function ambience(wx, playing) {
  if (!amb) return; const k = wx ? wx.k : 0, rain = wx && (wx.kind === 'rain' || wx.kind === 'storm') ? k : 0, wind = wx && (wx.kind === 'wind' || wx.kind === 'storm') ? k : 0, t = AC.currentTime;
  amb.g.gain.setTargetAtTime(audio.on && playing ? 0.012 + rain * 0.05 + wind * 0.045 : 0, t, 0.4); amb.f.frequency.setTargetAtTime(260 + rain * 2600 + wind * (240 + 160 * Math.sin(t * 0.7)), t, 0.5);
}
function play(kind, x, z = 0) {
  if (!AC || !audio.on || audio.muted) return; const now = AC.currentTime; if (last[kind] && now - last[kind] < (GAP[kind] || 0.05)) return;
  let vol = 1, pan = 0, dull = 0;
  if (x != null) { const e = audio.ear, dx = x - e.x, dz = z - e.z, d = Math.hypot(dx, dz) / e.span; pan = Math.max(-0.85, Math.min(0.85, (dx * Math.cos(e.yaw) - dz * Math.sin(e.yaw)) / e.span * 1.5)); vol = Math.max(0, 1 - d * 0.95); if (vol < 0.16 && FAR[kind]) { vol = Math.max(0.05, 0.2 - d * 0.03); dull = 1; } if (vol < 0.03) return; }
  last[kind] = now; const out = AC.createGain(); let end = out; if (dull) { const f = AC.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 260; out.connect(f); end = f; } if (AC.createStereoPanner) { const p = AC.createStereoPanner(); p.pan.value = pan; end.connect(p); end = p; } end.connect(bus);
  const noise = (dur, type, f, q, v, dec) => { const s = AC.createBufferSource(), fl = AC.createBiquadFilter(), g = AC.createGain(); s.buffer = noiseBuf; fl.type = type; fl.frequency.value = f; fl.Q.value = q; g.gain.setValueAtTime(v * vol, now); g.gain.exponentialRampToValueAtTime(0.001, now + dec); s.connect(fl); fl.connect(g); g.connect(out); s.start(now, Math.random()); s.stop(now + dur); };
  const tone = (f0, f1, dur, v, type = 'sine', at = 0) => { const o = AC.createOscillator(), g = AC.createGain(), t = now + at; o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur); g.gain.setValueAtTime(v * vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur); o.connect(g); g.connect(out); o.start(t); o.stop(t + dur); };
  switch (kind) {
    case 'shot': noise(0.1, 'bandpass', 1800, 0.8, 0.18, 0.07); break;
    case 'aa': noise(0.08, 'bandpass', 1100, 1, 0.2, 0.06); break;
    case 'ping': tone(2600, 1900, 0.06, 0.035, 'triangle'); break;
    case 'cannon': noise(0.4, 'lowpass', 700, 0.7, 0.5, 0.35); tone(120, 40, 0.3, 0.35); break;
    case 'boom': noise(0.7, 'lowpass', 500, 0.7, 0.55, 0.6); tone(90, 30, 0.4, 0.35); break;
    case 'boomBig': noise(1.4, 'lowpass', 320, 0.6, 0.8, 1.2); tone(70, 22, 0.8, 0.5); break;
    case 'missile': noise(0.9, 'bandpass', 600, 0.5, 0.25, 0.8); break;
    case 'whistle': tone(1500, 500, 0.9, 0.06); break;
    case 'jet': noise(1.9, 'bandpass', 400, 0.4, 0.3, 1.8); break;
    case 'alarm': tone(660, 440, 0.35, 0.12, 'square'); break;
    case 'click': tone(900, 700, 0.04, 0.05, 'square'); break;
    case 'thunder': noise(1.9, 'lowpass', 260, 0.5, 0.9, 1.8); tone(60, 28, 1, 0.5); break;
    case 'deny': tone(220, 180, 0.15, 0.08, 'square'); break;
    case 'done': tone(520, 520, 0.1, 0.06, 'triangle'); tone(780, 780, 0.18, 0.06, 'triangle', 0.1); break;
    case 'win': [392, 523, 659].forEach((f, i) => tone(f, f, 0.22, 0.06, 'triangle', i * 0.11)); break;
    case 'wave': tone(98, 92, 0.9, 0.16, 'sawtooth'); tone(147, 138, 0.9, 0.08, 'sawtooth'); break;
    case 'lose': tone(196, 60, 1.6, 0.2, 'sawtooth'); break;
  }
}
