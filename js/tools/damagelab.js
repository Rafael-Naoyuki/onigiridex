"use strict";
/* OnigiriDex — Damage Lab: the Boss Simulator formula side by side with the server's order of operations.
   Build, target and skill loadout come from the Boss Simulator (SIM); only the lab options live here. */
const LAB = load("od2-lab", {cap:10000000, atkMode:"avg", sweet:false, rear:0, phase:0, decay:true, sel:null, all:false});
const saveLab = () => store("od2-lab", LAB);
const LAB_CAPS = [[10000000, "10M", "Cap of the game (MAX_DAMAGE 10,000,000)"], [15000000, "15M", "Cap of the ONIGIRI PS pack used for the spreadsheet tests"]];
const WCAT = ["Sword", "Odachi", "Twin Blades", "Spear", "Axe", "Bow", "Staff", "Wand"];
const labPct = (a, b) => b > 0 ? (a / b - 1) * 100 : 0;
const labDelta = (a, b, lowGood) => { const p = labPct(a, b); if (!isFinite(p) || Math.abs(p) < 0.05) return `<span class="lab-d0">±0%</span>`;
  return `<span class="${(p > 0) != !!lowGood ? "lab-dup" : "lab-ddn"}">${p > 0 ? "+" : "−"}${Math.abs(p).toFixed(1)}%</span>`; };
const labServer = (sk, tg, b, buff) => calcSkillServer(sk, tg, b, buff, LAB);
const decayText = tab => tab.map(([th, r]) => `${fmtM(th)} ×${r}`).join(" · ");

