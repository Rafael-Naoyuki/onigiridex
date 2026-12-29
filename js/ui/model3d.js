"use strict";
/* OnigiriDex — 3D weapon model viewer and the effect engine that it shares with the outfit editor. three.js is loaded only when needed.
   Data (tools/weapon_models.py, kfx.py, scm_prog.py):
   - models/<name>.glb: the weapon; material extras {unlit, add, ke}
   - models/<name>.fx.json: {fx: the weapon's own script as a program, e: [{src, m (4x4), tl, o: drawn over everything, w: stays where it appeared}]}
   - models/fx/: one file per effect mesh (.glb; scene extras fx = its program, material extras {blend, tex, a}) or particle system (.json) */
const modelOf = i => (window.WEAPON_MODELS || {})[D.wid?.[i]];
const M3D = load("od2-m3d", {spin: true, anim: false});
let _three = null;
function loadThree(){
  if (_three) return _three;
  const add = src => new Promise((ok, no) => { const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = no; document.head.appendChild(s); });
  return _three = add("vendor/three/three.min.js").then(() => Promise.all([add("vendor/three/GLTFLoader.js"), add("vendor/three/OrbitControls.js")]));
}
const m3dBtn = (k, label, on, tip) => `<button type="button" class="btn sm m3d-t ${on ? "on" : ""}" data-m3d="${k}" aria-pressed="${on}" title="${tip}">${label}</button>`;
const modelPanel = i => modelOf(i) ? `<div class="m3d" id="m3d" data-model="${modelOf(i)}">
  <div class="m3d-stage"><div class="m3d-load">Loading 3D model…</div></div>
  <div class="m3d-bar"><span class="m3d-hint">Drag to rotate · scroll to zoom</span><span class="sp"></span>
    ${m3dBtn("spin", "Rotate", M3D.spin, "Turn the weapon around by itself")}${m3dBtn("anim", "Effects", M3D.anim, "Glow and effects from the game (loads more data)")}
    <button type="button" class="btn sm" data-m3d="reset" title="Back to the starting view">Reset</button></div></div>` : "";

// weapon material lit by its own texture (emissive = colour map), or back to normal
function selfLit(m, on){
  const mt = m.mt;
  if (on){ m.em0 = m.em0 || {map: mt.emissiveMap, c: mt.emissive.clone()}; mt.emissiveMap = mt.map; mt.emissive.setRGB(1, 1, 1); }
  else if (m.em0){ mt.emissiveMap = m.em0.map; mt.emissive.copy(m.em0.c); }
  m.self = on; mt.needsUpdate = true;
}

/* ---- effects, by the game's own rules (KGLEffectRunner, KGLScriptRunner and the movers in lib/src/common of the client)
   An effect script is a small program (tools/scm_prog.py) that runs here, so its random picks, loops and waits are the game's.
   tl = when and how a .kfx shows it: {t0: start, D: life in script time (0 = no end), speed, per: lap (0 = once), cut: longest time on the screen,
   fit/fot: fade in/out (1 only the alpha, 2 the whole colour), fin/fout: ms, c: the colour it fades in to and then keeps} */
