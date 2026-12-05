"use strict";
/* OnigiriDex — Build Planner: "My gear" (your own weapons/magatama, saved in this browser)
   + import from a game tooltip screenshot (OCR runs in the browser with tesseract.js; the image never leaves the computer) */

let MYGEAR = (() => { try { return JSON.parse(localStorage.getItem("od2-mygear") || "[]"); } catch(e){ return []; } })();
const saveMyGear = () => { try { localStorage.setItem("od2-mygear", JSON.stringify(MYGEAR)); } catch(e){} };
const MGUI = {mg: null};   // modal state (not saved: it can hold the screenshot)
// MGUI.mg: null | {view:"list"} | {view:"busy", msg} | {view:"review", d:draft}

// ---------------------------------------------------------------- fuzzy matching
const MG_ROMAN = {i:1, ii:2, iii:3, iv:4, v:5, vi:6, vii:7, viii:8, ix:9, x:10};
function nrmMatch(s){
  return nrmName(String(s || "").replace(/[-–—]/g, " ")).replace(/[|!]/g, "i").replace(/[^a-z0-9 ]/g, " ").replace(/\b(i{1,3}|iv|vi{0,3}|ix|x)\b/g, m => MG_ROMAN[m] || m).replace(/\s+/g, " ").trim();
}
function bigrams(s){ const r = new Map(); for (let i = 0; i < s.length - 1; i++){ const g = s.slice(i, i + 2); r.set(g, (r.get(g) || 0) + 1); } return r; }
function dice(a, b){
  if (!a || !b) return 0; if (a == b) return 1;
  const A = bigrams(a), B = bigrams(b); let n = 0, t = 0;
  for (const [g, c] of A){ n += Math.min(c, B.get(g) || 0); t += c; } for (const c of B.values()) t += c;
  return t ? 2 * n / t : 0;
}
function bestMatch(text, list, nameOf, bonus){
  const q = nrmMatch(text);
  return list.map(x => ({x, s: dice(q, nrmMatch(nameOf(x))) + (bonus ? bonus(x) : 0)})).sort((a, b) => b.s - a.s);
}

// ---------------------------------------------------------------- OCR
let _tessP = null;
function loadTesseract(){
  if (window.Tesseract) return Promise.resolve();
  return _tessP ||= new Promise((ok, no) => { const s = document.createElement("script"); s.src = "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js"; s.onload = ok; s.onerror = () => { _tessP = null; no(new Error("Could not load the text reader (needs internet).")); }; document.head.appendChild(s); });
}
async function prepImage(blob){
  const url = URL.createObjectURL(blob), img = new Image(); img.src = url; await img.decode(); URL.revokeObjectURL(url);
  const scale = img.width < 900 ? 3 : 2, c = document.createElement("canvas"); c.width = img.width * scale; c.height = img.height * scale;
  const x = c.getContext("2d"); x.imageSmoothingQuality = "high"; x.drawImage(img, 0, 0, c.width, c.height);
  // bright game text on a dark tooltip -> black text on white
  const d = x.getImageData(0, 0, c.width, c.height), p = d.data;
  for (let i = 0; i < p.length; i += 4){ const v = Math.max(p[i], p[i + 1], p[i + 2]) > 120 ? 0 : 255; p[i] = p[i + 1] = p[i + 2] = v; }
  x.putImageData(d, 0, 0); return c;
}
async function ocrImage(blob, onMsg){
  onMsg("Loading the text reader…"); await loadTesseract();
  onMsg("Reading the screenshot…");
  const r = await Tesseract.recognize(await prepImage(blob), "eng");
  return r.data.text;
}

// ---------------------------------------------------------------- tooltip text -> draft
const CAT_WORDS = [["twin sword", 2], ["oodachi", 1], ["odachi", 1], ["sword", 0], ["spear", 3], ["axe", 4], ["bow", 5], ["staff", 6], ["wand", 7]];
const catOfWord = w => { w = nrmName(w); const m = CAT_WORDS.find(([k]) => w.includes(k)); return m ? m[1] : null; };
const ELEM_SEC = {slice:31, slash:31, impact:32, strike:32, pierce:33, thrust:33, fire:21, ice:22, lightning:23, thunder:23, dark:24, rain:25, water:25, mountain:26, earth:26, wind:27, holy:28, heaven:28, poison:29, flight:30, flying:30};
const SEC_WORDS = [["max hp", 0], ["max sp", 1], ["attack", 2], ["p def", 3], ["m def", 7], ["p atk spd", 4], ["m cast spd", 8], ["critical force", 13], ["critical", 12],
  ["cooldown cut", 18], ["sp cost", 19], ["movement spd", 20], ["hp recovery", 16], ["sp recovery", 17], ["rear attack", 15], ["experience", 34]];