// one hit of one skill, step by step (server order), at a given attack roll
function labSteps(sk, tg, b, r, hitIdx, atkRoll, crit){
  const FB = b.useBuild && b.fromBuild && b.cat == sk.c ? b.fromBuild : null;
  const dexCrit = crit && FB ? FB.dexCrit || 0 : 0;
  const hr = r.hits[hitIdx]?.rate ?? 1;
  const st = [];
  const a = cutAttack(atkRoll + dexCrit, tg.atkCut||0, tg.mhc||0, sk.mh ?? 50, hitIdx);
  st.push(["ATK roll", fmt(Math.round(atkRoll + dexCrit)), dexCrit ? `includes +${fmt(dexCrit)} DEX crit bonus` : "min–max roll of the weapon"]);
  st.push(["After ATK cut / multi-hit cut", fmt(Math.round(a)), hitIdx ? `hit #${hitIdx + 1}: multi-hit cut ${tg.mhc||0}%` : `ATK cut ${fmt(tg.atkCut||0)}`]);
  const tdef = FB && FB.defIgnore ? 0 : tg.def;
  const att = atten(a, tdef), d1 = Math.floor(a * att);
  st.push(["× defense attenuation", fmt(d1), FB && FB.defIgnore ? `×${att.toFixed(3)} · your gear ignores defense (DEF ${fmt(tg.def)} → 0)` : `×${att.toFixed(3)} vs DEF ${fmt(tg.def)}`]);
  const d2 = d1 * hr * r.power;
  st.push(["× skill power × hit rate", fmt(Math.round(d2)), `×${(r.power).toFixed(2)} × ${hr}`]);
  const d3 = d2 * r.mix;
  st.push(["× element mix", fmt(Math.round(d3)), `×${r.mix.toFixed(3)} (your element ATK vs its resistances)`]);
  const rate = crit ? r.rateC : r.rateN;
  const d4 = Math.floor(d3 * rate);
  st.push(["× total rate (added together)", fmt(d4), `×${rate.toFixed(2)} = 1 + 0.10 body size${LAB.sweet ? " + 0.20 sweet spot" : ""}${+LAB.rear ? ` + ${(+LAB.rear / 100).toFixed(2)} rear` : ""}${crit ? ` + ${(r.critF - 1).toFixed(2)} crit` : ""}`]);
  const decay = LAB.decay ? tg.decay : null;
  const d5 = decayDamage(d4, decay);
  st.push(["Damage decay", fmt(Math.round(d5)), decay ? (d5 < d4 ? `−${fmtM(d4 - d5)} lost (${(100 - d5 / d4 * 100).toFixed(1)}%)` : "below the first threshold, no loss") : "this boss has no decay", d5 < d4 ? "warn" : ""]);
  const d6 = r.wc >= 100 ? 0 : d5 - d5 / 100 * r.wc;
  st.push(["Weapon cut", fmt(Math.round(d6)), r.wc ? `${WCAT[sk.c]} −${r.wc}% in phase ${LAB.phase + 1}` : "none", r.wc ? "warn" : ""]);
  const d7 = d6 * r.covF;
  st.push(["Covenant", fmt(Math.round(d7)), tg.cov ? `×${r.covF.toFixed(3)}` : "not a Covenant monster"]);
  const d8 = Math.min(d7, r.cap);
  st.push(["Damage cap", fmt(Math.round(d8)), d7 > r.cap ? `capped at ${fmtM(r.cap)} (−${fmtM(d7 - r.cap)})` : `under the ${fmtM(r.cap)} cap`, d7 > r.cap ? "warn" : ""]);
  // bonus damage (BDA) after the cap, same order as calcSkillServer; shown as the average (chance × amount)
  let d9 = d8;
  const nodes = FB && FB.onHit ? FB.onHit.length : 0;
  {   // bonus damage works on Covenant monsters too (checked in game)
    if (!nodes) st.push(["Bonus damage (BDA)", fmt(Math.round(d9)), FB ? "no bonus damage on the linked gear" : "link a build in step 2 to read the bonus damage of your gear"]);
    const KL = {crit:"on crit", hit:"on hit", up:"on hit (low HP)", down:"on hit (high HP)", back:"from behind"};
    const res = bdaCalc(FB, d8, crit, tg.decayBda ? decay : null, +LAB.rear);
    for (const x of res.lines){
      const h = x.h; d9 += x.avg;
      const chance = x.k == "crit" ? (crit ? "every crit" : "crits only") : x.k == "back" && !x.on ? "only from behind (set Rear %)" : `${Math.round(x.p * 100)}% chance${x.k == "up" || x.k == "down" ? ` at ${FB.hpPct == null ? 100 : FB.hpPct}% HP` : ""}`;
      st.push([`+ BDA ${(ATTRS[h.attr] || ["element"])[0]} ${KL[x.k]}`, fmt(Math.round(d9)),
        `${chance} × ${fmt(Math.round(x.full))} = +${fmt(Math.round(x.avg))} on average · min(${x.spread ? `(hit + the bonus above that procced, avg ${fmt(Math.round(x.base))})` : fmt(Math.round(x.base))} × ${h.rate}% × ${fmt(h.value)} element, ${fmtM(h.limit)} limit)${x.raw >= h.limit - 0.5 ? " → at the limit" : x.spread && x.raw > 0 ? ` → averages ${fmt(Math.round(x.raw))} (at the limit only when the bonus above procs)` : ""}${x.full < x.raw ? ` · decay −${fmtM(x.raw - x.full)}` : ""}`]);
    }
    if (b.bdaP && b.bdaL){
      const add = (+b.bdaP / 100) * Math.min(d9, +b.bdaL);
      st.push(["+ Bonus damage (typed)", fmt(Math.round(d9 + add)), `${b.bdaP}% × min(hit, ${fmtM(+b.bdaL)}) = +${fmt(Math.round(add))}`]);
      d9 += add;
    }
  }
  if (r.vsRate){ st.push(["+ Monster card bonus", fmt(Math.round(d9 * (1 + r.vsRate / 100))), `+${r.vsRate}% vs this monster`]); }
  return st;
}