const accTime = l => l ? {t0: l[0], D: l[1], speed: l[2], per: l[3], cut: l[4], fit: l[5], fin: l[6], c: l[7], fot: l[8], fout: l[9]} : null;
// where an effect is at time t: {s: its script time, lap: when this lap began}, or null when it does not show
function fxClock(tl, t){
  if (!tl) return {s: t, lap: 0};
  let r = t - tl.t0; if (r < 0) return null;
  const lap = tl.per > 0 ? Math.floor(r / tl.per) : 0; r -= lap * tl.per; if (tl.cut > 0 && r >= tl.cut) return null;
  const s = r * tl.speed; return tl.D > 0 && s >= tl.D ? null : {s, lap: Math.round(tl.t0 + lap * tl.per)};
}
const fxHash = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };
const fxDice = a => () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const fxRGBA = c => [(c >>> 24 & 255) / 255, (c >>> 16 & 255) / 255, (c >>> 8 & 255) / 255, (c & 255) / 255];
// movers: a value on its way
const mvTo = (a, b, t0, ms) => ({at: t => { const k = ms > 0 ? Math.max(0, Math.min(1, (t - t0) / ms)) : 1; return a.map((x, i) => x + (b[i] - x) * k); }, end: t => t - t0 >= ms});
const mvAt = (a, v, t0, ms) => ({at: t => { const k = (ms > 0 ? Math.min(ms, t - t0) : t - t0) / 1000; return a.map((x, i) => x + v[i] * k); }, end: t => ms > 0 && t - t0 >= ms});      // no time: for ever
const qMul = ([x, y, z, w], [a, b, c, d]) => [w * a + x * d + y * c - z * b, w * b - x * c + y * d + z * a, w * c + x * b - y * a + z * d, w * d - x * a - y * b - z * c];
const qHPB = (h, p, b) => { const r = Math.PI / 360, s = Math.sin, c = Math.cos; return qMul(qMul([0, s(h * r), 0, c(h * r)], [s(p * r), 0, 0, c(p * r)]), [0, 0, s(b * r), c(b * r)]); };
const qTurn = (q, v, k) => { const l = Math.hypot(...v), a = l * k * Math.PI / 360, s = l ? Math.sin(a) / l : 0; return qMul(q, [v[0] * s, v[1] * s, v[2] * s, Math.cos(a)]); };
// one value per material. A fade of a named material goes on ruling it after its end, as in the game
class FxTrack {
  constructor(v){ this.v = v; this.all = this.by = null; }
  tick(t){ const v = this.v; if (this.all){ const x = this.all.at(t); for (const k in v) v[k] = x; if (this.all.end(t)) this.all = null; } if (this.by) for (const k in this.by) if (k in v) v[k] = this.by[k].at(t); }
  get(m){ return this.v[m] || Object.values(this.v)[0]; }
  set(x, m){ if (m == null) for (const k in this.v) this.v[k] = x; else if (m in this.v) this.v[m] = x; }
  go(f, m){ if (m == null){ this.all = f; this.by = null; } else { (this.by || (this.by = {}))[m] = f; this.all = null; } }
  stop(){ this.all = this.by = null; }
}
const FX_PLAIN = [0, 1, 1, 1, 1, 1, 0, 0, 0];      // colour matrix: hue, saturation, value, times rgb, plus rgb
class FxSim {
  constructor(prog, mats, tl, seed = 1){ this.prog = prog; this.mats = mats; this.tl = tl; this.seed = seed; this.lap = -1; this.s = Infinity; }
  // the state at script time s of a lap; time only goes forward inside a lap
  to(s, lap = 0){
    if (lap !== this.lap || s < this.s){ this.lap = lap; this.reset(); } this.s = s;
    if (s - this.w > 30000 && this.gen) this.w = s - 30000;      // the page slept: do not run every lap that was missed
    for (let n = 0; n < 4000; n++){
      const b = this.due[0], script = this.gen && (!b || this.w <= b[0]), t = script ? this.w : b ? b[0] : Infinity; if (t > s) break;
      this.tick(t); this.now = t; if (script) this.step(); else { this.due.shift(); b[1](t); } this.tick(t);
    }
    this.now = s; this.tick(s); return this;
  }
  reset(){
    const M = this.mats, tl = this.tl, by = f => Object.fromEntries(M.map(m => [m.name, f(m)])); this.rnd = fxDice(this.seed + this.lap * 7919 | 0);
    this.kd = new FxTrack(by(m => m.kd)); this.uv = new FxTrack(by(() => [0, 0])); this.cm = new FxTrack(by(() => FX_PLAIN)); this.mode = by(m => m.blend); this.flat = by(m => m.flat); this.touched = by(() => false);
    this.pos = [0, 0, 0]; this.size = [1, 1, 1]; this.rot = [0, 0, 0, 1]; this.bank = 0; this.mp = this.ms = this.mr = this.mb = null; this.bb = this.dead = false; this.lock = 0; this.due = []; this.w = 0; this.now = 0; this.gen = null;
    const P = this.prog; if (P){
      this.glob = Object.create(null); for (const k in P.g || {}) this.glob[k] = this.ev(P.g[k], this.glob);
      if (P.f.setup) for (const _ of this.run(P.f.setup[1], this.scope())); if (P.f[P.s]) this.gen = this.run(P.f[P.s][1], this.scope()); }
    if (!tl) return;
    const c = tl.c || [1, 1, 1, 1], kd = this.kd;
    if (tl.fit){ for (const k in kd.v){ const a = tl.fit == 2 ? [0, 0, 0, 0] : [...kd.v[k].slice(0, 3), 0], b = tl.fit == 2 ? c : [...a.slice(0, 3), c[3]]; if (tl.fin > 0){ kd.v[k] = a; kd.go(mvTo(a, b, 0, tl.fin), k); } else kd.v[k] = b; this.touched[k] = true; }
      if (tl.fin > 0){ this.lock = tl.fin * tl.speed; this.due.push([this.lock, () => kd.stop()]); } }
    if (tl.fot && tl.fout > 0) this.due.push([Math.max(0, tl.D - tl.fout), t => { if (t < this.lock) return; for (const k in kd.v){ const a = kd.v[k]; kd.go(mvTo(a, tl.fot == 2 ? [0, 0, 0, 0] : [...a.slice(0, 3), 0], t, tl.fout), k); this.touched[k] = true; } this.lock = t + tl.fout * tl.speed; }]);
    this.due.sort((a, b) => a[0] - b[0]);
  }
  tick(t){
    this.kd.tick(t); this.uv.tick(t); this.cm.tick(t);
    if (this.mp){ this.pos = this.mp.at(t); if (this.mp.end(t)) this.mp = null; } if (this.ms){ this.size = this.ms.at(t); if (this.ms.end(t)) this.ms = null; }
    if (this.mr){ this.rot = this.mr.at(t); if (this.mr.end(t)) this.mr = null; } if (this.mb){ this.bank = this.mb.at(t)[0]; if (this.mb.end(t)) this.mb = null; }
  }
  step(){ this.ops = 0; const r = this.gen.next(); if (r.done) this.gen = null; else this.w += r.value; }
  scope(){ return Object.create(this.glob); }
  // ---- the script: one generator step per wait
  *run(list, e){
    for (const s of list){
      if (++this.ops > 3000){ this.ops = 0; yield 16; }
      switch (s[0]){
        case "x": { const c = s[1]; if (!c || c[0] != "f") break; if (c[1] == "pass"){ const a = this.ev(c[2][0], e), ms = c[2].length ? a : 16; if (ms > 0) yield ms; } else if (this.prog.f[c[1]]){ const r = yield* this.sub(c, e); if (this.dead) return ["r"]; } else this.ev(c, e); if (this.dead) return ["r"]; break; }
        case "l": case "=": { const f = s[2]?.[0] == "f" && this.prog.f[s[2][1]], v = f ? yield* this.sub(s[2], e) : this.ev(s[2], e); let o = e; if (s[0] == "=" && !Object.hasOwn(e, s[1]) && s[1] in this.glob) o = this.glob; o[s[1]] = v; break; }
        case "w": while (s[1] == null || this.ev(s[1], e)){ if (++this.ops > 3000){ this.ops = 0; yield 16; } const r = yield* this.run(s[2], e); if (r?.[0] == "b") break; if (r?.[0] == "r") return r; } break;
        case "4": for (yield* this.run(s[1], e); s[2] == null || this.ev(s[2], e); yield* this.run(s[3], e)){ if (++this.ops > 3000){ this.ops = 0; yield 16; } const r = yield* this.run(s[4], e); if (r?.[0] == "b") break; if (r?.[0] == "r") return r; } break;
        case "i": { const r = yield* this.run(this.ev(s[1], e) ? s[2] : s[3], e); if (r) return r; break; }
        case "s": { const v = this.ev(s[1], e); let k = s[2].findIndex(c => c[0] != null && this.ev(c[0], e) === v); if (k < 0) k = s[2].findIndex(c => c[0] == null); for (; k >= 0 && k < s[2].length; k++){ const r = yield* this.run(s[2][k][1], e); if (r?.[0] == "b") break; if (r) return r; } break; }
        case "b": case "c": return s;
        case "r": return ["r", this.ev(s[1], e)];
      }
    }
  }
  *sub(c, e){ const [p, b] = this.prog.f[c[1]], o = this.scope(); p.forEach((n, i) => o[n] = this.ev(c[2][i], e)); if ((this.deep = (this.deep || 0) + 1) > 40){ this.deep--; return null; } const r = yield* this.run(b, o); this.deep--; return r?.[1]; }
  ev(x, e){
    if (!Array.isArray(x)) return x; const v = i => this.ev(x[i], e);
    switch (x[0]){
      case "'": return x[1]; case "$": return x[1] in e ? e[x[1]] : /^KGL_/.test(x[1]) ? x[1] : undefined; case "[": return x[1].map(y => this.ev(y, e)); case "@": return v(1)?.[v(2)];
      case "!": return !v(1); case "?": return v(1) ? v(2) : v(3); case "&&": return v(1) && v(2); case "||": return v(1) || v(2);
      case "f": { const f = this[`$${x[1]}`]; return f ? f.apply(this, x[2].map(y => this.ev(y, e))) : undefined; } }
    const a = v(1), b = v(2), whole = Number.isInteger(a) && Number.isInteger(b);
    switch (x[0]){ case "+": return a + b; case "-": return a - b; case "*": return a * b; case "/": return whole ? b ? Math.trunc(a / b) : 0 : a / b; case "%": return a % b; case "<": return a < b; case ">": return a > b; case "<=": return a <= b; case ">=": return a >= b;
      case "==": return a == b; case "!=": return a != b; case "&": return (a & b) >>> 0; case "|": return (a | b) >>> 0; case "<<": return a << b; case ">>": return a >> b; case ">>>": return a >>> b; case "^": return (a ^ b) >>> 0; }
  }
  $rndf(m = 1){ return this.rnd() * m; } $rndc(m = 1){ return (this.rnd() * 2 - 1) * m; } $rndi(m){ return Math.floor(this.rnd() * m); } $rndb(p = .5){ return this.rnd() < p; }
  $rndir(a, b){ return Number.isInteger(a) && Number.isInteger(b) ? Math.min(a, b) + Math.floor(this.rnd() * (Math.abs(b - a) + 1)) : a + (b - a) * this.rnd(); }
  $rndArray(a){ return a?.[Math.floor(this.rnd() * a.length)]; } $rndPick(a){ return a?.length ? a.splice(Math.floor(this.rnd() * a.length), 1)[0] : undefined; }
  // place, size, turn
  $smove(x, y, z, ms = 0){ if (ms) this.mp = mvTo(this.pos, [this.pos[0] + x, this.pos[1] + y, this.pos[2] + z], this.now, ms); else { this.pos = [this.pos[0] + x, this.pos[1] + y, this.pos[2] + z]; this.mp = null; } }
  $smoveTo(x, y, z, ms = 0){ if (ms) this.mp = mvTo(this.pos, [x, y, z], this.now, ms); else { this.pos = [x, y, z]; this.mp = null; } }
  $smoveAt(x, y, z, ms = -1){ this.mp = mvAt(this.pos, [x, y, z], this.now, ms); }
  $vibe(x, y, z, f, ms, wild){ if (this.mp?.rest) this.pos = this.mp.rest; const c = this.pos, t0 = this.now, r = this.rnd; let n = -1, p = c;
    this.mp = {rest: c, end: t => t - t0 >= ms, at: t => { const u = t - t0; if (u >= ms) return c; if (wild){ const k = Math.floor(u * f / 1000); if (k != n){ n = k; p = [x, y, z].map((a, i) => c[i] + (r() * 2 - 1) * a); } return p; } const s = Math.sin(2 * Math.PI * f * u / 1000); return [c[0] + x * s, c[1] + y * s, c[2] + z * s]; }}; }
  $zoom(x, y, z, ms = 0){ this.$zoomTo(this.size[0] + x, this.size[1] + y, this.size[2] + z, ms); }
  $zoomTo(x, y, z, ms = 0){ if (ms) this.ms = mvTo(this.size, [x, y, z], this.now, ms); else { this.size = [x, y, z]; this.ms = null; } }
  $zoomAt(x, y, z, ms = -1){ this.ms = mvAt(this.size, [x, y, z], this.now, ms); }
  $rotate(h, p, b, ms = 0){ if (ms) this.$rotateAt(h * 1000 / ms, p * 1000 / ms, b * 1000 / ms, ms); else { this.rot = qMul(this.rot, qHPB(h, p, b)); this.mr = null; } }
  $rotateTo(h, p, b = 0, ms = 0){ const q = qHPB(h, p, b), a = this.rot, t0 = this.now; if (!ms){ this.rot = q; this.mr = null; return; } const g = a.reduce((s, x, i) => s + x * q[i], 0) < 0 ? -1 : 1;
    this.mr = {end: t => t - t0 >= ms, at: t => { const k = Math.max(0, Math.min(1, (t - t0) / ms)), o = a.map((x, i) => x * (1 - k) + q[i] * g * k), l = Math.hypot(...o) || 1; return o.map(x => x / l); }}; }
  $rotateAt(h, p, b = 0, ms = -1){ const a = this.rot, t0 = this.now; this.mr = {end: t => ms > 0 && t - t0 >= ms, at: t => qTurn(a, [p, h, b], (ms > 0 ? Math.min(ms, t - t0) : t - t0) / 1000)}; }
  $rotateBillboard(b, ms = 0){ this.mb = mvTo([this.bank], [this.bank + b], this.now, ms); } $rotateBillboardTo(b, ms = 0){ this.mb = mvTo([this.bank], [b], this.now, ms); } $rotateBillboardAt(b, ms = 0){ this.mb = mvAt([this.bank], [b], this.now, ms); }
  $billboard(on = 1){ this.bb = !!on; } $kill(){ this.dead = true; }
  // colour: a script may not fade it while the .kfx itself does
  mark(m){ if (m == null) for (const k in this.touched) this.touched[k] = true; else if (m in this.touched) this.touched[m] = true; }
  $setDiffuse(c, m){ if (typeof c != "number") return; this.kd.set(fxRGBA(c), m); this.mark(m); }
  $fadeDiffuseTo(c, ms = 0, m){ if (typeof c != "number") return; const free = this.now >= this.lock; if (!ms){ this.kd.set(fxRGBA(c), m); if (free) this.kd.stop(); } else if (free) this.kd.go(mvTo(this.kd.get(m), fxRGBA(c), this.now, ms), m); this.mark(m); }
  $fadeColor(c, ms, m){ this.$fadeDiffuseTo(c, ms, m); }
  $setHSV(h, s, v, m){ this.cm.set([h, s, v, 1, 1, 1, 0, 0, 0], m); this.cm.stop(); }
  $fadeHSVTo(a, b, c, h, s, v, ms = 0, m){ if (ms) this.cm.go(mvTo([a, b, c, 1, 1, 1, 0, 0, 0], [h, s, v, 1, 1, 1, 0, 0, 0], this.now, ms), m); else this.$setHSV(h, s, v, m); }
  $setColorMat(r, g, b, x, y, z, m){ this.cm.set([0, 1, 1, r, g, b, x, y, z], m); this.cm.stop(); }
  $setColor(c, m){ this.$setColorMat((c >>> 16 & 255) / 255, (c >>> 8 & 255) / 255, (c & 255) / 255, 0, 0, 0, m); }
  $fadeColorMatTo(...a){ const [r, g, b, x, y, z, R, G, B, X, Y, Z, ms, m] = a; if (!ms) return this.$setColorMat(R, G, B, X, Y, Z, m); this.cm.go(mvTo([0, 1, 1, r, g, b, x, y, z], [0, 1, 1, R, G, B, X, Y, Z], this.now, ms), m); }
  $resetColorMat(){ this.cm.set(FX_PLAIN); this.cm.stop(); }
  $scrollUV(u, v, ms = 0, m){ if (ms) this.uv.go(mvTo(this.uv.get(m), [this.uv.get(m)[0] + u, this.uv.get(m)[1] + v], this.now, ms), m); else { for (const k in this.uv.v) if (m == null || k == m) this.uv.v[k] = [this.uv.v[k][0] + u, this.uv.v[k][1] + v]; this.uv.stop(); } }
  $scrollUVTo(u, v, ms = 0, m){ if (ms) this.uv.go(mvTo(this.uv.get(m), [u, v], this.now, ms), m); else { this.uv.set([u, v], m); this.uv.stop(); } }
  $scrollUVAt(u, v, ms = -1, m){ if (this.mats.length) this.uv.go(mvAt(this.uv.get(m), [u, v], this.now, ms), m); }
  $setBlendMode(b, m){ const v = {KGL_OFF: "off", KGL_MIX: "mix", KGL_ADD: "add", KGL_MIXADD: "mixadd", KGL_MULT: "mult"}[b]; if (v) for (const k in this.mode) if (m == null || k == m) this.mode[k] = v; }
  $setShaderMode(b, m){ for (const k in this.flat) if (m == null || k == m) this.flat[k] = b == "KGL_DECAL"; }
  // the movement of the script as a matrix of the game: three rows and the place
  matrix(o = new Float32Array(12)){
    const [x, y, z, w] = this.rot, s = this.size.map(v => Math.abs(v) < 1e-4 ? 1e-4 : v), p = this.pos;
    o[0] = (1 - 2 * (y * y + z * z)) * s[0]; o[1] = 2 * (x * y + z * w) * s[0]; o[2] = 2 * (x * z - y * w) * s[0]; o[3] = 2 * (x * y - z * w) * s[1]; o[4] = (1 - 2 * (x * x + z * z)) * s[1]; o[5] = 2 * (y * z + x * w) * s[1];
    o[6] = 2 * (x * z + y * w) * s[2]; o[7] = 2 * (y * z - x * w) * s[2]; o[8] = (1 - 2 * (x * x + y * y)) * s[2]; o[9] = p[0]; o[10] = p[1]; o[11] = p[2]; return o;
  }
}
for (const k of ["smove", "smoveTo", "smoveAt"]) FxSim.prototype[`$${k.slice(1)}`] = FxSim.prototype[`$${k}`];

