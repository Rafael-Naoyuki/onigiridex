"use strict";
/* OnigiriDex — constants, helpers and saved state */
/* OnigiriDex — app logic. Data comes from data.js (exported with the game engine). */
const D = window.ONIGIRI_DATA, ICONS = window.ONIGIRI_ICONS || {};
const META = D.meta || {};
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const fmt = n => n == null || !isFinite(n) ? "—" : Math.round(n).toLocaleString("en-US");
const fmtM = n => n == null || !isFinite(n) ? "—" : n >= 1e6 ? (n/1e6).toFixed(n >= 1e8 ? 0 : 2) + "M" : n >= 1e4 ? (n/1e3).toFixed(1) + "k" : fmt(n);
const fmtS = s => s == null || !isFinite(s) ? "—" : s < 60 ? s.toFixed(1) + "s" : Math.floor(s/60) + "m " + Math.round(s%60) + "s";
const DIFFS = ["Normal","Hard","Hell","Oni"];
const DIFF_JP = ["仁","皇","神","鬼"];
const NATURES = [["Soul","霊"],["Monster","化"],["Specter","妖"],["Beast","獣"]];   // game names: dictionary "[enemyNature]..."
const SIZES = ["Huge","Large","Medium","Small","Tiny"];
// attribute order in data: slash strike thrust fire ice elec dark water earth wind holy poison fly
const ATTRS = [["Slash","斬"],["Strike","衝"],["Pierce","突"],["Fire","炎"],["Ice","氷"],["Thunder","雷"],["Dark","闇"],["Water","雨"],["Earth","山"],["Wind","風"],["Holy","天"],["Poison","毒"],["Flying","飛"]];
const ATTR_COLORS = ["#b9c0cf","#c9a27a","#9fb0c9","#ff7a59","#7fd3ff","#ffd84d","#a77bff","#4fa3ff","#c98b4f","#6fdc8c","#fff2a8","#b77bd1","#8fe3d6"];
const KIND = {1:"Material",2:"Quest item",3:"Outfit",4:"Body",5:"Arms",6:"Legs",7:"Head",8:"Weapon",9:"Magatama",10:"Potion",11:"Recipe",12:"Sake",13:"Unidentified weapon",14:"Gemstone",15:"Key",16:"Sake order",17:"Bottle order",18:"Enhance material",19:"Item set",20:"Misc",21:"Monster card",22:"Skill card",23:"Revive item",24:"Partner item",25:"Premium ticket",26:"Accessory",27:"Bazaar",28:"Transform",29:"Lucky box",30:"Partner card",31:"Hair ticket",32:"Yokai card",33:"Voice ticket",34:"Mount card",35:"Support card",36:"Face ticket",37:"Furniture"};
const CATS = META.cats || {0:"Sword",1:"Odachi",2:"Twin Sword",3:"Spear",4:"Axe",5:"Bow",6:"Staff",7:"Wand"};
// damage cap per hit on the live (Steam) server; the local test server files use 15,000,000 (META.maxDamage)
const MAX_DMG = 10000000;   // MAX_DAMAGE of the game (the ONIGIRI PS pack uses 15M)
// ougi that grant a damage-limit buff (EXTRA_DMG_LIMIT self buff, s.dl = [amount, ms])
let CAP_SK = null;
const capSkills = () => CAP_SK || (CAP_SK = SKILLS.filter(s => s.dl).sort((x, y) => y.dl[0] - x.dl[0] || x.c - y.c));
const capBuffOf = id => (id && SKBY[id] && SKBY[id].dl) ? SKBY[id].dl[0] : 0;
// <select> of cap-buff ougi; `mine` = ids to list first (equipped / in loadout)
// list of chosen cap ougi (old saves stored one id in capBuff)
const capList = b => [...new Set((Array.isArray(b.capBuffs) ? b.capBuffs : b.capBuff ? [b.capBuff] : []).filter(id => SKBY[id] && SKBY[id].dl))];
const capBuffSum = ids => ids.reduce((a, id) => a + capBuffOf(id), 0);
// chips to switch cap ougi on/off; `mine` = ougi on your weapons (listed first, ★)
function capBuffPicker(attr, chosen, mine = []){
  const own = capSkills().filter(s => mine.includes(s.id)), rest = capSkills().filter(s => !mine.includes(s.id));
  const chip = s => `<button class="capchip ${chosen.includes(s.id) ? "on" : ""} ${mine.includes(s.id) ? "mine" : ""}" ${attr}="${s.id}" aria-pressed="${chosen.includes(s.id)}" title="${esc(s.n)} (${esc(CATS[s.c] || "")}) · +${fmt(s.dl[0])} for ${s.dl[1] / 1000}s">
      ${mine.includes(s.id) ? "★ " : ""}${esc(s.n.replace(/^Ougi /, ""))}<b>+${fmtM(s.dl[0])}</b></button>`;
  return `<div class="capchips">${own.map(chip).join("")}${own.length ? `<span class="capsep"></span>` : ""}${rest.map(chip).join("")}</div>`;
}