// one "<...>" game option -> planner option (unknown ones are kept as text, they don't change the numbers)
function parseOptText(raw){
  let t = raw.replace(/(\d)\s*6\b(?=\s*$)/, "$1%").replace(/(\d)%6/, "$1%").trim();   // OCR reads "%" as "6" at the end
  if (/^if\b/i.test(t)) return null;                       // conditional lines are built-in, not rolled
  const n = nrmName(t), num = t.match(/([+-]\s*[\d,]+)\s*(%?)\s*$/);
  if (num){
    const v = +num[1].replace(/[\s,]/g, ""), pct = !!num[2];
    let m;
    if ((m = n.match(/rank (\d+)\+? (.+?) skill force/))){ const c = catOfWord(m[2]); if (c != null) return {t:"k", w:c, r:+m[1], m:-1, v}; }
    if (/^skill force/.test(n)) return {t:"k", w:-1, r:-1, m:-1, v};
    if ((m = n.match(/^(.+?) affinity/))){ const c = catOfWord(m[1]); if (c != null) return {t:"w", w:c, v}; }
    if ((m = n.match(/^(\w+) element/)) && ELEM_SEC[m[1]] != null) return {t:"s", s:ELEM_SEC[m[1]], v, g:0};
    const b = STATS.findIndex(s => n.startsWith(s.toLowerCase() + " ") || n.startsWith(s.toLowerCase() + "+") || n == s.toLowerCase());
    if (b >= 0 && !pct) return {t:"b", s:b, v};
    const sw = SEC_WORDS.find(([k]) => n.startsWith(k));
    if (sw) return {t:"s", s:sw[1], v, g: pct ? 1 : 0};
  }
  return {t:"x", c:t};
}
function parseTooltip(text){
  const lines = text.split(/\n/).map(s => s.trim()).filter(Boolean);
  const all = lines.join("\n");
  const d = {kind:null, cands:[], grade:100, enh:0, bonus:null, skills:[], ougi:[], orn:[], extra:[], raw:text};
  const lvM = all.match(/Req\.?\s*L\s*v\.?\s*(\d{2,3})/i), reqLv = lvM ? +lvM[1] : null;
  const gM = all.match(/Grade\s*(\d{1,3})/i); if (gM) d.grade = Math.min(100, +gM[1]);
  const pdM = all.match(/P\.?\s*Def\s+([\d,]{3,})/i), mdM = all.match(/M\.?\s*Def\s+([\d,]{3,})/i);
  if (pdM) d.tpd = +pdM[1].replace(/,/g, ""); if (mdM) d.tmd = +mdM[1].replace(/,/g, "");
  const catM = all.match(/Category\s+([A-Za-z ]+)/i), cat = catM ? catOfWord(catM[1]) : null;
  const isW = cat != null || /Attack\s+[\d,]+\s*\(/i.test(all);
  d.kind = isW ? "w" : "c";
  // name: first line that looks like a name
  const nameLine = lines.find(l => /[A-Za-z]{3}/.test(l) && !/^(\{|\(|Req|Grade)/i.test(l)) || "";
  const enhM = nameLine.match(/\+\s*(\d{1,3})\s*$/); if (enhM) d.enh = +enhM[1];
  const name = nameLine.replace(/\+\s*\d{1,3}\s*$/, "").trim();
  if (isW){
    const pool = cat != null ? BDB.weapons.filter(x => x.c == cat) : BDB.weapons;
    d.cands = bestMatch(name, pool, x => x.n, x => (reqLv && x.lv == reqLv ? 0.15 : 0)).slice(0, 6).map(r => r.x.id);
    const bM = all.match(/Attack\s+[\d,]+\s*\(\+?\s*([\d,]+)\)/i); if (bM) d.bonus = +bM[1].replace(/,/g, "");
    d.cat = cat;
  } else {
    d.cands = bestMatch(name, BDB.crys, x => x.n, x => (reqLv && x.lv == reqLv ? 0.15 : 0)).slice(0, 6).map(r => r.x.id + ":" + r.x.k);
  }
  // skills / ougi / ornaments: one per line
  for (const l of lines){
    if (/[<>]/.test(l) || l.length < 6) continue;
    const txt = l.replace(/^[^A-Za-z]+/, "").replace(/[|\s]+$/, "");
    if (isW && cat != null){
      const ougi = /^ougi/i.test(txt), pool = skillsOf(cat, ougi);
      const m = bestMatch(txt, pool, s => s.n)[0];
      if (m && m.s > 0.72) (ougi ? d.ougi : d.skills).push(m.x.id);
    } else if (!isW){
      const m = bestMatch(txt, BDB.orn || [], o => o.n)[0];
      if (m && m.s > 0.8) d.orn.push(m.x.id);
    }
  }
  d.skills = d.skills.slice(0, SKILL_SLOTS); d.ougi = d.ougi.slice(0, OUGI_SLOTS);
  // rolled options (magatama): the first block of <...> lines
  if (!isW){
    const blocks = []; let cur = null;
    for (const l of lines){ if (l.includes("<")){ (cur ||= []).push(l); } else if (cur){ blocks.push(cur.join(" ")); cur = null; } }
    if (cur) blocks.push(cur.join(" "));
    if (blocks.length >= 2){
      const opts = [...blocks[0].matchAll(/<?([^<>]{3,}?)>/g)].map(m => m[1].trim()).filter(Boolean);
      d.extra = opts.map(parseOptText).filter(Boolean);
      d.ornText = blocks[0];
    }
  }
  d.pick = d.cands[0] ?? null;
  return d;
}

// smelt count + rolled smelt levels from the in-game "(+bonus)"
function solveSmelt(x, enh, bonus){
  if (!x.enh) return {enh:0, smelt:0, slv:null};
  let smelt = 0; while (smelt < BDB.smelt.length && BuildCalc.enhanceCap(x, smelt) < enh) smelt++;
  if (bonus == null) return {enh, smelt, slv:null};
  const lv = Math.round(bonus / (x.er || 1)) - enh, maxOf = s => BDB.smelt.slice(0, s).reduce((t, m) => t + m.b[1], 0);
  while (smelt < BDB.smelt.length && lv > maxOf(smelt)) smelt++;
  const max = maxOf(smelt), slv = Math.max(0, Math.min(max, lv));
  return {enh, smelt, slv: slv >= max ? null : slv};
}
// the magatama tooltip's first <...> block lists the ornaments' lines, ornament after ornament.
// We know each ornament's possible lines from its name, so we look for those lines in the text (in order),
// instead of trusting the "<...>" splits (the reader sometimes merges two lines or drops a bracket).
const ORN_SEC_RE = {0:"max ?hp", 1:"max ?sp", 2:"attack(?! ?spd)", 3:"p\\.? ?def", 7:"m\\.? ?def", 4:"p\\.? ?atk ?spd", 8:"cast ?spd", 12:"critical(?! ?force)", 13:"critical ?force",
  18:"cooldown ?cut", 19:"sp ?cost", 20:"movement ?spd", 16:"hp ?recovery", 17:"sp ?recovery", 15:"rear ?attack", 34:"experience"};
Object.entries(ELEM_SEC).forEach(([w, s]) => { ORN_SEC_RE[s] = (ORN_SEC_RE[s] && ORN_SEC_RE[s].includes("element") ? ORN_SEC_RE[s].replace("(", "(" + w + "|") : `(${w}) ?element`); });
function ornLineRe(o){
  const N = "\\s*\\+?\\s*(\\d+)";
  if (o.t == "s" && ORN_SEC_RE[o.s]) return ORN_SEC_RE[o.s] + N;
  if (o.t == "b") return STATS[o.s].toLowerCase() + N;
  if (o.t == "k") return "rank\\s*\\d+\\s*\\+?\\s*(?:[a-z]+\\s*){0,2}skill ?force" + N;
  if (o.t == "w") return "affinity" + N;
  if (o.t == "e" && o.p == "ConsumeTolerance") return "durability\\s*loss\\s*(\\d+)[^a-z<>]*more\\s*(resistant|susceptible)";
  if (o.t == "e" && o.p == "Protection") return "immunity\\s*for\\s*(\\d+)";
  return null;
}
// the reader turns "%" into "6"/"96" ("7%" -> "796"): try dropping trailing digits until the value fits the line's range
function fitVal(v, lo, hi){
  if (v == null || lo == null) return v;
  for (const c of [v, Math.trunc(v / 10), Math.trunc(v / 100)]) if (c >= lo && c <= hi) return c;
  return Math.max(lo, Math.min(hi, v));
}
function fitOrnaments(ornIds, block){
  const text = String(block || "").toLowerCase(), spans = [], out = [];
  let cur = 0;
  for (const id of ornIds){
    const O = OBY[id]; if (!O) continue;
    const max = O.pick || O.L.length, on = O.L.map(() => false), val = O.L.map(() => null);
    const res = O.L.map(ln => { const r = ornLineRe(ln.o); return r ? new RegExp(r, "g") : null; });
    const next = (j, from) => { const re = res[j]; if (!re) return null; re.lastIndex = from; return re.exec(text); };
    let n = 0;
    while (n < max){
      let best = null, bj = -1, usedFirst = Infinity;
      O.L.forEach((ln, j) => { const m = next(j, cur); if (!m) return;
        if (on[j]) usedFirst = Math.min(usedFirst, m.index); else if (!best || m.index < best.index){ best = m; bj = j; } });
      if (!best || best.index > usedFirst) break;   // the next match belongs to the next ornament
      on[bj] = true; n++; spans.push([best.index, best.index + best[0].length]); cur = best.index + best[0].length;
      const ln = O.L[bj], num = +best[1];
      let v = ln.k == "toleranceRate" ? (best[2] == "susceptible" ? num : -num) : ln.k == "v" ? num : null;
      if (ln.k == "toleranceRate" && ln.lo != null) v = (best[2] == "susceptible" ? 1 : -1) * fitVal(num, Math.min(Math.abs(ln.lo), Math.abs(ln.hi)), Math.max(Math.abs(ln.lo), Math.abs(ln.hi)));
      else if (v != null) v = fitVal(v, ln.lo, ln.hi);
      if (v != null && ln.lo != null) val[bj] = v;
    }
    out.push({id, on: on.some(Boolean) ? on : undefined, val: val.some(v => v != null) ? val : undefined});
  }
  // what no ornament claimed stays as rolled lines
  let left = String(block || "");
  for (const [a, b] of spans) left = left.slice(0, a) + " ".repeat(b - a) + left.slice(b);
  const rest = left.split(/[<>]/).map(t => t.trim()).filter(t => /[a-z]{3}/i.test(t) && /\d/.test(t)).map(parseOptText).filter(Boolean);
  return {orn: out, rest};
}
// draft -> stored gear entry
function draftToGear(d){
  if (d.kind == "w"){
    const x = WBY[d.pick]; if (!x) return null;
    const s = solveSmelt(x, Math.min(d.enh || 0, 100), d.bonus);
    const g = {t:"w", id:x.id, grade:d.grade, enh:s.enh, smelt:s.smelt, extra:[], skills:d.skills.slice(), ougi:d.ougi.slice()};
    if (s.slv != null) g.slv = s.slv;
    return g;
  }
  const [id, k] = String(d.pick).split(":").map(Number), set = CBY[k + ":" + id]; if (!set) return null;
  const fit = d.orn.length ? fitOrnaments(d.orn.slice(0, set.sl || 0), d.ornText) : {orn: [], rest: d.extra.slice()};
  d._rest = fit.rest;
  const g = {t:"c", k, id, grade:d.grade, extra:fit.rest.filter((_, j) => !(d.skip || []).includes(j)), cost:0, orn:fit.orn};
  if (d.tpd) g.tpd = d.tpd; if (d.tmd) g.tmd = d.tmd;
  return g;
}
const gearName = g => g.t == "w" ? WBY[g.id]?.n : CBY[g.k + ":" + g.id]?.n;

// ---------------------------------------------------------------- UI
function myGearBtns(){
  return `<button class="btn sm" id="mgopen" title="Your own weapons and magatama, saved in this browser">My gear${MYGEAR.length ? ` (${MYGEAR.length})` : ""}</button>
    <button class="btn sm pri" id="mgimp" title="Read a weapon or magatama tooltip screenshot from the game">Import screenshot</button>`;
}
function slotOptions(t, k){
  if (k == 26) return [4,5].map(i => `<option value="${i}">Accessory ${i - 3}${BUILD.crys[i] ? " (replace)" : ""}</option>`).join("");
  if (t == "w") return [0,1,2,3].map(i => `<option value="${i}">Weapon ${i + 1}${BUILD.weapons[i] ? " (replace)" : ""}</option>`).join("");
  return [0,1,2,3].map(i => `<option value="${i}">Magatama ${i + 1}${BUILD.crys[i] ? " (replace)" : ""}</option>`).join("");
}
function gearSummary(g, lists = true){
  if (g.t == "w"){
    const x = WBY[g.id]; if (!x) return "";
    const a = BuildCalc.weaponAttack(x, g.grade, g.enh, g.smelt, BDB.smelt, g.slv);
    const sk = [...g.skills, ...g.ougi].filter(id => SKBY[id]).map(id => SKBY[id].n.replace(/^Ougi:? /, ""));
    return `<span class="chip">${esc(CATS[x.c])}</span><span class="chip">Q${g.grade}</span>${x.enh ? `<span class="chip">+${g.enh} · S${g.smelt}</span>` : ""}<span class="chip">ATK ${fmt(a.min)}–${fmt(a.max)}</span>
      ${lists && sk.length ? `<div class="mg-sk">${sk.map(n => `<span class="skc">${esc(n)}</span>`).join("")}</div>` : ""}`;
  }
  const set = CBY[g.k + ":" + g.id]; if (!set) return "";
  const orn = (g.orn || []).map(o => OBY[o.id]?.n).filter(Boolean);
  return `<span class="chip">Q${g.grade}</span><span class="chip">cost ${set.cost}</span>${g.tpd ? `<span class="chip">DEF ${fmt(g.tpd)} / ${fmt(g.tmd || 0)}</span>` : ""}${g.extra.length ? `<span class="chip">${g.extra.length} rolled lines</span>` : ""}
    ${lists && orn.length ? `<div class="mg-sk">${orn.map(n => `<span class="skc">${esc(n)}</span>`).join("")}</div>` : ""}`;
}
function myGearModal(){
  const file = `<input type="file" id="mgfile" accept="image/*" hidden>`;
  const M = MGUI.mg; if (!M) return file;
  let body = "", title = "My gear";
  if (M.view == "busy"){
    title = "Import screenshot";
    body = `<div class="mg-busy"><span class="spin" aria-hidden="true"></span>${esc(M.msg || "Working…")}</div>`;
  } else if (M.view == "review"){
    title = "Check the import";
    const d = M.d, isW = d.kind == "w";
    const cands = d.cands.map(c => { const x = isW ? WBY[c] : CBY[String(c).split(":").reverse().join(":")]; return x ? `<option value="${c}" ${c == d.pick ? "selected" : ""}>${esc(x.n)} · Lv ${x.lv}</option>` : ""; }).join("");
    const g = draftToGear(d);
    body = `<div class="mg-rev">
      ${d.img ? `<img class="mg-shot" src="${d.img}" alt="Imported screenshot">` : ""}
      <div class="mg-form">
        <label>Item<select id="mgpick">${cands || `<option>Nothing matched</option>`}</select></label>
        <div class="dr-row"><label>Quality<input type="number" min="0" max="100" id="mggrade" value="${d.grade}"></label>
          ${isW ? `<label>Refine (+)<input type="number" min="0" max="100" id="mgenh" value="${d.enh}"></label>
          <label title="The number in brackets after Attack, e.g. (+14525)">In-game bonus (+)<input type="number" min="0" id="mgbonus" value="${d.bonus ?? ""}"></label>` : ""}</div>
        ${g ? `<div class="mg-res">${gearSummary(g, false)}</div>` : ""}
        ${isW ? `<h4 class="dr-h">Skills found</h4>${[...d.skills, ...d.ougi].length ? `<div class="mg-sk">${[...d.skills.map(id => [id, "skills"]), ...d.ougi.map(id => [id, "ougi"])].map(([id, k], j) => `<span class="skc">${esc(SKBY[id].n)} <a data-mgrm="${k}|${id}" title="Remove">✕</a></span>`).join("")}</div>` : `<div class="mute">None found: you can pick them later in the editor.</div>`}`
          : `<h4 class="dr-h">Ornaments found</h4>${d.orn.length ? `<div class="mg-sk">${d.orn.map((id, j) => `<span class="skc">${esc(OBY[id].n)} <a data-mgro="${j}" title="Remove">✕</a></span>`).join("")}</div>` : `<div class="mute">None found.</div>`}
          ${g && g.orn.some(o => o.on) ? `<h4 class="dr-h">Ornament lines matched</h4>${g.orn.map(os => { const O = OBY[os.id]; if (!O || !os.on) return ""; return `<div class="mg-orn"><b>${esc(O.n)}</b><ul class="optl">${O.L.map((ln, j) => os.on[j] ? `<li class="${optClass(ln.o)}">${optText(Object.assign({}, ln.o, ln.k && os.val?.[j] != null ? {[ln.k]: os.val[j]} : {}))}</li>` : "").join("")}</ul></div>`; }).join("")}` : ""}
          <h4 class="dr-h">Rolled lines (${(d._rest || []).filter((_, j) => !(d.skip || []).includes(j)).length}) <span class="mute">· lines no ornament claimed</span></h4>${(d._rest || []).length ? `<ul class="optl">${d._rest.map((o, j) => (d.skip || []).includes(j) ? "" : `<li class="${optClass(o)}">${optText(o)}${o.t == "x" ? ` <span class="mute">(text only)</span>` : ""} <a class="mute" data-mgrx="${j}" title="Remove">✕</a></li>`).join("")}</ul>` : `<div class="mute">None.</div>`}`}
        <details class="grp"><summary>Text read from the screenshot</summary><pre class="mg-raw">${esc(d.raw)}</pre></details>
        <div class="mg-act"><button class="btn" id="mgsave" ${g ? "" : "disabled"}>Save to My gear</button>
          <select id="mgslot" aria-label="Slot">${slotOptions(d.kind, d.kind == "c" ? +String(d.pick).split(":")[1] : 0)}</select><button class="btn pri" id="mgequip" ${g ? "" : "disabled"}>Save &amp; equip</button></div>
      </div></div>`;
  } else {
    const rows = MYGEAR.map((g, i) => `<div class="mg-row">
      <span class="eqc-ico">${iconOf(g.t == "w" ? WBY[g.id]?.ic : CBY[g.k + ":" + g.id]?.ic)}</span>
      <div class="mg-nm"><b>${esc(gearName(g) || "Unknown item")}</b><div>${gearSummary(g)}</div></div>
      <div class="mg-ra"><select data-mgslot="${i}" aria-label="Slot">${slotOptions(g.t, g.k)}</select><button class="btn sm pri" data-mgeq="${i}">Equip</button><button class="btn sm ghost" data-mgdel="${i}" aria-label="Delete">✕</button></div>
    </div>`).join("");
    body = `<div class="mg-top"><span class="mute">Saved in this browser. Import a screenshot of a weapon or magatama tooltip, or paste one with Ctrl+V.</span>
      <button class="btn sm pri" id="mgimp2">Import screenshot</button></div>
      <div class="mg-list">${rows || `<div class="empty" style="padding:18px">No gear yet. Import a screenshot to start.</div>`}</div>`;
  }
  return `<div class="modal-bg" id="mgbg"><div class="modal mg-modal" role="dialog" aria-label="${esc(title)}">
    <div class="modal-h"><b>${esc(title)}</b><button class="xbtn" id="mgclose" aria-label="Close">✕</button></div>
    <div class="mg-body">${body}</div></div></div>${file}`;
}
function equipGear(g, slot){
  const x = JSON.parse(JSON.stringify(g)); delete x.t;
  if (g.t == "w"){ BUILD.weapons[slot] = x; if (!BUILD.weapons[BUILD.active]) BUILD.active = slot; }
  else BUILD.crys[slot] = x;
}
async function importBlob(blob){
  const img = await new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(blob); });
  MGUI.mg = {view:"busy", msg:"Starting…"}; viewBuild();
  try {
    const text = await ocrImage(blob, msg => { const el = $(".mg-busy"); if (el) el.lastChild.textContent = msg; });
    const d = parseTooltip(text); d.img = img;
    MGUI.mg = {view:"review", d};
  } catch(e){ MGUI.mg = {view:"list"}; alert("Could not read the screenshot: " + e.message); }
  viewBuild();
}
function bindMyGear(){
  const rerender = () => { saveBuild(); saveUI(); viewBuild(); };
  const pickFile = () => $("#mgfile")?.click();
  $("#mgopen") && ($("#mgopen").onclick = () => { MGUI.mg = {view:"list"}; viewBuild(); });
  $("#mgimp") && ($("#mgimp").onclick = pickFile);
  $("#mgimp2") && ($("#mgimp2").onclick = pickFile);
  $("#mgfile") && ($("#mgfile").onchange = e => { const f = e.target.files[0]; if (f) importBlob(f); });
  if (!window._mgPaste){ window._mgPaste = true;
    document.addEventListener("paste", e => { if (!location.hash.startsWith("#/build") || /INPUT|TEXTAREA/.test(document.activeElement?.tagName)) return;
      const it = [...(e.clipboardData?.items || [])].find(i => i.type.startsWith("image/")); if (it){ e.preventDefault(); importBlob(it.getAsFile()); } }); }
  const M = MGUI.mg; if (!M) return;
  const close = () => { MGUI.mg = null; viewBuild(); };
  $("#mgclose").onclick = close;
  $("#mgbg").onclick = e => { if (e.target.id == "mgbg") close(); };
  if (M.view == "review"){
    const d = M.d;
    const upd = () => { const y = $(".mg-body")?.scrollTop; viewBuild(); if ($(".mg-body")) $(".mg-body").scrollTop = y; };
    $("#mgpick") && ($("#mgpick").onchange = e => { d.pick = d.kind == "w" ? +e.target.value : e.target.value; upd(); });
    $("#mggrade").onchange = e => { d.grade = Math.max(0, Math.min(100, +e.target.value)); upd(); };
    $("#mgenh") && ($("#mgenh").onchange = e => { d.enh = Math.max(0, Math.min(100, +e.target.value)); upd(); });
    $("#mgbonus") && ($("#mgbonus").onchange = e => { d.bonus = e.target.value === "" ? null : +e.target.value; upd(); });
    $$("[data-mgrm]").forEach(a => a.onclick = () => { const [k, id] = a.dataset.mgrm.split("|"); d[k] = d[k].filter(x => x != +id); upd(); });
    $$("[data-mgro]").forEach(a => a.onclick = () => { d.orn.splice(+a.dataset.mgro, 1); upd(); });
    $$("[data-mgrx]").forEach(a => a.onclick = () => { (d.skip ||= []).push(+a.dataset.mgrx); upd(); });
    $("#mgsave").onclick = () => { const g = draftToGear(d); if (!g) return; MYGEAR.push(g); saveMyGear(); MGUI.mg = {view:"list"}; viewBuild(); };
    $("#mgequip").onclick = () => { const g = draftToGear(d); if (!g) return; MYGEAR.push(g); saveMyGear(); equipGear(g, +$("#mgslot").value); MGUI.mg = null; rerender(); };
  } else if (M.view == "list"){
    $$("[data-mgeq]").forEach(b => b.onclick = () => { const i = +b.dataset.mgeq; equipGear(MYGEAR[i], +$(`[data-mgslot="${i}"]`).value); MGUI.mg = null; rerender(); });
    $$("[data-mgdel]").forEach(b => b.onclick = () => { const i = +b.dataset.mgdel; if (confirm(`Remove "${gearName(MYGEAR[i])}" from My gear?`)){ MYGEAR.splice(i, 1); saveMyGear(); viewBuild(); } });
  }
}