/* how the engine mixes a pixel with what is behind it. The canvas is transparent, so light must not touch its alpha (it would leave dark halos).
   add: all of the colour, the alpha does not count · mixadd: colour times alpha · mix: drawn over */
function setBlend(T, m, mode){
  if (m.userData.blend === mode) return; m.userData.blend = mode; const see = mode != "off";
  if (m.transparent != see){ m.transparent = see; m.needsUpdate = true; } m.depthWrite = !see;
  if (mode == "mix" || !see){ m.blending = T.NormalBlending; return; }
  m.blending = T.CustomBlending; m.blendEquation = T.AddEquation; m.blendSrc = mode == "add" ? T.OneFactor : mode == "mult" ? T.ZeroFactor : T.SrcAlphaFactor; m.blendDst = mode == "mult" ? T.SrcColorFactor : T.OneFactor; m.blendSrcAlpha = T.ZeroFactor; m.blendDstAlpha = T.OneFactor;
}
const FX_COLOR = `vec3 col(vec3 c, vec3 q){ float a = radians(q.x), l = dot(c, vec3(.299, .587, .114)); vec3 k = vec3(.57735), r = c * cos(a) + cross(k, c) * sin(a) + k * dot(k, c) * (1. - cos(a));
  float g = dot(r, vec3(.299, .587, .114)); return max(mix(vec3(g), r, q.y), 0.) * q.z; }`;
