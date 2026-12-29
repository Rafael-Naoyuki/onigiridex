"use strict";
/* OnigiriDex — the dressed character of the Outfit editor. Data: app/avatar (tools/avatar_build.py).
   Every piece is its own mesh. Clothes follow the bones of the body, hair and headwear ride on the head bone,
   and the body is hidden where a piece says so (the game's "eracers" boxes). Matrices are the game's: row vectors,
   kept as 12 numbers (rows of a 4x4 without the last column). */
const AV = {
  ix: null, base: "avatar/", far: "https://rafael-naoyuki.github.io/onigiridex/avatar/",
  async get(path, type){
    for (const b of this.base == this.far ? [this.far] : [this.base, this.far]){
      const r = await fetch(b + path).catch(() => null);
      if (r && r.ok){ this.base = b; return r[type](); }     // the desktop version has no model files: they come from the site
    }
    throw new Error("Could not load " + path);
  },
  _p: null,
  index(){ return this._p || (this._p = Promise.all([this.get("index.json", "json"), this.get("acc.json", "json").catch(() => null), this.get("wpn.json", "json").catch(() => null)]).then(([j, a, w]) => { j.acc = a || {a: {}, e: []}; j.wpn = w || {w: {}, e: []}; return this.ix = j; }).catch(e => { this._p = null; throw e; })); },
  async bin(path){
    const z = await this.get(path, "blob"), ab = await new Response(z.stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer();
    const n = new DataView(ab).getUint32(0, true), h = JSON.parse(new TextDecoder().decode(new Uint8Array(ab, 4, n))); let o = 4 + n;
    return {h, take: (C, len) => { const a = new C(ab, o, len); o += Math.ceil(len * C.BYTES_PER_ELEMENT / 4) * 4; return a; }};
  },
};
const mMul = (a, b, o = new Float32Array(12)) => { for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) o[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j] + (i == 3 ? b[9 + j] : 0); return o; };
function mTRS(p, q, o = new Float32Array(12)){
  const [w, x, y, z] = q;
  o[0] = 1 - 2 * (y * y + z * z); o[1] = 2 * (x * y + z * w); o[2] = 2 * (x * z - y * w); o[3] = 2 * (x * y - z * w); o[4] = 1 - 2 * (x * x + z * z); o[5] = 2 * (y * z + x * w);
  o[6] = 2 * (x * z + y * w); o[7] = 2 * (y * z - x * w); o[8] = 1 - 2 * (x * x + y * y); o[9] = p[0]; o[10] = p[1]; o[11] = p[2]; return o;
}
// the engine's setHPB, with scale before it and position after it
function mHPB(p, [h, x, b], s){
  const c = Math.cos, n = Math.sin, mul = (A, B) => A.map(r => [0, 1, 2].map(j => r[0] * B[0][j] + r[1] * B[1][j] + r[2] * B[2][j]));
  const R = mul(mul([[c(b), n(b), 0], [-n(b), c(b), 0], [0, 0, 1]], [[1, 0, 0], [0, c(x), n(x)], [0, -n(x), c(x)]]), [[c(h), 0, -n(h)], [0, 1, 0], [n(h), 0, c(h)]]);
  return new Float32Array([...R.flatMap((r, i) => r.map(v => v * s[i])), ...p]);
}
const HEAD_ROT = [-Math.PI / 2, -Math.PI / 2, 0];

// ---- motion: `tr` holds frames f0..f1 of n bones; poses are {q, p} arrays
const newPose = n => ({q: new Float32Array(n * 4), p: new Float32Array(n * 3)});
function sampleFrame(tr, n, f, o){
  f = Math.max(tr.a, Math.min(tr.b, f)); const i = Math.min(Math.floor(f), tr.b), k = f - i, A = (i - tr.a) * n, B = Math.min(i + 1 - tr.a, tr.b - tr.a) * n;
  for (let b = 0; b < n; b++){
    const x = (A + b) * 4, y = (B + b) * 4, Q = tr.q, d = Q[x] * Q[y] + Q[x + 1] * Q[y + 1] + Q[x + 2] * Q[y + 2] + Q[x + 3] * Q[y + 3] < 0 ? -k : k; let l = 0;
    for (let c = 0; c < 4; c++){ const v = o.q[b * 4 + c] = Q[x + c] * (1 - k) + Q[y + c] * d; l += v * v; }
    l = Math.sqrt(l) || 1; for (let c = 0; c < 4; c++) o.q[b * 4 + c] /= l;
    for (let c = 0; c < 3; c++) o.p[b * 3 + c] = tr.p[(A + b) * 3 + c] * (1 - k) + tr.p[(B + b) * 3 + c] * k;
  }
  return o;
}
function mixPose(a, b, k, o){
  for (let i = 0; i < a.q.length; i += 4){
    const s = a.q[i] * b.q[i] + a.q[i + 1] * b.q[i + 1] + a.q[i + 2] * b.q[i + 2] + a.q[i + 3] * b.q[i + 3] < 0 ? -k : k; let l = 0;
    for (let c = 0; c < 4; c++){ const v = a.q[i + c] * (1 - k) + b.q[i + c] * s; o.q[i + c] = v; l += v * v; }
    l = Math.sqrt(l) || 1; for (let c = 0; c < 4; c++) o.q[i + c] /= l;
  }
  for (let i = 0; i < a.p.length; i++) o.p[i] = a.p[i] * (1 - k) + b.p[i] * k;
  return o;
}
/* a clip is the list of tAnime calls of the game's script: [time, motion, from, to, ms]; to = null: glide from the
   current pose into the frame `from`. `start` is the pose the clip began with. */
function clipPose(clip, t, track, n, start, o, tmp){
  if (clip.loop != null && t > clip.len) t = clip.loop + (t - clip.loop) % Math.max(1, clip.len - clip.loop);
  const ev = clip.ev; let i = 0; while (i + 1 < ev.length && ev[i + 1][0] <= t) i++;
  const at = (j, when, out) => {
    const e = ev[j], k = e[4] > 0 ? Math.max(0, Math.min(1, (when - e[0]) / e[4])) : 1, tr = track[e[1]];
    if (e[3] != null) return sampleFrame(tr, n, e[2] + (e[3] - e[2]) * k, out);
    sampleFrame(tr, n, e[2], out); if (k >= 1) return out;
    const from = j ? at(j - 1, e[0], newPose(n)) : start; return from ? mixPose(from, out, k, out) : out;
  };
  return at(i, t, o);
}

