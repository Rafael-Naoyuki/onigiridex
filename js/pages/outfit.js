"use strict";
/* OnigiriDex — Outfit editor: the game's character screen (body type, face, hair, outfit sets, separate pieces) with the animated character */
const OE_PARTS = [["head", "Head", 7], ["body", "Body", 4], ["arm", "Arms", 5], ["leg", "Legs", 6]];
const OE_GROUPS = [["style", "Body Type"], ["face", "Face"], ["hair", "Hair"], ["sets", "Outfit Sets"], ["pieces", "Separate Pieces"], ["acc", "Accessories"], ["wpn", "Weapon"], ["motion", "Motions"]];
const OE_ORDER = [3, 1, 7, 5, 2, 0, 6, 4];                      // body types as buttons: female first, then male
const OE_ACC = 26, OE_SLOT = ["Accessory 1", "Accessory 2"];     // item kind; slot 1 shows on the right side, slot 2 on the left
const OE_WPN = 8, OE_ARMED = [["atk", "Attack"], ["guard", "Guard"], ["draw", "Draw weapon"]];      // motions that need a weapon
const OE_FIRST = {f: 10140, m: 130};                            // Fox Miko, Shinsengumi
const OE = load("od2-outfit", {st: 3, sex: {}, open: "sets", part: "body", q: {}, page: {}, slot: 0, wt: 0});
let oeDoll = null, oeQ = 0, oeDraw = false;      // oeDraw: a weapon was just picked, show it being drawn
const oeSex = st => st % 2 ? "f" : "m", oeFits = (r, st) => r && r.s >> st & 1;
const oeItemIdx = (kind, id) => { if (!oeItemIdx.m) oeItemIdx.m = new Map(ITEMS.map((it, i) => [it[2] + ":" + it[3], i])); return oeItemIdx.m.get(kind + ":" + id); };
const oeTry = i => { const it = ITEMS[i]; return it && (it[2] >= 4 && it[2] <= 7 || it[2] == OE_ACC || it[2] == OE_WPN && modelOf(i)) ? `#/outfit?try=${it[2]}.${it[3]}` : ""; };
const oeTryBtn = (i, full) => { const h = oeTry(i); return h ? `<a class="btn sm oe-try" href="${h}${full ? ".full" : ""}" title="See it on the character in the Outfit editor">Try on</a>` : ""; };

