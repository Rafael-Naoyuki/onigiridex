"use strict";
/* OnigiriDex — Rotation DPS: 5-skill timeline from the community sheet (T, CBT, RT, cooldown).
   Sheet values are never changed. Rules:
   - skill chain: T, CBT and RT cut in half, except for index 0 on the very first rotation
     (from rotation 2 on, index 0 follows the last skill, so it gets the chain too)
   - the next skill starts at the previous skill's RT
   - rCD = cooldown x (1 - cooldown cut); it starts at the skill start, or at CBT for combo skills
   - rotation time = max(sum of RT, longest CBT + rCD)
   - copies: skills up to rank V x3, ougi up to rank VI x2, anything else (Sublime included) x1 */
const ROT = load("od2-rot", {cat:0, ids:{}, mode:0, cut:80, cycles:2, edgeCd:true, tab:"s"});
const saveRot = () => store("od2-rot", ROT);
const ROT_MODES = ["DMG", "DMG + BDA", "MHC DMG", "MHC + BDA"];
const ROT_COLORS = ["#e2563b", "#6fa8ff", "#5cc8a1", "#e8c26a", "#b48cff"];
const n2 = v => (+v).toFixed(2) + "s";
// every weapon has RT in the sheet since the Nov 27 update; the script estimate is only a fallback for skills still missing it
const rotOf = sk => { const r = sk?.x?.rot; if (!(r && r.d[0] != null && r.t && r.cd)) return null; if (r.rt) return r;
  return ROT.useScript === true && r.rtEst ? {...r, rt: r.rtEst, est: "script"} : {...r, rt: r.t, est: "t"}; };
const rotDmg = (r, mode) => r.d[mode] ?? r.d[0];