const FX_VS = `varying vec2 u; varying vec4 vc;
#ifdef VC
attribute vec4 color;
#endif
void main(){ u = uv; vc = vec4(1.);
#ifdef VC
  vc = color;      // colour of each vertex, it often fades a mesh out at its ends
#endif
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`;
const FX_FS = `uniform sampler2D t; uniform vec3 kd, hsv, mu, ad; uniform vec2 off; uniform float op; varying vec2 u; varying vec4 vc; ${FX_COLOR}
void main(){ vec4 c = texture2D(t, u + off) * vec4(kd, op) * vc; c.rgb = col(c.rgb, hsv) * mu + ad * c.a; gl_FragColor = c; }`;
// what a script and the fades of its .kfx make of one material
function fxPaint(T, m, sim, name){
  const u = m.uniforms, k = sim.kd.v[name], c = sim.cm.v[name]; if (!k) return;
  u.kd.value.set(k[0], k[1], k[2]); u.op.value = k[3]; u.off.value.set(...sim.uv.v[name].map(x => x % 1)); u.hsv.value.set(-c[0], c[1], c[2]); u.mu.value.set(c[3], c[4], c[5]); u.ad.value.set(c[6], c[7], c[8]);
  if (sim.mode[name]) setBlend(T, m, sim.mode[name]);
}