// ---------------------------------------------------------------- persistent state
function load(k, def){ try{ const v = JSON.parse(localStorage.getItem(k) || "null"); return v ? Object.assign({}, def, v) : Object.assign({}, def); }catch(e){ return Object.assign({}, def); } }
function store(k, v){ try{ localStorage.setItem(k, JSON.stringify(v)); }catch(e){} }

// Saved item references (Farm Planner, Farm Finder, Dissolution, recent pages) are indices into D.items. A data update can
// insert items and shift them, so the item list they were saved with is kept (kind:id) and they are remapped when it changes.
(function migrateItemRefs(){
  try {
    const keys = D.items.map(it => it[2] + ":" + it[3]), sig = keys.join(",");
    const prev = localStorage.getItem("od2-ikeys");
    if (prev == sig) return;
    let to = null;   // old index -> new index (-1 = gone)
    if (prev){ const pos = new Map(keys.map((k, i) => [k, i])); const old = prev.split(","); to = i => old[i] != null && pos.has(old[i]) ? pos.get(old[i]) : -1; }
    else {
      // first visit with this code: state saved before the 2026-12-14 update used the earlier item list ([start, count, shift])
      let h = 2166136261; for (let i = 0; i < sig.length; i++){ h ^= sig.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
      const RUNS = [[2991, 1019, 6], [4010, 1, -1018], [4011, 307, 5], [4318, 1, -1325], [4319, 49, 4], [4368, 1, -1374], [4369, 3436, 3], [7805, 1, -4809], [7806, 158, 2], [7964, 42, 4], [8006, 82, 6], [8088, 19, 8]];
      if (h == 227667212) to = i => { for (const [s, n, d] of RUNS) if (i >= s && i < s + n) return i + d; return i; };
    }
    if (to){
      const get = k => { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch(e){ return null; } };
      const put = (k, v) => localStorage.setItem(k, JSON.stringify(v));
      const re = o => { const r = {}; for (const k in o){ const n = to(+k); if (n >= 0) r[n] = o[k]; } return r; };
      const farm = get("od2-farm"); if (farm && Array.isArray(farm.items)){ farm.items = farm.items.map(to).filter(i => i >= 0); put("od2-farm", farm); }
      const plan = get("od2-plan");
      if (plan){ if (Array.isArray(plan.targets)) plan.targets = plan.targets.map(t => Object.assign(t, {i: to(t.i)})).filter(t => t.i >= 0);
        for (const k of ["own", "nocraft", "rsel"]) if (plan[k]) plan[k] = re(plan[k]); put("od2-plan", plan); }
      const dis = get("od2-dis"); if (dis && dis.sel != null){ dis.sel = to(dis.sel); if (dis.sel < 0) dis.sel = null; put("od2-dis", dis); }
      const rec = get("od2-recent"); if (Array.isArray(rec)) put("od2-recent", rec.map(x => { const m = /^#\/item\/(\d+)(.*)$/.exec(x.h || ""); if (!m) return x; const n = to(+m[1]); return n >= 0 ? Object.assign(x, {h: "#/item/" + n + m[2]}) : null; }).filter(Boolean));
    }
    localStorage.setItem("od2-ikeys", sig);
  } catch(e){}
})();
const S = load("od2-state", {diff:0, party:1, theme:null});
const SIM = load("od2-sim", {
  cat:0, atk:150000, sf:500, el:[250,250,250,250,250,250,250,250,250,250,250,0,0], cri:100, crd:300, cdc:0,
  lvMax:true, bdaP:0, bdaL:0, tgt:{t:"dummy"}, dummy:{res:50, def:0, crc:90, mhc:0, hp:100000000, cav:0},
  loadout:[], sort:"sdps", q:"", ougi:-1, elem:-1, measuredOnly:true, defaultTime:1.5
});
const saveS = () => store("od2-state", S), saveSim = () => store("od2-sim", SIM);

// level filter typed into a search box: "lv130", "lv 120-133", "130+", "120-133" -> {q: rest of the text, min, max}
function lvQuery(text, min, max){
  let q = String(text || ""), lo = +min || 0, hi = +max || 0;
  q = q.replace(/\blv\.?\s*(\d{1,3})(?:\s*[-–~]\s*(\d{1,3}))?\b|\b(\d{1,3})\s*[-–~]\s*(\d{1,3})\b|\b(\d{1,3})\s*\+/gi, (m, a, b, c, d, e) => {
    if (a){ lo = Math.max(lo, +a); hi = b ? (hi ? Math.min(hi, +b) : +b) : (hi ? Math.min(hi, +a) : +a); }
    else if (c){ lo = Math.max(lo, +c); hi = hi ? Math.min(hi, +d) : +d; }
    else lo = Math.max(lo, +e);
    return " ";
  }).replace(/\s+/g, " ").trim();
  return {q, min: lo, max: hi, ok: lv => (!lo || lv >= lo) && (!hi || lv <= hi)};
}