// the friend's "Weighted DPS" (cooldown-affected, spamming one skill); AB-AE are empty in the sheet, so it is computed
function rotWeighted(r, mode, cdMul){
  // Onigiri Skill Database Guide, section 8:
  // rCD >= RT: WDPS = 2D/(T+RT) * ((T + RT + (T-RT)*RT/T) / (T + CBT + rCD))^0.8 ; otherwise D/T
  const D = rotDmg(r, mode), T = r.t, RT = r.rt || T, CBT = r.cbt || 0, rCD = r.fc ? r.cd : r.cd * cdMul;
  if (!T) return 0;
  if (rCD < RT) return D / T;
  return 2 * D / (T + RT) * Math.pow((T + RT + (T - RT) * RT / T) / (T + CBT + rCD), 0.8);
}
function rotPass(list, mode, cdMul, chainFirst){
  let at = 0, dmg = 0;
  const rows = list.map((sk, i) => {
    const r = rotOf(sk), ch = i > 0 || chainFirst ? 0.5 : 1, T = r.t * ch, CBT = (r.cbt || 0) * ch, RT = r.rt * ch, rCD = r.fc ? r.cd : r.cd * cdMul;
    const row = {sk, i, D: rotDmg(r, mode), T, CBT, RT, rCD, start: at, cdStart: at + CBT, ready: at + CBT + rCD, need: CBT + rCD};
    at += RT; dmg += row.D; return row;
  });
  return {rows, sumRT: at, dmg};
}
// first rotation + the repeating one. Rotation 1 lasts until every skill is ready for its slot in rotation 2
function rotCalc(list, mode, cdMul){
  const a = rotPass(list, mode, cdMul, false), b = rotPass(list, mode, cdMul, list.length > 1);
  const waitA = a.rows.map((x, i) => x.ready - b.rows[i].start), maxA = Math.max(0, ...waitA), L = Math.max(a.sumRT, maxA);
  const maxB = Math.max(0, ...b.rows.map(x => x.need)), LB = Math.max(b.sumRT, maxB);
  return {rows: a.rows, sumRT: a.sumRT, L, dmg: a.dmg, dps: L ? a.dmg / L : 0, idle: L - a.sumRT,
    loop: {rows: b.rows, sumRT: b.sumRT, L: LB, dmg: b.dmg, dps: LB ? b.dmg / LB : 0, idle: LB - b.sumRT, limiter: maxB > b.sumRT ? b.rows.find(x => x.need == maxB) : null}};
}
// "Fill the gaps": cast by cast. The limiting skill (longest CBT + rCD) goes as soon as it is ready; while it is on
// cooldown, the other skills are cast in rotation order if they are ready and their RT ends before it comes back.
// Runs until the limiter was cast `cycles` times and is ready again.
function rotFill(list, mode, cdMul, cycles){
  const R = list.map(sk => rotOf(sk)), n = list.length;
  const need = R.map(r => (r.cbt || 0) * 0.5 + (r.fc ? r.cd : r.cd * cdMul));
  const lim = need.indexOf(Math.max(...need));
  const ready = new Array(n).fill(0), casts = [], since = new Set();
  let t = 0, last = -1, nLim = 0, dmg = 0, guard = 0;
  const cast = i => { const r = R[i], ch = casts.length ? 0.5 : 1, T = r.t * ch, CBT = (r.cbt || 0) * ch, RT = r.rt * ch, rCD = r.fc ? r.cd : r.cd * cdMul;
    casts.push({i, sk: list[i], D: rotDmg(r, mode), start: t, T, CBT, RT, rCD, cdStart: t + CBT, ready: t + CBT + rCD, fill: since.has(i)});
    if (i == lim) since.clear(); else since.add(i);
    ready[i] = t + CBT + rCD; dmg += rotDmg(r, mode); last = i; t += RT; if (i == lim) nLim++; };
  // first rotation keeps the chosen order
  for (let i = 0; i < n; i++){ t = Math.max(t, ready[i]); cast(i); }
  while (guard++ < 2000){
    if (nLim >= cycles && t >= ready[lim] - 1e-9) break;
    if (nLim < cycles && ready[lim] <= t + 1e-9){ cast(lim); continue; }
    const end = ready[lim];
    let pick = -1;
    for (let k = 1; k <= n; k++){ const i = (last + k) % n; if (i == lim) continue;
      if (ready[i] <= t + 1e-9 && t + R[i].rt * 0.5 <= end + 1e-9){ pick = i; break; } }
    if (pick >= 0){ cast(pick); continue; }
    const next = Math.min(end, ...ready.filter((v, i) => i != lim && v > t + 1e-9 && v + R[i].rt * 0.5 <= end + 1e-9));
    t = Math.max(t, Math.min(next, end));
  }
  const L = Math.max(t, ready[lim]);
  return {casts, dmg, L, dps: L ? dmg / L : 0, lim};
}
const rotOffset = (c, k) => k ? c.L + (k - 1) * c.loop.L : 0;
const rotAvg = (c, n) => { const t = rotOffset(c, n); return t ? c.dmg * n / t : 0; };
function rotPerms(a){ return a.length < 2 ? [a] : a.flatMap((x, i) => rotPerms([...a.slice(0, i), ...a.slice(i + 1)]).map(p => [x, ...p])); }
// best order; optionally the longest-cooldown skill must be first or last
function rotBest(list, mode, cdMul, edge){
  const maxCd = Math.max(...list.map(s => rotOf(s).cd));
  let best = null;
  for (const p of rotPerms(list)){
    if (edge && p.length > 1 && rotOf(p[0]).cd != maxCd && rotOf(p[p.length - 1]).cd != maxCd) continue;
    const c = rotCalc(p, mode, cdMul);
    const score = rotAvg(c, Math.max(2, ROT.cycles));
    if (!best || score > best.score + 1e-9) best = {p, c, score};
  }
  return best;
}
const rotMax = s => s.r == 8 || s.cs ? 1 : // cs: game flag ctshare, copies of the same skill share one cooldown
 s.o > 0 ? (s.r <= 6 ? 2 : 1) : (s.r <= 5 ? 3 : 1);
function rotCanAdd(list, sk){
  if (list.length >= 5 || list.filter(s => s == sk).length >= rotMax(sk)) return false;
  const all = [...list, sk], a = all.filter(s => s.o == 0).length, b = all.filter(s => s.o == 1).length;
  return a <= 3 && b <= 2;
}
const rotList = () => (ROT.ids[ROT.cat] || []).map(id => SKBY[id]).filter(s => s && rotOf(s));