// ---- particles (.pt2): bursts of little pictures, always turned to the camera, or lines along their flight
const PT_MAX = 600;
function curve(list, k, n){   // 10-step colour or scale curve with gaps (null) -> value at life k (0..1)
  if (!list || !list.length) return null;
  const keys = []; list.forEach((v, i) => { if (v != null) keys.push([list.length > 1 ? i / (list.length - 1) : 0, v]); });
  if (!keys.length) return null;
  if (k <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) if (k <= keys[i][0]){
    const [a, va] = keys[i - 1], [b, vb] = keys[i], f = (k - a) / (b - a || 1);
    return n ? va.map((x, j) => x + (vb[j] - x) * f) : va + (vb - va) * f; }
  return keys[keys.length - 1][1];
}
const PT_VS = `attribute vec3 at, way; attribute vec4 tint; attribute vec3 dim; varying vec2 u; varying vec4 vC;
void main(){ u = position.xy + .5; vC = tint; vec4 m = modelViewMatrix * vec4(at, 1.); vec2 x = vec2(cos(dim.z), sin(dim.z));
  if (dot(way, way) > 0.){ vec2 w = (modelViewMatrix * vec4(way, 0.)).xy; x = length(w) > 1e-5 ? normalize(w) : vec2(1., 0.); }
  m.xy += x * position.x * 2. * dim.x + vec2(-x.y, x.x) * position.y * 2. * dim.y; gl_Position = projectionMatrix * m; }`;
