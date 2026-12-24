"use strict";
/* OnigiriDex — small render helpers (icons, item links, chances, chips) */
// ---------------------------------------------------------------- render helpers
function icon(it){ const p = ICONS[it[5]]; return p ? `<span class="ico" style="background-position:-${p[0]}px -${p[1]}px"></span>` : `<span class="ico none"></span>`; }
function itemLink(i, extra=""){ const it = ITEMS[i]; return `<a class="it rk-${it[4]}" href="#/item/${i}" title="${esc(KIND[it[2]]||"")}${it[1] && it[1]!=it[0] ? " · "+esc(it[1]) : ""}">${icon(it)}<span class="nm">${esc(it[0])}</span>${extra}</a>`; }
// monsters sharing a name (three "Grey"…) get their enemy ID next to the name so they can be told apart
const NAME_COUNT = (() => { const m = new Map(); for (const k in E){ const n = E[k].n; m.set(n, (m.get(n) || 0) + 1); } return m; })();
const eidTag = eid => `<span class="eid" title="Enemy ID">#${eid}</span>`;
function enemyLink(eid, label){ const e = E[eid]; return `<a href="#/monster/${eid}">${esc(label || (e ? e.n : "#"+eid))}</a>${!label && e && NAME_COUNT.get(e.n) > 1 ? " " + eidTag(eid) : ""}`; }
// every monster that can drop something, grouped by name with their IDs: Grey #12001 #12003 · Nuppepou #12000
function enemyIdList(eids, max = 4){
  const by = new Map(); for (const id of eids){ const n = E[id]?.n || "#" + id; if (!by.has(n)) by.set(n, []); by.get(n).push(id); }
  const g = [...by.entries()];
  return `<span class="eids">` + g.slice(0, max).map(([n, ids]) => `<span class="eidg"><a href="#/monster/${ids[0]}">${esc(n)}</a> ${ids.sort((a, b) => a - b).map(id => `<a class="eid" href="#/monster/${id}" title="Enemy ID">#${id}</a>`).join(" ")}</span>`).join("")
    + (g.length > max ? `<span class="mute">+${g.length - max} more</span>` : "") + `</span>`;
}
function dunLink(did){ const d = DUNBY[did]; return `<a href="#/dungeon/${did}">${esc(d ? d.n : "#"+did)}</a>`; }
function pct(p){
  const v = p * 100; const cls = v >= 30 ? "p-hi" : v >= 5 ? "p-mid" : v >= 0.5 ? "p-lo" : "p-vlo";
  const s = v >= 10 ? v.toFixed(0) : v >= 1 ? v.toFixed(1) : v >= 0.1 ? v.toFixed(2) : v >= 0.01 ? v.toFixed(3) : v.toFixed(4);
  return `<span class="pct ${cls}">${s}%</span>`;
}
function oneIn(p){ if (p <= 0) return ""; const n = 1 / p; return n < 1.5 ? "" : `<span class="mute" style="font-size:11.5px"> · 1 in ${n < 100 ? n.toFixed(0) : fmt(n)}</span>`; }
function attrChips(res, max=4){
  const out = [];
  res.forEach((val, i) => { if (i < 12 && val <= -10) out.push(`<span class="at weak" title="Takes ${-val}% more damage">${ATTRS[i][0]} +${-val}%</span>`); });
  res.forEach((val, i) => { if (i < 12 && val >= 30) out.push(`<span class="at res" title="Resists ${Math.min(val,100)}%">${ATTRS[i][0]} −${Math.min(val,100)}%</span>`); });
  if (!out.length) return `<span class="mute">—</span>`;
  const extra = out.length > max ? `<span class="at neu" title="${esc(out.slice(max).map(x => x.replace(/<[^>]+>/g,"")).join(", "))}">+${out.length-max}</span>` : "";
  return `<div class="attrs">${out.slice(0, max).join("")}${extra}</div>`;
}
// ---- element resistances: res > 0 = you deal less damage (100 = immune), res < 0 = weak (you deal more)
// Each element is shown as the change in YOUR damage. On Covenant (聖約) monsters the game multiplies again
// by covMul(res) (DamageCalculator.calcCovenantDamage), so the shown change is (1 - res/100) * covMul(res) - 1.
function elemChange(val, cov, i){
  if (val >= 100) return null;                                   // immune
  // physical attributes on Covenant monsters: (clamp(0.002 * (ratio - res), ±10) + 20)% with a 100% ratio ≈ ×0.2
  const covF = !cov ? 1 : PHYS_ATTRS.includes(i) ? (Math.min(10, Math.max(-10, 0.002 * (100 - val))) + 20) * 0.01 : covMul(val);
  const eff = Math.max(1 - val / 100, 0.005) * covF;
  return Math.round(eff * 100 - 100);
}
// color band by the monster's raw resistance: 70+ red, 31-69 yellow, 30 or less green, 100 immune
// Labels match the in-game Monster Guide. Its cards are hand-made; these cut-offs fit them
// (Very Strong ≈ 80-100, Strong ≈ 60-70, Bit Strong ≈ 40-50, Weak ≈ -30..-45, Very Weak ≤ -50).
const attrLevel = val => val >= 100 ? "Immune" : val >= 75 ? "Very Strong" : val >= 55 ? "Strong" : val >= 30 ? "Bit Strong"
  : val > -10 ? "Normal" : val > -30 ? "Bit Weak" : val > -50 ? "Weak" : "Very Weak";
const resBand = val => val >= 100 ? "imm" : val >= 55 ? "res" : val >= 30 ? "mid" : val > -10 ? "neu" : "weak";
const chgEff = c => c == null ? "imm" : c >= 10 ? "weak" : c <= -30 ? "res" : c > 0 ? "weak1" : c < 0 ? "res1" : "neu";
const chgLabel = c => c == null ? "✕" : c < 0 ? "+" + (-c) : c > 0 ? "−" + c : "0";   // effective resistance: + resists, − weak (append "%")
const chgLong = c => c == null ? "Immune" : c < 0 ? `resists ${-c}% (takes ${100 + c}% damage)` : c > 0 ? `weak: takes +${c}% damage` : "Normal damage";
// elements sorted from best to worst for the player (physical ones excluded on Covenant monsters)
const bestElems = (res, cov, n = 3) => res.map((val, i) => [i, elemChange(val, cov, i)])
  .filter(([i, c]) => c != null && !(cov && PHYS_ATTRS.includes(i))).sort((a, b) => b[1] - a[1]).slice(0, n);
const COV_TEXT = "Covenant (聖約): a hit with only one element (Slash / Strike / Pierce don't count) deals just 10%. Use skills with 2+ elements — low-resist elements get boosted, high-resist ones cut further..";
// compact strip for tables: every element, kanji + English name + change
function resStrip(res, cov){
  if (!res || !res.length) return `<span class="mute">—</span>`;
  const ch = res.map((val, i) => elemChange(val, cov, i));
  const tip = res.map((val, i) => `${ATTRS[i][0]}: ${attrLevel(ch[i] == null ? 100 : -ch[i])} (${ch[i] == null ? "immune" : chgLabel(ch[i]) + "%"})`).join("\n");
  return `<div class="rstrip ${cov ? "cov" : ""}" title="${cov ? esc(COV_TEXT) + "\n\n" : ""}Elemental resistances (+ resists, − weak)\n${esc(tip)}">${res.map((val, i) =>
    `<span class="rc ${resBand(ch[i] == null ? 100 : -ch[i])}" style="--ec:${ATTR_COLORS[i]}"><i>${ATTRS[i][1]}</i><u>${ATTRS[i][0]}</u><b>${chgLabel(ch[i])}</b></span>`).join("")}</div>`;
}
const covBadge = () => `<span class="badge b-cov" title="${esc(COV_TEXT)}">COVENANT</span>`;
// large version for monster / boss pages
function resPanel(res, cov){
  if (!res || !res.length) return "";
  const best = bestElems(res, cov);
  return `<div class="rpanel ${cov ? "cov" : ""}">
    <div class="rpanel-h"><span class="ph-k tip" title="Same words as the in-game Monster Guide. The % is its resistance: +90% = takes 90% less damage, −50% = takes 50% more.">Elemental resistances</span>${cov ? covBadge() : ""}${best.length ? `<span class="rbest">${best[0][1] > 0 ? "Weakest to" : "Least resisted"}: ${best.map(([i, c]) => `<b style="color:${ATTR_COLORS[i]}">${ATTRS[i][0]}</b> <span class="band-${resBand(-c)}">${attrLevel(-c)}</span>`).join(" · ")}</span>` : ""}</div>
    ${cov ? `<div class="covnote"><b>Covenant monster.</b> Hits with only one element (Slash, Strike and Pierce don't count) deal <b>10%</b>. Use skills with <b>2+ elements</b>: values below already include the Covenant multiplier..</div>` : ""}
    <div class="rgrid">${res.map((val, i) => { const c = elemChange(val, cov, i), er = c == null ? 100 : -c; return `<div class="rcell ${resBand(er)}" style="--ec:${ATTR_COLORS[i]}" title="${esc(ATTRS[i][0])}: ${attrLevel(er)}, ${chgLong(c)} (resistance ${val})">
      <i>${ATTRS[i][1]}</i><span>${ATTRS[i][0]}</span><b>${attrLevel(er)}</b><small>${c == null ? "takes 0%" : chgLabel(c) + "%"}</small><em style="--w:${Math.min(100, Math.abs(c == null ? 100 : c))}%"></em></div>`; }).join("")}</div>
  </div>`;
}
// ---- HP with boss phases (v[10] = phases, each a list of HP bars; total = v[1])
function hpPhases(v){
  const ph = v[10]; if (!ph || !ph.length) return "";
  const tot = ph.reduce((a, p) => a + p.reduce((x, y) => x + y, 0), 0) || 1;
  return `<div class="hpbar" title="${esc(ph.map((p, i) => `Phase ${i + 1}: ${p.map(fmtM).join(" + ")}`).join("\n"))}">${ph.map(p => `<span class="hseg" style="flex-grow:${p.reduce((a, b) => a + b, 0) / tot * 1000}">${p.map(h => `<i style="flex-grow:${h}"></i>`).join("")}</span>`).join("")}</div>`;
}
const hpCell = v => `<b>${fmtM(v[1])}</b>${v[10] ? `<span class="hpn mute">${v[10].length > 1 ? v[10].length + " phases" : v[10][0].length + " HP bars"}</span>${hpPhases(v)}` : ""}`;
function hpPanel(v){
  const ph = v[10]; if (!ph || !ph.length) return "";
  const tot = v[1] || 1;
  return `<div class="hppanel"><div class="rpanel-h"><span class="ph-k">HP · ${ph.length > 1 ? ph.length + " phases" : ph[0].length + " bars"}</span><b>${fmt(v[1])}</b></div>
    <div class="hpbar big">${ph.map((p, i) => `<span class="hseg" style="flex-grow:${p.reduce((a, b) => a + b, 0) / tot * 1000}">${p.map(h => `<i style="flex-grow:${h}"></i>`).join("")}<em>${ph.length > 1 ? `Phase ${i + 1} · ` : ""}${p.length > 1 && ph.length == 1 ? `${p.length} × ${fmtM(p[0])}` : p.map(fmtM).join(" + ")}</em></span>`).join("")}</div></div>`;
}
function skillAttrChips(a){ return `<div class="attrs">${a.map(([i, r]) => `<span class="at neu" style="color:${ATTR_COLORS[i]}">${r}% ${ATTRS[i][0]}</span>`).join("")}</div>`; }
function natureTag(e){ const n = NATURES[e.na]; return n ? `${n[0]} <span class="jp">${n[1]}</span>` : "—"; }
function describeVar(nm, id){ const m = nm.match(/^(.*)_(\d)_(\d)$/), df = m && id != null && verDiff(id, nm) >= 0 ? verDiff(id, nm) : m && m[2]; return m ? `${DIFFS[df]||df} · ${m[3]}P` : "Base version"; }
// quick "100% hit" with My ATK
const mDef = v => Math.min(v[3], 65535);   // game STATUS_LIMIT
function recAtk(v){ return 2 * mDef(v); }
function atkCell(v){
  const rec = recAtk(v), atk = +SIM.atk; let cls = "";
  if (atk){ cls = atk >= rec ? "ok" : atk >= rec/2 ? "meh" : "bad"; }
  return `<span class="atkpill ${cls}" title="Recommended ATK = 2× defense (≈87% of your attack goes through). Half of it ≈56%.">${fmtM(rec)}</span>`;
}
function hitsCell(v){
  const atk = +SIM.atk; if (!atk) return `<span class="mute">—</span>`;
  const a = cutAttack(atk, v[15]||0, 0, 0, 0); const dmg = Math.max(1, Math.floor(a * atten(a, mDef(v))));
  return `<span class="num" title="Plain 100% hit with your ATK (no skill power / elements): ${fmt(dmg)}">${fmt(Math.ceil(v[1] / dmg))}</span>`;
}

// "100% + 30%" when an item has several independent rolls on the same monster
function rollsTxt(rolls){
  if (!rolls || rolls.length < 2) return "";
  const s = rolls.slice().sort((a, b) => b - a), sure = s.filter(p => p >= 1).length, rest = s.filter(p => p < 1);
  const parts = (sure ? [`${sure} guaranteed`] : []).concat(rest.map(p => (p * 100).toFixed(p < 0.01 ? 2 : p < 0.1 ? 1 : 0).replace(/\.0+$/, "") + "%"));
  return ` <span class="mute rolls" title="Each line in the drop list is a separate roll, so you can get more than one">(${parts.join(" + ")})</span>`;
}
function dropList(ti, nb){   // nb: no drop boost (clear rewards)
  if (ti == null || ti < 0) return `<div class="mute">No drops.</div>`;
  const rows = [];
  for (const ent of DROPS[ti]){
    if (Array.isArray(ent[1])){
      const g = ent[1], n = ent[2] || 1;
      if (g.length <= 4) g.forEach(([sh, it, num]) => rows.push({p: grpP(boostP(ent[0], nb), sh, n), it, num}));
      else rows.push({p: boostP(ent[0], nb), group: g, n, label: n > 1 ? `${n} of these` : `1 of these ${g.length}`});
    } else rows.push({p: boostP(ent[0], nb), it: ent[1], num: ent[2]});
  }
  // same item on several independent lines -> one row: chance of at least one, with each roll listed
  const merged = [], byIt = new Map();
  for (const r of rows){
    if (r.group){ merged.push(r); continue; }
    const k = r.it + "|" + r.num, o = byIt.get(k);
    if (o){ o.rolls.push(r.p); o.p = 1 - (1 - o.p) * (1 - r.p); }
    else { const n = Object.assign({rolls:[r.p]}, r); byIt.set(k, n); merged.push(n); }
  }
  rows.length = 0; rows.push(...merged);
  rows.sort((a,b) => b.p - a.p);
  return `<table class="tbl"><thead><tr><th>Item</th><th class="r">Chance</th></tr></thead><tbody>${rows.map(r => {
    if (r.group){
      const inner = r.group.slice().sort((a,b)=>b[0]-a[0]).map(([sh,it,num]) => `<div style="display:flex;justify-content:space-between;gap:10px;padding:2px 0">${itemLink(it, num>1?` <span class="mute">×${num}</span>`:"")}<span class="mute num" style="font-size:12px">${(grpP(r.p, sh, r.n)*100).toFixed(4)}%</span></div>`).join("");
      return `<tr><td><details class="grp"><summary>${r.label} <span class="mute">(${esc(KIND[ITEMS[r.group[0][1]][2]]||"items")}…)</span></summary><div class="group">${inner}</div></details></td><td class="r">${pct(r.p)}</td></tr>`;
    }
    return `<tr><td>${itemLink(r.it, r.num>1?` <span class="mute">×${r.num}</span>`:"")}${rollsTxt(r.rolls)}</td><td class="r">${pct(r.p)}${oneIn(r.p)}</td></tr>`;
  }).join("")}</tbody></table>`;
}

function monTable(mons, opts={}){
  if (!mons.length) return `<div class="note">No monsters on this floor (cutscene, scripted boss or reward room).</div>`;
  const showExp = mons.some(m => m.v[6] > 0), showRyou = mons.some(m => m.v[7] > 0);
  return `<div class="wrap"><table class="tbl"><thead><tr>
    <th>Monster</th><th class="r">Lv</th><th class="r">HP</th>
    <th><span class="tip" title="Elemental resistances (+ resists, − weak). Words match the in-game Monster Guide. Green = weak, yellow = Bit Strong, red = Strong or more, ✕ immune">Elements</span></th><th class="r"><span class="tip" title="Multi-hit cut">MHC</span></th>${showExp ? `<th class="r c-opt">EXP</th>` : ""}${showRyou ? `<th class="r c-opt">Ryou</th>` : ""}<th class="r"><span class="tip" title="Units that actually spawn for this difficulty / party size">Spawns</span></th><th></th></tr></thead><tbody>
    ${mons.map(m => { const v = m.v, e = m.e;
      const badges = [m.boss?`<span class="badge b-boss">BOSS</span>`:"", m.elite?`<span class="badge b-elite">ELITE</span>`:"", m.metal?`<span class="badge b-metal" title="Rare spawn: ${(m.metal*100).toFixed(0)}% per floor">RARE ${(m.metal*100).toFixed(0)}%</span>`:"", (opts.field && m.repop)?`<span class="badge b-repop">RESPAWNS</span>`:""].join(" ");
      return `<tr><td class="name"><a href="#/monster/${m.eid}?v=${encodeURIComponent(m.vname)}"><b>${esc(e.n)}</b></a> ${badges}${v[18] ? " " + covBadge() : ""}<div class="jp">${esc(e.j)} · ${NATURES[e.na]?.[0]||""} · <span class="eid" title="Enemy ID">#${m.eid}</span></div></td>
      <td class="r num">${v[0]}</td><td class="r num hpc">${hpCell(v)}</td>

      <td>${resStrip(v[5], v[18])}</td><td class="r num">${v[16]||"—"}</td>${showExp ? `<td class="r num c-opt">${fmt(v[6])}</td>` : ""}${showRyou ? `<td class="r num c-opt">${fmt(v[7])}</td>` : ""}
      <td class="r num mute">${m.metal ? "≤"+m.places : (m.pops % 1 ? m.pops.toFixed(1) : m.pops)}</td>
      <td><button class="btn sm" data-sim="${m.eid}|${esc(m.vname)}" title="Simulate your build against this monster">Sim</button></td></tr>`; }).join("")}
  </tbody></table></div>`;
}
function bindSimButtons(root=document){
  root.querySelectorAll("[data-sim]").forEach(b => b.onclick = () => {
    const [eid, vname] = b.dataset.sim.split("|");
    SIM.tgt = {t:"enemy", eid:+eid, vname}; saveSim(); location.hash = "#/sim";
  });
}