const DOLL_VS = `attribute vec4 aj, aw; varying vec2 u; varying vec3 n; uniform highp sampler2D bt; varying vec4 vc;
#ifdef VC
attribute vec4 tint;
#endif
void main(){ u = uv; vc = vec4(1.);
#ifdef VC
  vc = tint;      // colour of each vertex, it often fades an effect out at its ends
#endif
  vec3 P = position, N = normal;
#ifdef SKIN
  vec3 p = vec3(0.), m = vec3(0.);
  for (int i = 0; i < 4; i++){ float w = aw[i]; if (w <= 0.) continue; int j = int(aj[i] + .5);
    vec3 a = texelFetch(bt, ivec2(0, j), 0).xyz, b = texelFetch(bt, ivec2(1, j), 0).xyz, c = texelFetch(bt, ivec2(2, j), 0).xyz, d = texelFetch(bt, ivec2(3, j), 0).xyz;
    p += w * (P.x * a + P.y * b + P.z * c + d); m += w * (N.x * a + N.y * b + N.z * c); }
  P = p; N = m;
#endif
  n = normalize(normalMatrix * N); gl_Position = projectionMatrix * modelViewMatrix * vec4(P, 1.); }`;
const DOLL_FS = `uniform sampler2D t, em; uniform float cut, see, lit, hasEm; uniform vec3 kd, hsv; uniform vec2 off; uniform float op; uniform vec3 ek, mu, ad; varying vec2 u; varying vec3 n; varying vec4 vc;
vec3 col(vec3 c){ float a = radians(hsv.x), l = dot(c, vec3(.299, .587, .114)); vec3 k = vec3(.57735), r = c * cos(a) + cross(k, c) * sin(a) + k * dot(k, c) * (1. - cos(a));
  float g = dot(r, vec3(.299, .587, .114)); return max(mix(vec3(g), r, hsv.y), 0.) * hsv.z; }
void main(){ vec4 c = texture2D(t, u + off); c.a *= vc.a; if (c.a < cut) discard; c.rgb = col(c.rgb) * mu + ad * c.a; vec3 N = normalize(n);
 
  // the game's own light: a soft half-lambert, a little more from above, and a brighter outline. No hard shadow step and no
  // turned normals on the back of a strand: both made the hair look striped.
  float h = dot(N, normalize(vec3(-.35, .6, .75))) * .5 + .5, e = dot(N.xy, N.xy), s = mix(1., min(h * h * .62 + .44 + N.y * .05 + e * e * .08, 1.08), lit);
  vec3 o = c.rgb * kd * vc.rgb * s; if (hasEm > .5) o += texture2D(em, u).rgb * ek; gl_FragColor = vec4(o, (see < .5 ? 1. : c.a) * op); }`;

// a colour is one number: a palette place, or 100 and up for any mix (hue 0-360, saturation and brightness 0-100)
const dollMix = (h, s, v) => 100 + h * 10201 + s * 101 + v, DOLL_MIX_MAX = dollMix(360, 100, 100);
const dollHSV = (pal, n) => n < 100 ? pal[n] : [Math.floor((n - 100) / 10201), Math.floor((n - 100) % 10201 / 101) / 100, (n - 100) % 10201 % 101 / 100];
// the same number for an effect and for the ones that go along with it: their random picks have to agree
const fxSeed = (f, r) => fxHash(JSON.stringify([f, r.at, r.k]));
const STILL = 700;      // the moment that is shown when the system asks for less motion