const PT_FS = `uniform sampler2D map; uniform float has; varying vec2 u; varying vec4 vC; void main(){ vec4 t = has > .5 ? texture2D(map, u) : vec4(1., 1., 1., 1. - smoothstep(.3, .5, length(u - .5))); if (has < .5) t.rgb *= t.a; gl_FragColor = t * vC; }`;
function makeParticles(T, def, scene){
  const groups = def.mats.map(m => {
    const geo = new T.InstancedBufferGeometry(), a = (n, k) => { const b = new T.InstancedBufferAttribute(new Float32Array(PT_MAX * k), k); b.setUsage(T.DynamicDrawUsage); geo.setAttribute(n, b); return b.array; };
    geo.setAttribute("position", new T.BufferAttribute(new Float32Array([-.5, -.5, 0, .5, -.5, 0, .5, .5, 0, -.5, .5, 0]), 3)); geo.setIndex([0, 1, 2, 0, 2, 3]); geo.instanceCount = 0;
    const mat = new T.ShaderMaterial({uniforms: {map: {value: null}, has: {value: 0}}, vertexShader: PT_VS, fragmentShader: PT_FS, side: T.DoubleSide, transparent: true, depthWrite: false, depthTest: !def.over});
    setBlend(T, mat, m.blend == "KGL_ADD" ? "add" : /MIXADD/.test(m.blend) ? "mixadd" : "mix");
    if (m.tex) new T.TextureLoader().load(m.url || `models/ptc/${m.tex}`, t => { t.flipY = false; t.encoding = T.LinearEncoding; t.premultiplyAlpha = false; mat.uniforms.map.value = t; mat.uniforms.has.value = 1; });
    const pts = new T.Mesh(geo, mat); pts.frustumCulled = false; pts.renderOrder = 25; scene.add(pts);
    return {m, mat, pts, geo, at: a("at", 3), way: a("way", 3), tint: a("tint", 4), dim: a("dim", 3), live: []};
  });
  return {def, groups, fired: new Set(), lap: -1};
}
const rnd = r => (Math.random() * 2 - 1) * r;
// dt in seconds; world: where the emitter is. Particles with "parent coord" (pc) stay in the frame of the emitter, the others stay where they flew
function stepParticles(T, ps, t, dt, world){
  const D = ps.def, k = fxClock(D, t); dt *= D.speed || 1;
  const R = new T.Matrix4().extractRotation(world), sc = new T.Vector3().setFromMatrixScale(world), size = (sc.x + sc.y + sc.z) / 3;
  if (k){
    if (k.lap != ps.lap){ ps.fired.clear(); ps.lap = k.lap; }      // the .kfx began again: the bursts can fire again
    D.emit.forEach((e, i) => {
      if (ps.fired.has(i) || k.s < e.t) return; ps.fired.add(i); const g = ps.groups[e.m] || ps.groups[0]; if (!g) return;
      const n = Math.max(0, Math.round(e.n + Math.random() * (e.rn || 0))), pc = !!g.m.pc, s = pc ? 1 : size,      // free ones: the size goes by the scale of the emitter, the speed does not
        left = D.D > 0 ? (D.D - k.s) / 1000 : 1e9;
      for (let j = 0; j < n && g.live.length < PT_MAX; j++){
        const p = new T.Vector3(e.pos[0] + rnd(e.rpos[0]), e.pos[1] + rnd(e.rpos[1]), e.pos[2] + rnd(e.rpos[2])), r = Math.PI / 180;
        const v = new T.Vector3(0, 1, 0).applyEuler(new T.Euler((e.dir[1] + rnd(e.rdir[1])) * r, (e.dir[0] + rnd(e.rdir[0])) * r, (e.dir[2] + rnd(e.rdir[2])) * r, "YXZ"));
        if (!pc){ p.applyMatrix4(world); v.applyMatrix4(R).normalize(); } v.multiplyScalar(Math.max(0, e.v + rnd(e.rv)));
        const z = rnd(e.rsize), y = e.rsize2 != null && e.rsize2 != e.rsize ? rnd(e.rsize2) : z;
        g.live.push({p, v, age: 0, left, life: Math.max(.05, e.life + rnd(e.rlife)), x: Math.max(.005, e.size + z) * s, y: Math.max(.005, (e.size2 ?? e.size) + y) * s, g: e.g, r: (e.rot || 0) + rnd(e.rrot || 0)});
      }
    });
  } else ps.lap = -1;
  const q = new T.Vector3(), w = new T.Vector3();
  for (const g of ps.groups){
    let n = 0; const line = g.m.type == 1, pc = !!g.m.pc, S = pc ? size : 1, turn = Array.isArray(g.m.rot);
    g.live = g.live.filter(p => (p.age += dt) < p.life && p.age < p.left);
    for (const p of g.live){
      const f = p.age / p.life, c = curve(g.m.color, f, true) || [1, 1, 1, 1], z = (curve(g.m.scale, f, false) ?? 1) * S, dm = g.m.damp ? curve(g.m.damp, f, false) || 0 : 0;
      p.v.y -= p.g * dt; if (dm) p.v.multiplyScalar(Math.max(0, 1 - dm * dt)); p.p.addScaledVector(p.v, dt); if (turn) p.r += (curve(g.m.rot, f, false) || 0) * dt;
      q.copy(p.p); if (pc) q.applyMatrix4(world); g.at[n * 3] = q.x; g.at[n * 3 + 1] = q.y; g.at[n * 3 + 2] = q.z;
      let x = p.x * z, y = p.y * z; w.set(0, 0, 0); if (line){ w.copy(p.v); if (pc) w.applyMatrix4(R).multiplyScalar(size); x += w.length() * (g.m.linek || 0) * .016; }
      g.way[n * 3] = w.x; g.way[n * 3 + 1] = w.y; g.way[n * 3 + 2] = w.z; g.tint.set(c, n * 4); g.dim[n * 3] = x; g.dim[n * 3 + 1] = y; g.dim[n * 3 + 2] = p.r; n++;
    }
    g.geo.instanceCount = n; for (const a of ["at", "way", "tint", "dim"]) g.geo.attributes[a].needsUpdate = true;
  }
}

