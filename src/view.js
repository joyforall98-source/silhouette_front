// ── 3D 화면 ── 계산(sim.js)의 상태를 읽어 그리고, 계산이 보내는 사건(폭발·사격 등)을 효과로 바꾼다. 게임 규칙은 여기 없다.
import * as T from 'three';
import { FIELD, UNIT } from './data.js';
import { wrapA } from './sim.js';
import { buildModels } from './models.js';

const { sin, cos, max, min, abs, PI, hypot, random } = Math, DEG = PI / 180, clamp = (v, a, b) => (v < a ? a : v > b ? b : v), rnd = (a, b) => a + random() * (b - a), lerp = (a, b, t) => a + (b - a) * t;
const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const lin = (h) => { const c = new T.Color(h); return [c.r, c.g, c.b]; }, mixc = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)], mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const FRIEND = lin('#fffaf0'), ENEMY = lin('#a6f21c'), AMBER = lin('#f2a03d'), HOT = lin('#ffb868'), CHAR = lin('#17120f'), RED = lin('#e2533f');
const SUN = new T.Vector3(0.62, 0.36, -0.7).normalize(); // 해가 있는 쪽: 오른쪽 뒤. 그림자가 화면 앞으로 길게 눕는다.
// 맵별 색: 땅 셋, 풀, 나무, 지평선, 하늘 중간·꼭대기, wall: 전장 뒤 언덕의 높이
const LOOK = [
  { g: ['#4e4030', '#83683e', '#33283a'], grass: '#d8ad5c', tree: '#c49a52', hor: '#f0a060', mid: '#a8486c', top: '#2a1f55', ridge: '#4c2b52', wall: 34 },
  { g: ['#43322f', '#74493a', '#2b2230'], grass: '#b8602f', tree: '#b0452a', hor: '#ec8458', mid: '#93406a', top: '#2a1f48', ridge: '#57294a', wall: 70 },
  { g: ['#7d4a34', '#a76a46', '#4f2f2a'], grass: '#a37a4b', tree: '#5d463b', hor: '#f0955a', mid: '#a8525c', top: '#33244f', ridge: '#6b3548', wall: 150 },
  { g: ['#434650', '#6d6a62', '#2a2938'], grass: '#a39c78', tree: '#53665a', hor: '#e09a80', mid: '#7c5490', top: '#232450', ridge: '#46365a', wall: 80 },
];
// 날씨별 빛: sun 햇빛, amb 주변광, tint 하늘·안개에 섞는 색과 세기, far 안개 거리
const WX = {
  clear: { sun: 1, amb: 1, tint: '#000000', tk: 0, far: 1 }, rain: { sun: 0.32, amb: 0.8, tint: '#3b3f58', tk: 0.62, far: 0.62 }, storm: { sun: 0.12, amb: 0.62, tint: '#262a42', tk: 0.86, far: 0.5 },
  fog: { sun: 0.45, amb: 1.15, tint: '#b6a6b4', tk: 0.72, far: 0.24 }, wind: { sun: 0.8, amb: 1, tint: '#b87b4a', tk: 0.36, far: 0.55 }, snow: { sun: 0.55, amb: 1.25, tint: '#a4adc6', tk: 0.6, far: 0.5 },
};
export const VIEWS = [{ name: '기본', pitch: 17, yaw: -13 }, { name: '높이', pitch: 46, yaw: -8 }, { name: '옆', pitch: 6, yaw: 0 }];