class Doll {
  constructor(stage){
    this.stage = stage; this.alive = true; this.items = new Map(); this.geo = new Map(); this.tex = new Map(); this.anim = new Map(); this.job = 0;
    this.yaw = 0; this.yawTo = 0; this.pitch = 0; this.zoom = 0; this.zoomTo = 0; this.pan = [0, 0]; this.panTo = [0, 0]; this.held = false; this.speed = 0; this.clip = "idle"; this.t = 0; this.still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  }
  async init(){
    const [, ix] = await Promise.all([loadThree(), AV.index()]); if (!this.alive) return; this.ix = ix;
    const T = this.T = window.THREE, r = this.r = new T.WebGLRenderer({antialias: true, alpha: true, preserveDrawingBuffer: false});
    if (!r.capabilities.isWebGL2) throw new Error("This browser has no WebGL 2, which the 3D character needs.");
    r.setPixelRatio(Math.min(devicePixelRatio, 2)); r.outputEncoding = T.LinearEncoding; r.setClearColor(0, 0);
    this.scene = new T.Scene(); this.root = new T.Group(); this.root.scale.x = -1; this.scene.add(this.root);      // the game counts X the other way: without this the left arm is on the right
     this.cam = new T.PerspectiveCamera(20, 1, .1, 60);
    this.white = new T.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); this.white.needsUpdate = true;
    this.fit = () => { const w = this.stage.clientWidth, h = this.stage.clientHeight; if (!w || !h) return; r.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); };
    this.ro = new ResizeObserver(this.fit); this.ro.observe(this.stage); this.fit(); this.stage.prepend(r.domElement); this.input(r.domElement);
    let last = performance.now();
    const loop = now => { if (!this.alive) return; if (!this.stage.isConnected){ this.dispose(); return; } requestAnimationFrame(loop); const dt = Math.min(100, now - last); last = now; if (!document.hidden) this.frame(dt); };
    requestAnimationFrame(loop);
  }
  dispose(){
    if (!this.alive) return; this.alive = false; this.ro?.disconnect(); if (!this.r) return;
    for (const it of this.items.values()) this.drop(it); for (const g of this.geo.values()) g.then?.(x => x.g.dispose()).catch(() => {}); for (const t of this.tex.values()) t.then?.(x => x.dispose()).catch(() => {});
    this.r.dispose(); this.r.forceContextLoss?.(); this.r.domElement.remove();
  }
  /* one finger or the left button: turn (and tilt, with a mouse); two fingers: zoom and move; right or middle button, or Shift: move;
     wheel: zoom towards the pointer; double click: whole body again */
  input(el){
    const on = new Map(), mid = () => { const p = [...on.values()], n = p.length; return {x: p.reduce((a, q) => a + q.x, 0) / n, y: p.reduce((a, q) => a + q.y, 0) / n, d: n > 1 ? Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) : 0}; };
    const spot = (x, y) => { const r = el.getBoundingClientRect(); return [(x - r.left - r.width / 2) / r.height, .5 - (y - r.top) / r.height]; };
    let was = null, move = false;
    el.addEventListener("pointerdown", e => { if (on.size > 1) return; on.set(e.pointerId, {x: e.clientX, y: e.clientY}); move = e.pointerType == "mouse" && (e.button > 0 || e.shiftKey); if (e.button == 1) e.preventDefault(); try { el.setPointerCapture(e.pointerId); } catch(_){} was = mid(); this.touched?.(); });
    el.addEventListener("pointermove", e => {
      if (!on.has(e.pointerId)) return; on.set(e.pointerId, {x: e.clientX, y: e.clientY}); const m = mid(), dx = m.x - was.x, dy = m.y - was.y;
      if (on.size > 1){ this.slide(dx / el.clientHeight, dy / el.clientHeight); if (was.d > 20 && m.d > 20) this.zoomBy(Math.log(m.d / was.d) * .62, ...spot(m.x, m.y)); this.zoom = this.zoomTo; this.pan = this.panTo.slice(); }
      else if (move){ this.slide(dx / el.clientHeight, dy / el.clientHeight); this.pan = this.panTo.slice(); }
      else { this.yaw += dx * .01; this.yawTo = this.yaw; if (e.pointerType == "mouse") this.pitch = Math.max(-.5, Math.min(1.2, this.pitch + dy * .005)); }
      was = m;
    });
    for (const k of ["pointerup", "pointercancel"]) el.addEventListener(k, e => { on.delete(e.pointerId); if (on.size) was = mid(); });
    el.addEventListener("touchstart", e => { if (e.touches.length > 1) e.preventDefault(); }, {passive: false}); el.addEventListener("touchmove", e => { if (e.touches.length > 1) e.preventDefault(); }, {passive: false});
    el.addEventListener("contextmenu", e => e.preventDefault()); el.addEventListener("dblclick", () => this.whole());
    el.addEventListener("wheel", e => { e.preventDefault(); this.zoomBy(-Math.max(-240, Math.min(240, e.deltaY * (e.deltaMode ? 33 : 1))) * .0012, ...spot(e.clientX, e.clientY)); this.touched?.(); }, {passive: false});
  }
  /* the camera. zoom -.7: from far, 0: whole body, 1: face, 1.45: very near. pan: how far the middle of the picture was moved, in metres.
     framing gives the height of the middle and the height that is seen, for a zoom */
  framing(z){
    const eye = this.eye || 1.5, a = this.cam.aspect, tall = Math.max(eye + .38 + (this.room || 0) * .2, (this.top || 0) + .1), wide = Math.max(1, (1.02 + (this.room || 0) * .5) / a / tall, (this.side || 0) * 2.05 / a / tall), far = this.far || 0, k = Math.max(0, Math.min(1, z)), all = tall * 1.06 * wide;
    const high = z < 0 ? all * (1 - z * 1.3) : z > 1 ? .62 * (1 - (z - 1) * 1.6) : all * (1 - k) + .62 * k;
    return [((Math.max(high, all) / 2 - .06 - .03 * tall) * (1 - k) + (eye + .07) * k) * (1 + far * (1 - k) * .62), high * (1 + far * .8)];      // however far away, the feet stay on the ground
  }
  zoomBy(d, x, y){      // x, y: the point that stays where it is, in picture heights from the middle; none: the buttons, which go for the face
    const z0 = this.zoomTo, z = this.zoomTo = Math.max(-.7, Math.min(1.45, z0 + d)), [y0, h0] = this.framing(z0), [y1, h1] = this.framing(z), p = this.panTo; this.held = true;
    if (z <= 0) this.panTo = [0, 0]; else if (z < z0) this.panTo = p.map(v => v * z / z0); else if (x != null) this.keep(p[0] + x * (h0 - h1), p[1] + y0 - y1 + y * (h0 - h1));
  }
  slide(dx, dy){ const h = this.framing(this.zoomTo)[1]; this.held = true; this.keep(this.panTo[0] - dx * h, this.panTo[1] + dy * h); }
  keep(x, y){ const m = this.framing(this.zoomTo)[0]; this.panTo = [Math.max(-1.3, Math.min(1.3, x)), Math.max(-.1, Math.min((this.eye || 1.5) + 1.2, m + y)) - m]; }
  whole(){ this.zoomTo = 0; this.pitch = 0; this.panTo = [0, 0]; this.held = false; }
  focus(z){ if (!this.held){ this.zoomTo = z; this.panTo = [0, 0]; } }      // a menu asks for a part of the body: not when the visitor chose the view
  // the game's zoom button: whole body, chest up, face, whole body...
  zoomStep(){ const z = this.zoomTo < .45 && !(this.panTo[0] || this.panTo[1]) && this.zoomTo >= 0 ? .55 : this.zoomTo > .45 && this.zoomTo < .95 && !this.held ? 1 : 0; this.whole(); this.zoomTo = z; }
  flip(){ this.yawTo = (Math.round(this.yawTo / Math.PI) + 1) * Math.PI; }
  // how high and how wide the accessories reach, so that wings and little ghosts fit in the picture
  reach(){
    let top = 0, side = 0; const half = this.T.DataUtils.fromHalfFloat;
    for (const it of this.items.values()){
      if (it.w.kind != "acc" || it.w.arm || it.w.r.s || it.meshes.every(o => o.userData.glow)) continue; const d = it.d;
      if (!d.box){ const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (let i = 0; i < d.h.v * 3; i++){ const v = half(d.P[i]); if (v < lo[i % 3]) lo[i % 3] = v; if (v > hi[i % 3]) hi[i % 3] = v; } d.box = [lo, hi]; }
      let m = this.hook(it.w); if (it.w.r.k2) m = mMul(it.w.r.k2, m); if (it.sim) m = mMul(new FxSim(it.sim.prog, it.sim.mats, null, it.sim.seed).to(400).matrix(), m);
      for (let c = 0; c < 8; c++){ const x = d.box[c & 1][0], y = d.box[c >> 1 & 1][1], z = d.box[c >> 2][2]; top = Math.max(top, x * m[1] + y * m[4] + z * m[7] + m[10]); side = Math.max(side, Math.hypot(x * m[0] + y * m[3] + z * m[6] + m[9], x * m[2] + y * m[5] + z * m[8] + m[11])); }
    }
    for (const p of this.ptc?.values() || []) if (!p.w.arm && !p.w.r.s){ let m = this.hook(p.w); if (p.w.r.k2) m = mMul(p.w.r.k2, m); for (const e of p.w.def.emit) side = Math.max(side, Math.min(1.1, Math.hypot(...[0, 2].map(i => e.pos[0] * m[i] + e.pos[1] * m[3 + i] + e.pos[2] * m[6 + i] + m[9 + i])) + .1)); }
    this.topTo = Math.min(top, this.eye + 1.5); this.sideTo = Math.min(side, 1.5);
  }
  turn(d){ this.yawTo += d; }
  play(c){ if (!this.motion) { this.clip = c; return; } this.start = {q: this.pose.q.slice(), p: this.pose.p.slice()}; this.clip = c; this.t = 0; }

  // ---- loading
  async motions(a){
    if (!this.anim.has(a)) this.anim.set(a, AV.bin(`a/${a}.bin`).then(({h, take}) => {
      const n = h.bones?.length ?? h.nb, track = {}; for (const m in h.m){ const [f0, f1] = h.m[m], c = (f1 - f0 + 1) * n, q = take(Int16Array, c * 4), p = take(Float32Array, c * 3), Q = new Float32Array(q.length); for (let i = 0; i < q.length; i++) Q[i] = q[i] / 32767; track[m] = {a: f0, b: f1, q: Q, p}; }
      if (!h.bones) return {n, track, clips: h.clips};      // the motions of a weapon type: same bones as the body type
      const order = [], done = new Set(); while (order.length < n) h.bones.forEach(([, p], i) => { if (!done.has(i) && (p < 0 || done.has(p))){ done.add(i); order.push(i); } });
      const by = {}; h.bones.forEach(([nm], i) => by[nm] = i); return {n, track, order, par: h.bones.map(b => b[1]), by, clips: h.clips};
    }));
    return this.anim.get(a);
  }
  // the body type's motions, with those of the weapon type on top; emotes stay as they are
  async motionOf(st, type, soft){
    const a = this.ix.st[st].a, S = soft && this.ix.wpn.soft, w8 = type ?? 8; if (S && S.mo[st]?.[w8] && (soft & 2 || soft & 1 && type == 0)){      // clothes with their own stance or run
      const k = `${a}s${w8}.${soft}`; if (!this.anim.has(k)) this.anim.set(k, Promise.all([this.motionOf(st, type), this.motions(S.mo[st][w8])]).then(([m, x]) => { const c = {...m.clips}; if (soft & 1 && x.clips.idle) c.idle = x.clips.idle; if (soft & 2) c.run = x.clips.run; return {...m, soft: !!(soft & 1 && x.clips.idle), track: {...m.track, ...x.track}, clips: c, of: m.of || m}; }));
      return this.anim.get(k);
    }
    if (type == null) return this.motions(a); const k = a + type;
    if (!this.anim.has(k)) this.anim.set(k, Promise.all([this.motions(a), this.motions(this.ix.wpn.mo[st][type])]).then(([m, w]) => ({...m, track: {...m.track, ...w.track}, clips: {...m.clips, ...w.clips}, armed: w.clips, of: m})));
    return this.anim.get(k);
  }
  mesh(i){      // a number: a piece of clothing; a path: an accessory
    if (!this.geo.has(i)) this.geo.set(i, AV.bin(`${typeof i == "string" ? i : "m/" + this.ix.m[i]}.bin`).then(({h, take}) => {
      const T = this.T, g = new T.BufferGeometry(), v = h.v, P = take(Uint16Array, v * 3), N = take(Int8Array, v * 3), U = take(Uint16Array, v * 2);
      g.setAttribute("position", new T.Float16BufferAttribute(P, 3)); g.setAttribute("normal", new T.BufferAttribute(N, 3, true)); g.setAttribute("uv", new T.Float16BufferAttribute(U, 2));
      if (h.c) g.setAttribute("tint", new T.BufferAttribute(take(Uint8Array, v * 4), 4, true));
      if (h.s){ g.setAttribute("aj", new T.BufferAttribute(take(Uint8Array, v * 4), 4)); g.setAttribute("aw", new T.BufferAttribute(take(Uint8Array, v * 4), 4, true)); }
      if (h.own){ const [a, b] = h.own.f, n = h.x.length, q = take(Int16Array, (b - a + 1) * n * 4), p = take(Float32Array, (b - a + 1) * n * 3), Q = new Float32Array(q.length); for (let k = 0; k < q.length; k++) Q[k] = q[k] / 32767; h.own.tr = {base: {a, b, q: Q, p}}; for (const e of h.own.tl.ev) e[1] = "base"; }
      const last = h.f[h.f.length - 1], I = take(Uint16Array, last[1] + last[2]); g.setIndex(new T.BufferAttribute(I, 1));
      if (h.s) h.s = h.s.map(([b, m]) => [b, new Float32Array(m)]); if (h.x) h.x = h.x.map(([b, m, w, g, r]) => [b, new Float32Array(m), w, g || 0, r]); if (h.th) h.th = h.th.map(m => new Float32Array(m));
      return {g, h, I, P};
    }));
    return this.geo.get(i);
  }
  texture(n){
    const own = n.includes("/"); if (!own) n = n.replace(/a$/, m => n.length > 10 ? "" : m);
    if (!this.tex.has(n)) this.tex.set(n, AV.get(`${own ? n : "t/" + n}.webp`, "blob").then(b => createImageBitmap(b, {premultiplyAlpha: "none", colorSpaceConversion: "none"})).then(im => {
      const t = new this.T.Texture(im); t.flipY = false; t.wrapS = t.wrapT = this.T.RepeatWrapping; t.anisotropy = 4; t.encoding = this.T.LinearEncoding; t.needsUpdate = true; return t; }));
    return this.tex.get(n);
  }
  tint(kind, name){
    name = name.replace(/^new_/, ""); const c = kind == "hair" && /^hair/.test(name) || kind == "face" && /^(eyelash|beard)/.test(name) ? dollHSV(this.ix.hc, this.look.hc) : kind == "face" && /^eye$/.test(name) ? dollHSV(this.ix.ec, this.look.ec) : null;
    return c ? [c[0], c[1] * 2, c[2] * 2] : [0, 1, 1];
  }
  /* look: {st, face, hair, hc, ec, body, arm, leg, head, ac: [right, left]}; wp: weapon}; ids or -1. Only the last call wins. */
  async dress(look){
    const job = ++this.job, ix = this.ix, st = look.st, P = ix.p, want = new Map();
    const put = (kind, r, extra = {}) => { r?.l?.forEach((l, k) => { const g = ix.g[l.m], m = Array.isArray(g) ? g[st] : g; if (m >= 0) want.set(kind + k, {kind, m, l, t: ix.to[r.t] || {}, e: ix.to[r.e] || {}, ...extra}); }); };
    const on = k => look[k] >= 0 ? P[k][look[k]] : null, body = on("body"), sp = body?.sp || 0, head = sp & 8 ? null : on("head");
    put("skin", ix.wear[body?.w && ix.wear[body.w] ? body.w : 30000]); put("face", ix.face[look.face]); put("body", body);
    if (!(sp & 2)) put("arm", on("arm")); if (!(sp & 4)) put("leg", on("leg") || P.leg[ix.st[st].leg]); put("head", head);
    if (!head?.hh) put("hair", ix.hair[look.hair]);
    // accessories: effect meshes and particles on a bone, one list per slot
    const rays = new Map(), hold = (C, n, arm, hsv) => (r, k) => {
      const at = C.at[Array.isArray(r.at) ? r.at[st] : r.at], w = {kind: "acc", r, at, l: r, e: {}, t: C.t[r.t] || {}, C, arm, solid: arm && !r.tl, hsv: r.s?.[4] ? hsv : null};
      if (r.p != null) rays.set(`p${n}.${k}`, {...w, def: C.pt[r.p]}); else want.set(`acc${n}.${k}`, {...w, m: C.m[r.m]}); };
    (look.ac || []).forEach((id, n) => (ix.acc.e[ix.acc.a[id]?.[n]] || []).forEach(hold(ix.acc, n, false)));
    const wp = ix.wpn.w[look.wp]; if (wp) ix.wpn.e[wp[0]].forEach(hold(ix.wpn, "w", true));      // in the hand, the same way
    this.wt = wp?.[1]; if (wp) (ix.wpn.e[ix.wpn.atk?.[wp[1]]] || []).forEach(hold(ix.wpn, "atk", true, ix.wpn.hs[wp[2]]));      // what its attack leaves in the air
    const S = ix.wpn.soft, sg = S?.gr[S.who.leg[sp & 4 ? -1 : look.leg] || S.who.body[look.body]], mo = this.motionOf(st, wp?.[1], sg ? (sg[0] >> st & 1) | (sg[1] >> st & 1) << 1 : 0);
    const made = await Promise.all([...want].map(async ([key, w]) => {
      const old = this.items.get(key); if (old && old.w.m == w.m && old.w.l == w.l && old.w.at == w.at && old.w.hsv == w.hsv && JSON.stringify(old.w.t) == JSON.stringify(w.t)) return [key, old];
      const d = await this.mesh(w.m), tx = await Promise.all(d.h.f.map(f => { const o = w.t[f[0]], e = w.e[f[0]], a = w.kind == "acc", n = a ? o?.[0] || f[3] : o != null ? ix.tx[o] : f[3], en = a ? o?.[1] || f[7] : e != null ? ix.tx[e] : f[7]; return Promise.all([n ? this.texture(n) : this.white, en ? this.texture(en) : null]).catch(() => [this.white, null]); }));
      return [key, {w, d, tx, fresh: true}];
    }));
    const motion = await mo; if (job != this.job || !this.alive) return false;
    this.look = look; const was = this.motion; if (was && was != motion && (was.of || was) == (motion.of || motion)){ this.motion = motion; this.play(motion.clips[this.clip] ? this.clip : "idle"); }
    else if (was != motion){ this.motion = motion; this.pose = newPose(motion.n); this.start = null; this.G = Array.from({length: motion.n}, () => new Float32Array(12)); if (!motion.clips[this.clip]) this.clip = "idle"; }
    const keep = new Set();
    for (const [key, it] of made){ keep.add(it); if (it.fresh){ it.fresh = false; this.build(it); } }
    for (const it of this.items.values()) if (!keep.has(it)) this.drop(it);
    this.items = new Map(made); this.rays(rays); this.skin = this.items.get("skin0"); this.erase(); this.colors(); this.place(); this.trim(); this.fresh = true;
    this.r.domElement.parentElement?.classList.toggle("glow", [...this.items.values()].some(it => it.w.kind == "acc" && it.meshes.some(o => o.userData.glow)) || [...this.ptc.values()].some(p => p.w.def.mats.some(m => /ADD/.test(m.blend))));      // light needs a dark stage to be seen
    return true;
  }
  rays(want){
    const now = this.ptc || (this.ptc = new Map());
    for (const [k, p] of now){ const w = want.get(k); if (w && w.r == p.w.r && w.at == p.w.at) continue; for (const g of p.ps.groups){ this.root.remove(g.pts); g.geo.dispose(); g.mat.uniforms.map.value?.dispose(); g.mat.dispose(); } now.delete(k); }
    for (const [k, w] of want) if (!now.has(k)) now.set(k, {w, t: 0, ps: makeParticles(this.T, {...w.def, t0: 0, D: 0, speed: 1, per: 0, cut: 0, ...accTime(w.r.tl), over: w.r.o, mats: w.def.mats.map(m => ({...m, url: m.tex ? `${AV.base}${m.tex}.webp` : null}))}, this.root)});
  }
  build(it){
    const T = this.T, {h, g} = it.d; it.meshes = []; it.group = new T.Group(); this.root.add(it.group);
    if (h.s){ it.bones = new Float32Array(h.s.length * 16); it.bt = new T.DataTexture(it.bones, 4, h.s.length, T.RGBAFormat, T.FloatType); it.xg = h.x?.map(() => new Float32Array(12)); it.hr = []; if (h.own){ it.op = newPose(h.x.length); it.ot = Math.random() * 900; } }
    else { it.group.matrixAutoUpdate = false; }
    const order = {skin: 0, face: 1, body: 2, leg: 3, arm: 3, hair: 4, head: 5, acc: 6}[it.w.kind], solid = it.w.solid, fx = it.w.kind == "acc" && it.w.C.fx[it.w.r.fx];
    if (it.w.kind == "acc"){
      it.tl = accTime(it.w.r.tl); it.t = it.ot = 0;
      if (fx || it.tl) it.sim = new FxSim(fx, h.f.map(([name, , , , fl, kd]) => ({name, kd: [kd[0], kd[1], kd[2], kd[3] ?? 1], blend: fl & 32 ? "add" : fl & 2 ? "mixadd" : fl & 1 ? "mix" : "off", flat: !!(fl & 4)})), it.tl, fxSeed(it.w.r.fx, it.w.r));
    }
    // each piece draws its own index ranges, so the shared geometry is never changed
    h.f.forEach(([name, start, count, , fl, kd, ref], k) => {
      const al = kd[3] ?? 1; kd = kd.slice(0, 3); const own = Math.max(...kd) < .1 && !(it.sim && !solid && fl & 4); if (own) kd = [1, 1, 1];      // no diffuse colour: the texture shows as it is, only by ambient light
      const add = fl & 2, mix = !add && fl & 1, [map, em] = it.tx[k];
      const m = new T.ShaderMaterial({vertexShader: DOLL_VS, fragmentShader: DOLL_FS, side: T.DoubleSide, transparent: !!(mix || add), defines: {...(h.s ? {SKIN: 1} : {}), ...(h.c ? {VC: 1} : {})},
        uniforms: {t: {value: map}, see: {value: add || mix ? 1 : 0}, em: {value: em || this.white}, hasEm: {value: em ? 1 : 0}, cut: {value: add ? 0 : mix ? .02 : fl & 8 ? Math.max(.12, ref) : 0}, off: {value: new T.Vector2()}, op: {value: al}, mu: {value: new T.Vector3(1, 1, 1)}, ad: {value: new T.Vector3()}, ek: {value: new T.Vector3(1, 1, 1)}, lit: {value: fl & 4 || add || own ? 0 : 1}, kd: {value: new T.Vector3(...kd)}, hsv: {value: new T.Vector3(0, 1, 1)}, bt: {value: it.bt || null}}});
      setBlend(T, m, fl & 32 ? "add" : add ? "mixadd" : mix ? "mix" : "off"); if (it.w.r?.o) m.depthTest = false;
      const s = new T.BufferGeometry(); for (const a in g.attributes) s.setAttribute(a, g.attributes[a]); s.setIndex(g.index); s.setDrawRange(start, count);
      const o = new T.Mesh(s, m); o.frustumCulled = false; o.renderOrder = order + (add ? 20 : mix ? 10 : 0); o.userData = {name, start, count, kd, glow: !!add, own, lit: m.uniforms.lit.value, em: !!em}; it.group.add(o); it.meshes.push(o);
    });
  }
  drop(it){ this.root.remove(it.group); for (const o of it.meshes || []){ o.geometry.index = null; for (const a in o.geometry.attributes) delete o.geometry.attributes[a]; o.geometry.dispose(); o.material.dispose(); } it.bt?.dispose(); }
  colors(){ for (const it of this.items.values()) for (const o of it.meshes) o.material.uniforms.hsv.value.set(...(it.w.hsv || this.tint(it.w.kind, o.userData.name))); }
  recolor(look){ this.look = look; if (this.items.size) this.colors(); }
  // body triangles with every corner inside a box of a piece are hidden
  erase(){
    const s = this.skin; if (!s) return; const boxes = [...this.items.values()].filter(i => i.w.kind != "skin" && i.w.kind != "acc").flatMap(i => i.d.h.e || []), {P, I} = s.d, half = this.T.DataUtils.fromHalfFloat, v = s.d.h.v;
    if (!s.d.F){ s.d.F = new Float32Array(P.length); for (let i = 0; i < P.length; i++) s.d.F[i] = half(P[i]); }
    const F = s.d.F, hit = new Uint32Array(v), inside = new Uint8Array(I.length / 3);
    for (const B of boxes){
      for (let i = 0; i < v; i++){ const x = F[i * 3], y = F[i * 3 + 1], z = F[i * 3 + 2]; let ok = 1; for (let c = 0; c < 3 && ok; c++) if (Math.abs(x * B[c] + y * B[3 + c] + z * B[6 + c] + B[9 + c]) > 1) ok = 0; hit[i] = ok; }
      for (let t = 0; t < inside.length; t++) if (hit[I[t * 3]] && hit[I[t * 3 + 1]] && hit[I[t * 3 + 2]]) inside[t] = 1;
    }
    for (const o of s.meshes){ const {start, count} = o.userData, k = []; for (let t = start / 3; t < (start + count) / 3; t++) if (!inside[t]) k.push(I[t * 3], I[t * 3 + 1], I[t * 3 + 2]); o.geometry.setIndex(k.length ? k : [0, 0, 0]); o.geometry.setDrawRange(0, Infinity); }
  }
  // where hair and headwear sit on the head
  place(){
    const st = this.look.st, S = this.ix.st[st];
    for (const it of this.items.values()){
      const {kind, l} = it.w; if (kind != "hair" && (kind != "head" || l.sk)) { it.local = null; continue; }
      const old = kind == "head" && l.old === true ? 1 : (l.old >> st) & 1, a = kind == "head" ? this.ix.adj[l.a]?.[st] || [] : [null, HEAD_ROT, null], h = kind == "head" && l.h != null ? this.ix.adj[l.h][st]?.[this.look.hair] : null;
      let p = a[0] || (old ? S.po : [0, 0, 0]), s = a[2] || (old ? S.sc : [1, 1, 1]);
      if (h?.[0]) p = p.map((x, i) => x + h[0][i]); if (h?.[2]) s = s.map((x, i) => x * h[2][i]);
      it.local = mHPB(p, a[1] || [0, 0, 0], s);
    }
  }
  trim(){ // keep memory small after trying on a lot of clothes
    const used = new Set([...this.items.values()].map(i => i.w.m)); if (this.geo.size > 60) for (const [k, p] of this.geo){ if (this.geo.size <= 30) break; if (!used.has(k)){ this.geo.delete(k); p.then(x => x.g.dispose()).catch(() => {}); } }
    const live = new Set([...this.items.values()].flatMap(i => i.tx.flat())); if (this.tex.size > 80) for (const [k, p] of this.tex){ if (this.tex.size <= 40) break; p.then(t => { if (!live.has(t) && ![...this.items.values()].some(i => i.tx.flat().includes(t))) { this.tex.delete(k); t.dispose(); } }).catch(() => this.tex.delete(k)); }
  }

  // ---- every frame
  frame(dt){
    if (!this.items.size) return; const M = this.motion, clip = M.clips[this.clip];
    if (!this.still) this.t += dt;
    clipPose(clip, this.still ? (clip.loop ?? clip.len / 2) : this.t, M.track, M.n, this.start, this.pose);
    if (!this.still && clip.loop == null && this.t > clip.len){ this.play("idle"); this.onend?.(); }
    { let y = 0; for (const [t0, v, g] of clip.hop || []){ const s = (this.t - t0) / 1000; if (s > 0) y = Math.max(y, v * s - g * s * s / 2); } if (y || this.up){ this.root.position.y = y; this.up = y > 0; } }      // jump attacks
    const L = this._l || (this._l = new Float32Array(12)), G = this.G, {q, p} = this.pose;
    for (const b of M.order){ mTRS(p.subarray(b * 3, b * 3 + 3), q.subarray(b * 4, b * 4 + 4), L); if (M.par[b] < 0) G[b].set(L); else mMul(L, G[M.par[b]], G[b]); }
    if (this.fresh){ this.fresh = false; const s = newPose(M.n); sampleFrame(M.track.base, M.n, 10, s); this.eye = this.headAt(s); this.reach(); }
    { const a = this.waist0, b = G[M.by.waist], w = (i, j) => a[i] * b[j] + a[3 + i] * b[3 + j] + a[6 + i] * b[6 + j], s = w(2, 0) - w(0, 2), c = w(0, 0) + w(2, 2), l = Math.hypot(s, c) || 1; this.turnS = s / l; this.turnC = c / l; }     // where the body faces
    this.away = !!M.armed && !M.armed[this.clip];      // the game puts the weapon away for sitting and emotes
    const head = G[M.by.head1], hd = this.skin?.d.h.hd, W = this._w || (this._w = new Float32Array(12)), A = this._a || (this._a = new Float32Array(12)), B = this._b || (this._b = new Float32Array(12));
    for (const it of this.items.values()){
      const h = it.d.h; let at = null;
      if (it.w.kind == "acc"){ at = this.accAt(it, dt); if (at) it.group.visible = !(it.w.arm && this.away); if (!at || !it.group.visible) continue; } else if (it.w.kind == "face") at = hd ? mMul(hd, head) : head; else if (it.local) at = mMul(it.local, head);
      if (!h.s){ it.group.matrix.set(at[0], at[3], at[6], at[9], at[1], at[4], at[7], at[10], at[2], at[5], at[8], at[11], 0, 0, 0, 1); continue; }
      if (h.x){
        if (h.own){ if (!this.still && !it.tl) it.ot += dt; clipPose(h.own.tl, it.ot, h.own.tr, h.x.length, null, it.op); }
        for (let k = 0; k < h.x.length; k++){
          const pr = h.x[k][0], l = h.own ? mTRS(it.op.p.subarray(k * 3, k * 3 + 3), it.op.q.subarray(k * 4, k * 4 + 4), L) : h.x[k][1];
          if (pr == null){ if (at) mMul(l, at, it.xg[k]); else it.xg[k].set(l); } else mMul(l, pr >= 0 ? G[pr] : it.xg[-1 - pr], it.xg[k]);
          if (h.x[k][3]) this.hang(it, k, h.x[k], dt);
        }
      }
      if (h.th){ mMul(h.th[0], G[M.by.LThigh], A); mMul(h.th[1], G[M.by.RThigh], B); }
      for (let k = 0; k < h.s.length; k++){
        const [b, inv] = h.s[k], fw = b < 0 ? h.x[-1 - b][2] : null; mMul(inv, b >= 0 ? G[b] : it.xg[-1 - b], W);
        if (fw) for (let c = 0; c < 12; c++) W[c] = W[c] * .3 + .7 * (A[c] * fw[0] + B[c] * fw[1]);      // skirts and coat tails go along with the legs
        for (let r = 0; r < 4; r++) for (let c = 0; c < 3; c++) it.bones[k * 16 + r * 4 + c] = W[r * 3 + c];
      }
      it.bt.needsUpdate = true;
    }
    if (this.ptc?.size) this.sparks(dt);
    const k = 1 - Math.exp(-dt / 90); this.yaw += (this.yawTo - this.yaw) * k; this.zoom += (this.zoomTo - this.zoom) * k; if (this.speed) this.yawTo += this.speed * dt / 1000;
    // framed on the standing body, so crouching or jumping motions do not move the camera; hats and hair need air on top
    this.room = (this.room || 0) + ((M.armed ? this.wt == 1 ? 2.6 : M.soft ? 1.6 : 1 : 0) - (this.room || 0)) * k;      // a weapon needs more room around the character, a greatsword above it too
    this.far = (this.far || 0) + ((M.armed && this.clip == "atk" ? this.wt == 6 ? .35 : 1 : 0) - (this.far || 0)) * (1 - Math.exp(-dt / 160));      // step back to see the blade trails
    this.top = (this.top || 0) + ((this.topTo || 0) - (this.top || 0)) * k; this.side = (this.side || 0) + ((this.sideTo || 0) - (this.side || 0)) * k; this.pan = this.pan.map((v, i) => v + (this.panTo[i] - v) * k);
    const [mid, high] = this.framing(this.zoom), tilt = this.pitch + this.far * .34, y = mid + this.pan[1], d = high / (2 * Math.tan(this.cam.fov * Math.PI / 360)), x = this.pan[0];
    this.root.rotation.y = Math.PI + this.yaw; this.cam.position.set(x, y + Math.sin(tilt) * d, Math.cos(tilt) * d); this.cam.lookAt(x, y, 0); this.r.render(this.scene, this.cam);
  }
  // the matrix an accessory hangs from: its place on the bone (posLink: only the position of the bone), before it the place inside the effect
  hook(w){
    const [p, h, s, bone, pl] = w.at, R = Math.PI / 180, b = this.G[this.motion.by[bone]], m = mHPB(p, h.map(x => x * R), s);
    if (pl && b) for (let i = 9; i < 12; i++) m[i] += b[i];
    const o = b && !pl ? mMul(m, b) : m; return w.r.k ? mMul(w.r.k, o) : o;
  }
  // part of an attack: [start, length or 0, m/s forward, stays where it appeared, takes the weapon's colour]; time since it began, or -1
  since([t, len]){ const s = this.clip == "atk" && this.motion.armed ? this.t - t : -1; return len && s > len ? -1 : s; }
  shotAt(o, s){ const r = o.w.r.s, m = r[3] ? o.hold || (o.hold = this.hook(o.w).slice()) : this.hook(o.w); if (r[2]) m[11] -= r[2] * s / 1000; return m; }
  // an effect or accessory now: its clock, script, colours and place. null = not showing
  accAt(it, dt){
    const r = it.w.r, sh = r.s; if (sh){ it.t = this.since(sh); if (it.t < 0){ it.hold = null; it.group.visible = false; return null; } } else if (!this.still) it.t += dt;
    const T0 = this.still && !sh ? STILL + (it.tl?.t0 || 0) : it.t, c = fxClock(it.tl, T0); it.group.visible = !!c; if (!c){ it.stay = null; return null; }
    if (it.tl) it.ot = c.s;
    let at = sh ? this.shotAt(it, it.t) : this.along(it, T0);
    if (r.w && !sh) at = this.stay(it, at, c.lap);
    if (!it.sim) return at;
    const sim = it.sim.to(c.s, c.lap); if (sim.dead){ it.group.visible = false; return null; }
    for (const o of it.meshes) if (it.w.solid) this.paintWeapon(it, o, sim); else { const m = o.material, own = o.userData.own && !sim.touched[o.userData.name]; fxPaint(this.T, m, sim, o.userData.name); if (own) m.uniforms.kd.value.set(1, 1, 1); if (it.w.hsv) m.uniforms.hsv.value.set(...it.w.hsv);
      const k = sim.mode[o.userData.name]; if (k){ o.renderOrder = k == "off" ? 6 : k == "mix" ? 16 : 26; m.uniforms.see.value = k == "off" ? 0 : 1; if (k != "off") m.uniforms.cut.value = k == "mix" ? .004 : 0; } m.uniforms.lit.value = own || sim.flat[o.userData.name] || o.userData.glow ? 0 : 1; }
    at = mMul(sim.matrix(it.mv), at, it.mo || (it.mo = new Float32Array(12))); return sim.bb ? this.face(at, sim.bank) : at;
  }
  // the weapon itself: its script sets colour, glow and scrolling, the light stays. Black without a glow: it shines by its own texture
  paintWeapon(it, o, sim){
    const {name, kd, lit} = o.userData, u = o.material.uniforms, k = sim.kd.v[name], c = sim.cm.v[name]; if (!k) return; const said = sim.touched[name], self = said && Math.max(k[0], k[1], k[2]) < .05;
    u.kd.value.set(...(self ? [1, 1, 1] : said ? k : kd)); u.lit.value = self || sim.flat[name] ? 0 : lit; u.off.value.set(...sim.uv.v[name].map(x => x % 1)); u.hsv.value.set(-c[0], c[1], c[2]); u.mu.value.set(c[3], c[4], c[5]); u.ad.value.set(c[6], c[7], c[8]); setBlend(this.T, o.material, sim.mode[name]);
  }
  // an effect that stays in the air where it appeared, until its next lap
  stay(o, at, lap){ if (!o.stay || o.lap !== lap){ o.lap = lap; o.stay = at.slice(); } return o.stay; }
  // turned to the camera, with the size it has
  face(m, bank){
    const T = this.T, q = this._q || (this._q = new T.Matrix4()), e = q.copy(this.root.matrixWorld).invert().multiply(this.cam.matrixWorld).elements, o = new Float32Array(12), a = bank * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), n = i => Math.hypot(e[i], e[i + 1], e[i + 2]) || 1;
    const X = [0, 1, 2].map(i => e[i] / n(0)), Y = [0, 1, 2].map(i => e[4 + i] / n(4)), Z = [0, 1, 2].map(i => e[8 + i] / n(8)), L = [0, 3, 6].map(i => Math.hypot(m[i], m[i + 1], m[i + 2]));
    for (let i = 0; i < 3; i++){ o[i] = (X[i] * c + Y[i] * s) * L[0]; o[3 + i] = (Y[i] * c - X[i] * s) * L[1]; o[6 + i] = Z[i] * L[2]; o[9 + i] = m[9 + i]; } return o;
  }
  // where a piece hangs now; one started by another effect's script goes along with that effect
  along(o, t){
    const {px, k2} = o.w.r; let m = this.hook(o.w);
    if (px){ const [f, t0, per, speed] = px, u = Math.max(0, t - t0), lap = per > 0 ? Math.floor(u / per) : 0, sim = o.by || (o.by = new FxSim(o.w.C.fx[f], [], null, fxSeed(f, o.w.r))); m = mMul(sim.to((u - lap * per) * speed, Math.round(t0 + lap * per)).matrix(), m); if (sim.bb) m = this.face(m, sim.bank); }
    return k2 ? mMul(k2, m) : m;
  }
  sparks(dt){
    const T = this.T; if (this.still){ if (this.warm == this.ptc.size) return; this.warm = this.ptc.size; }
    for (const p of this.ptc.values()){
      const sh = p.w.r.s, s = sh ? this.since(sh) : 0; if (s < 0) p.hold = null;
      const step = d => { p.t = sh ? s : p.t + d; let m = sh && s >= 0 ? this.shotAt(p, s) : this.along(p, p.t); if (p.w.r.w && !sh){ const c = fxClock(p.ps.def, p.t); if (c) m = this.stay(p, m, c.lap); else p.stay = null; } const W = new T.Matrix4().set(m[0], m[3], m[6], m[9], m[1], m[4], m[7], m[10], m[2], m[5], m[8], m[11], 0, 0, 0, 1); stepParticles(T, p.ps, p.t, d / 1000, W); };
      if (this.still) for (let i = 0; i < STILL + (p.ps.def.t0 || 0); i += 40) step(40); else step(dt);
      for (const g of p.ps.groups) g.pts.visible = !(p.w.arm && this.away);
    }
  }
  // sleeves, ribbons, long hair: the bone stays partly the way it hangs on a standing body, and gets there with a little delay
  hang(it, k, [, , , w, rest], dt){
    if (rest.length == 3) return this.droop(it, k, w, rest, dt);
    const X = it.xg[k], t = this._t || (this._t = new Float32Array(12)), u = this._u || (this._u = new Float32Array(12)), c = this.turnC, n = this.turnS; t.fill(0); for (let i = 0; i < 9; i++) t[i] = rest[i];
    if (it.local){ mMul(t, it.local, u); mMul(u, this.head0, t); }
    for (let r = 0; r < 3; r++){ const x = t[r * 3], y = t[r * 3 + 1], z = t[r * 3 + 2], l = Math.hypot(x, y, z) || 1; u[r * 3] = (x * c + z * n) / l; u[r * 3 + 1] = y / l; u[r * 3 + 2] = (z * c - x * n) / l; }
    const last = it.hr[k], f = last ? 1 - Math.exp(-dt / 110) : 1, o = last || (it.hr[k] = new Float32Array(9)), size = [];
    for (let r = 0; r < 3; r++){ const l = size[r] = Math.hypot(X[r * 3], X[r * 3 + 1], X[r * 3 + 2]) || 1; for (let j = 0; j < 3; j++){ const v = X[r * 3 + j] / l * (1 - w) + u[r * 3 + j] * w; o[r * 3 + j] += (v - o[r * 3 + j]) * f; } }
    let a = Math.hypot(o[0], o[1], o[2]) || 1, x0 = o[0] / a, x1 = o[1] / a, x2 = o[2] / a, d = o[3] * x0 + o[4] * x1 + o[5] * x2, y0 = o[3] - d * x0, y1 = o[4] - d * x1, y2 = o[5] - d * x2; a = Math.hypot(y0, y1, y2) || 1; y0 /= a; y1 /= a; y2 /= a;
    const z = [x1 * y2 - x2 * y1, x2 * y0 - x0 * y2, x0 * y1 - x1 * y0]; [x0, x1, x2].forEach((v, i) => X[i] = v * size[0]); [y0, y1, y2].forEach((v, i) => X[3 + i] = v * size[1]); z.forEach((v, i) => X[6 + i] = v * size[2]);
  }
  // sleeves: turn the bone so that its cloth points down
  droop(it, k, w, [a, b, c], dt){
    const X = it.xg[k]; let x = a * X[0] + b * X[3] + c * X[6], y = a * X[1] + b * X[4] + c * X[7], z = a * X[2] + b * X[5] + c * X[8], l = Math.hypot(x, y, z); if (l < .01) return; x /= l; y /= l; z /= l;
    let u = x * (1 - w), v = y * (1 - w) - w, q = z * (1 - w); const o = it.hr[k] || (it.hr[k] = [u, v, q]), f = 1 - Math.exp(-dt / 110); o[0] += (u - o[0]) * f; o[1] += (v - o[1]) * f; o[2] += (q - o[2]) * f;
    l = Math.hypot(...o) || 1; u = o[0] / l; v = o[1] / l; q = o[2] / l; const e = x * u + y * v + z * q; if (e < -.999) return;
    const m = y * q - z * v, n = z * u - x * q, p = x * v - y * u, g = 1 / (1 + e);      // the shortest turn from the bone's direction to the new one
    for (let r = 0; r < 3; r++){ const i = r * 3, s = X[i], t = X[i + 1], h = X[i + 2], d = (m * s + n * t + p * h) * g; X[i] = s * e + n * h - p * t + m * d; X[i + 1] = t * e + p * s - m * h + n * d; X[i + 2] = h * e + m * t - n * s + p * d; }
  }
  headAt(s){ const M = this.motion, G = []; for (const b of M.order){ const l = mTRS(s.p.subarray(b * 3, b * 3 + 3), s.q.subarray(b * 4, b * 4 + 4)); G[b] = M.par[b] < 0 ? l : mMul(l, G[M.par[b]]); } this.head0 = G[M.by.head1].slice(); this.waist0 = G[M.by.waist].slice(); return this.head0[10]; }
  image(){ this.r.render(this.scene, this.cam); return new Promise(ok => this.r.domElement.toBlob(ok, "image/png")); }
}