let _m3dStop = null;
function mountModel(){
  if (_m3dStop){ _m3dStop(); _m3dStop = null; }
  const box = document.getElementById("m3d"); if (!box) return;
  const stage = box.querySelector(".m3d-stage");
  loadThree().then(() => {
    if (!box.isConnected) return;
    const T = window.THREE, w = () => stage.clientWidth, h = () => stage.clientHeight;
    const r = new T.WebGLRenderer({antialias: true, alpha: true});
    r.setPixelRatio(Math.min(devicePixelRatio, 2)); r.setSize(w(), h()); r.outputEncoding = T.sRGBEncoding;
    const scene = new T.Scene(), cam = new T.PerspectiveCamera(35, w() / h(), 0.01, 100);
    scene.add(new T.HemisphereLight(0xffffff, 0x444455, 1.1));
    const key = new T.DirectionalLight(0xffffff, 1.2); key.position.set(3, 4, 5); scene.add(key);
    const rim = new T.DirectionalLight(0xffd9a0, 0.6); rim.position.set(-4, 2, -3); scene.add(rim);
    const ctl = new T.OrbitControls(cam, r.domElement); ctl.enableDamping = true; ctl.autoRotate = M3D.spin; ctl.autoRotateSpeed = 2;
    let home = null, alive = true, groups = [], systems = [], clock = 0, last = performance.now(), root = null;
    const loader = new T.GLTFLoader(), assets = {}, mdl = box.dataset.model;
    const hasFx = (window.WEAPON_FX || []).includes(mdl);
    // one group per script: the weapon itself (tl = null), then each effect
    const mk = (obj, fx, e) => {
      const gr = {obj, e, tl: e && accTime(e.tl), mats: [], base: obj.matrix.clone()}, defs = [];
      obj.traverse(o => {
        if (!o.isMesh) return;
        let mt = o.material; const x = mt.userData || {}, name = mt.name;
        if (e){
          if (!x.tex){ o.visible = false; return; }      // the game files do not have its texture: it would be a solid shell
          const c = mt.color, mode = x.blend || "off";
          mt = new T.ShaderMaterial({defines: o.geometry.attributes.color ? {VC: 1} : {}, vertexShader: FX_VS, fragmentShader: FX_FS, side: T.DoubleSide, transparent: true, depthTest: !e.o, uniforms: {t: {value: fxTex(x.tex)}, kd: {value: new T.Vector3(c.r, c.g, c.b)}, op: {value: x.a ?? 1}, off: {value: new T.Vector2()}, hsv: {value: new T.Vector3(0, 1, 1)}, mu: {value: new T.Vector3(1, 1, 1)}, ad: {value: new T.Vector3()}}});
          setBlend(T, mt, mode); defs.push({name, kd: [c.r, c.g, c.b, x.a ?? 1], blend: mode, flat: !!x.unlit}); o.renderOrder = /add/.test(mode) ? 3 : 2;
        } else {
          if (x.unlit || x.add){ const b = new T.MeshBasicMaterial({map: mt.map, color: mt.color.clone(), side: T.DoubleSide, transparent: true, alphaTest: mt.alphaTest, vertexColors: !!o.geometry.attributes.color}); b.name = name; mt = b; }
          if (x.add) setBlend(T, mt, "mixadd");
          if (mt.map){ mt.map = mt.map.clone(); mt.map.wrapS = mt.map.wrapT = T.RepeatWrapping; mt.map.needsUpdate = true; }
          if (mt.emissive && !mt.emissiveMap) mt.emissive.setRGB(0, 0, 0);
          defs.push({name, kd: [mt.color.r, mt.color.g, mt.color.b, 1], blend: x.add ? "mixadd" : "off", flat: !!x.unlit});
        }
        o.material = mt; gr.mats.push({mt, name, base: mt.color?.clone(), add: !!x.add});
      });
      gr.defs = defs; gr.sim = fx || gr.tl ? new FxSim(fx, defs, gr.tl, e?.s || 1) : null;
      groups.push(gr); return gr;
    };
    const texCache = {};
    const fxTex = n => { if (!texCache[n]){ const t = texCache[n] = new T.TextureLoader().load(`models/fx/tex/${n}`); t.flipY = false; t.encoding = T.LinearEncoding; t.premultiplyAlpha = false; t.wrapS = t.wrapT = T.RepeatWrapping; } return texCache[n]; };
    const asset = src => assets[src] || (assets[src] = src.endsWith(".json")
      ? fetch(`models/fx/${src}`).then(r => r.json())
      : fetch(`models/fx/${src}`).then(r => r.arrayBuffer()).then(ab => new Promise((ok, no) => new T.GLTFLoader().parse(ab, "models/fx/", ok, no))));
    let fxOn = false, fxObjs = [];
    async function loadFx(){
      if (fxOn || !hasFx || !root) return; fxOn = true;
      const man = await fetch(`models/${mdl}.fx.json`).then(r => r.json()).catch(() => null);
      if (!man || !fxOn || !alive) return;
      const w0 = groups[0]; w0.sim = man.fx ? new FxSim(man.fx, w0.defs, null, 7) : null;
      await Promise.all((man.e || []).map(async e => {
        if (e.by){ e.by[0] = man.p[e.by[0]]; e.by.s = e.s; }
        const a = await asset(e.src).catch(() => null);
        if (!a || !fxOn || !alive) return;
        if (e.src.endsWith(".json")){ systems.push(makeParticles(T, {...a, t0: 0, D: 0, speed: 1, per: 0, cut: 0, ...accTime(e.tl), m: e.m, by: e.by, over: e.o}, scene)); return; }
        const obj = new T.Group(); obj.applyMatrix4(new T.Matrix4().fromArray(e.m)); obj.matrixAutoUpdate = false;
        const c = a.scene.clone(true); obj.add(c); root.add(obj); fxObjs.push(obj); mk(obj, a.scene.userData?.fx || null, e);
      }));
      clock = 0;
    }
    function unloadFx(){
      fxOn = false;
      for (const o of fxObjs) o.parent?.remove(o);
      for (const ps of systems) for (const g of ps.groups){ scene.remove(g.pts); g.geo.dispose(); g.mat.dispose(); }
      fxObjs = []; systems = []; groups = groups.slice(0, 1);
      const w0 = groups[0]; if (w0){ w0.sim = null; if (w0.turned){ w0.turned = false; for (const c of w0.obj.children) c.quaternion.identity(); } for (const m of w0.mats){ m.mt.map?.offset.set(0, 0); if (m.self) selfLit(m, false); m.mt.color.copy(m.base); if (m.mt.emissive && !m.mt.emissiveMap) m.mt.emissive.setRGB(0, 0, 0); } }
    }
    // framing: on the weapon alone, or on the character holding it
    let wpos = null, wsize = 1;
    const frame = (center, size, side) => {
      const d = size / (2 * Math.tan(cam.fov * Math.PI / 360)) * 1.15;
      home = side ? new T.Vector3(center.x + d * 0.25, center.y + d * 0.05, center.z - d * 0.97) : new T.Vector3(d * 0.55, d * 0.15, d * 0.85).add(center);
      cam.position.copy(home); cam.near = d / 100; cam.far = d * 20; cam.updateProjectionMatrix();
      ctl.target.copy(center); ctl.update();
    };
    loader.load(`models/${mdl}.glb`, g => {
      if (!alive) return;
      const m = root = g.scene; m.rotation.x = Math.PI / 2;               // the game's long axis is Z; stand it up
      mk(m, null, null);
      const b = new T.Box3().setFromObject(m), c = b.getCenter(new T.Vector3()), s = b.getSize(new T.Vector3());
      wpos = c.clone().negate(); wsize = Math.max(s.x, s.y, s.z);
      m.position.copy(wpos); scene.add(m); m.updateMatrixWorld(true);
      frame(new T.Vector3(), wsize);
      stage.innerHTML = ""; stage.appendChild(r.domElement);
      const fb = box.querySelector('[data-m3d="anim"]'); if (fb) fb.hidden = !hasFx; box.classList.toggle("glow", !!(M3D.anim && hasFx));
      if (M3D.anim && hasFx) loadFx().catch(() => {});
    }, undefined, () => { stage.innerHTML = `<div class="m3d-load">Could not load the model.</div>`; });
    // an effect started by another effect's script goes along with that one: e.by = [program, start, lap, speed]
    const go = (o, by, t) => { const [f, t0, per, speed] = by, u = Math.max(0, t - t0), lap = per > 0 ? Math.floor(u / per) : 0; return (o.by || (o.by = new FxSim(f, [], null, by.s))).to((u - lap * per) * speed, Math.round(t0 + lap * per)); };
    const M4 = (a, o = new T.Matrix4()) => o.set(a[0], a[3], a[6], a[9], a[1], a[4], a[7], a[10], a[2], a[5], a[8], a[11], 0, 0, 0, 1), tmp = new T.Matrix4(), pos = new T.Vector3(), quat = new T.Quaternion(), size = new T.Vector3(), up = new T.Quaternion();
    function apply(t, dt){
      for (const gr of groups){
        const o = gr.obj, c = fxClock(gr.tl, t); if (gr.e){ o.visible = !!c; if (!c) continue; } if (!gr.sim) continue;
        const s = gr.sim.to(c.s, c.lap);
        if (gr.e){
          if (s.dead){ o.visible = false; continue; }
          for (const m of gr.mats) fxPaint(T, m.mt, s, m.name);
          o.matrix.copy(gr.base); if (gr.e.by) o.matrix.copy(M4(gr.e.by[4])).multiply(M4(go(gr, gr.e.by, t).matrix(), tmp)).multiply(tmp.fromArray(gr.e.by[5]));
          o.matrix.multiply(M4(s.matrix(), tmp));
          if (s.bb && o.parent){ o.matrix.decompose(pos, quat, size); o.parent.getWorldQuaternion(up); quat.copy(up.invert()).multiply(cam.quaternion).multiply(up.setFromAxisAngle(size.clone().set(0, 0, 1), s.bank * Math.PI / 180)); o.matrix.compose(pos, quat, size); }
          continue;
        }
        for (const m of gr.mats){      // the weapon itself keeps the light of the viewer; its script gives colour, glow and scrolling
          const k = s.kd.v[m.name], x = s.cm.v[m.name], said = s.touched[m.name]; if (!k) continue;
          // black without a glow (Moonlight "light" variants): the weapon shines in its own colours instead of turning black
          const self = said && Math.max(k[0], k[1], k[2]) < .05; if (!m.add && m.mt.emissive && self !== !!m.self) selfLit(m, self);
          const mu = x[2]; if (said || mu != 1 || x[3] != 1 || x[4] != 1 || x[5] != 1) m.mt.color.setRGB(k[0] * mu * x[3], k[1] * mu * x[4], k[2] * mu * x[5]);
          if (m.mt.emissive && !m.self && !m.mt.emissiveMap) m.mt.emissive.setRGB(x[6], x[7], x[8]);
          if (m.mt.map) m.mt.map.offset.set(...s.uv.v[m.name].map(y => y % 1));
        }
        if (s.mr || gr.turned){ gr.turned = true; for (const c of o.children) if (c.isMesh || c.isGroup && !fxObjs.includes(c)) c.quaternion.set(...s.rot); }
      }
      if (root) root.updateMatrixWorld(true);
      for (const ps of systems){
        const d = ps.def, m = root.matrixWorld.clone(); if (d.by) m.multiply(M4(d.by[4], tmp)).multiply(M4(go(ps, d.by, t).matrix(), tmp)).multiply(tmp.fromArray(d.by[5])); else m.multiply(tmp.fromArray(d.m));
        stepParticles(T, ps, t, dt, m);
      }
    }
    const loop = now => {
      if (!alive) return;
      if (!box.isConnected){ _m3dStop && _m3dStop(); _m3dStop = null; return; }
      const dt = Math.min((now - last) / 1000, 0.1); last = now;
      if (fxOn){ clock += dt * 1000; apply(clock, dt); }
      ctl.update(); r.render(scene, cam); requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
    const ro = new ResizeObserver(() => { r.setSize(w(), h()); cam.aspect = w() / h(); cam.updateProjectionMatrix(); }); ro.observe(stage);
    const tog = (k, fn) => { const b = box.querySelector(`[data-m3d="${k}"]`); b.onclick = () => { M3D[k] = !M3D[k]; store("od2-m3d", M3D);
      b.classList.toggle("on", M3D[k]); b.setAttribute("aria-pressed", M3D[k]); fn(M3D[k]); }; };
    tog("spin", on => ctl.autoRotate = on);
    tog("anim", on => { box.classList.toggle("glow", !!(on && hasFx)); on ? loadFx() : unloadFx(); });
    box.querySelector('[data-m3d="reset"]').onclick = () => { if (home){ cam.position.copy(home); ctl.target.set(0, 0, 0); ctl.update(); } };
    _m3dStop = () => { alive = false; ro.disconnect(); ctl.dispose(); r.dispose(); r.forceContextLoss?.(); };
  }).catch(() => { stage.innerHTML = `<div class="m3d-load">3D viewer not available.</div>`; });
}