// 모든 재질이 함께 쓰는 값
const U = { uTime: { value: 0 }, uSnow: { value: 0 }, uWet: { value: 0 }, uSway: { value: 0.3 }, uWind: { value: new T.Vector2(1, 0) }, uRim: { value: new T.Color('#ff9a55') } };
// 기본 재질(Lambert)에 석양 테두리 빛, 스스로 내는 밝기, 눈 쌓임, 젖음, 바람에 흔들림을 더한다
function material({ glow = 0, rim = 0.5, snow = 1, sway = false, ...o } = {}) {
  const m = new T.MeshLambertMaterial({ vertexColors: true, ...o });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U); s.uniforms.uGlow = { value: glow };
    s.fragmentShader = 'uniform float uSnow,uWet,uGlow; uniform vec3 uRim;\n' + s.fragmentShader
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        float up=clamp((vec4(normal,0.)*viewMatrix).y,0.,1.);
        diffuseColor.rgb=mix(diffuseColor.rgb*(1.-uWet*.32),vec3(.62,.67,.82),uSnow*${snow.toFixed(2)}*smoothstep(.35,.9,up));`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float rim=pow(1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.),2.6);
        totalEmissiveRadiance+=diffuseColor.rgb*uGlow+uRim*rim*${rim.toFixed(2)}*(.25+diffuseColor.rgb);`);
    if (sway) s.vertexShader = 'uniform float uTime,uSway; uniform vec2 uWind;\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      { float ph=uTime*(1.4+uSway*2.2)+instanceMatrix[3][0]*.045+instanceMatrix[3][2]*.03, b=position.y*position.y*${(+sway).toFixed(4)};
        vec2 d=(uWind*uSway*(1.+.5*sin(ph*.37))+vec2(sin(ph),cos(ph*.8))*(.12+uSway*.35))*b; transformed.xz+=(vec4(d.x,0.,d.y,0.)*mat4(instanceMatrix)).xz/max(.1,dot(instanceMatrix[0].xyz,instanceMatrix[0].xyz)); }`);
  };
  m.customProgramCacheKey = () => [rim, snow, sway].join(); return m;
}

// 매 프레임 다시 채우는 같은 모양 묶음
class Batch {
  constructor(geo, mat, cap, shadow) {
    this.cap = cap; this.n = 0; const m = (this.mesh = new T.InstancedMesh(geo, mat, cap)); m.frustumCulled = false; m.count = 0; m.castShadow = !!shadow; m.receiveShadow = !!shadow;
    m.setColorAt(0, new T.Color(1, 1, 1)); m.instanceMatrix.setUsage(T.DynamicDrawUsage); m.instanceColor.setUsage(T.DynamicDrawUsage); this.M = m.instanceMatrix.array; this.C = m.instanceColor.array;
  }
  put(mx, c, k = 1) { if (this.n >= this.cap) return; mx.toArray(this.M, this.n * 16); const o = this.n * 3; this.C[o] = c[0] * k; this.C[o + 1] = c[1] * k; this.C[o + 2] = c[2] * k; this.n++; }
  end() { const m = this.mesh; m.count = this.n; if (this.n) for (const [a, w] of [[m.instanceMatrix, 16], [m.instanceColor, 3]]) { a.clearUpdateRanges(); a.addUpdateRange(0, this.n * w); a.needsUpdate = true; } this.n = 0; }
}
// 둥근 판 묶음. flat이면 땅의 기울기에 맞춰 눕고(고리·그을음·빛 번짐), 아니면 늘 카메라를 본다(연기·불꽃).
class Sprites {
  constructor(cap, { add = false, flat = false, soft = 0.2, lit = false, order = 5 } = {}) {
    this.cap = cap; this.n = 0; const g = (this.g = new T.InstancedBufferGeometry());
    g.setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    this.at = [['aPos', 4], ['aCol', 4], ...(flat ? [['aNor', 4]] : [])].map(([n, w]) => { const a = new T.InstancedBufferAttribute(new Float32Array(cap * w), w); a.setUsage(T.DynamicDrawUsage); g.setAttribute(n, a); return a; });
    const m = (this.mesh = new T.Mesh(g, new T.ShaderMaterial({
      transparent: true, depthWrite: false, side: T.DoubleSide, blending: add ? T.AdditiveBlending : T.NormalBlending, polygonOffset: flat, polygonOffsetFactor: -4, polygonOffsetUnits: -4, defines: { ...(flat ? { FLAT: 1 } : {}), ...(lit ? { LIT: 1 } : {}) }, uniforms: { soft: { value: soft } },
      vertexShader: `attribute vec4 aPos,aCol;\n#ifdef FLAT\nattribute vec4 aNor; varying float vRing;\n#endif\nvarying vec4 vCol; varying vec2 vUv;
        void main(){ vUv=position.xy; vCol=aCol;
        #ifdef FLAT
          vRing=aNor.w; vec3 n=aNor.xyz, a=normalize(cross(n,vec3(0.,0.,1.))), b=cross(a,n); vec4 mv=viewMatrix*vec4(aPos.xyz+(a*position.x+b*position.y)*aPos.w+n*1.2,1.);
        #else
          vec4 mv=viewMatrix*vec4(aPos.xyz,1.); mv.xy+=position.xy*aPos.w;
        #endif
          gl_Position=projectionMatrix*mv; }`,
      fragmentShader: `uniform float soft; varying vec4 vCol; varying vec2 vUv;\n#ifdef FLAT\nvarying float vRing;\n#endif
        void main(){ float d=length(vUv), a=1.-smoothstep(soft,1.,d);
        #ifdef FLAT
          if(vRing>0.)a=smoothstep(vRing-.12,vRing,d)*(1.-smoothstep(.93,1.,d));
        #endif
          vec3 c=vCol.rgb;
        #ifdef LIT
          c*=.7+.55*clamp(vUv.y*.6+vUv.x*.35+.3,0.,1.);
        #endif
          if(a*vCol.a<.004)discard; gl_FragColor=vec4(c,vCol.a*a);
          #include <colorspace_fragment>
        }`,
    }))); m.frustumCulled = false; m.renderOrder = order;
  }
  put(x, y, z, r, c, a, nor, ring = 0) {
    if (this.n >= this.cap || !(a > 0) || !(r > 0)) return; const o = this.n++ * 4, [P, C, N] = this.at;
    P.array[o] = x; P.array[o + 1] = y; P.array[o + 2] = z; P.array[o + 3] = r; C.array[o] = c[0]; C.array[o + 1] = c[1]; C.array[o + 2] = c[2]; C.array[o + 3] = a;
    if (N) { N.array[o] = nor[0]; N.array[o + 1] = nor[1]; N.array[o + 2] = nor[2]; N.array[o + 3] = ring; }
  }
  end() { this.g.instanceCount = this.n; if (this.n) for (const a of this.at) { a.clearUpdateRanges(); a.addUpdateRange(0, this.n * 4); a.needsUpdate = true; } this.mesh.visible = this.n > 0; this.n = 0; }
}

export function createView(canvas, { low = false } = {}) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: !low, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFSoftShadowMap; renderer.toneMapping = T.NoToneMapping;
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(42, 1, 8, 9000), fog = (scene.fog = new T.Fog('#c07055', 700, 2600));
  const hemi = new T.HemisphereLight('#a79ad6', '#7a4c3a', 1.35), sun = new T.DirectionalLight('#ffac66', 3.7), fill = new T.DirectionalLight('#f0dcd8', 1.05); fill.position.set(-0.5, 0.8, 1);
  sun.shadow.bias = -0.0006; sun.shadow.normalBias = 1.2; sun.shadow.mapSize.set(2048, 2048); scene.add(hemi, sun, sun.target, fill);
  const lamps = [0, 1, 2].map(() => { const l = new T.PointLight('#ff9440', 0, 420, 1.1); l.t = 1; l.life = 1; scene.add(l); return l; }); let lampN = 0;

  // ── 하늘: 그라데이션, 해, 구름, 겹겹의 먼 산을 방향만으로 그린다
  const skyU = { ...U, hor: { value: new T.Color() }, mid: { value: new T.Color() }, top: { value: new T.Color() }, ridge: { value: new T.Color() }, tint: { value: new T.Color() }, tk: { value: 0 }, sunD: { value: SUN }, shift: { value: 0 }, flash: { value: 0 }, cloud: { value: low ? 0 : 1 } };
  const sky = new T.Mesh(new T.SphereGeometry(6000, 32, 16), new T.ShaderMaterial({
    side: T.BackSide, depthWrite: false, uniforms: skyU, vertexShader: 'varying vec3 vD; void main(){ vD=position; vec4 p=projectionMatrix*modelViewMatrix*vec4(position,1.); gl_Position=vec4(p.xy,p.w*.99999,p.w); }',
    fragmentShader: `varying vec3 vD; uniform vec3 hor,mid,top,ridge,tint,sunD; uniform float tk,shift,uTime,flash,cloud;
      float h2(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
      float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y); }
      float hill(float a,float f){ return .5+.28*sin(a*f)+.16*sin(a*f*2.7+1.7)+.09*sin(a*f*6.1+.6)+.05*sin(a*f*13.+2.); }
      void main(){ vec3 d=normalize(vD); float e=d.y, s=max(0.,dot(d,sunD)), az=atan(d.x,-d.z);
        vec3 c=mix(hor,mid,smoothstep(.02,.17,e)); c=mix(c,top,smoothstep(.12,.55,e));
        c+=vec3(1.,.55,.22)*(pow(s,7.)*.34+pow(s,60.)*.5)*(1.-tk*.8); c=mix(c,vec3(1.6,1.32,.9),smoothstep(.9988,.9993,s)*(1.-tk));
        if(cloud>0.&&e>.015){ vec2 p=d.xz/(e+.09)*1.5+vec2(uTime*.006,0.); float n=vn(p)*.55+vn(p*2.3+3.)*.3+vn(p*5.1)*.15; float k=smoothstep(.5,.82,n)*smoothstep(.015,.12,e); c=mix(c,mix(mid*.7,vec3(1.,.62,.42),pow(s,3.)*.9),k*.6); }
        c=mix(c,tint,tk*.85);
        float r1=.105*hill(az+shift*.4,3.1)+.012, r2=.07*hill(az+2.+shift,4.3)+.004; vec3 hz=mix(hor,tint,tk*.85);
        c=mix(c,mix(mix(ridge,hz,.52),hz,smoothstep(r1,0.,e)*.45),1.-smoothstep(r1-.0015,r1+.0005,e)); c=mix(c,mix(mix(ridge,hz,.2),hz,smoothstep(r2,-.02,e)*.6),1.-smoothstep(r2-.0015,r2+.0005,e));
        gl_FragColor=vec4(c+flash*vec3(.5,.55,.7),1.);
        #include <colorspace_fragment>
      }`,
  })); sky.frustumCulled = false; sky.renderOrder = 1; scene.add(sky); // 맨 뒤 깊이로 마지막에 그려, 땅에 가려진 부분은 계산하지 않는다

  // ── 모형 묶음
  const M = buildModels(), unitMat = material({ glow: 0.24, rim: 0.9, snow: 0.25 }), hardMat = material({ rim: 0.7, snow: 0.8 }), B = {};
  const live = new T.Group(); scene.add(live);
  const batch = (k, cap, mat = unitMat, shadow = true) => { B[k] = new Batch(M[k], mat, cap, shadow); live.add(B[k].mesh); };
  batch('limb', 2600); for (const k of ['torso', 'head', 'helmet', 'cap', 'rifle', 'tube']) batch(k, 260);
  for (const k of ['badger', 'badgerTurret', 'badgerGun', 'heavy', 'heavyTurret', 'heavyGun', 'armor', 'flak', 'flakTurret', 'flakGun', 'launcher', 'launcherPod', 'hornet', 'pelican', 'scout', 'bomber', 'rotor', 'rotorBig', 'prop', 'tailRotor']) batch(k, 48);
  for (const [k, n] of [['missile', 60], ['bigMissile', 8], ['shell', 60], ['bomb', 80], ['mine', 90], ['chute', 20]]) batch(k, n);
  batch('lamp', 90, new T.MeshBasicMaterial({ vertexColors: true }), false); batch('chunk', 400, hardMat);
  // 땅속 장비: 땅을 뚫고 비쳐 보인다
  const xray = new T.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.62, depthTest: false, depthWrite: false }); for (const k of ['burrow', 'mole']) { batch(k, 12, xray, false); B[k].mesh.renderOrder = 3; }
  B.tracer = new Batch(M.box, new T.MeshBasicMaterial({ transparent: true, depthWrite: false, blending: T.AdditiveBlending, fog: false }), 420, false); B.tracer.mesh.renderOrder = 7; live.add(B.tracer.mesh);
  const smoke = new Sprites(low ? 500 : 1300, { soft: 0.1, lit: true, order: 5 }), fire = new Sprites(700, { add: true, soft: 0.02, order: 6 }), decal = new Sprites(560, { flat: true, soft: 0.1, order: 1 }), glow = new Sprites(260, { flat: true, add: true, soft: 0, order: 2 }); live.add(smoke.mesh, fire.mesh, decal.mesh, glow.mesh);

  // ── 비·눈·모래바람: 카메라 둘레의 상자 안에서 GPU가 혼자 돌린다
  const wxU = { ...U, uCam: { value: new T.Vector3() }, uK: { value: 0 }, uVel: { value: new T.Vector3() }, uLen: { value: 0.03 }, uCol: { value: new T.Color() }, uA: { value: 0.4 }, uPx: { value: 3 } }, BOX = '760.,420.,760.';
  const wxV = (pt) => `attribute float aR; uniform vec3 uCam,uVel; uniform float uTime,uK,uLen,uPx; varying float vA;
    void main(){ vec3 b=vec3(${BOX}), v=uVel*(.8+.4*aR); vec3 p=mod(position*b+v*uTime-uCam,b)-b*.5+uCam; ${pt ? 'p.x+=sin(uTime*1.3+aR*40.)*9.;' : 'p-=v*uLen*uv.x;'} vec4 mv=viewMatrix*vec4(p,1.); vA=step(aR,uK)*smoothstep(20.,90.,-mv.z);
      gl_Position=projectionMatrix*mv; ${pt ? 'gl_PointSize=uPx*(.6+aR)*320./max(60.,-mv.z);' : ''} }`;
  const wxF = (pt) => `uniform vec3 uCol; uniform float uA; varying float vA; void main(){ ${pt ? 'float d=length(gl_PointCoord-.5); if(d>.5)discard;' : ''} if(vA<.01)discard; gl_FragColor=vec4(uCol,uA*vA);\n#include <colorspace_fragment>\n}`;
  const wxMesh = (n, pt) => { const g = new T.BufferGeometry(), P = [], R = [], uv = []; for (let i = 0; i < n; i++) { const p = [random(), random(), random()], r = random(); for (let j = 0; j < (pt ? 1 : 2); j++) { P.push(...p); R.push(r); uv.push(j, 0); } } g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('aR', new T.Float32BufferAttribute(R, 1)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); const m = new (pt ? T.Points : T.LineSegments)(g, new T.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: wxU, vertexShader: wxV(pt), fragmentShader: wxF(pt) })); m.frustumCulled = false; m.renderOrder = 8; m.visible = false; scene.add(m); return m; };
  const rain = wxMesh(low ? 1300 : 3600, false), snow = wxMesh(low ? 900 : 2600, true);

  // ── 지형과 자연물: 판이 시작될 때 한 번 만든다
  const grain = (() => { const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d'), im = x.createImageData(256, 256); for (let i = 0; i < 65536; i++) { const v = 198 + random() * 57; im.data.set([v, v, v, 255], i * 4); } x.putImageData(im, 0, 0); for (let i = 0; i < 900; i++) { const a = random() * 256, b = random() * 256, r = 2 + random() * 9; for (const ox of [-256, 0, 256]) for (const oy of [-256, 0, 256]) { x.fillStyle = `rgba(${random() < 0.55 ? '70,60,60' : '255,250,240'},.055)`; x.beginPath(); x.ellipse(a + ox, b + oy, r, r * 0.6, i, 0, 7); x.fill(); } } const t = new T.CanvasTexture(c); t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = low ? 1 : 4; t.colorSpace = T.SRGBColorSpace; return t; })();
  const groundMat = material({ rim: 0, map: grain }), propMat = material({ rim: 0.35, sway: 0.0011 }), grassMat = material({ rim: 0, snow: 0.6, sway: 0.03, side: T.DoubleSide });
  let W = null; // 지금 세계: { G, grp, H }
  function setWorld(G) {
    if (W && W.G.li === G.li) { wipe(); W.G = G; cam.y = null; return W; } // 지형은 맵 번호로만 정해지므로 같은 맵이면 다시 만들지 않는다
    if (W) { scene.remove(W.grp); W.grp.traverse((o) => { if (o.isInstancedMesh) o.dispose(); else if (o.geometry && o.userData.own) o.geometry.dispose(); }); } wipe();
    const grp = new T.Group(), L = G.L, look = LOOK[G.li], F = FIELD + 30, gc = look.g.map(lin); let seed = G.li * 977 + 13; const r = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
    const H = (x, z) => { // 전장 안은 계산과 같은 높이, 뒤로는 언덕이 솟고 앞으로는 낮아진다
      const h = G.h(x, z); if (z < -F) { const d = -z - F, t = smooth(d / 330); return h + t * look.wall * (0.75 + 0.35 * sin(x / 210 + 1) + 0.25 * sin(x / 97 + z / 120)) + t * 10 * sin(x / 41 + z / 33); }
      if (z > F) return h - smooth((z - F) / 260) * 34; return h;
    };
    const nor = (x, z, e = 6) => { const a = (H(x - e, z) - H(x + e, z)) / (2 * e), b = (H(x, z - e) - H(x, z + e)) / (2 * e), l = hypot(a, 1, b); return [a / l, 1 / l, b / l]; };
    const zs = []; for (let z = 470; z > F; z -= 34) zs.push(z); for (let z = F; z >= -F; z -= 13) zs.push(z); for (let z = -F - 20, s = 22; z > -1500; z -= s, s *= 1.13) zs.push(z);
    const X0 = -900, X1 = L.w + 900, CW = 640, step = 16, nx = CW / step + 1;
    for (let cx = X0; cx < X1; cx += CW) {
      const n = nx * zs.length, P = new Float32Array(n * 3), N = new Float32Array(n * 3), C = new Float32Array(n * 3), V = new Float32Array(n * 2), I = [];
      for (let j = 0, i = 0; j < zs.length; j++) for (let k = 0; k < nx; k++, i++) {
        const x = cx + k * step, z = zs[j], nn = nor(x, z, 9), t = 0.5 + 0.5 * sin(x / 53 + 2.2 * sin(z / 41)) * cos(z / 37 + 1.4 * sin(x / 89)), road = 1 - smooth(abs(z - 14 * sin(x / 190) - 6 * sin(x / 71)) / 17);
        let c = mixc(gc[0], gc[1], t * 0.85); c = mixc(c, gc[2], smooth((0.955 - nn[1]) * 9) * 0.8); if (road > 0) c = mixc(c, mul(gc[1], 1.28), road * 0.5);
        P.set([x, H(x, z), z], i * 3); N.set(nn, i * 3); C.set(c, i * 3); V.set([x / 74, z / 74], i * 2);
        if (j < zs.length - 1 && k < nx - 1) I.push(i, i + 1, i + nx, i + 1, i + nx + 1, i + nx);
      }
      const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(P, 3)); g.setAttribute('normal', new T.BufferAttribute(N, 3)); g.setAttribute('color', new T.BufferAttribute(C, 3)); g.setAttribute('uv', new T.BufferAttribute(V, 2)); g.setIndex(I);
      const m = new T.Mesh(g, groundMat); m.userData.own = 1; m.receiveShadow = true; grp.add(m);
    }
    // 흩뿌리기: 640 길이 구역마다 묶어, 화면 밖 구역은 그리지 않는다
    const scatter = (geo, mat, list, shadow, far) => { const by = {}; for (const o of list) (by[Math.floor((o.x - X0) / CW)] ||= []).push(o); for (const k in by) { const m = new T.InstancedMesh(geo, mat, by[k].length), e = new T.Euler(), q = new T.Quaternion(), s = new T.Vector3(), p = new T.Vector3(), mx = new T.Matrix4(), c = new T.Color(); by[k].forEach((o, i) => { m.setMatrixAt(i, mx.compose(p.set(o.x, o.y, o.z), q.setFromEuler(e.set(0, o.a, 0)), s.set(o.s, o.s * (o.sy || 1), o.s))); m.setColorAt(i, c.setRGB(...o.c)); }); m.castShadow = !!shadow; m.receiveShadow = true; m.computeBoundingSphere(); m.userData.far = far; grp.add(m); } };
    const tc = lin(look.tree), hc = lin(look.grass), trees = {}, rocks = [], put = (k, x, z, s) => (trees[k] ||= []).push({ x, z, y: H(x, z) - 1, a: r() * 6.3, s, sy: 0.85 + r() * 0.35, c: mul(tc, 0.75 + r() * 0.5) });
    const kind = () => (L.tree === 'mixed' ? (r() < 0.55 ? 'pine' : 'round') : L.tree), dens = L.trees, scale = L.tree === 'reed' ? 1.1 : 0.95;
    for (let x = X0; x < X1; x += L.tree === 'reed' ? 15 : 19) { // 전장 뒤 숲, 멀수록 드문드문
      const n = L.tree === 'reed' ? 2 : dens > 0.6 ? 3 : 1; for (let i = 0; i < n; i++) if (r() < 0.35 + dens * 0.75) { const z = -F - 14 - Math.pow(r(), 1.5) * 760; put(kind(), x + r() * 19, z, scale * (0.7 + r() * 0.75)); }
      if (r() < (L.tree === 'reed' ? 0.4 : dens * 0.1)) put(kind(), x, F + 60 + r() * 220, scale * (0.6 + r() * 0.4)); // 앞쪽은 시야를 가리지 않게 드물게
      if (r() < (L.tree === 'reed' ? 0.22 : dens * 0.09)) { const z = (r() * 2 - 1) * FIELD; if (x > 160 && abs(z) > 34) put(L.tree === 'reed' || L.tree === 'dead' ? L.tree : 'dead', x, z, 0.55 + r() * 0.3); }
      if (r() < (L.tree === 'dead' ? 0.6 : 0.24)) { const z = r() < 0.6 ? -F - r() * 420 : (r() * 2 - 1) * (F + 90); rocks.push({ x, z, y: H(x, z), a: r() * 6, s: (abs(z) < FIELD ? 0.35 : 0.6) + r() * (z < -F ? 1.5 : 0.4), c: mul(gc[1], 0.75 + r() * 0.35) }); }
    }
    for (const k in trees) scatter(M[k], propMat, trees[k], true); scatter(M.rock, hardMat, rocks, true);
    const grass = [], GN = (L.w + 1800) * (low ? 0.9 : 3.4) * (L.tree === 'dead' ? 0.45 : 1); for (let i = 0; i < GN; i++) { const x = X0 + r() * (X1 - X0), z = r() < 0.72 ? (r() * 2 - 1) * (F + 40) : -F - r() * 380, g = 0.5 + 0.5 * sin(x / 53 + 2.2 * sin(z / 41)) * cos(z / 37); if (r() > 0.25 + g) continue; const s = 0.75 + r() * 0.85 + (abs(z) > F ? 0.6 : 0); grass.push({ x, z, y: H(x, z) - 0.4, a: r() * 6.3, s, c: mul(hc, 0.55 + r() * 0.6) }); } scatter(M.grass, grassMat, grass, false);
    // 본부와 방어선
    const hq = new T.Mesh(M.hq, material({ rim: 0.5, color: '#d8cfc0' })); hq.position.set(-6, G.h(0, 0) + 1, 0); hq.castShadow = hq.receiveShadow = true; grp.add(hq);
    const flag = new T.Mesh(new T.PlaneGeometry(26, 13, 10, 1), new T.MeshLambertMaterial({ color: '#f6efe2', emissive: '#6b5a48', side: T.DoubleSide })); flag.position.set(-22, G.h(0, 0) + 83, 12); flag.userData.own = 1; grp.add(flag);
    const bags = []; for (let z = -FIELD; z <= FIELD; z += 52) if (abs(z) > 30) bags.push({ x: 48 + r() * 4, z, y: H(48, z) - 0.6, a: 0, s: 0.92, c: lin('#a08a68') }); scatter(M.sandbag, hardMat, bags, true); const fort = []; for (let z = -FIELD + 26; z <= FIELD; z += 52) fort.push({ x: 74, z, y: H(74, z) - 0.6, a: 0, s: 1, c: lin('#b39a72') }); const before = grp.children.length; scatter(M.sandbag, hardMat, fort, true); const extra = grp.children.slice(before); extra.forEach((m) => (m.visible = false));
    scene.add(grp); W = { G, grp, H, nor, flag, hqY: G.h(0, 0), extra }; for (const k of ['hor', 'mid', 'top', 'ridge']) skyU[k].value.set(look[k]); cam.y = null; return W;
  }

  // ── 카메라: 땅 위의 한 점(x,z)을 바라보며 돈다
  const cam = { x: 260, z: 0, y: null, dist: 430, yaw: VIEWS[0].yaw * DEG, pitch: VIEWS[0].pitch * DEG, kx: 0, ky: 0, kz: 0 }, goal = { x: 260, z: 0, dist: 430, yaw: cam.yaw, pitch: cam.pitch };
  let fit = 1, SW = 800, SH = 450; const v3 = new T.Vector3(), ray = new T.Vector3(), frustum = new T.Frustum(), pm = new T.Matrix4(), sph = new T.Sphere(), ZOOM = [190, 1150];
  function moveCamera(dt) {
    const L = W.G.L, e = 1 - Math.exp(-dt * 11); goal.x = clamp(goal.x, 40, L.w - 40); goal.z = clamp(goal.z, -FIELD, FIELD); goal.dist = clamp(goal.dist, ...ZOOM); goal.pitch = clamp(goal.pitch, 4 * DEG, 78 * DEG); goal.yaw = clamp(goal.yaw, -75 * DEG, 75 * DEG);
    for (const k of ['x', 'z', 'dist', 'yaw', 'pitch']) cam[k] = abs(goal[k] - cam[k]) < 1e-3 ? goal[k] : lerp(cam[k], goal[k], e);
    let ty = 0; for (let i = -2; i <= 2; i++) ty += W.G.h(cam.x + i * 70, cam.z * 0.4) / 5; cam.y = cam.y == null ? ty : lerp(cam.y, ty, 1 - Math.exp(-dt * 5));
    const d = cam.dist * fit, cp = cos(cam.pitch), px = cam.x + sin(cam.yaw) * cp * d, pz = cam.z + cos(cam.yaw) * cp * d, py = max(cam.y + sin(cam.pitch) * d + 14, W.H(px, pz) + 16);
    camera.position.set(px + cam.kx, py + cam.ky, pz + cam.kz); camera.lookAt(cam.x + cam.kx, cam.y + 14 + d * 0.05 + cam.ky, cam.z + cam.kz); camera.updateMatrixWorld(); camera.matrixWorldInverse.copy(camera.matrixWorld).invert(); frustum.setFromProjectionMatrix(pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const k = Math.pow(1e-7, dt); cam.kx *= k; cam.ky *= k; cam.kz *= k;
  }
  const seen = (x, y, z, r) => frustum.intersectsSphere(sph.set(v3.set(x, y, z), r));
  const project = (x, y, z) => { v3.set(x, y, z).project(camera); return { x: (v3.x * 0.5 + 0.5) * SW, y: (0.5 - v3.y * 0.5) * SH, ok: v3.z < 1 }; };
  // 화면 위치 → 땅 위의 점. 광선을 걸어가며 땅 밑으로 들어가는 곳을 찾는다.
  function pickGround(px, py) {
    if (!W) return null; ray.set((px / SW) * 2 - 1, 1 - (py / SH) * 2, 0.5).unproject(camera).sub(camera.position).normalize(); const o = camera.position; let a = 0, b = 10; const at = (t) => o.y + ray.y * t - W.H(o.x + ray.x * t, o.z + ray.z * t);
    while (b < 5000 && at(b) > 0) { a = b; b += max(4, b * 0.03); } if (b >= 5000) return null; for (let i = 0; i < 14; i++) { const m = (a + b) / 2; if (at(m) > 0) a = m; else b = m; } return { x: o.x + ray.x * b, z: o.z + ray.z * b };
  }
  const midY = (u) => u.y + (u.air ? 0 : u.dig ? 0 : u.veh ? 11 : 15) + (u.para || 0);
  function pickUnit(px, py, side, { ground = false, r = 30 } = {}) { let b = null, bd = r; for (const u of W.G.units) { if (u.dead || u.side > 0 !== side > 0 || (ground && u.air) || (u.dig && side < 0)) continue; const p = project(u.x, midY(u), u.z), d = hypot(p.x - px, p.y - py) - (u.veh || u.air ? 8 : 0); if (p.ok && d < bd) { bd = d; b = u; } } return b; }

  // ── 자세 행렬: 위치, 방향각(계산과 같은 뜻), 앞뒤 기울기, 옆 기울기, 크기
  const e0 = new T.Euler(0, 0, 0, 'YZX'), q0 = new T.Quaternion(), s0 = new T.Vector3(), p0 = new T.Vector3(), mA = new T.Matrix4(), mB = new T.Matrix4(), mC = new T.Matrix4(), mL = new T.Matrix4(), mT = new T.Matrix4();
  const pose = (m, x, y, z, yaw = 0, pitch = 0, roll = 0, s = 1) => m.compose(p0.set(x, y, z), q0.setFromEuler(e0.set(roll, -yaw, pitch)), s0.setScalar(s));
  const child = (out, parent, ...a) => out.multiplyMatrices(parent, pose(mT, ...a));

  // ── 병사: 다리·팔은 두 점을 잇는 막대. (앞, 위, 오른쪽) 좌표로 자세를 잡고 몸 행렬 B를 곱한다.
  function limb(Bm, ax, ay, az, bx, by, bz, t, col, k) {
    const dx = bx - ax, dy = by - ay, dz = bz - az, l = hypot(dx, dy, dz) || 1, E = mL.elements; let ux = dy, uy = -dx, uz = 0; const ul = hypot(ux, uy) || 1; if (ul < 1e-3) { ux = 1; uy = 0; } else { ux /= ul; uy /= ul; } const wx = (uy * dz - uz * dy) / l, wy = (uz * dx - ux * dz) / l, wz = (ux * dy - uy * dx) / l;
    E[0] = ux * t; E[1] = uy * t; E[2] = uz * t; E[3] = 0; E[4] = dx; E[5] = dy; E[6] = dz; E[7] = 0; E[8] = wx * t; E[9] = wy * t; E[10] = wz * t; E[11] = 0; E[12] = ax; E[13] = ay; E[14] = az; E[15] = 1; B.limb.put(mL.premultiply(Bm), col, k);
  }
  function soldier(Bm, o, col) { // o: { kind, crouch, moving, walk, twist(상체 비틀기), aim, ready, fire }
    const cr = o.crouch, hip = cr ? 10 : 13.4, ph = o.walk, mv = o.moving && !cr, bob = mv ? abs(cos(ph)) * 0.9 : sin((o.idle || 0) * 1.7) * 0.25;
    for (const s of [-1, 1]) {
      if (cr) { if (s > 0) { limb(Bm, 0, hip, 2, 7.5, 9.6, 3, 3.6, col, 0.8); limb(Bm, 7.5, 9.6, 3, 6.6, 0, 3, 3.2, col, 0.62); limb(Bm, 5.6, 0.9, 3, 10, 0.7, 3, 2.8, col, 0.28); } else { limb(Bm, 0, hip, -2, 1.5, 1.6, -3, 3.6, col, 0.8); limb(Bm, 1.5, 1.6, -3, -8, 1.8, -3, 3.2, col, 0.62); limb(Bm, -8, 3, -3, -8.6, 0, -3, 2.6, col, 0.28); } }
      else { const c = sin(ph) * s, f = mv ? c * 7 : s * 1.8, lift = mv ? max(0, cos(ph) * s) * 4 : 0, kx = mv ? f * 0.45 + 1.8 + lift * 0.9 : f * 0.5 + 0.7, ky = hip * 0.5 + lift * 0.5; limb(Bm, 0, hip + bob, s * 1.9, kx, ky, s * 2.2, 3.6, col, 0.8); limb(Bm, kx, ky, s * 2.2, f - lift * 0.8, 1.6 + lift, s * 2.4, 3.1, col, 0.62); limb(Bm, f - lift * 0.8 - 1, 1 + lift, s * 2.4, f - lift * 0.8 + 3.2, 0.8 + lift * 0.7, s * 2.4, 2.8, col, 0.28); }
    }
    const lean = mv ? -0.16 : cr ? -0.1 : -0.03; child(mA, Bm, 0, hip + bob - 0.5, 0, o.twist, lean, 0); B.torso.put(mA, col, 0.92);
    const rk = o.kind === 'rocket', aim = o.ready ? o.aim : rk ? 0.25 : -0.42, kick = o.fire > 0 ? -1.4 : 0;
    child(mB, mA, 0.9, 13.2, 0, 0, clamp(aim * 0.5, -0.4, 0.4) - lean, 0); B.head.put(mB, col, 0.85); B[o.side > 0 ? 'helmet' : 'cap'].put(mB, col, 1);
    const gx = rk ? 1 : 5.2 + kick, gy = rk ? 12.2 : o.ready ? 9.2 : 6.6, gz = rk ? 4.6 : 1.6; child(mC, mA, gx, gy, gz, 0, aim - lean, 0); B[rk ? 'tube' : 'rifle'].put(mC, col, 1);
    const ca = cos(aim), sa = sin(aim), hx = gx + ca * (rk ? 5 : 6), hy = gy + sa * (rk ? 5 : 6) - 1.4, jx = gx + ca * (rk ? 1 : -2), jy = gy + sa * (rk ? 1 : -2) - 1.6;
    limb(mA, 0, 9.2, -4, lerp(0, hx, 0.45) + 0.4, lerp(9.2, hy, 0.5) - 2.6, -4.4, 2.7, col, 0.88); limb(mA, lerp(0, hx, 0.45) + 0.4, lerp(9.2, hy, 0.5) - 2.6, -4.4, hx, hy, gz - 0.6, 2.3, col, 0.8); limb(mA, 0, 9.2, 4, 1.2, 6, 5.4, 2.7, col, 0.88); limb(mA, 1.2, 6, 5.4, jx, jy, gz + 0.4, 2.3, col, 0.8);
  }

  // ── 효과: 입자는 계산 시간에 맞춰 움직인다(일시정지·배속이 그대로 적용)
  let parts = [], corpses = [], wrecks = [], scars = [], tracers = [], rings = [], bolts = [], flashK = 0, alarmK = 0; const cap = () => (Q.low ? 420 : 1200);
  function wipe() { parts = []; corpses = []; wrecks = []; scars = []; tracers = []; rings = []; bolts = []; flashK = alarmK = 0; }
  const add = (o) => { if (parts.length < cap()) parts.push(Object.assign({ t: 0, vx: 0, vy: 0, vz: 0, g: 0, drag: 0 }, o)); };
  const lampAt = (x, y, z, i, life) => { if (Q.low) return; const l = lamps[lampN++ % lamps.length]; l.position.set(x, y, z); l.i = i; l.t = 0; l.life = life; };
  const SM = lin('#3a2f33'), DUST = lin('#a07a58'), PALE = lin('#cfc6cc');
  const dustAt = (x, y, z, n, s, v = 14) => { for (let i = 0; i < n; i++) add({ k: 'smoke', x: x + rnd(-3, 3), y: y + rnd(0, 3), z: z + rnd(-3, 3), vx: rnd(-v, v), vy: rnd(4, 12), vz: rnd(-v, v), life: rnd(0.6, 1.3), s: s * rnd(0.6, 1.2), c: DUST, a: 0.34, grow: 2, drag: 1.5 }); };
  const FX = {
    boom({ x, y, z, r, big }) {
      const g = W.H(x, z), low0 = y - g < 14, n = Q.low ? 0.5 : 1; for (let i = 0; i < 4; i++) add({ k: 'fire', x: x + rnd(-1, 1) * r * 0.25, y: y + rnd(0, 0.4) * r, z: z + rnd(-1, 1) * r * 0.25, vy: rnd(10, 26), life: rnd(0.28, 0.5) + r / 240, s: r * rnd(0.32, 0.55), c: i ? [0.9, 0.3, 0.06] : [1, 0.62, 0.25], a: 0.8, grow: 0.9 });
      add({ k: 'fire', x, y, z, life: 0.1, s: r * 0.95, c: [1, 0.72, 0.42], a: 0.75, grow: 0.2 });
      for (let i = 0; i < min(16, r / 3.4) * n; i++) add({ k: 'smoke', x: x + rnd(-1, 1) * r * 0.4, y: y + rnd(0, 0.6) * r, z: z + rnd(-1, 1) * r * 0.4, vx: rnd(-9, 9), vy: rnd(12, 34), vz: rnd(-9, 9), life: rnd(1.5, 3.2), s: rnd(5, 8) + r * 0.17, c: SM, a: 0.62, grow: 1.9, drag: 0.6, hot: 0.35 });
      for (let i = 0; i < 9 * n; i++) { const a = random() * 6.3, v = rnd(60, 150); add({ k: 'spark', x, y: y + 2, z, vx: cos(a) * v, vy: rnd(50, 170), vz: sin(a) * v, g: 260, life: rnd(0.4, 0.9), s: 1.5, c: HOT, a: 1 }); }
      if (low0) { for (let i = 0; i < 12 * n; i++) { const a = random() * 6.3, v = rnd(8, 40); add({ k: 'smoke', x: x + cos(a) * 4, y: g + 3, z: z + sin(a) * 4, vx: cos(a) * v, vy: rnd(40, 105) * (0.5 + r / 90), vz: sin(a) * v, g: 130, life: rnd(0.7, 1.3), s: rnd(2.4, 5.5), c: mul(DUST, 0.55), a: 0.8, grow: 1.3 }); } if (r > 28) { scars.push({ x, z, y: g, n: W.nor(x, z), r: r * rnd(0.55, 0.75), t: 0 }); if (scars.length > 110) scars.shift(); } rings.push({ x, y: g, z, n: W.nor(x, z), r, t: 0, life: 0.42 }); }
      lampAt(x, y + 16, z, r * 34, 0.4 + r / 200); const pr = max(0, 1 - hypot(x - cam.x, z - cam.z) / (cam.dist * fit * 1.2)); if (pr > 0 && !Q.calm) { const k = min(1, r / 70) * pr * (Q.low ? 2.4 : 4.6), dx = cam.x - x, dz = cam.z - z, l = hypot(dx, dz) || 1; cam.kx = clamp(cam.kx + (dx / l) * k, -7, 7); cam.kz = clamp(cam.kz + (dz / l) * k, -7, 7); cam.ky = min(6, cam.ky + k * 0.7); } return pr;
    },
    shot(e) {
      const c = e.side > 0 ? [1, 0.9, 0.72] : [0.62, 1, 0.24]; tracers.push({ ...e, c, t: 0, life: e.aa ? 0.12 : 0.09 }); add({ k: 'fire', x: e.x, y: e.y, z: e.z, life: 0.06, s: e.aa ? 7 : 5.5, c: [1, 0.75, 0.35], a: 1, grow: 0.4 });
      if (e.hit && (e.veh || e.air)) for (let i = 0; i < 3; i++) add({ k: 'spark', x: e.tx, y: e.ty, z: e.tz, vx: rnd(-70, 70), vy: rnd(10, 80), vz: rnd(-70, 70), g: 200, life: rnd(0.15, 0.35), s: 1.1, c: HOT, a: 1 }); else if (!e.hit && !e.air) dustAt(e.tx, W.H(e.tx, e.tz), e.tz, 1, 3); else if (e.hit) add({ k: 'smoke', x: e.tx, y: e.ty, z: e.tz, vy: 5, life: 0.4, s: 2.4, c: DUST, a: 0.4, grow: 1.5 });
    },
    muzzle(e) { add({ k: 'fire', x: e.x, y: e.y, z: e.z, life: 0.1, s: 15, c: [1, 0.72, 0.35], a: 1, grow: 0.5 }); for (let i = 0; i < 4; i++) add({ k: 'smoke', x: e.x, y: e.y, z: e.z, vx: cos(e.a) * rnd(15, 70) + rnd(-8, 8), vy: rnd(0, 12), vz: sin(e.a) * rnd(15, 70) + rnd(-8, 8), life: rnd(0.4, 0.9), s: rnd(3, 5), c: PALE, a: 0.4, grow: 2, drag: 3 }); const g = W.H(e.x, e.z); if (e.y - g < 34) dustAt(e.x, g, e.z, 3, 4, 26); lampAt(e.x, e.y + 4, e.z, 900, 0.12); },
    debris({ x, y, z, n }) { for (let i = 0; i < n; i++) { const a = random() * 6.3, v = rnd(20, 95); add({ k: 'chunk', x, y, z, vx: cos(a) * v, vy: rnd(60, 190), vz: sin(a) * v, g: 320, life: rnd(1.4, 2.6), s: rnd(1.2, 3.4), rx: random() * 6, vr: rnd(-14, 14), c: mul(DUST, 0.35) }); } },
    death({ u }) { if (u.veh || u.air) { FX.debris({ x: u.x, y: u.y + 8, z: u.z, n: Q.low ? 6 : 14 }); wrecks.push({ type: u.type, x: u.x, y: u.y, z: u.z, a: u.a, ta: u.ta, side: u.side, t: 0, fall: u.air, vx: cos(u.a) * 40, vy: 0, vz: sin(u.a) * 40, spin: rnd(2, 5) * (random() < 0.5 ? -1 : 1), tilt: rnd(-0.12, 0.12), roll: rnd(-0.14, 0.14), id: u.id }); if (wrecks.length > 14) wrecks.shift(); } else { corpses.push({ x: u.x, y: u.y, z: u.z, a: u.a, kind: u.type, side: u.side, t: 0, way: random() < 0.6 ? 1 : -1, tw: rnd(-0.6, 0.6), walk: u.walk, col: u.side > 0 ? FRIEND : ENEMY }); if (corpses.length > 46) corpses.shift(); } },
    puff({ x, y, z }) { dustAt(x, y, z, 4, 4); },
    bolt({ x, y, z }) { const p = [[x, y, z]]; let a = x, b = y, c = z; while (b < y + 640) { b += rnd(16, 42); a += rnd(-17, 17); c += rnd(-17, 17); p.push([a, b, c]); } bolts.push({ p, t: 0, life: 0.38 }); flashK = 1; lampAt(x, y + 60, z, 7000, 0.4); },
    breach({ u }) { FX.boom({ x: 34, y: W.H(34, u.z) + 8, z: u.z, r: 34 }); alarmK = 1; },
  };
  const event = (k, d) => (W && FX[k] ? FX[k](d) : 0);
  function stepParts(dt) {
    const wd = Q.windV; for (const p of parts) { p.t += dt; const dr = Math.exp(-p.drag * dt); p.vx *= dr; p.vz *= dr; p.vy = p.vy * dr - p.g * dt; const w = p.k === 'smoke' ? 1 : 0; p.x += (p.vx + wd[0] * w) * dt; p.y += p.vy * dt; p.z += (p.vz + wd[1] * w) * dt; if (p.k === 'chunk') { p.rx += p.vr * dt; const g = W.H(p.x, p.z) + 1; if (p.y < g) { p.y = g; p.vy *= -0.32; p.vx *= 0.5; p.vz *= 0.5; p.vr *= 0.5; } } }
    const keep = (a, f) => { let j = 0; for (let i = 0; i < a.length; i++) if (f(a[i])) a[j++] = a[i]; a.length = j; }, age = (a) => { for (const o of a) o.t += dt; keep(a, (o) => o.t < o.life); };
    keep(parts, (p) => p.t < p.life); age(tracers); age(rings); age(bolts); for (const c of corpses) c.t += dt; keep(corpses, (c) => c.t < 9); for (const s of scars) s.t += dt; keep(scars, (s) => s.t < 60);
    for (const w of wrecks) { w.t += dt; if (w.fall) { w.vy -= 150 * dt; w.x += w.vx * dt; w.y += w.vy * dt; w.z += w.vz * dt; w.a += w.spin * dt; w.tilt -= 0.5 * dt; const g = W.H(w.x, w.z); if (random() < dt * 40) add({ k: 'smoke', x: w.x, y: w.y, z: w.z, vy: 8, life: 1.6, s: 6, c: SM, a: 0.6, grow: 2, hot: 0.5 }); if (w.y < g + 6) { w.fall = false; w.y = g + 3; w.spin = 0; FX.boom({ x: w.x, y: g + 2, z: w.z, r: 36 }); } } else if (w.t < 20 && random() < dt * (Q.low ? 3 : 7)) add({ k: 'smoke', x: w.x + rnd(-6, 6), y: w.y + 12, z: w.z + rnd(-4, 4), vy: rnd(18, 32), life: rnd(2, 3.6), s: rnd(5, 8), c: SM, a: 0.5 * (1 - w.t / 22), grow: 2.2, hot: w.t < 9 ? 0.7 : 0 }); }
    keep(wrecks, (w) => w.t < 26); flashK = max(0, flashK - dt * 3); alarmK = max(0, alarmK - dt * 1.4); for (const l of lamps) { l.t += dt; const k = 1 - l.t / l.life; l.intensity = k > 0 ? l.i * k * k : 0; }
  }

  // ── 유닛 그리기
  const tilt = [0, 0], slope = (x, z, a, d) => { const c = cos(a), s = sin(a), H = W.G.h; tilt[0] = Math.atan2(H(x + c * d, z + s * d) - H(x - c * d, z - s * d), 2 * d); tilt[1] = -Math.atan2(H(x - s * 11, z + c * 11) - H(x + s * 11, z - c * 11), 22); };
  function machine(u, x, y, z, a, ta, col, dead) { // 차량·항공기
    const t = u.type, tm = U.uTime.value * 1; let rec = u.recoil > 0 ? u.recoil * 26 : 0;
    if (!UNIT[t].air) { slope(x, z, a, 18); pose(mA, x, y, z, a, tilt[0] + (u.recoil > 0 ? u.recoil * 0.14 : 0) + (dead ? u.tilt : 0), tilt[1] + (dead ? u.roll : 0)); }
    const tw = wrapA(ta - a);
    if (t === 'badger') { B.badger.put(mA, col); child(mB, mA, 0, 15.5, 0, tw, dead ? 0.08 : 0); B.badgerTurret.put(mB, col); child(mC, mB, 12 - rec, 4, 0, 0, dead ? -0.16 : u.aim - tilt[0] * cos(tw)); B.badgerGun.put(mC, col); }
    else if (t === 'heavy') { B.heavy.put(mA, col); child(mB, mA, -2, 21, 0, tw, dead ? 0.06 : 0); B.heavyTurret.put(mB, col); child(mC, mB, 17 - rec * 1.3, 5.6, 0, 0, dead ? -0.14 : u.aim - tilt[0] * cos(tw)); B.heavyGun.put(mC, col); }
    else if (t === 'armor') B.armor.put(mA, col);
    else if (t === 'flak') { B.flak.put(mA, col); child(mB, mA, -10, 16.5, 0, tw); B.flakTurret.put(mB, col); child(mC, mB, 1, 7, 0, 0, dead ? 0.2 : u.aim || 0.6); B.flakGun.put(mC, col); }
    else if (t === 'launcher') { B.launcher.put(mA, col); child(mB, mA, -31, 12.6, 0, 0, (u.raise || 0) * 0.62); child(mC, mB, 36, 0, 0); B.launcherPod.put(mC, col); } // 뒤쪽을 축으로 앞이 들린다
    else {
      const T2 = dead ? u.tilt : t === 'scout' ? 0 : -(u.tilt || 0), R2 = dead ? 0.3 : t === 'scout' ? (u.tilt || 0) * 0.9 : 0; pose(mA, x, y, z, a, T2, R2); B[t].put(mA, col); if (dead) return;
      if (t === 'hornet') { child(mB, mA, 0, 11.4, 0, tm * 34); B.rotor.put(mB, col); child(mB, mA, -41, 9, 1.6, 0, tm * 40); B.tailRotor.put(mB, col); disc(mA, 0, 11.6, 27); }
      else if (t === 'pelican') { child(mB, mA, 24, 15.6, 0, tm * 26); B.rotorBig.put(mB, col); child(mB, mA, -31, 22.6, 0, -tm * 26); B.rotorBig.put(mB, col); disc(mA, 24, 15.8, 34); disc(mA, -31, 22.8, 34); if (u.state === 'drop') { v3.set(x, y - 8, z); const g = W.G.h(x, z), l = y - 8 - g; if (l > 0) for (const s of [-5, 5]) { pose(mB, x + s, g, z); mB.scale(s0.set(0.6, l, 0.6)); B.limb.put(mB, col, 0.4); } } }
      else if (t === 'scout') { child(mB, mA, 16.5, 0, 0, 0, 0, tm * 40); B.prop.put(mB, col); }
      if (t !== 'scout') { const g = W.G.h(x, z); if (y - g < 105 && random() < Q.dtS * 26) { const an = random() * 6.3; add({ k: 'smoke', x: x + cos(an) * 24, y: g + 2, z: z + sin(an) * 24, vx: cos(an) * 60, vy: 4, vz: sin(an) * 60, life: 0.7, s: 5, c: DUST, a: 0.22 * (1 - (y - g) / 110), grow: 2, drag: 2 }); } }
    }
  }
  const disc = (m, x, y, r) => { v3.set(x, y, 0).applyMatrix4(m); decal.put(v3.x, v3.y - 1, v3.z, r, [0.8, 0.75, 0.8], 0.13, [0, 1, 0]); };
  const gather = (n, dt) => random() < n * dt;
  function drawUnit(u, al, dt) {
    const x = lerp(u.px, u.x, al), y = lerp(u.py, u.y, al), z = lerp(u.pz, u.z, al), a = u.pa + wrapA(u.a - u.pa) * al, ta = u.pta + wrapA(u.ta - u.pta) * al; u.vx = x; u.vy = y; u.vz = z; if (!seen(x, y, z, u.veh || u.air ? 90 : 50)) return;
    let col = u.side > 0 ? FRIEND : ENEMY; if (u.hitT > 0) col = mixc(col, HOT, u.hitT * 5);
    if (u.dig) { const g = W.G.h(x, z); if (u.digging && gather(16, dt)) dustAt(x - cos(a) * 6, g, z - sin(a) * 6, 1, 5, 9); if (u.digging && gather(9, dt)) add({ k: 'chunk', x, y: g + 1, z, vx: rnd(-20, 20), vy: rnd(24, 60), vz: rnd(-20, 20), g: 200, life: 0.7, s: rnd(0.8, 1.8), rx: 0, vr: 9, c: mul(DUST, 0.4) }); decal.put(x, g, z, 13, mul(DUST, 0.3), 0.75, W.nor(x, z)); if (u.side > 0) { pose(mA, x, g - 3, z, a); B[u.type].put(mA, FRIEND, 0.9); for (let i = 1; i < 6; i++) decal.put(x - cos(a) * i * 13, W.G.h(x - cos(a) * i * 13, z - sin(a) * i * 13), z - sin(a) * i * 13, u.type === 'burrow' ? 4.6 : 2.6, u.type === 'burrow' ? FRIEND : AMBER, 0.55 - i * 0.085, [0, 1, 0]); } return; }
    if (Q.low && !u.air) decal.put(x + 3, W.G.h(x, z), z + 3, u.veh ? 30 : 9, [0.02, 0.01, 0.03], 0.5, W.nor(x, z));
    if (u.air) decal.put(x - SUN.x * 60, W.H(x - SUN.x * 60, z - SUN.z * 60), z - SUN.z * 60, u.type === 'pelican' ? 38 : 27, [0.02, 0.01, 0.03], Q.low ? 0.4 : 0, W.nor(x, z));
    if (u.veh || u.air) { machine(u, x, y, z, a, ta, col); if (u.veh && u.moving) { if (gather(Q.low ? 5 : 12, dt)) dustAt(x - cos(a) * 24, y + 1, z - sin(a) * 24 + rnd(-10, 10), 1, 5, 8); if (gather(4, dt)) add({ k: 'smoke', x: x - cos(a) * 26, y: y + 15, z: z - sin(a) * 26, vy: 9, life: 0.9, s: 3, c: SM, a: 0.35, grow: 2.2 }); } if (u.hp < u.max * 0.45 && gather(7, dt)) add({ k: 'smoke', x, y: y + (u.air ? 4 : 18), z, vy: 16, life: 1.7, s: 5, c: SM, a: 0.5, grow: 2 }); return; }
    const pr = u.para || 0; pose(mA, x, y + pr, z, a); mC.copy(mA); if (pr > 0) { B.chute.put(mA, col, 0.95); for (const s of [-1, 1]) limb(mC, 0, 24, s * 3, s * 3, 37, s * 13, 0.5, col, 0.4); mA.copy(mC); }
    mBody.copy(mA); soldier(mBody, { kind: u.type, side: u.side, crouch: u.crouch, moving: u.moving, walk: u.walk, idle: U.uTime.value + u.id, twist: wrapA(ta - a), aim: u.aim, ready: !!(u.target && !u.target.dead) && (u.crouch || u.order), fire: u.fireT }, col);
  }
  const mBody = new T.Matrix4();
  function drawWorldItems(G, al, dt) {
    for (const m of G.mines) if (seen(m.x, m.y, m.z, 12)) { pose(mA, m.x, m.y - 0.6, m.z, m.id, 0, 0, m.side > 0 ? 1 : 0.9); B.mine.put(mA, m.side > 0 ? FRIEND : ENEMY, m.side > 0 ? 0.75 : 0.35); if (m.side > 0 && (G.t * 2 + m.id * 0.3) % 1 < 0.4) { pose(mA, m.x, m.y + 2.4, m.z); B.lamp.put(mA, [1, 1, 1]); } }
    for (const s of G.shots) {
      const x = lerp(s.px, s.x, al), y = lerp(s.py, s.y, al), z = lerp(s.pz, s.z, al), sp = hypot(s.vx, s.vy, s.vz) || 1, yaw = Math.atan2(s.vz, s.vx), pit = Math.asin(clamp(s.vy / sp, -1, 1)), col = s.side > 0 ? FRIEND : ENEMY; pose(mA, x, y, z, yaw, pit, 0, s.k === 'heavybomb' ? 1.9 : 1);
      if (s.k === 'tankshell') { B.shell.put(mA, col); fire.put(x, y, z, 7, HOT, 0.8); } else if (/bomb|mortar|canister|minelet/.test(s.k)) B.bomb.put(mA, col, 0.8);
      else { B[s.k === 'lance' || s.k === 'falcon' ? 'bigMissile' : 'missile'].put(mA, col); const n = s.k === 'lance' ? 20 : 12, bx = x - (s.vx / sp) * n, by = y - (s.vy / sp) * n, bz = z - (s.vz / sp) * n; fire.put(bx, by, bz, rnd(5, 8), [1, 0.6, 0.25], 1); s.tr = (s.tr || 0) + sp * dt; const gap = Q.low ? 9 : 5; while (s.tr > gap) { s.tr -= gap; const f = s.tr / sp; add({ k: 'smoke', x: bx - s.vx * f, y: by - s.vy * f, z: bz - s.vz * f, vy: 3, life: rnd(0.8, 1.5), s: Q.low ? 3.6 : 2.6, c: s.side > 0 ? PALE : mixc(PALE, ENEMY, 0.25), a: 0.42, grow: 2.1 }); } }
    }
    for (const f of G.flyby) { pose(mA, lerp(f.px ?? f.x, f.x, al), f.y, f.z, 0, 0, sin(f.t * 1.3) * 0.03, 1.25); B.bomber.put(mA, FRIEND); }
    for (const s of G.smokes) for (let i = 0; i < (Q.low ? 1 : 2); i++) if (gather(Q.low ? 26 : 34, dt)) { const a = random() * 6.3, r = Math.sqrt(random()) * s.r, x = s.x + cos(a) * r, z = s.z + sin(a) * r; add({ k: 'smoke', x, y: W.H(x, z) + rnd(4, 42), z, vx: rnd(-4, 4), vy: 2, vz: rnd(-4, 4), life: rnd(2.4, 3.8), s: rnd(17, 27), c: PALE, a: 0.36, grow: 0.8, soft: 1 }); }
    const hq = G.hq / G.hqMax; if (hq < 0.66 && gather(9, dt)) add({ k: 'smoke', x: -22 + rnd(-12, 12), y: W.hqY + 34, z: rnd(-26, 26), vy: rnd(20, 36), life: rnd(2, 4), s: rnd(6, 11), c: SM, a: 0.6 * (1 - hq), grow: 2.4, hot: hq < 0.33 ? 0.8 : 0 }); if (hq < 0.33 && gather(18, dt)) add({ k: 'fire', x: -14 + rnd(-14, 14), y: W.hqY + 27, z: rnd(-30, 30), vy: rnd(14, 30), life: rnd(0.3, 0.7), s: rnd(5, 10), c: [1, 0.45, 0.12], a: 0.9, grow: -0.6 });
    for (const m of W.extra) m.visible = G.items.rd_fort.done;
  }
  function drawEffects() {
    for (const c of corpses) { const k = min(1, c.t * 2.6), e = k * k, s = c.t > 7 ? (c.t - 7) * 5 : 0; pose(mBody, c.x - cos(c.a) * e * 5 * c.way, c.y + e * 1.6 - s, c.z - sin(c.a) * e * 5 * c.way, c.a, e * 1.5 * c.way, c.tw * e * 0.4); soldier(mBody, { kind: c.kind, side: c.side, walk: c.walk, moving: true, crouch: false, twist: c.tw, aim: -0.4 }, mixc(c.col, CHAR, min(0.72, c.t * 0.4))); }
    for (const w of wrecks) { const s = w.t > 22 ? (w.t - 22) * 7 : 0; machine(Object.assign(w, { aim: 0, raise: 0.3 }), w.x, w.y - s, w.z, w.a, w.ta + 0.5, mixc(w.side > 0 ? FRIEND : ENEMY, CHAR, 0.982), true); if (w.t < 9 && !w.fall) fire.put(w.x + sin(w.t * 9) * 3, w.y + 14, w.z, rnd(9, 15) * (1 - w.t / 10), [1, 0.4, 0.1], 0.85); }
    for (const s of scars) decal.put(s.x, s.y, s.z, s.r, [0.012, 0.009, 0.01], 0.7 * min(1, (60 - s.t) / 12), s.n);
    for (const r of rings) { const k = r.t / r.life; glow.put(r.x, r.y, r.z, r.r * (0.7 + 2.4 * k), [1, 0.72, 0.45], 0.5 * (1 - k), r.n, 0.86); glow.put(r.x, r.y, r.z, r.r * 2.7, [1, 0.45, 0.14], 0.55 * (1 - k) ** 2, r.n); }
    for (const p of parts) {
      const k = p.t / p.life; if (p.k === 'smoke') { const h = p.hot ? max(0, p.hot - k * 1.6) : 0; smoke.put(p.x, p.y, p.z, p.s * (1 + k * p.grow), h > 0 ? mixc(p.c, [1, 0.42, 0.12], h) : p.c, p.a * (p.soft ? sin(PI * k) : (1 - k) * min(1, k * 9 + 0.3))); }
      else if (p.k === 'fire') fire.put(p.x, p.y, p.z, max(0.1, p.s * (1 + k * p.grow)), p.c, p.a * (1 - k)); else if (p.k === 'spark') fire.put(p.x, p.y, p.z, p.s * 1.6, p.c, 1 - k); else { pose(mA, p.x, p.y, p.z, p.rx, p.rx * 1.7, 0, p.s); B.chunk.put(mA, mixc([0.9, 0.3, 0.08], p.c, min(1, p.t * 2.2))); }
    }
    for (const t of tracers) { const k = t.t / t.life, a = min(1, k + 0.45), b = max(0, k - 0.05); streak(lerp(t.x, t.tx, b), lerp(t.y, t.ty, b), lerp(t.z, t.tz, b), lerp(t.x, t.tx, a), lerp(t.y, t.ty, a), lerp(t.z, t.tz, a), t.aa ? 1.5 : 1.1, t.c, 1.2 - k); }
    for (const b of bolts) { const k = 1 - b.t / b.life; for (let i = 1; i < b.p.length; i++) streak(...b.p[i - 1], ...b.p[i], 3.2, [0.8, 0.88, 1], k * (random() < 0.15 ? 0.3 : 1.4)); }
  }
  function streak(ax, ay, az, bx, by, bz, t, c, k) { const dx = bx - ax, dy = by - ay, dz = bz - az, l = hypot(dx, dy, dz) || 1; pose(mA, (ax + bx) / 2, (ay + by) / 2, (az + bz) / 2, Math.atan2(dz, dx), Math.asin(clamp(dy / l, -1, 1))); mA.scale(s0.set(l, t, t)); B.tracer.put(mA, c, k); }

  // ── 땅 위 표시선(공습 범위, 투하 지점, 이동 지점): 지형을 따라 굽는 띠
  const RN = 720, ribG = new T.BufferGeometry(), ribP = new Float32Array(RN * 18), ribC = new Float32Array(RN * 18); ribG.setAttribute('position', new T.BufferAttribute(ribP, 3).setUsage(T.DynamicDrawUsage)); ribG.setAttribute('color', new T.BufferAttribute(ribC, 3).setUsage(T.DynamicDrawUsage)); const rib = new T.Mesh(ribG, new T.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.92, depthTest: false, side: T.DoubleSide, fog: false })); rib.frustumCulled = false; rib.renderOrder = 9; scene.add(rib); let ribN = 0;
  function line3(pts, w, c, dash) { for (let i = 1; i < pts.length; i++) { if ((dash && i % 2) || ribN >= RN) continue; const [ax, az] = pts[i - 1], [bx, bz] = pts[i], l = hypot(bx - ax, bz - az) || 1, nx = (-(bz - az) / l) * w, nz = ((bx - ax) / l) * w, q = [[ax - nx, az - nz], [ax + nx, az + nz], [bx + nx, bz + nz], [ax - nx, az - nz], [bx + nx, bz + nz], [bx - nx, bz - nz]]; q.forEach(([x, z], j) => { const o = ribN * 18 + j * 3; ribP[o] = x; ribP[o + 1] = W.H(x, z) + 1.6; ribP[o + 2] = z; ribC.set(c, o); }); ribN++; } }
  const circle = (x, z, r, n = 56) => Array.from({ length: n + 1 }, (_, i) => [x + cos((i / n) * 6.2832) * r, z + sin((i / n) * 6.2832) * r]), rect = (x, z, a, b) => { const p = [], e = [[x - a, z - b], [x + a, z - b], [x + a, z + b], [x - a, z + b], [x - a, z - b]]; for (let i = 1; i < 5; i++) for (let j = 0; j <= 14; j++) p.push([lerp(e[i - 1][0], e[i][0], j / 14), lerp(e[i - 1][1], e[i][1], j / 14)]); return p; };
  function marks(ui) {
    ribN = 0; for (const u of ui.sel) if (!u.dead) { const r = u.veh || u.air ? 32 : u.dig ? 20 : 11, x = u.vx ?? u.x, z = u.vz ?? u.z; line3(circle(x, z, r, 28), 1.1, AMBER); if (u.air) line3([[x - 5, z], [x + 5, z]], 1, AMBER); if (u.order) { line3([[x, z], [u.order.x, u.order.z]].flatMap((p, i, a) => (i ? [] : Array.from({ length: 19 }, (_, j) => [lerp(a[0][0], a[1][0], j / 18), lerp(a[0][1], a[1][1], j / 18)]))), 0.7, AMBER, true); line3(circle(u.order.x, u.order.z, 6, 16), 0.9, AMBER); } if (u.drop && u.state === 'move') { line3(circle(u.drop.x, u.drop.z, 22, 30), 1.2, FRIEND, true); line3(circle(u.drop.x, u.drop.z, 4, 10), 1, FRIEND); } }
    const t = ui.aim; if (t) { const c = t.bad ? RED : AMBER; if (t.kind === 'thunder') { line3(rect(t.x, t.z, t.r, 110), 1.8, c); line3([[t.x - t.r - 60, t.z], [t.x - t.r - 10, t.z]], 1.6, c); } else if (t.kind === 'mine') for (let i = -2; i < 3; i++) line3(circle(t.x, clamp(t.z + i * 36, -FIELD, FIELD), 15, 22), 1.2, c); else if (t.r > 30) line3(circle(t.x, t.z, t.r), 1.8, c); line3(circle(t.x, t.z, 9, 20), 1.4, c); for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) line3([[t.x + a * 5, t.z + b * 5], [t.x + a * 17, t.z + b * 17]], 1.1, c); }
    ribG.setDrawRange(0, ribN * 6); if (ribN) for (const k of ['position', 'color']) ribG.attributes[k].needsUpdate = true; rib.visible = ribN > 0;
  }

  // ── 날씨와 빛
  const wxNow = { sun: 1, amb: 1, far: 1, tk: 0, tint: new T.Color() }, tC = new T.Color(); let wetK = 0, snowK = 0;
  function atmosphere(G, dt) {
    const w = G.wx, a = WX[w.kind], c = WX.clear, k = w.k; for (const f of ['sun', 'amb', 'far', 'tk']) wxNow[f] = lerp(c[f], a[f], k); wxNow.tint.set(a.tint); const li = W.look || (W.look = LOOK[G.li]);
    sun.intensity = 3.7 * wxNow.sun; hemi.intensity = 1.35 * wxNow.amb + flashK * 3; hemi.color.set('#a79ad6').lerp(tC.copy(wxNow.tint).multiplyScalar(2.4), wxNow.tk * 0.6); hemi.groundColor.set('#7a4c3a').lerp(tC.copy(wxNow.tint), wxNow.tk * 0.6); fill.color.set('#f0dcd8').lerp(tC.set('#aeb8e0'), wxNow.tk * 0.6); fill.intensity = 1.05 * wxNow.amb; U.uRim.value.set('#ff9a55').multiplyScalar(0.25 + 0.75 * wxNow.sun); skyU.tint.value.copy(wxNow.tint); skyU.tk.value = wxNow.tk; skyU.flash.value = flashK; skyU.shift.value = cam.x * 0.00022;
    fog.color.set(li.hor).lerp(tC.set(li.ridge), 0.42).lerp(wxNow.tint, wxNow.tk * 0.85); const D = cam.dist * fit; fog.far = 2900 * wxNow.far + D * 0.7; fog.near = lerp(D * 0.75, D + 420, clamp(wxNow.far * 1.3 - 0.3, 0, 1)); renderer.setClearColor(fog.color);
    const wet = w.kind === 'rain' || w.kind === 'storm' ? k : 0, sn = w.kind === 'snow' ? k : 0; wetK += clamp(wet - wetK, -dt * 0.06, dt * 0.12); snowK += clamp(sn - snowK, -dt * 0.05, dt * 0.06); U.uWet.value = wetK; U.uSnow.value = snowK * 0.92;
    const wind = w.kind === 'storm' || w.kind === 'wind' ? k : 0; U.uSway.value = 0.18 + wind * 1.1; U.uWind.value.set(w.dx, w.dz); Q.windV = [w.dx * wind * 34 + 5, w.dz * wind * 34];
    rain.visible = snow.visible = false; wxU.uCam.value.set(cam.x, cam.y + 90, cam.z + D * 0.25); wxU.uK.value = k;
    if (k > 0.02) { if (wet) { rain.visible = true; wxU.uVel.value.set(w.dx * wind * 150 - 25, -760, w.dz * wind * 150); wxU.uLen.value = 0.03; wxU.uCol.value.set('#b9c6e6'); wxU.uA.value = 0.34; } else if (sn) { snow.visible = true; wxU.uVel.value.set(8, -52, 6); wxU.uCol.value.set('#f4f5ff'); wxU.uA.value = 0.85; } else if (w.kind === 'wind') { rain.visible = true; wxU.uK.value = k * 0.22; wxU.uVel.value.set(w.dx * 520, -12, w.dz * 520); wxU.uLen.value = 0.09; wxU.uCol.value.set('#e8bf8c'); wxU.uA.value = 0.32; if (gather(16, dt)) add({ k: 'smoke', x: cam.x + rnd(-400, 400), y: W.H(cam.x, cam.z) + rnd(2, 16), z: rnd(-160, 160), life: 1.8, s: rnd(12, 24), c: DUST, a: 0.13, grow: 1.4, soft: 1 }); } }
  }
  function shadows() {
    if (!sun.castShadow) { sun.position.copy(SUN).multiplyScalar(1000); sun.target.position.set(0, 0, 0); return; }
    const R = clamp(cam.dist * fit * 1.05, 260, 900), s = sun.shadow.camera, u = (R * 2) / sun.shadow.mapSize.x, tx = Math.round(cam.x / u / 4) * u * 4, tz = Math.round((cam.z - R * 0.12) / u / 4) * u * 4; if (abs(s.right - R) > 1) { s.left = s.bottom = -R; s.right = s.top = R; s.near = 50; s.far = 2600; s.updateProjectionMatrix(); } sun.target.position.set(tx, cam.y, tz); sun.position.copy(sun.target.position).addScaledVector(SUN, 1300);
  }

  // ── 화질. high: 그림자·폭발 조명·구름. low: 그림자 대신 발밑 그늘.
  const Q = { low, scale: 1, calm: matchMedia('(prefers-reduced-motion:reduce)').matches, windV: [5, 0], dtS: 0 };
  function setLow(v, scale = 1) { Q.low = v; Q.scale = scale; sun.castShadow = !v; for (const l of lamps) l.visible = !v; skyU.cloud.value = v ? 0 : 1; resize(SW, SH); }
  function resize(w, h) { SW = w; SH = h; renderer.setPixelRatio(min(Q.low ? (w * h < 5e5 ? 1.25 : 1) : 1.75, devicePixelRatio || 1) * Q.scale); renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); fit = clamp(1.3 / camera.aspect, 1, 1.45); }

  function render({ dtSim, dtReal, alpha, ui }) {
    const G = W.G; U.uTime.value += dtSim; Q.dtS = dtSim; moveCamera(dtReal); stepParts(dtSim); atmosphere(G, dtSim); shadows(); sky.position.copy(camera.position);
    for (const u of G.units) if (!u.dead) drawUnit(u, alpha, dtSim); drawWorldItems(G, alpha, dtSim); drawEffects(); marks(ui);
    { const p = W.flag.geometry.attributes.position, t = U.uTime.value * (3 + U.uSway.value * 5); for (let i = 0; i < p.count; i++) { const x = p.getX(i) + 13; p.setZ(i, sin(t - x * 0.32) * x * 0.12); } p.needsUpdate = true; W.flag.rotation.y = -Math.atan2(U.uWind.value.y, U.uWind.value.x) * U.uSway.value * 0.6; }
    flush(); renderer.render(scene, camera);
  }
  const flush = () => { for (const k in B) B[k].end(); for (const s of [smoke, fire, decal, glow]) s.end(); };

  // ── 생산 카드 그림: 같은 모형을 작은 화면에 한 장씩 찍는다
  function icons(keys, w = 184, h = 92) {
    const out = {}, keep = [fog.near, fog.far, W], stage = { H: () => 0, nor: () => [0, 1, 0], G: { h: () => 0 } }; if (W) W.grp.visible = false; W = stage; fog.near = 1e6; fog.far = 1e7; const bg = scene.background, tex = (() => { const c = document.createElement('canvas'); c.width = 2; c.height = 64; const x = c.getContext('2d'), g = x.createLinearGradient(0, 0, 0, 64); g.addColorStop(0, '#3a2747'); g.addColorStop(0.62, '#a4513f'); g.addColorStop(1, '#5c3230'); x.fillStyle = g; x.fillRect(0, 0, 2, 64); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; return t; })();
    scene.background = tex; sky.visible = false; const cs = sun.castShadow; sun.castShadow = false; for (const l of lamps) l.intensity = 0; hemi.intensity = 1.8; sun.intensity = 3; sun.position.set(-0.6, 0.9, 0.7); sun.target.position.set(0, 0, 0); fill.intensity = 0.8; renderer.setPixelRatio(1); renderer.setSize(w, h, false); const c2 = new T.PerspectiveCamera(24, w / h, 1, 4000); frustum.setFromProjectionMatrix(pm.makeScale(1e-6, 1e-6, 1e-6));
    const shot = (r, y, yaw = -0.62, up = 0.3) => { c2.position.set(sin(yaw) * r, y + r * up, cos(yaw) * r); c2.lookAt(0, y, 0); c2.updateMatrixWorld(); }, unit = (type, o = {}) => drawUnit({ type, id: 1, side: 1, px: 0, py: 0, pz: 0, pa: 0, pta: 0, x: 0, y: 0, z: 0, a: 0, ta: 0, aim: 0.05, hp: 1, max: 1, walk: 1, veh: UNIT[type].veh, air: UNIT[type].air, crouch: false, order: 1, target: {}, moving: !UNIT[type].veh, state: 'move', ...o }, 1, 0);
    const D = {
      ranger() { unit('ranger'); shot(88, 16); }, rocket() { unit('rocket'); shot(92, 17); }, badger() { unit('badger', { ta: 0.25, pta: 0.25 }); shot(165, 13); }, hornet() { unit('hornet'); shot(185, 0, -0.62, 0.12); }, pelican() { unit('pelican'); shot(225, 4, -0.62, 0.14); },
      burrow() { pose(mA, 0, 0, 0); B.burrow.put(mA, FRIEND); shot(112, 0); }, mole() { pose(mA, 0, 0, 0, 0, -0.1); B.mole.put(mA, FRIEND); shot(100, 0); }, lance() { pose(mA, 0, 0, 0, 0, 0.3); B.bigMissile.put(mA, FRIEND); fire.put(-23, -7, 0, 8, [1, 0.6, 0.2], 1); shot(120, 0, -0.2, 0.1); }, falcon() { pose(mA, 2, 2, 0, 0, 0.95); B.bigMissile.put(mA, FRIEND); fire.put(-11, -17, 0, 7, [1, 0.6, 0.2], 1); shot(125, 0, -0.2, 0.1); },
      hail() { for (let i = 0; i < 4; i++) { pose(mA, i * 19 - 30, 13 - i * 7 + (i % 2) * 9, (i % 2) * 14, 0, -1); B.bomb.put(mA, FRIEND); } shot(140, 0, 0, 0.1); }, smoke() { for (let i = 0; i < 9; i++) smoke.put((i - 4) * 9, sin(i * 2.1) * 7, cos(i * 3) * 9, 13 + (i % 3) * 3, PALE, 0.5); shot(150, 0, 0, 0.1); }, mine() { for (let i = -1; i < 2; i++) { pose(mA, i * 20, 0, i * 3); B.mine.put(mA, FRIEND); pose(mA, i * 20, 3, i * 3); B.lamp.put(mA, [1, 1, 1]); } shot(125, 2, -0.2, 0.45); },
      thunder() { pose(mA, 0, 8, 0); B.bomber.put(mA, FRIEND); for (let i = 0; i < 4; i++) { pose(mA, i * 17 - 34, -14 - i * 3, 0, 0, -0.5, 0, 1.3); B.bomb.put(mA, FRIEND); } shot(330, -2, -0.55, 0.22); }, fort() { const m = new T.InstancedMesh(M.sandbag, hardMat, 2), c = new T.Color('#c9ad80'); [0, 1].forEach((i) => { m.setMatrixAt(i, pose(mA, i * 16 - 6, 0, i * 10 - 6, 0.15)); m.setColorAt(i, c); }); live.add(m); shot(130, 5, 1.1, 0.35); return () => { live.remove(m); m.dispose(); }; },
    };
    renderer.render(scene, c2); // 첫 장은 새 묶음의 버퍼와 셰이더를 준비하는 데 쓴다
    for (const k of keys) { const c = document.createElement('canvas'); c.width = w; c.height = h; out[k] = c; const f = D[k]; if (!f) continue; const undo = f(); flush(); renderer.render(scene, c2); c.getContext('2d').drawImage(canvas, 0, 0, w, h); if (undo) undo(); }
    scene.background = bg; tex.dispose(); sky.visible = true; sun.castShadow = cs; parts.length = 0; [fog.near, fog.far, W] = keep; if (W) W.grp.visible = true; setLow(Q.low, Q.scale); return out;
  }
  const spanX = () => { const a = pickGround(0, SH * 0.62), b = pickGround(SW, SH * 0.62); return a && b ? abs(b.x - a.x) : 700; };
  setLow(low);
  return { setWorld, render, event, resize, setLow, icons, project, pickGround, pickUnit, midY, spanX, goal, cam, Q, ZOOM, snap() { Object.assign(cam, { x: goal.x, z: goal.z, dist: goal.dist, yaw: goal.yaw, pitch: goal.pitch, y: null }); }, get alarm() { return alarmK; }, get fit() { return fit; }, get info() { return renderer.info.render; }, renderer };
}
