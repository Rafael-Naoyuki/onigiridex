"use strict";
/* OnigiriDex — compare weapons, magatama and accessories side by side.
   The picked items are kept as kind:id keys (stable across data updates) in od2-cmp and in the page URL (#/compare?w=8:8608,8:6609). */
const CMP_MAX = 4, CMP_KINDS = [8, 9, 26];
const IDX_BY_KEY = new Map(ITEMS.map((it, i) => [it[2] + ":" + it[3], i]));
const cmpKey = i => ITEMS[i][2] + ":" + ITEMS[i][3];
let CMP = (() => { try { return JSON.parse(localStorage.getItem("od2-cmp") || "[]").filter(k => IDX_BY_KEY.has(k)); } catch(e){ return []; } })();
const saveCmp = () => { try { localStorage.setItem("od2-cmp", JSON.stringify(CMP)); } catch(e){} };
const cmpHas = i => CMP.includes(cmpKey(i));
function cmpToggle(i){
  const k = cmpKey(i), at = CMP.indexOf(k);
  if (at >= 0) CMP.splice(at, 1); else { CMP.push(k); if (CMP.length > CMP_MAX) CMP.shift(); }
  saveCmp(); cmpBar();
}
// compare button for a gear row / item page
const cmpBtn = i => `<button type="button" class="cmp-tg ${cmpHas(i) ? "on" : ""}" data-cmp="${i}" aria-pressed="${cmpHas(i)}" title="Add to comparison (up to ${CMP_MAX})">${cmpHas(i) ? "✓ Comparing" : "Compare"}</button>`;
function bindCmpBtns(root = document){
  root.querySelectorAll("[data-cmp]").forEach(b => b.onclick = e => { e.preventDefault(); e.stopPropagation(); const i = +b.dataset.cmp; cmpToggle(i); b.outerHTML = cmpBtn(i); bindCmpBtns(root); });
}
// floating bar with the picked items (every page but the comparison itself)
function cmpBar(){
  let b = document.getElementById("cmpbar");
  if (!CMP.length || !/^#\/(gear|item)\b/.test(location.hash)){ b?.remove(); return; }
  if (!b){ b = document.createElement("div"); b.id = "cmpbar"; b.className = "cmpbar"; b.setAttribute("role", "region"); b.setAttribute("aria-label", "Comparison"); document.body.appendChild(b); }
  b.innerHTML = `<div class="cmpbar-items">${CMP.map(k => { const i = IDX_BY_KEY.get(k); return `<span class="cmpbar-it">${icon(ITEMS[i])}<span class="nm">${esc(ITEMS[i][0])}</span><button type="button" data-cmprm="${esc(k)}" aria-label="Remove ${esc(ITEMS[i][0])}">✕</button></span>`; }).join("")}</div>
    <div class="cmpbar-act"><button type="button" class="linkbtn" data-cmpclear>Clear</button><a class="cmpbar-go ${CMP.length < 2 ? "dis" : ""}" href="#/compare?w=${CMP.join(",")}">${CMP.length < 2 ? "Pick one more" : `Compare ${CMP.length}`}</a></div>`;
  b.querySelectorAll("[data-cmprm]").forEach(x => x.onclick = () => { CMP = CMP.filter(k => k != x.dataset.cmprm); saveCmp(); cmpBar(); syncCmpBtns(); });
  b.querySelector("[data-cmpclear]").onclick = () => { CMP = []; saveCmp(); cmpBar(); syncCmpBtns(); };
}
const syncCmpBtns = () => document.querySelectorAll("[data-cmp]").forEach(b => { b.outerHTML = cmpBtn(+b.dataset.cmp); }) || bindCmpBtns();

// one row per kind of effect, so the same stat lines up across items
function cmpEffects(rec){
  const rows = new Map();
  for (const o of (rec?.o || [])){
    let key, label, val = null, unit = "";
    switch (o.t){
      case "b": key = "b" + o.s; label = STATS[o.s]; val = o.v; break;
      case "s": key = "s" + o.s + (o.g == 1 ? "%" : ""); label = SEC_NAMES[o.s] || "stat " + o.s; val = o.v; unit = o.g == 1 ? "%" : ""; break;
      case "k": key = `k${o.w}|${o.r}|${o.m}`; label = `Skill Force (${o.w >= 0 ? CATS[o.w] : "all weapons"}, ${rankText(o.r, o.m)})`; val = o.v; unit = "%"; break;
      case "w": key = "w" + o.w; label = `Affinity (${o.w >= 0 ? CATS[o.w] : "none"})`; val = o.v; unit = "%"; break;
      default: label = optText(Object.assign({}, o, {if: null})).replace(/<[^>]+>/g, ""); key = "e" + label;
    }
    if (o.if){ const c = condText(o.if); key += "|" + c; label += ` — ${c}`; }
    const r = rows.get(key);
    if (r){ if (val != null) r.v = (r.v || 0) + val; else r.n++; }
    else rows.set(key, {label, v: val, unit, n: 1, cond: !!o.if});
  }
  return rows;
}
const cmpFmt = (v, unit) => v == null ? "✓" : (v > 0 ? "+" : "") + fmt(v) + unit;

function viewCompare(qs){
  setCrumbs([["Equipment", "#/gear"], ["Compare"]]);
  const fromUrl = (qs.get("w") || "").split(",").filter(k => IDX_BY_KEY.has(k));
  if (fromUrl.length){ CMP = [...new Set(fromUrl)].slice(0, CMP_MAX); saveCmp(); }
  const list = CMP.map(k => IDX_BY_KEY.get(k));
  const smeltN = BDB.smelt.length;
  const maxAtk = w => w ? BuildCalc.weaponAttack(w, 100, w.enh ? BuildCalc.enhanceCap(w, smeltN) : 0, w.enh ? smeltN : 0, BDB.smelt).max : 0;
  const st = load("od2-cmpui", {diff: false});
  const picker = itemPicker("cmpq", "Add a weapon, magatama or accessory…",
    () => ITEMS.map((it, i) => ({i, n: it[0], j: it[1], k: it[2]})).filter(x => CMP_KINDS.includes(x.k) && isRealGear(ITEMS[x.i], x.k) && gearRec(x.i) && !list.includes(x.i)),
    x => { CMP = [...CMP.filter(k => k != cmpKey(x.i)), cmpKey(x.i)].slice(-CMP_MAX); saveCmp(); location.hash = "#/compare?w=" + CMP.join(","); },
    x => `${icon(ITEMS[x.i])} ${esc(x.n)} <span class="mute">${esc(KIND[x.k] || "")} · Lv ${gearRec(x.i)?.lv ?? ITEMS[x.i][6] ?? "?"}</span>`);

  const recs = list.map(i => gearRec(i));
  const kinds = new Set(list.map(i => ITEMS[i][2]));
  // header facts, only the ones that apply to what is being compared
  const facts = [
    ["Type", i => { const it = ITEMS[i], x = gearRec(i); return it[2] == 8 ? `${catIcon(x.c) ? iconOf(catIcon(x.c)) : ""}${esc(CATS[x.c] || "")}` : esc(KIND[it[2]] || ""); }, null],
    ["Level", i => gearRec(i).lv, i => gearRec(i).lv],
    kinds.has(8) && ["Max ATK", i => ITEMS[i][2] == 8 && maxAtk(gearRec(i)) > 0 ? fmt(maxAtk(gearRec(i))) : "—", i => ITEMS[i][2] == 8 ? maxAtk(gearRec(i)) : null, "Grade 100, smelt and refine at max"],
    (kinds.has(9) || kinds.has(26)) && ["Cost", i => ITEMS[i][2] == 8 ? "—" : fmt(gearRec(i).cost), i => ITEMS[i][2] == 8 ? null : -gearRec(i).cost, "Lower is better"],
    (kinds.has(9) || kinds.has(26)) && ["P.DEF / M.DEF", i => ITEMS[i][2] == 8 ? "—" : `${fmt(gearRec(i).pd)} / ${fmt(gearRec(i).md)}`, i => ITEMS[i][2] == 8 ? null : gearRec(i).pd + gearRec(i).md],
    kinds.has(9) && ["Slots", i => ITEMS[i][2] == 9 ? gearRec(i).sl : "—", i => ITEMS[i][2] == 9 ? gearRec(i).sl : null],
  ].filter(Boolean);

  const effs = recs.map(cmpEffects);
  const keys = []; effs.forEach(m => m.forEach((_, k) => { if (!keys.includes(k)) keys.push(k); }));
  // plain stats first, then conditional ones, then special effects
  const rank = k => { const r = effs.map(m => m.get(k)).find(Boolean); return r.cond ? 2 : r.v == null ? 3 : 1; };
  keys.sort((a, b) => rank(a) - rank(b));

  const best = vals => { const nums = vals.filter(v => v != null); return nums.length > 1 && new Set(nums).size > 1 ? Math.max(...nums) : null; };
  const cell = (txt, v, top, base, unit, n) => {
    const d = n > 0 && v != null && base != null && v != base ? v - base : null;
    return `<td class="${top != null && v === top ? "cmp-best" : ""}">${txt}${d != null ? ` <span class="cmp-d ${d > 0 ? "up" : "down"}">${d > 0 ? "+" : ""}${fmt(d)}${unit || ""}</span>` : ""}</td>`;
  };
  const factRows = facts.map(([label, show, num, tip]) => {
    const vals = list.map(i => num ? num(i) : null), top = num ? best(vals) : null;
    return `<tr><th scope="row">${tip ? `<span class="tip" title="${esc(tip)}">${esc(label)}</span>` : esc(label)}</th>${list.map((i, n) => cell(show(i), vals[n], top, vals[0], "", label == "Cost" ? 0 : n)).join("")}</tr>`;
  }).join("");
  const effRows = keys.map(k => {
    const rs = effs.map(m => m.get(k)), r0 = rs.find(Boolean);
    const vals = rs.map(r => r ? (r.v == null ? null : r.v) : null);
    const numeric = r0.v != null, same = rs.every(r => r) && (numeric ? new Set(vals).size == 1 : true);
    if (st.diff && same) return "";
    const top = numeric ? best(rs.map(r => r ? r.v : 0)) : null;
    return `<tr class="${same ? "cmp-same" : ""} ${r0.cond ? "cmp-cond" : ""}"><th scope="row">${esc(r0.label)}</th>${rs.map((r, n) => !r
      ? `<td class="cmp-none">—</td>`
      : cell(cmpFmt(r.v, r.unit), r.v, top, numeric ? (rs[0] ? rs[0].v : 0) : null, r.unit, n)).join("")}</tr>`;
  }).join("");

  app.innerHTML = `${ph({title: "Compare equipment", sub: "Weapons, magatama and accessories side by side. Differences are shown against the first column."})}
  <div class="toolbar cmp-tb">${picker.html}
    <label class="cmp-diff"><input type="checkbox" id="cmpdiff" ${st.diff ? "checked" : ""}> only differences</label>
    ${list.length ? `<button type="button" class="linkbtn" id="cmpcopy">Copy link</button><button type="button" class="linkbtn" id="cmpclr">Clear all</button>` : ""}</div>
  ${list.length < 2 ? `<div class="note">${list.length ? "Add one more item to compare." : "Pick items here, or use the <b>Compare</b> buttons on the Equipment lists."} <a href="#/gear">Open Equipment</a></div>` : ""}
  ${kinds.size > 1 ? `<div class="note">You are comparing different kinds of equipment; only the rows that apply to each are filled in.</div>` : ""}
  ${list.length ? `<div class="wrap cmp-wrap"><table class="tbl cmp-tbl" style="--cols:${list.length}">
    <thead><tr><th class="cmp-corner"></th>${list.map((i, n) => `<th class="cmp-head"><div class="cmp-hd">${itemLink(i)}<button type="button" class="cmp-x" data-cmpout="${n}" aria-label="Remove ${esc(ITEMS[i][0])}">✕</button></div>${n == 0 && list.length > 1 ? `<div class="cmp-base">base</div>` : n > 0 ? `<button type="button" class="linkbtn cmp-mkbase" data-cmpbase="${n}">make base</button>` : ""}</th>`).join("")}</tr></thead>
    <tbody>${factRows}<tr class="cmp-sec"><th colspan="${list.length + 1}">Effects</th></tr>${effRows || `<tr><td colspan="${list.length + 1}" class="faint">${st.diff ? "No differences in effects." : "No effects."}</td></tr>`}</tbody></table></div>` : ""}`;
  picker.bind();
  const go = () => { location.hash = CMP.length ? "#/compare?w=" + CMP.join(",") : "#/compare"; };
  $("#cmpdiff").onchange = e => { st.diff = e.target.checked; store("od2-cmpui", st); viewCompare(new URLSearchParams("w=" + CMP.join(","))); };
  $$("[data-cmpout]").forEach(b => b.onclick = () => { CMP.splice(+b.dataset.cmpout, 1); saveCmp(); go(); });
  $$("[data-cmpbase]").forEach(b => b.onclick = () => { const [k] = CMP.splice(+b.dataset.cmpbase, 1); CMP.unshift(k); saveCmp(); go(); });
  if ($("#cmpclr")) $("#cmpclr").onclick = () => { CMP = []; saveCmp(); go(); };
  if ($("#cmpcopy")) $("#cmpcopy").onclick = e => { const url = location.href.split("#")[0] + "#/compare?w=" + CMP.join(",");
    navigator.clipboard?.writeText(url).then(() => { e.target.textContent = "Link copied"; setTimeout(() => e.target.textContent = "Copy link", 1500); }).catch(() => prompt("Copy this link:", url)); };
}