const oeLook = () => OE.sex[oeSex(OE.st)];
function oeCheck(ix){   // everything worn exists and fits the body type
  const st = OE.st = ix.st[OE.st] ? OE.st : 3, S = ix.st[st], k = oeSex(st), n = OE_FIRST[k];
  const l = OE.sex[k] = Object.assign({hc: 4, ec: 4, hair: S.hair, face: S.face, head: n, body: n, arm: n, leg: n}, OE.sex[k] || {});
  l.st = st; if (!oeFits(ix.face[l.face], st)) l.face = S.face; if (!oeFits(ix.hair[l.hair], st)) l.hair = S.hair;
  for (const [p] of OE_PARTS) if (l[p] >= 0 && !oeFits(ix.p[p][l[p]], st)) l[p] = -1;
  if (l.body < 0) l.body = n; if (l.leg < 0 && !(ix.p.body[l.body].sp & 4)) l.leg = n;   // body and legs always wear something
  l.ac = [0, 1].map(n => ix.acc.a[l.ac?.[n]]?.[n] >= 0 ? l.ac[n] : -1); OE.slot = OE.slot ? 1 : 0;
  if (!ix.wpn.w[l.wp]) l.wp = -1; if (!(OE.wt >= 0 && OE.wt < 8)) OE.wt = 0;
  for (const k of ["hc", "ec"]) if (!ix[k][l[k]] && !(l[k] >= 100 && l[k] <= DOLL_MIX_MAX)) l[k] = 4;
  return l;
}
const oeCode = l => [l.st, l.face, l.hair, l.hc, l.ec, l.body, l.arm, l.leg, l.head, ...(l.wp >= 0 ? [...l.ac, l.wp] : l.ac?.some(x => x >= 0) ? l.ac : [])].join(".");
function oeRead(code){ const v = String(code).split(".").map(Number); if (![9, 11, 12].includes(v.length) || v.some(x => !Number.isInteger(x)) || !(v[0] >= 0 && v[0] < 8)) return; OE.st = v[0]; OE.sex[oeSex(v[0])] = {face: v[1], hair: v[2], hc: v[3], ec: v[4], body: v[5], arm: v[6], leg: v[7], head: v[8], ac: [v[9] ?? -1, v[10] ?? -1], wp: v[11] ?? -1}; }
function oeSave(){ store("od2-outfit", OE); if (/^#\/outfit/.test(location.hash)) history.replaceState(null, "", "#/outfit?o=" + oeCode(oeLook())); }

const OE_TOOLS = [["in", "Zoom in", '<path d="M12 5v14M5 12h14"/>'], ["out", "Zoom out", '<path d="M5 12h14"/>'], ["flip", "Turn around", '<path d="M4 12a8 4 0 1 1 8 4H8M11 13l-3 3 3 3"/>'], ["big", "Large view", '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>']];
function oeBig(on){ const s = $("#oeStage"); if (!s) return; document.documentElement.classList.toggle("oe-full", on); const b = s.querySelector('[data-oe-act="big"]'), t = on ? "Close the large view" : "Large view"; b.title = t; b.setAttribute("aria-label", t); b.setAttribute("aria-pressed", on); }
document.addEventListener("keydown", e => { if (e.key == "Escape" && document.documentElement.classList.contains("oe-full")) oeBig(false); });
window.addEventListener("hashchange", () => document.documentElement.classList.remove("oe-full"));      // leaving the page
function viewOutfit(qs){
  setCrumbs([["Tools"], ["Outfit Editor"]]); document.documentElement.classList.remove("oe-full"); oeDoll?.dispose(); oeDoll = null;
  const go = n => `<button type="button" class="oe-turn ${n}" data-oe-turn="${n == "l" ? 1 : -1}" aria-label="Turn ${n == "l" ? "left" : "right"}"></button>`;
  app.innerHTML = `${ph({title: "Outfit Editor", sub: "Every outfit, hairstyle, face and weapon of the game on a moving character. Mix the pieces like in the character screen."})}
    <div class="oe"><section class="oe-left"><div class="oe-stage" id="oeStage"><i class="oe-tomoe"></i><i class="oe-cloud"></i>
        <div class="oe-load" id="oeLoad" role="status">Loading the character…</div>${go("l")}${go("r")}
        <div class="oe-tools"><button type="button" class="oe-ib" data-oe-act="zoom" title="Whole body, upper body, face" aria-label="Whole body, upper body or face"><img src="avatar/ui/zoom.png" alt=""></button>${OE_TOOLS.map(([a, t, p]) => `<button type="button" class="oe-ib" data-oe-act="${a}" title="${t}" aria-label="${t}">${oeS(p)}</button>`).join("")}</div>
        <p class="oe-hint" id="oeHint"><span class="m">Drag to turn, wheel to zoom, right button to move, double click to reset</span><span class="t">Drag to turn, two fingers to zoom and move</span></p></div>
      <div class="oe-worn" id="oeWorn"></div>
      <div class="oe-acts"><button type="button" class="btn sm" data-oe-act="random">Random outfit</button><button type="button" class="btn sm ghost" data-oe-act="link">Copy link</button><button type="button" class="btn sm ghost" data-oe-act="image">Save image</button><span class="oe-say" id="oeSay" role="status"></span></div></section>
      <section class="oe-panel" id="oePanel"><div class="oe-load">Loading the list…</div></section></div>`;
  const d = oeDoll = new Doll($("#oeStage"));
  d.touched = () => $("#oeHint")?.classList.add("off");
  d.onend = () => { $$("#oePanel [data-oe-clip]").forEach(b => b.setAttribute("aria-pressed", b.dataset.oeClip == "idle")); };
  AV.index().then(ix => {
    if (!d.alive || oeDoll != d) return;
    if (qs.get("o")) oeRead(qs.get("o"));
    const t = /^([4-8]|26)\.(\d+)(\.full)?$/.exec(qs.get("try") || "");
    if (t) oeTryOn(ix, +t[1], +t[2], !!t[3]);
    oeCheck(ix); if (OE_LISTS.includes(OE.open)) oeReveal(ix); oeSave(); oePanel(); oeWorn();
    return d.init().then(() => oeDress());
  }).catch(e => { console.error(e); const l = $("#oeLoad"); if (l){ l.hidden = false; l.textContent = e.message; } });
}
function oeTryOn(ix, kind, id, full){
  if (kind == OE_WPN){
    const w = ix.wpn.w[id]; if (!w){ oeSay("This weapon has no model in the game files."); return; }
    oeCheck(ix).wp = id; OE.wt = w[1]; OE.open = "wpn"; oeReveal(ix); return;
  }
  if (kind == OE_ACC){
    const a = ix.acc.a[id], l = oeCheck(ix), n = a?.[OE.slot] >= 0 ? OE.slot : a?.[0] >= 0 ? 0 : 1; if (!a){ oeSay("This accessory does not show on the character."); return; }
    l.ac[n] = id; OE.slot = n; OE.open = "acc"; oeReveal(ix); return;
  }
  const p = OE_PARTS.find(x => x[2] == kind)[0], r = ix.p[p][id]; if (!r){ oeSay("This piece is not available in the editor."); return; }
  if (!oeFits(r, OE.st)) OE.st = [3, 2, 7, 6, 1, 0, 5, 4].find(s => oeFits(r, s));
  const l = oeCheck(ix); if (r.cv && ix.p.body[id]){ l.body = id; } l[p] = id; if (full) for (const [q] of OE_PARTS) if (oeFits(ix.p[q][id], OE.st)) l[q] = id;
  OE.open = "pieces"; OE.part = p; oeReveal(ix);
}
// open the list on the page that shows what is worn
const OE_LISTS = ["sets", "pieces", "acc", "wpn"];
function oeReveal(ix){ const k = OE.open == "pieces" ? OE.part : OE.open; OE.q[k] = ""; const at = oeList(ix, k).findIndex(x => x.on); OE.page[k] = at < 0 ? 0 : Math.floor(at / oePer(k)); }
async function oeDress(){
  const d = oeDoll, q = ++oeQ, load = $("#oeLoad"); if (!d?.ix) return; const slow = setTimeout(() => { if (q == oeQ && load){ load.textContent = "Loading…"; load.hidden = false; } }, 250);
  try { const ok = await d.dress({...oeLook()}); if (ok && load) load.hidden = true; if (ok && oeDraw){ oeDraw = false; if (d.motion.armed && !d.still && ["idle", "draw", "sit"].includes(d.clip)) d.play("draw"); } } catch(e){ console.error(e); if (load && q == oeQ){ load.hidden = false; load.textContent = "Could not load this piece. Check your connection and try again."; } } finally { clearTimeout(slow); }
}
function oeSay(t){ const e = $("#oeSay"); if (!e) return; e.textContent = t; clearTimeout(oeSay.t); oeSay.t = setTimeout(() => e.textContent = "", 3500); }

// ---- lists
const oePer = k => k == "hair" || k == "face" ? 14 : (innerWidth < 700 ? 20 : 28);
function oeList(ix, k){
  const l = oeLook(), st = OE.st, q = (OE.q[k] || "").trim().toLowerCase(), hit = (n, j) => !q || q.split(/\s+/).every(w => (n + " " + j).toLowerCase().includes(w));
  if (k == "sets") return ix.sets.map((s, i) => ({id: i, n: s[0], i: s[6], ms: s[1], on: OE_SETP.every((p, n) => l[p] == s[2 + n] || s[2 + n] < 0)})).filter(x => x.ms >> st & 1 && hit(x.n, ix.p.body[ix.sets[x.id][2]]?.j || ""));
  if (k == "acc") return oeAccs(ix).filter(x => x.e[OE.slot] >= 0 && hit(x.n, x.j)).map(x => ({id: x.id, n: x.n, i: x.e[OE.slot], on: l.ac[OE.slot] == x.id}));
  if (k == "wpn") return oeWpns(ix).filter(x => x.t == OE.wt && hit(x.n, x.j)).map(x => ({id: x.id, n: x.n, i: x.i, on: l.wp == x.id || x.i == ix.wpn.w[l.wp]?.[0] && x.n == oeWpnName(l.wp)}));
  const src = k == "hair" || k == "face" ? ix[k] : ix.p[k];
  return Object.entries(src).filter(([, r]) => oeFits(r, st) && !r.cv && hit(r.n, r.j)).map(([id, r]) => ({id: +id, n: r.n, i: r.i, on: l[k] == id}));
}
// accessories that show on the character; the same look under the same name is listed once
const oeAccs = ix => ix._ac || (ix._ac = (seen => ITEMS.filter(it => it && it[2] == OE_ACC && ix.acc.a[it[3]] && !isGhostItem(it)).map(it => ({id: it[3], n: it[0], j: it[1], e: ix.acc.a[it[3]]})).filter(x => { const k = x.n + x.e; return !seen.has(k) && seen.add(k); }))(new Set()));
const oeWpnName = id => ITEMS[oeItemIdx(OE_WPN, id)]?.[0];
const oeWpns = ix => ix._wp || (ix._wp = (seen => ITEMS.filter(it => it && it[2] == OE_WPN && ix.wpn.w[it[3]] && !isGhostItem(it)).map(it => ({id: it[3], n: it[0], j: it[1], i: ix.wpn.w[it[3]][0], t: ix.wpn.w[it[3]][1], lv: it[6] || 0})).filter(x => { const k = x.n + "|" + x.i; return !seen.has(k) && seen.add(k); }).sort((a, b) => a.lv - b.lv || a.i - b.i))(new Set()));
const OE_SETP = ["body", "arm", "leg", "head"], OE_SHEET = {sets: "set"};
const oeIco = (k, n) => n >= 0 ? `<i class="oe-ico" style="background-image:url(${AV.base}i_${OE_SHEET[k] || k}.webp);background-position:${-(n % 30) * 45}px ${-Math.floor(n / 30) * 45}px"></i>` : `<i class="oe-ico none"></i>`;
function oeGrid(k){
  const all = oeList(AV.ix, k), per = oePer(k), pages = Math.max(1, Math.ceil(all.length / per)), pg = OE.page[k] = Math.max(0, Math.min(pages - 1, OE.page[k] || 0));
  const arrow = (d, n) => `<button type="button" class="oe-pg ${n}" data-oe-page="${d}" ${pages < 2 ? "disabled" : ""} aria-label="${d < 0 ? "Previous" : "Next"} page"><i></i></button>`;
  return `<div class="oe-list" data-k="${k}">${arrow(-1, "l")}<div class="oe-grid">${all.slice(pg * per, pg * per + per).map(x => `<button type="button" class="oe-cell ${x.on ? "on" : ""}" data-oe-pick="${x.id}" aria-pressed="${x.on}" aria-label="${esc(x.n)}" title="${esc(x.n)}">${x.i == null && k == "hair" ? `<b class="oe-no">${x.id}</b>` : oeIco(k, x.i ?? -1)}</button>`).join("") || `<p class="mute oe-none">Nothing found for this body type.</p>`}</div>${arrow(1, "r")}</div>
    <div class="oe-foot"><span>${fmt(all.length)} ${k == "sets" ? "sets" : k == "hair" ? "hairstyles" : k == "face" ? "faces" : k == "acc" ? "accessories" : k == "wpn" ? "weapons" : "pieces"}</span><span>Page ${pg + 1} of ${pages}</span></div>`;
}
const oeSearch = k => `<input type="search" class="oe-q" data-oe-q="${k}" placeholder="Search by name" aria-label="Search by name" value="${esc(OE.q[k] || "")}" autocomplete="off" spellcheck="false">`;
const oeCss = ([h, s, v]) => { const l = v * (1 - s / 2); return `hsl(${h} ${Math.round(l > 0 && l < 1 ? (v - l) / Math.min(l, 1 - l) * 100 : 0)}% ${Math.round(l * 100)}%)`; };
const OE_HSV = [["Hue", 360], ["Saturation", 100], ["Brightness", 100]], oeNums = c => [Math.round(c[0]), Math.round(c[1] * 100), Math.round(c[2] * 100)];
// the tracks show what each bar changes, starting from the colour in use
const oeTracks = c => [`linear-gradient(90deg,${[0, 60, 120, 180, 240, 300, 360].map(h => oeCss([h, .8, .8])).join()})`, `linear-gradient(90deg,${oeCss([c[0], 0, c[2]])},${oeCss([c[0], 1, c[2]])})`, `linear-gradient(90deg,#000,${oeCss([c[0], c[1], 1])})`];
function oeSwatch(k){   // the palette of the character screen and the three bars of the beauty salon
  const pal = AV.ix[k], cur = oeLook()[k], c = dollHSV(pal, cur), n = oeNums(c), tr = oeTracks(c);
  return `<h3 class="oe-h">${k == "hc" ? "Hair color" : "Eye color"}</h3><div class="oe-pal">${pal.map((p, i) => `<button type="button" class="oe-sw ${i == cur ? "on" : ""}" data-oe-col="${k}.${i}" aria-pressed="${i == cur}" aria-label="Color ${i + 1}" style="--c:${oeCss(p)}"></button>`).join("")}</div>
    <div class="oe-mix"><i class="oe-now" style="--c:${oeCss(c)}"></i><div>${OE_HSV.map(([t, max], i) => `<label class="oe-bar3"><span>${t}</span><input type="range" min="0" max="${max}" value="${n[i]}" data-oe-hsv="${k}.${i}" style="--t:${tr[i]}"><output>${n[i]}</output></label>`).join("")}</div></div>`;
}
const OE_BODY = {
  style: ix => `<div class="oe-styles">${OE_ORDER.map(s => `<button type="button" class="oe-st ${s == OE.st ? "on" : ""}" data-oe-st="${s}" aria-pressed="${s == OE.st}">${esc(ix.st[s].n)}</button>`).join("")}</div>`,
  face: () => oeGrid("face") + oeSwatch("ec"),
  hair: () => oeGrid("hair") + oeSwatch("hc"),
  sets: () => oeSearch("sets") + oeGrid("sets"),
  pieces: () => `<div class="oe-parts" role="group" aria-label="Piece">${OE_PARTS.map(([p, n]) => `<button type="button" class="${p == OE.part ? "on" : ""}" data-oe-part="${p}" aria-pressed="${p == OE.part}">${n}</button>`).join("")}</div>${oeSearch(OE.part)}${oeGrid(OE.part)}`,
  acc: () => `<div class="oe-parts two" role="group" aria-label="Accessory slot">${OE_SLOT.map((n, i) => `<button type="button" class="${i == OE.slot ? "on" : ""}" data-oe-slot="${i}" aria-pressed="${i == OE.slot}">${n}</button>`).join("")}</div>${oeSearch("acc")}${oeGrid("acc")}`,
  wpn: () => `<div class="oe-parts" role="group" aria-label="Weapon type">${Object.entries(CATS).sort((a, b) => a[0] - b[0]).map(([t, n]) => `<button type="button" class="${t == OE.wt ? "on" : ""}" data-oe-wt="${t}" aria-pressed="${t == OE.wt}">${esc(n)}</button>`).join("")}</div>${oeSearch("wpn")}${oeGrid("wpn")}`,
  motion: ix => `<div class="oe-emos">${(oeLook().wp >= 0 ? [...ix.clips.slice(0, 4), ...OE_ARMED, ...ix.clips.slice(4)] : ix.clips).map(([id, n, ic]) => `<button type="button" class="oe-emo" data-oe-clip="${id}" aria-pressed="${(oeDoll?.clip || "idle") == id}">${ic ? `<img src="avatar/ui/${ic}.png" alt="" width="48" height="48">` : `<span>${SVG_OE[id] || ""}</span>`}<b>${esc(n)}</b></button>`).join("")}</div>`,
};
const oeS = p => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
const SVG_OE = {idle: oeS('<circle cx="12" cy="4.5" r="2"/><path d="M12 7v7M8.5 9.5L12 8l3.5 1.5M10 21l2-7 2 7"/>'), walk: oeS('<circle cx="12.5" cy="4.5" r="2"/><path d="M12 7l-1 7 3 3 1 4M11 14l-3 7M8 12l3-4 4 3"/>'), run: oeS('<circle cx="15" cy="4.5" r="2"/><path d="M13.5 7.5L10.5 13l4 2.5-1 5M10.5 13l-1.5 3.5H5M8 10l5-2.5 2.5 3H19"/>'),
  atk: oeS('<path d="M5 19L16 8M14 5h5v5M4 15l5 5"/><path d="M4 9c2-3 5-5 8-5"/>'), guard: oeS('<path d="M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z"/>'), draw: oeS('<path d="M4 20l5-5M7 13l4 4M9.5 15.5L17 8"/><path d="M17 3v4M21 7h-4M19.500 4.500L17 7"/>'),
  fight: oeS('<path d="M4 20l3-3M6 14l4 4M8.5 15.5L20 4M14 4h6v6"/>'), sit: oeS('<circle cx="10" cy="5" r="2"/><path d="M10 7.5v7h6l1.5 5M10 10.5l4 1.5M5 20l5-5.5"/>')};
function oePanel(){
  const el = $("#oePanel"), ix = AV.ix; if (!el || !ix) return;
  el.innerHTML = OE_GROUPS.map(([k, n]) => { const o = OE.open == k; return `<div class="oe-group ${o ? "open" : ""}"><h2 class="oe-bar"><button type="button" data-oe-open="${k}" aria-expanded="${o}"><i class="oe-pm">${o ? "−" : "+"}</i><span class="oe-cap">${n}</span></button></h2>${o ? `<div class="oe-body">${OE_BODY[k](ix)}</div>` : ""}</div>`; }).join("");
}
function oeWorn(){
  const el = $("#oeWorn"), ix = AV.ix; if (!el || !ix) return; const l = oeLook(), body = ix.p.body[l.body], sp = body?.sp || 0, bit = {arm: 2, leg: 4, head: 8};
  el.innerHTML = OE_PARTS.map(([p, n, kind]) => {
    const r = l[p] >= 0 ? ix.p[p][l[p]] : null, cov = sp & (bit[p] || 0), i = r ? oeItemIdx(kind, l[p]) : null, name = cov ? "Part of the body piece" : r ? esc(r.n) : "None";
    return `<div class="oe-slot"><button type="button" class="oe-cell" data-oe-goto="${p}" title="Choose ${n.toLowerCase()}" aria-label="Choose ${n.toLowerCase()}">${r && !cov ? oeIco(p, r.i ?? -1) : `<i class="oe-ico none"></i>`}</button><div class="oe-sn"><small>${n}</small>${i != null && !cov ? `<a href="#/item/${i}" title="Where to get it">${name}</a>` : `<span class="${r && !cov ? "" : "mute"}">${name}</span>`}</div>
      ${r && !cov && (p == "arm" || p == "head") ? `<button type="button" class="oe-x" data-oe-off="${p}" aria-label="Take off ${n.toLowerCase()}" title="Take off">×</button>` : ""}</div>`; }).join("") + OE_SLOT.map((n, i) => {
    const id = l.ac[i], on = id >= 0, it = on ? oeItemIdx(OE_ACC, id) : null, low = n.toLowerCase();
    return `<div class="oe-slot"><button type="button" class="oe-cell" data-oe-slot="${i}" title="Choose ${low}" aria-label="Choose ${low}">${on ? oeIco("acc", ix.acc.a[id][i]) : `<i class="oe-ico none"></i>`}</button><div class="oe-sn"><small>${n}</small>${on ? `<a href="#/item/${it}" title="Where to get it">${esc(ITEMS[it][0])}</a>` : `<span class="mute">None</span>`}</div>
      ${on ? `<button type="button" class="oe-x" data-oe-off="${i}" aria-label="Take off ${low}" title="Take off">×</button>` : ""}</div>`; }).join("") + (() => {
    const on = l.wp >= 0, it = on ? oeItemIdx(OE_WPN, l.wp) : null;
    return `<div class="oe-slot"><button type="button" class="oe-cell" data-oe-wt="" title="Choose weapon" aria-label="Choose weapon">${on ? oeIco("wpn", ix.wpn.w[l.wp][0]) : `<i class="oe-ico none"></i>`}</button><div class="oe-sn"><small>Weapon</small>${on ? `<a href="#/item/${it}" title="Where to get it">${esc(ITEMS[it][0])}</a>` : `<span class="mute">None</span>`}</div>
      ${on ? `<button type="button" class="oe-x" data-oe-off="wp" aria-label="Take off weapon" title="Take off">×</button>` : ""}</div>`; })();
}
function oeChanged(){ oeCheck(AV.ix); oeSave(); oePanel(); oeWorn(); oeDress(); }
function oeWear(k, id){
  const ix = AV.ix, l = oeLook();
  if (k == "sets"){ const s = ix.sets[id]; OE_SETP.forEach((p, n) => l[p] = s[2 + n]); }
  else if (k == "acc") l.ac[OE.slot] = l.ac[OE.slot] == id ? -1 : id;
  else if (k == "wpn"){ l.wp = l.wp == id ? -1 : id; if (l.wp >= 0) oeDraw = true; }
  else if (k == "hair" || k == "face") l[k] = id;
  else l[k] = l[k] == id && (k == "arm" || k == "head") ? -1 : id;      // a second click takes these off
}
document.addEventListener("click", e => {
  const b = e.target.closest?.("[data-oe-turn],[data-oe-act],[data-oe-open],[data-oe-page],[data-oe-pick],[data-oe-col],[data-oe-st],[data-oe-part],[data-oe-clip],[data-oe-goto],[data-oe-off],[data-oe-slot],[data-oe-wt]"); if (!b || !AV.ix || !oeDoll) return;
  const s = b.dataset, l = oeLook(), refocus = sel => $(sel)?.focus({preventScroll: true});
  if (s.oeTurn) oeDoll.turn(s.oeTurn * Math.PI / 4);
  else if (s.oeOpen){ OE.open = OE.open == s.oeOpen ? "" : s.oeOpen; if (OE_LISTS.includes(OE.open)) oeReveal(AV.ix); if (OE.open) oeDoll.focus(OE.open == "face" ? 1 : OE.open == "hair" ? .85 : 0); oeSave(); oePanel(); refocus(`[data-oe-open="${s.oeOpen}"]`); }
  else if (s.oePage){ const k = b.closest(".oe-list").dataset.k, n = Math.ceil(oeList(AV.ix, k).length / oePer(k)); OE.page[k] = ((OE.page[k] || 0) + +s.oePage + n) % n; oePanel(); refocus(`[data-oe-page="${s.oePage}"]`); }
  else if (s.oePick){ oeWear(b.closest(".oe-list").dataset.k, +s.oePick); oeChanged(); refocus(`[data-oe-pick="${s.oePick}"]`); }
  else if (s.oeCol){ const [k, i] = s.oeCol.split("."); l[k] = +i; oeSave(); oePanel(); oeDoll.recolor({...l}); refocus(`[data-oe-col="${s.oeCol}"]`); }
  else if (s.oeSt){ const old = l; OE.st = +s.oeSt; const n = oeCheck(AV.ix); if (oeSex(OE.st) == oeSex(old.st)) Object.assign(n, {hc: old.hc, ec: old.ec}); n.wp = old.wp; oeChanged(); refocus(`[data-oe-st="${s.oeSt}"]`); }
  else if (s.oePart || s.oeGoto){ OE.open = "pieces"; OE.part = s.oePart || s.oeGoto; oeReveal(AV.ix); oeDoll.focus(0); oeSave(); oePanel(); refocus(`[data-oe-part="${OE.part}"]`); if (s.oeGoto && innerWidth < 1000) $("#oePanel").scrollIntoView({block: "start"}); }
  else if (s.oeSlot){ OE.open = "acc"; OE.slot = +s.oeSlot; oeReveal(AV.ix); oeDoll.focus(0); oeSave(); oePanel(); refocus(`#oePanel [data-oe-slot="${OE.slot}"]`); if (b.closest("#oeWorn") && innerWidth < 1000) $("#oePanel").scrollIntoView({block: "start"}); }
  else if (s.oeWt != null){ OE.open = "wpn"; if (s.oeWt) OE.wt = +s.oeWt; else if (l.wp >= 0) OE.wt = AV.ix.wpn.w[l.wp][1]; oeReveal(AV.ix); oeDoll.focus(0); oeSave(); oePanel(); refocus(`#oePanel [data-oe-wt="${OE.wt}"]`); if (b.closest("#oeWorn") && innerWidth < 1000) $("#oePanel").scrollIntoView({block: "start"}); }
  else if (s.oeOff){ if (s.oeOff < 2) l.ac[s.oeOff] = -1; else l[s.oeOff] = -1; oeChanged(); }
  else if (s.oeClip){ oeDoll.still = false; oeDoll.focus(0); oeDoll.play(s.oeClip); $$("#oePanel [data-oe-clip]").forEach(x => x.setAttribute("aria-pressed", x == b)); }
  else if (s.oeAct == "zoom") oeDoll.zoomStep();
  else if (s.oeAct == "in") oeDoll.zoomBy(.25);
  else if (s.oeAct == "out") oeDoll.zoomBy(-.25);
  else if (s.oeAct == "flip") oeDoll.flip();
  else if (s.oeAct == "big") oeBig(!document.documentElement.classList.contains("oe-full"));
  else if (s.oeAct == "random"){ const pick = a => a[Math.floor(Math.random() * a.length)], r = pick(AV.ix.sets.map((x, i) => i).filter(i => AV.ix.sets[i][1] >> OE.st & 1)); OE.q = {}; oeWear("sets", r); l.hair = pick(oeList(AV.ix, "hair")).id; l.hc = Math.floor(Math.random() * AV.ix.hc.length); l.ec = Math.floor(Math.random() * AV.ix.ec.length); if (OE.open == "sets" || OE.open == "pieces") oeReveal(AV.ix); oeChanged(); }
  else if (s.oeAct == "link"){ const u = (location.hostname.endsWith("github.io") ? location.href.split("#")[0] : "https://rafael-naoyuki.github.io/onigiridex/") + "#/outfit?o=" + oeCode(l); navigator.clipboard.writeText(u).then(() => oeSay("Link copied"), () => oeSay(u)); }
  else if (s.oeAct == "image") oeDoll.image().then(bl => { const a = document.createElement("a"); a.href = URL.createObjectURL(bl); a.download = "onigiri-outfit.png"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); });
});
document.addEventListener("input", e => { const k = e.target.dataset?.oeQ; if (!k) return; OE.q[k] = e.target.value; OE.page[k] = 0; const at = e.target.selectionStart; oePanel(); const n = $(`[data-oe-q="${k}"]`); n.focus({preventScroll: true}); try { n.setSelectionRange(at, at); } catch(_){} });
// the colour bars: the character follows the hand, the list is not drawn again
document.addEventListener("input", e => {
  const k = e.target.dataset?.oeHsv; if (!k || !AV.ix || !oeDoll) return;
  const p = k.split(".")[0], box = e.target.closest(".oe-mix"), bars = [...box.querySelectorAll("[data-oe-hsv]")], v = bars.map(x => +x.value), l = oeLook(), c = [v[0], v[1] / 100, v[2] / 100], tr = oeTracks(c);
  l[p] = dollMix(...v); bars.forEach((x, i) => { x.style.setProperty("--t", tr[i]); x.nextElementSibling.value = v[i]; }); box.querySelector(".oe-now").style.setProperty("--c", oeCss(c));
  box.parentElement.querySelectorAll(".oe-sw.on").forEach(x => { x.classList.remove("on"); x.setAttribute("aria-pressed", "false"); }); oeDoll.recolor({...l});
});
document.addEventListener("change", e => { if (e.target.dataset?.oeHsv && oeDoll) oeSave(); });