function viewLab(){
  setCrumbs([["Tools"], ["Damage Lab"]]);
  const tg = targetStats();
  const b = SIM, linked = SIM.useBuild && SIM.fromBuild;
  const nPh = tg.wcut ? tg.wcut.length : 0;
  if (LAB.phase >= Math.max(nPh, 1)) LAB.phase = 0;
  const loadout = SIM.loadout.filter(id => SKBY[id] && SKBY[id].c == SIM.cat);
  let sks = (loadout.length && !LAB.all ? loadout.map(id => SKBY[id]) : SKILLS.filter(s => s.c == SIM.cat && !s.b && !s.nd && (!SIM.measuredOnly || skillRates(s))));
  const rows = sks.map(sk => ({sk, a: calcSkillLegacy(sk, tg, b), s: labServer(sk, tg, b)}));
  if (!loadout.length || LAB.all) rows.sort((x, y) => y.s.sustained - x.s.sustained);
  const shown = rows.slice(0, 60);
  const sel = shown.find(x => x.sk.id == LAB.sel) || shown[0];
  const players = simPlayers(tg, b);
  const rotA = loadout.length ? simulateRotation(loadout, tg, b, 3600, players, calcSkillLegacy) : null;
  const rotS = loadout.length ? simulateRotation(loadout, tg, b, 3600, players, labServer) : null;
  const lo = linked && SIM.fromBuild.minAtk ? SIM.fromBuild.minAtk : +b.atk, hi = linked && SIM.fromBuild.maxAtk ? SIM.fromBuild.maxAtk : +b.atk;
  const wcRow = tg.wcut ? tg.wcut[LAB.phase] || [] : [];
  const kt = r => r ? (r.time != null ? fmtS(r.time) : "> " + fmtS(r.limit)) : "—";

  const opt = `
    <div class="lab-opts">
      <div class="lab-opt"><span class="tip" title="Highest damage one hit can do">Damage cap</span><div class="seg">${LAB_CAPS.map(([v, l, t]) => `<button class="${LAB.cap == v ? "on" : ""}" data-lcap="${v}" title="${t}">${l}</button>`).join("")}</div></div>
      <div class="lab-opt"><span class="tip" title="The server rolls each hit's ATK between your min and max ATK. The old formula used the max.">ATK roll</span><div class="seg">
        <button class="${LAB.atkMode == "avg" ? "on" : ""}" data-latk="avg">Average</button><button class="${LAB.atkMode == "max" ? "on" : ""}" data-latk="max">Max</button><button class="${LAB.atkMode == "min" ? "on" : ""}" data-latk="min">Min</button></div></div>
      <label class="lab-opt chk"><input type="checkbox" id="lsweet" ${LAB.sweet ? "checked" : ""}><span class="tip" title="Hitting at the skill's proper distance adds +20% (systemSetting effectiveDamageRate 1.2). Added to crit, not multiplied.">Sweet-spot distance +20%</span></label>
      <label class="lab-opt"><span class="tip" title="Extra % some skills deal from behind (backAttackPower). Added to the total rate.">Rear bonus %</span><input type="number" id="lrear" min="0" max="400" step="5" value="${+LAB.rear || 0}"></label>
      <label class="lab-opt chk"><input type="checkbox" id="ldecay" ${LAB.decay ? "checked" : ""} ${tg.decay ? "" : "disabled"}><span>Boss damage decay</span></label>
      ${nPh > 1 ? `<div class="lab-opt"><span class="tip" title="Weapon cut changes with the boss HP phase">HP phase</span><div class="seg">${tg.wcut.map((w, i) => `<button class="${LAB.phase == i ? "on" : ""}" data-lph="${i}" title="${w.some(Boolean) ? w.map((v, k) => v ? `${WCAT[k]} −${v}%` : "").filter(Boolean).join(", ") : "No weapon cut"}">${i + 1}</button>`).join("")}</div></div>` : ""}
    </div>`;

  const tgCard = `<div class="lab-ctx card">
      <div class="lab-ctx-h"><span class="ph-k">Target</span><a class="linkbtn" href="#/sim">change in Boss Simulator</a></div>
      <b class="lab-big">${esc(tg.name)}</b><div class="mute">${esc(tg.sub)}</div>
      <div class="lab-facts">
        <span>HP <b>${fmtM(tg.hp)}</b></span><span>DEF <b>${fmt(tg.def)}</b>${tg.defRaw > tg.def ? ` <em class="mute">(listed ${fmt(tg.defRaw)})</em>` : ""}</span>
        ${tg.cov ? `<span class="badge b-cov1">Covenant</span>` : ""}
      </div>
      <div class="lab-fact"><span class="ph-k">Damage decay</span>${tg.decay ? `<div class="lab-decay">${tg.decay.map(([th, r]) => `<span><b>${fmtM(th)}+</b>×${r}</span>`).join("")}</div>
        <div class="hint">Damage above each line is multiplied by its rate (applied one after another, before the cap).</div>` : `<span class="mute">None</span>`}</div>
      <div class="lab-fact"><span class="ph-k">Weapon cut${nPh > 1 ? ` · phase ${LAB.phase + 1}` : ""}</span>${wcRow.some(Boolean) ? `<div class="lab-decay">${wcRow.map((v, k) => v ? `<span class="${k == SIM.cat ? "hit" : ""}"><b>${WCAT[k]}</b>${v >= 100 ? "immune" : "−" + v + "%"}</span>` : "").join("")}</div>` : `<span class="mute">None${nPh > 1 ? " in this phase" : ""}</span>`}</div>
    </div>`;
  const bdCard = `<div class="lab-ctx card">
      <div class="lab-ctx-h"><span class="ph-k">Your build</span><a class="linkbtn" href="#/sim">change in Boss Simulator</a></div>
      <b class="lab-big">${esc(WCAT[SIM.cat] || "")}</b><div class="mute">${linked ? "Linked to the Build Planner" : "Manual stats from the Boss Simulator"}</div>
      <div class="lab-facts">
        <span>ATK <b>${lo != hi ? `${fmt(lo)} – ${fmt(hi)}` : fmt(hi)}</b></span><span>Crit <b>${SIM.cri}%</b></span><span>Crit dmg <b>${SIM.crd}%</b></span><span>Skill Force <b>${simSfText(linked)}</b></span>
      </div>
      ${lo == hi && LAB.atkMode == "avg" ? `<div class="hint">No min ATK without a linked build, so the roll uses the single ATK value.</div>` : ""}
    </div>`;

  const kpis = rotA ? `<section class="card lab-kpis">
      <div class="lab-kpi"><span>Kill time · party of ${players}</span><div class="lab-vs"><div><em>Old formula</em><b>${kt(rotA)}</b></div><div><em>Server order</em><b>${kt(rotS)}</b></div></div>${rotA.time && rotS.time ? `<div class="lab-dline">${labDelta(rotS.time, rotA.time, true)} time</div>` : ""}</div>
      <div class="lab-kpi"><span>Average DPS</span><div class="lab-vs"><div><em>Old formula</em><b>${fmtM(rotA.dps)}</b></div><div><em>Server order</em><b>${fmtM(rotS.dps)}</b></div></div><div class="lab-dline">${labDelta(rotS.dps, rotA.dps)} DPS</div></div>
      <div class="lab-kpi"><span>Rotation</span><div class="lab-rot">${loadout.map(id => esc(SKBY[id].n.replace(/^Ougi /, ""))).join(" → ")}</div><div class="lab-dline mute">from the Boss Simulator</div></div>
    </section>` : `<section class="card lab-kpis"><div class="hint">Add skills to your rotation in the <a href="#/sim">Boss Simulator</a> to compare kill times. Below: every ${esc(WCAT[SIM.cat])} skill.</div></section>`;

  const table = `<section class="card">
    <div class="sim-head"><h3>Damage per cast <span class="mute">${rows.length}</span></h3>
      ${loadout.length ? `<div class="seg"><button class="${!LAB.all ? "on" : ""}" data-lall="0">My rotation</button><button class="${LAB.all ? "on" : ""}" data-lall="1">All ${esc(WCAT[SIM.cat])} skills</button></div>` : ""}</div>
    <div class="wrap sim-tblwrap"><table class="tbl lab-tbl"><thead><tr>
      <th>Skill</th><th class="r"><span class="tip" title="Old Dex formula: max ATK, crit multiplied, 9,999,999 cap, no body size, decay or weapon cut">Old formula</span></th><th class="r"><span class="tip" title="Server order of operations with the options above">Server</span></th><th class="r lab-dc">Δ</th>
      <th class="r c-sm"><span class="tip" title="Server damage ÷ max(cast time, cooldown)">Server sustained</span></th><th class="lab-fc">What changes it</th></tr></thead><tbody>
      ${shown.map(({sk, a, s}) => { const flags = [];
        if (s.decayHits) flags.push(`<span class="lab-flag warn" title="${s.decayHits} of ${s.hits.length} hits go over the first decay line. ${fmtM(s.decayLost)} lost per cast.">decay −${fmtM(s.decayLost)}</span>`);
        if (s.capHits) flags.push(`<span class="lab-flag" title="${s.capHits} of ${s.hits.length} hits reach the ${fmtM(s.cap)} cap">cap ${s.capHits}/${s.hits.length}</span>`);
        if (s.wc) flags.push(`<span class="lab-flag warn">${s.wc >= 100 ? "weapon immune" : "weapon −" + s.wc + "%"}</span>`);
        if (tg.cov) flags.push(`<span class="lab-flag">covenant ×${s.covF.toFixed(2)}</span>`);
        return `<tr class="${sel && sel.sk.id == sk.id ? "picked" : ""}" data-lsel="${sk.id}" tabindex="0">
        <td class="name"><b>${esc(sk.n)}</b> ${sk.o ? `<span class="badge b-ougi">OUGI</span>` : ""}<div class="mute">${s.hits.length} hit${s.hits.length > 1 ? "s" : ""}${s.measured ? "" : " · no hit data"}</div></td>
        <td class="r num">${fmtM(a.total)}</td><td class="r num"><b>${fmtM(s.total)}</b><div class="lab-dm">${labDelta(s.total, a.total)}</div></td><td class="r num lab-dc">${labDelta(s.total, a.total)}</td>
        <td class="r num c-sm">${fmtM(s.sustained)}</td><td class="lab-flags lab-fc">${flags.join("") || `<span class="mute">—</span>`}</td></tr>`; }).join("") || `<tr><td colspan="6" class="empty">No skills.</td></tr>`}
    </tbody></table></div>
    ${rows.length > shown.length ? `<div class="mute" style="margin-top:6px">Top ${shown.length} of ${rows.length} by server sustained DPS.</div>` : ""}
  </section>`;

  let steps = "";
  if (sel){
    const s = sel.s, mid = LAB.atkMode == "max" ? hi : LAB.atkMode == "min" ? lo : (lo + hi) / 2;
    const hitI = Math.min(+LAB.hit || 0, s.hits.length - 1);
    const N = labSteps(sel.sk, tg, b, s, hitI, mid, false), C = labSteps(sel.sk, tg, b, s, hitI, mid, true);
    steps = `<section class="card lab-steps">
      <div class="sim-head"><h3>One hit, step by step · ${esc(sel.sk.n)}</h3>
        ${s.hits.length > 1 ? `<label class="lab-opt"><span>Hit</span><select id="lhit">${s.hits.map((h, i) => `<option value="${i}" ${i == hitI ? "selected" : ""}>#${i + 1} (×${h.rate})</option>`).join("")}</select></label>` : ""}</div>
      <div class="hint">Server order, ATK ${LAB.atkMode == "avg" ? "at the middle of the roll" : LAB.atkMode} (${fmt(Math.round(mid))}). Left: normal hit. Right: critical hit.</div>
      <div class="wrap"><table class="tbl lab-st"><thead><tr><th>Step</th><th class="r">Normal</th><th class="r">Critical</th><th>Note</th></tr></thead><tbody>
        ${N.map((x, i) => `<tr class="${x[3] || C[i][3] || ""}"><td>${i + 1}. ${x[0]}</td><td class="r num">${x[1]}</td><td class="r num">${C[i][1]}</td><td class="mute">${C[i][2] != x[2] && i > 0 ? `${x[2]}<br>crit: ${C[i][2]}` : x[2]}</td></tr>`).join("")}
      </tbody></table></div>
    </section>`;
  }

  app.innerHTML = `
  ${ph({k:"Tools", title:`Damage Lab <span class="badge b-wip">BETA</span>`, sub:"The server's order of operations, step by step, next to the old Dex formula. The Boss Simulator now uses the server order with the options set here."})}
  <div class="lab-top">${tgCard}${bdCard}</div>
  ${opt}
  ${kpis}
  <div class="lab-main">${table}${steps}</div>
  <details class="note sim-how"><summary>What the server does differently</summary>
    <ol class="lab-ol">
      <li><b>ATK roll.</b> Each hit rolls ATK between min and max. The old formula used max.</li>
      <li><b>Rates add up.</b> Crit, body size (+10% for every weapon), sweet-spot distance (+20%) and rear are added into one rate: crit 300% + body size = ×3.1, not ×3 × 1.1.</li>
      <li><b>Damage decay.</b> Some bosses (Benkei, Izou, Cursect, Saizou, Covenant bosses…) shrink each hit above set lines before the cap. A hit over the cap can come out well under it.</li>
      <li><b>Weapon cut.</b> Some bosses take less (or nothing) from certain weapons, per HP phase.</li>
      <li><b>Covenant, then cap.</b> Covenant is applied after decay and weapon cut, then the hit is capped at ${fmtM(LAB.cap)}.</li>
      <li>Not included yet: dungeon effects and cards (applied after the cap, up to ×10), minimum damage, latest-decay procs.</li>
    </ol></details>`;

  $$("[data-lcap]").forEach(x => x.onclick = () => { LAB.cap = +x.dataset.lcap; saveLab(); viewLab(); });
  $$("[data-latk]").forEach(x => x.onclick = () => { LAB.atkMode = x.dataset.latk; saveLab(); viewLab(); });
  $$("[data-lph]").forEach(x => x.onclick = () => { LAB.phase = +x.dataset.lph; saveLab(); viewLab(); });
  $$("[data-lall]").forEach(x => x.onclick = () => { LAB.all = x.dataset.lall == "1"; saveLab(); viewLab(); });
  $$("[data-lsel]").forEach(x => { const go = () => { LAB.sel = +x.dataset.lsel; LAB.hit = 0; saveLab(); const y = scrollY; viewLab(); scrollTo(0, y); };
    x.onclick = go; x.onkeydown = e => { if (e.key == "Enter" || e.key == " "){ e.preventDefault(); go(); } }; });
  $("#lsweet").onchange = e => { LAB.sweet = e.target.checked; saveLab(); viewLab(); };
  $("#ldecay").onchange = e => { LAB.decay = e.target.checked; saveLab(); viewLab(); };
  $("#lrear").onchange = e => { LAB.rear = Math.max(0, Math.min(400, +e.target.value || 0)); saveLab(); viewLab(); };
  if ($("#lhit")) $("#lhit").onchange = e => { LAB.hit = +e.target.value; saveLab(); const y = scrollY; viewLab(); scrollTo(0, y); };
}