function viewRotation(){
  setCrumbs([["Tools"], ["Rotation DPS"]]);
  app.innerHTML = `${ph({title:"Rotation DPS", sub:"Build a 5-skill rotation (3 skills + 2 ougi) and see when each skill ends and comes back."})}
  <div class="rot-main">
    <aside class="card rot-side">
      <div class="seg sim-cats" id="rcat" role="group" aria-label="Weapon type">${Object.entries(CATS).map(([k, n]) => `<button data-c="${k}" class="${ROT.cat == k ? "on" : ""}">${esc(n)}</button>`).join("")}</div>
      <input type="text" id="rq" placeholder="Filter skills…" aria-label="Filter skills">
      <div class="seg" id="rtab" role="group" aria-label="Skill type"><button data-t="s" class="${ROT.tab == "s" ? "on" : ""}">Skills</button><button data-t="o" class="${ROT.tab == "o" ? "on" : ""}">Ougi</button></div>
      <div class="rot-els" id="rels" role="group" aria-label="Filter by element"></div>
      <div class="rot-pick" id="rpick"></div>
    </aside>
    <div id="rout" class="rot-out"></div>
  </div>`;
  $$("#rcat button").forEach(b => b.onclick = () => { ROT.cat = +b.dataset.c; saveRot(); viewRotation(); });
  $$("#rtab button").forEach(b => b.onclick = () => { ROT.tab = b.dataset.t; $$("#rtab button").forEach(x => x.classList.toggle("on", x == b)); saveRot(); drawRotPick(); });
  $("#rq").oninput = drawRotPick;
  drawRotPick(); drawRot();
}
function drawRotPick(){
  const q = ($("#rq")?.value || "").trim().toLowerCase(), list = rotList(), cdMul = 1 - ROT.cut / 100;
  const pool = SKILLS.filter(s => s.c == ROT.cat && !s.b && !s.nd && rotOf(s) && (ROT.tab == "o" ? s.o > 0 : s.o != 1));
  const avail = ATTRS.map((_, i) => i).filter(i => pool.some(s => s.a.some(([a]) => a == i))), els = (ROT.els || []).filter(i => avail.includes(i));
  $("#rels").innerHTML = `<button class="rel all ${els.length ? "" : "on"}" data-el="all" aria-pressed="${!els.length}">All</button>` + avail.map(i => `<button class="rel ${els.includes(i) ? "on" : ""}" data-el="${i}" style="--ec:${ATTR_COLORS[i]}" aria-pressed="${els.includes(i)}" title="${ATTRS[i][0]}"><i>${ATTRS[i][1]}</i>${ATTRS[i][0]}</button>`).join("");
  $$("#rels button").forEach(b => b.onclick = () => { const v = b.dataset.el; ROT.els = v == "all" ? [] : els.includes(+v) ? els.filter(x => x != +v) : [...els, +v]; saveRot(); drawRotPick(); });
  const rows = pool.filter(s => (!els.length || s.a.some(([a]) => els.includes(a))) && (!q || (s.n + " " + s.j).toLowerCase().includes(q)))
    .map(s => ({s, w: rotWeighted(rotOf(s), ROT.mode, cdMul)})).sort((a, b) => b.w - a.w);
  $("#rpick").innerHTML = rows.map(({s, w}) => { const n = list.filter(x => x == s).length, max = rotMax(s), can = rotCanAdd(list, s), r = rotOf(s);
    return `<div class="rp ${n ? "on" : ""} ${!n && !can ? "off" : ""}" title="T ${r.t}s · RT ${r.rt}s${r.cbt ? ` · CBT ${r.cbt}s` : ""} · CD ${r.cd}s · ${s.cs ? "shared cooldown, 1 copy only" : `up to ${max}x`} ·${s.a.map(([a, p]) => `${p}% ${ATTRS[a][0]}`).join(", ")}"><span>${esc(s.n)}</span><u class="rp-el">${s.a.map(([a]) => `<i style="color:${ATTR_COLORS[a]}">${ATTRS[a][1]}</i>`).join("")}</u><em>${w.toFixed(1)}M</em>
      ${n ? `<button class="rp-b" data-rm1="${s.id}" aria-label="Remove one ${esc(s.n)}">−</button><b class="rp-n">${n}/${max}</b>` : ""}<button class="rp-b" data-rp="${s.id}" ${can ? "" : "disabled"} aria-label="Add ${esc(s.n)}">+</button></div>`; }).join("") || emptyState("No skills", els.length || q ? "Try another element or filter." : "Nothing with complete timing data.");
  const done = () => { saveRot(); drawRotPick(); drawRot(); };
  $$("[data-rp]").forEach(b => b.onclick = () => { ROT.ids[ROT.cat] = [...list.map(s => s.id), +b.dataset.rp]; done(); });
  $$("[data-rm1]").forEach(b => b.onclick = () => { const a = list.map(s => s.id); a.splice(a.lastIndexOf(+b.dataset.rm1), 1); ROT.ids[ROT.cat] = a; done(); });
}
function drawRot(){
  const out = $("#rout"), list = rotList(), cdMul = 1 - ROT.cut / 100;
  const controls = `<div class="rot-ctl">
    <div class="seg" id="rmode" role="group" aria-label="Damage column">${ROT_MODES.map((m, i) => `<button data-m="${i}" class="${ROT.mode == i ? "on" : ""}">${m}</button>`).join("")}</div>
    <label>Cooldown cut <input type="number" id="rcut" min="0" max="95" value="${ROT.cut}">%</label>
    <label>Cycles <select id="rcyc">${[1, 2, 3, 4, 5, 6, 8, 10].map(n => `<option ${ROT.cycles == n ? "selected" : ""}>${n}</option>`).join("")}</select></label>
    <label class="chk" title="While the longest cooldown is not back, cast the other skills again if they fit before it returns"><input type="checkbox" id="rfill" ${ROT.fill ? "checked" : ""}> Fill cooldown gaps</label>
  </div>`;
  if (!list.length){ out.innerHTML = `<section class="card">${controls}<div class="sim-empty">Add up to 3 skills and 2 ougi from the list. Skills up to rank V can be added 3 times, ougi up to rank VI twice, Sublime once.</div></section>`; bindRot(list); return; }
  const c = rotCalc(list, ROT.mode, cdMul), best = rotBest(list, ROT.mode, cdMul, ROT.edgeCd), maxCd = Math.max(...list.map(s => rotOf(s).cd));
  const edgeOk = list.length < 2 || rotOf(list[0]).cd == maxCd || rotOf(list[list.length - 1]).cd == maxCd;
  const passRows = k => k ? c.loop.rows : c.rows, lastK = ROT.cycles - 1, score = rotAvg(c, Math.max(2, ROT.cycles)), gain = best ? best.score / score - 1 : 0, showBest = best && (gain > 1e-6 || (ROT.edgeCd && !edgeOk));
  let F = ROT.fill ? rotFill(list, ROT.mode, cdMul, ROT.cycles) : null;
  let fSus = 0, nFill = 0;
  if (F){ const a = rotFill(list, ROT.mode, cdMul, 1), b = rotFill(list, ROT.mode, cdMul, 21); fSus = (b.dmg - a.dmg) / Math.max(1e-9, b.L - a.L); nFill = F.casts.filter(x => x.fill).length; }
  // filling must never lose DPS: when the plain loop is already better, keep the plain rotation
  const fillNoGain = !!F && fSus <= c.loop.dps + 1e-6;
  if (fillNoGain){ F = null; fSus = 0; nFill = 0; }
  const totT = F ? F.L : rotOffset(c, ROT.cycles), totD = F ? F.dmg : c.dmg + (ROT.cycles - 1) * c.loop.dmg;
  const noFill = rotOffset(c, ROT.cycles) ? (c.dmg + (ROT.cycles - 1) * c.loop.dmg) / rotOffset(c, ROT.cycles) : 0;
  const span = F ? Math.max(F.L, ...F.casts.map(x => x.ready)) : Math.max(rotOffset(c, ROT.cycles), ...passRows(lastK).map(x => rotOffset(c, lastK) + x.ready)), pc = v => (v / span * 100).toFixed(3) + "%";
  const ticks = Array.from({length: 6}, (_, i) => `<span style="left:${i * 20}%">${(span * i / 5).toFixed(1)}s</span>`).join("");
  const bar = (o, x) => `<i class="tb cd" style="left:${pc(o + x.cdStart)};width:${pc(x.rCD)}" title="Cooldown ${n2(o + x.cdStart)} → ${n2(o + x.ready)}"></i>`
        + (x.T > x.RT ? `<i class="tb tail" style="left:${pc(o + x.start + x.RT)};width:${pc(x.T - x.RT)}" title="Last hit lands at ${n2(o + x.start + x.T)} (after you can cancel)"></i>` : "")
        + `<i class="tb cast ${x.fill ? "fill" : ""}" style="left:${pc(o + x.start)};width:${pc(x.RT)}" title="${x.fill ? "Extra cast (gap fill) · " : ""}${esc(x.sk.n)}: ${n2(o + x.start)} → ${n2(o + x.start + x.RT)}"></i>`
        + (x.CBT ? `<i class="tb cbt" style="left:${pc(o + x.cdStart)}" title="CBT: cooldown starts at ${n2(o + x.cdStart)}"></i>` : "");
  const lanes = c.rows.map((row, idx) => { let bars = ""; const x0 = row;
    if (F) bars = F.casts.filter(x => x.i == idx).map(x => bar(0, x)).join("");
    else for (let k = 0; k < ROT.cycles; k++){ const o = rotOffset(c, k), x = passRows(k)[idx];
      bars += `<i class="tb cd" style="left:${pc(o + x.cdStart)};width:${pc(x.rCD)}" title="Cooldown ${n2(o + x.cdStart)} → ${n2(o + x.ready)}"></i>`
        + (x.T > x.RT ? `<i class="tb tail" style="left:${pc(o + x.start + x.RT)};width:${pc(x.T - x.RT)}" title="Last hit lands at ${n2(o + x.start + x.T)} (after you can cancel)"></i>` : "")
        + `<i class="tb cast" style="left:${pc(o + x.start)};width:${pc(x.RT)}" title="${esc(x.sk.n)}: ${n2(o + x.start)} → ${n2(o + x.start + x.RT)}"></i>`
        + (x.CBT ? `<i class="tb cbt" style="left:${pc(o + x.cdStart)}" title="CBT: cooldown starts at ${n2(o + x.cdStart)}"></i>` : ""); }
    return `<div class="tl-row" style="--c:${ROT_COLORS[x0.i]}"><span>${x0.i + 1}. ${esc(x0.sk.n.replace(/^Ougi:? /, ""))}</span><div class="tl-track">${bars}</div></div>`; }).join("");
  const marks = F ? [0, ...F.casts.filter(x => x.i == F.lim).slice(1).map(x => x.start), F.L].map(v => `<i style="left:${pc(v)}"></i>`).join("")
    : Array.from({length: ROT.cycles + 1}, (_, k) => `<i style="left:${pc(rotOffset(c, k))}"></i>`).join("");
  const nEst = list.filter(s => rotOf(s).est).length; const nScript = list.filter(s => rotOf(s).est == "script").length;
  out.innerHTML = `<section class="card">${controls}
    ${nEst ? `<div class="covnote"><b>Estimate.</b> ${nEst} of these skills ha${nEst > 1 ? "ve" : "s"} no RT or CBT in the sheet, so ${nScript ? "the unverified script RT is" : "T is"} used. Measure in game for a real value.
      <label class="chk rot-est"><input type="checkbox" id="ruse" ${ROT.useScript === true ? "checked" : ""}> use script RT (unverified)</label></div>` : ""}
    <div class="rot-slots">${c.rows.map(x => `<div class="rs" style="--c:${ROT_COLORS[x.i]}"><div class="rs-t"><b>${x.i + 1}</b><span>${esc(x.sk.n.replace(/^Ougi:? /, ""))}</span>${x.sk.o ? "<em>OUGI</em>" : ""}</div>
      <div class="rs-b"><button data-mv="${x.i}|-1" ${x.i ? "" : "disabled"} aria-label="Move earlier">←</button><button data-mv="${x.i}|1" ${x.i < c.rows.length - 1 ? "" : "disabled"} aria-label="Move later">→</button><button data-rm="${x.i}" aria-label="Remove">✕</button></div></div>`).join("")}</div>
    <div class="sim-kpis">
      <div class="sim-kpi main"><span title="DPS from rotation 2 onward">Sustained DPS</span><b>${(F ? fSus : c.loop.dps).toFixed(2)}M</b>${fillNoGain ? `<small class="mute">no gain from filling, plain loop kept</small>` : ""}${F ? `<small class="${fSus > c.loop.dps + 1e-6 ? "ok" : "mute"}">${fSus > c.loop.dps + 1e-6 ? "+" + ((fSus / c.loop.dps - 1) * 100).toFixed(1) + "% vs no fill" : "no gain from filling"}</small>` : ""}</div>
      <div class="sim-kpi"><span title="All ${ROT.cycles} cycles${F ? ", extra casts included" : ""}">Total, ${ROT.cycles} cycle${ROT.cycles > 1 ? "s" : ""}</span><b>${totD.toFixed(2)}M</b><small class="mute">in ${n2(totT)} · ${(totT ? totD / totT : 0).toFixed(2)}M/s${F && nFill ? ` · ${nFill} extra cast${nFill > 1 ? "s" : ""}` : ""}</small></div>
      <div class="sim-kpi"><span>1st rotation</span><b>${c.dps.toFixed(2)}M</b></div>
      <div class="sim-kpi"><span>Rotation time</span><b>${n2(c.loop.L)}</b></div>
      <div class="sim-kpi"><span>Damage per rotation</span><b>${c.dmg.toFixed(2)}M</b></div>
      ${F ? "" : `<div class="sim-kpi ${c.loop.idle > 0.01 ? "warn" : ""}"><span>Waiting on cooldown</span><b>${n2(c.loop.idle)}</b>${c.loop.idle > 0.3 ? `<small class="mute">try “Fill cooldown gaps”</small>` : ""}</div>`}
    </div>
    <div class="rot-note">${c.loop.limiter ? `Limited by <b>${esc(c.loop.limiter.sk.n)}</b>: its cooldown needs ${n2(c.loop.limiter.need)}, the casts take ${n2(c.loop.sumRT)}.` : `Limited by the casts: all cooldowns are back before the rotation ends (${n2(c.loop.sumRT)}).`}
      ${!ROT.edgeCd || edgeOk ? "" : ` <span class="bad">The longest-cooldown skill is not first or last.</span>`}
      ${showBest ? `<button class="btn sm" id="rbest">Use best order${gain > 1e-6 ? ` (+${(gain * 100).toFixed(1)}%)` : ""}</button>` : `<span class="ok">Best order for this rule ✓</span>`}
      <label class="chk"><input type="checkbox" id="redge" ${ROT.edgeCd ? "checked" : ""}> keep longest cooldown first or last</label></div>
  </section>
  <section class="card"><div class="sim-head"><h3>Timeline</h3><div class="tl-legend"><span><i class="cast"></i>Cast (until RT)</span><span><i class="tail"></i>Until last hit (T)</span><span><i class="cd"></i>Cooldown</span><span><i class="cbt"></i>CBT</span></div></div>
    <div class="rot-tl"><div class="tl-marks">${marks}</div>${lanes}<div class="tl-axis"><div>${ticks}</div></div></div></section>
  <section class="card"><div class="wrap"><table class="tbl"><thead><tr><th>#</th><th>Skill</th><th class="r">Damage</th><th class="r">T</th><th class="r">CBT</th><th class="r">RT</th><th class="r">rCD</th><th class="r">Starts</th><th class="r">Ready at</th><th class="r"><span class="tip" title="Cooldown-affected DPS if you spammed only this skill (computed with ikzki's formula)">Weighted</span></th></tr></thead><tbody>
    ${c.rows.map(x => `<tr><td>${x.i + 1}${x.i ? "" : ` <span class="mute" style="white-space:nowrap" title="No skill chain on the first rotation only; from rotation 2 it is halved too">full</span>`}</td><td class="name"><a href="#/skill/${x.sk.id}">${esc(x.sk.n)}</a></td><td class="r num">${x.D.toFixed(2)}M</td><td class="r num">${n2(x.T)}</td><td class="r num">${x.CBT ? n2(x.CBT) : "—"}</td><td class="r num">${rotOf(x.sk).est ? `<span title="${rotOf(x.sk).est == "script" ? "No RT in the sheet: unverified script estimate" : "No RT in the sheet: using T"}">≈</span>` : ""}${n2(x.RT)}</td><td class="r num">${n2(x.rCD)}</td><td class="r num">${n2(x.start)}</td><td class="r num">${n2(x.ready)}</td><td class="r num">${rotWeighted(rotOf(x.sk), ROT.mode, cdMul).toFixed(2)}M</td></tr>`).join("")}
  </tbody></table></div>
  ${sheetCredit()}<details class="note sim-how"><summary>How it is calculated</summary>The table shows the first rotation. Skill 1 keeps its full T, CBT and RT only there; from rotation 2 on it follows the last skill, so all skills are halved by the skill chain. Each skill starts at the previous skill's RT. rCD = cooldown × (1 − cooldown cut), starting at the skill start or at CBT for combo skills. Rotation time = max(sum of RT, longest CBT + rCD). Rotation DPS = total damage ÷ rotation time. Fill cooldown gaps: cast by cast instead of fixed rotations. The skill with the longest CBT + rCD is cast as soon as it is ready; while it is on cooldown the other skills are cast again in rotation order when they are ready and their RT ends before it comes back. The run ends when it has been cast once per cycle and is ready again; sustained DPS with fill is measured between cycle 1 and cycle 21. Weighted (guide section 8): if rCD ≥ RT, WDPS = 2D ÷ (T + RT) × ((T + RT + (T − RT) × RT ÷ T) ÷ (T + CBT + rCD))^0.8; if rCD is below RT it is D ÷ T. Copies of a skill have separate cooldowns, except skills the game flags as shared cooldown, which can only be added once. Damage, T, CBT, RT and cooldown come unchanged from ikzki's Onigiri Skill Database. The rotation rules and the Weighted DPS formula were proposed by ikzki.</details></section>`;
  bindRot(list, best);
}
function bindRot(list, best){
  const re = () => { saveRot(); drawRotPick(); drawRot(); };
  $$("#rmode button").forEach(b => b.onclick = () => { ROT.mode = +b.dataset.m; re(); });
  $("#rcut").onchange = e => { ROT.cut = Math.max(0, Math.min(95, +e.target.value || 0)); re(); };
  $("#rcyc").onchange = e => { ROT.cycles = +e.target.value; re(); };
  $("#rfill").onchange = e => { ROT.fill = e.target.checked; re(); };
  if ($("#ruse")) $("#ruse").onchange = e => { ROT.useScript = e.target.checked; re(); };
  if ($("#redge")) $("#redge").onchange = e => { ROT.edgeCd = e.target.checked; re(); };
  if ($("#rbest")) $("#rbest").onclick = () => { ROT.ids[ROT.cat] = best.p.map(s => s.id); re(); };
  $$("[data-rm]").forEach(b => b.onclick = () => { const a = list.map(s => s.id); a.splice(+b.dataset.rm, 1); ROT.ids[ROT.cat] = a; re(); });
  $$("[data-mv]").forEach(b => b.onclick = () => { const [i, d] = b.dataset.mv.split("|").map(Number), a = list.map(s => s.id); [a[i], a[i + d]] = [a[i + d], a[i]]; ROT.ids[ROT.cat] = a; re(); });
}

// Boss Simulator: kill time from the Rotation DPS rotation (sheet damage, same rules as this page).
// Sheet damage is in millions. Rotation 1 runs once, then the loop repeats; damage is spread evenly inside each pass.
function rotKillTime(list, hp, mode, cdMul){
  if (!list.length || !(hp > 0)) return null;
  const c = rotCalc(list, mode, cdMul), d1 = c.dmg * 1e6, d2 = c.loop.dmg * 1e6;
  if (!(d1 > 0)) return null;
  let t;
  if (hp <= d1) t = hp / d1 * c.L;
  else { if (!(d2 > 0)) return null; const rest = hp - d1, n = Math.floor(rest / d2); t = c.L + n * c.loop.L + (rest - n * d2) / d2 * c.loop.L; }
  return {t, c, dps: hp / t};
}
