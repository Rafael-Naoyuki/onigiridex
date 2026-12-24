"use strict";
/* OnigiriDex — Boss Simulator (views)
   Layout: 1 Boss (search a monster or a dungeon, then dungeon / monster / difficulty / party)
           2 Your build (Build Planner build first, manual stats folded)
           3 Fight (options, rotation, kill time, one hit step by step, skills to add) */
// ---------------------------------------------------------------- helpers
function ruleText(o){
  if (o.p == "SecondaryStatusFixed"){ const names = {0:"HP",1:"SP",2:"ATK",12:"crit rate",13:"crit damage",18:"cooldown cut"}; return `${names[o.statusType] || "stat " + o.statusType} fixed at ${fmt(o.fixedValue)}${o.statusType == 12 || o.statusType == 13 || o.statusType == 18 ? "%" : ""}`; }
  if (o.p == "Fixed" && (o.type == 67 || o.type == 68)) return o.type == 67 ? "no HP regen" : "no SP regen";
  return o.p ? o.p.replace(/([a-z])([A-Z])/g, "$1 $2") : "";
}
const SIM_COLORS = ["#e2563b","#6fa8ff","#5cc8a1","#e8c26a","#b48cff","#f08a5d","#7fd3ff","#c98b4f","#ff9fc7","#9fe36b"];
const SIM_SLOTS = 10;
// Skill Force shown as a range when it comes per rank from the Build Planner
function simSfText(linked){
  if (!linked) return SIM.sf + "%";
  const cap = META.skillPowerMax || 500;
  const v = (SIM.fromBuild.sfRank || []).filter(x => x != null).map(x => Math.min(x, cap));
  if (!v.length) return "per rank";
  const lo = Math.min(...v), hi = Math.max(...v);
  return lo == hi ? lo + "%" : `${lo}–${hi}%`;
}
// open/closed state of the folding sections survives re-renders
const simSecOpen = (k, def) => SIM.secs && k in SIM.secs ? SIM.secs[k] : def;
// ---- support partner (assist character): its own skills from the game data (D.psup, enemySettings 1500_supportpartner)
//   boss resistance down (Lady Daruma), and buffs on you: ATK % and element. Same kind of effect does not stack: the biggest counts.
const PARTY_EL = {slash:0, strike:1, pierce:2, thrust:2, impact:1, fire:3, ice:4, elec:5, dark:6, water:7, earth:8, wind:9, holy:10, poison:11, fly:12};
const rkRoman = r => ["", "I", "II", "III", "IV", "V"][r] || "";
const enBase = n => (n || "").replace(/\s*-?\s*(I|II|III|IV|V|[1-5])\s*-?\s*$/, "").trim();
const PSUP_BY = new Map((D.psup || []).map(p => [p.id, p]));
// one row per skill family; label in English from what it does
function psupFams(pid){
  const p = PSUP_BY.get(pid); if (!p) return [];
  const fams = new Map();
  for (const sk of p.sk){
    const e = sk.e.filter(e => PARTY_EL[e.s] != null || e.s == "atk" || e.s == "conv"); if (!e.length) continue;
    if (e[0].s == "conv"){   // element conversions: one row, one of them active at a time (the game keeps a single enchant)
      const f = fams.get("conv") || {k: "conv", j: sk.f.replace(/\s*\S+・\S+$/, ""), en: (sk.n || "").replace(/:.*$/, ""), boss: false, conv: true, opts: []}; fams.set("conv", f);
      f.opts.push({id: String(sk.i), rk: 0, e, t: sk.t, d: sk.d, n: sk.n}); continue;
    }
    const f = fams.get(sk.f) || {k: sk.f, j: sk.f, en: enBase(sk.n), boss: e[0].tg == "boss", opts: []}; fams.set(sk.f, f);
    f.opts.push({id: String(sk.i), rk: sk.rk, e, t: sk.t, d: sk.d});
  }
  const what = e => e.map(x => x.s == "conv" ? `${ATTRS[PARTY_EL[x.r]][0]} → ${ATTRS[PARTY_EL[x.w]][0]}` : x.s == "atk" ? `ATK +${x.v}%` : `${ATTRS[PARTY_EL[x.s]][0]} ${x.v > 0 ? "+" : "−"}${Math.abs(x.v)}`).join(", ");
  for (const f of fams.values()){
    const e0 = f.opts[f.opts.length - 1].e;
    f.n = f.conv ? "Element change on your skills" : f.boss ? `Boss ${e0.map(x => ATTRS[PARTY_EL[x.s]][0]).join(" & ")} resistance down` : e0[0].s == "atk" ? "ATK buff on you" : `${ATTRS[PARTY_EL[e0[0].s]][0]} buff on you`;
    for (const o of f.opts) o.label = f.conv ? `${what(o.e)}${o.t ? ` · ${o.t / 1000}s` : ""}` : `${o.rk ? rkRoman(o.rk) : "Special"} · ${what(o.e)}${o.t ? ` · ${o.t / 1000}s` : ""}`;
    if (!f.conv) f.opts.sort((a, b) => b.rk - a.rk || +b.id - +a.id);
  }
  return [...fams.values()].sort((a, b) => (b.boss - a.boss) || (a.conv - b.conv) || a.n.localeCompare(b.n));
}
// your own (or a party member's) skills that lower the boss's resistance: Dark Pillar Twin Blast, Flame Pillar Blast…
let MY_RES = null;
function myResFams(){
  if (MY_RES) return MY_RES;
  const fams = new Map(), base = n => n.replace(/\s*[-–]?\s*[IVX]+$/, "");
  for (const sk of SKILLS){
    if (!sk.su || sk.su.tg != "ENEMY") continue;
    const res = {}; for (const e of sk.su.e) if (e.k == "buff" && e.v < 0 && PARTY_EL[e.s] != null) res[PARTY_EL[e.s]] = Math.max(res[PARTY_EL[e.s]] || 0, -e.v);
    if (!Object.keys(res).length) continue;
    const k = base(sk.n), f = fams.get(k) || {k, n: k, ex: sk.id, opts: new Map()}; fams.set(k, f);
    const t = sk.su.e.find(e => e.t)?.t || 0;
    if (!f.opts.has(sk.r)) f.opts.set(sk.r, {id: String(sk.r), rk: sk.r, res, t, label: `${["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"][sk.r] || sk.r} · ${Object.entries(res).map(([a, v]) => `${ATTRS[a][0]} −${v}`).join(", ")}${t ? ` · ${t / 1000}s` : ""}`});
  }
  MY_RES = [...fams.values()].map(f => Object.assign(f, {opts: [...f.opts.values()].sort((a, b) => b.rk - a.rk)})).sort((a, b) => a.n.localeCompare(b.n));
  return MY_RES;
}
// what is switched on: {res: boss resistance cuts, el: your element, mul: ATK %}
function partyFx(){
  const fx = {res: Array(13).fill(0), el: Array(13).fill(0), mul: 0, n: 0, conv: null}, on = SIM.psup || {};
  for (const f of psupFams(+on.p)){
    const o = on.s && on.s[f.k] && f.opts.find(x => x.id == on.s[f.k]); if (!o) continue;
    fx.n++;
    for (const e of o.e){
      if (e.s == "conv") fx.conv = {r: PARTY_EL[e.r], w: PARTY_EL[e.w]};
      else if (e.s == "atk") fx.mul = Math.max(fx.mul, e.v);
      else if (e.tg == "boss") fx.res[PARTY_EL[e.s]] = Math.max(fx.res[PARTY_EL[e.s]], -e.v);
      else fx.el[PARTY_EL[e.s]] = Math.max(fx.el[PARTY_EL[e.s]], e.v);
    }
  }
  // elemental reductions do not stack (game text): the biggest per element, partner and your skills together
  for (const f of myResFams()){
    const o = on.my && on.my[f.k] && f.opts.find(x => x.id == on.my[f.k]); if (!o) continue;
    fx.n++; for (const a in o.res) fx.res[a] = Math.max(fx.res[a], o.res[a]);
  }
  return fx;
}
// the boss with the resistance cuts applied; your buffs go to SIM._pa (read by calcSkillServer, never saved)
function partyTarget(tg){
  const fx = partyFx();
  Object.defineProperty(SIM, "_pa", {value: fx.mul || fx.conv || fx.el.some(v => v) ? {add: 0, mul: fx.mul, el: fx.el, conv: fx.conv} : null, writable: true, configurable: true, enumerable: false});
  if (!fx.res.some(v => v)) return tg;
  return Object.assign({}, tg, {res: tg.res.map((v, i) => (v || 0) >= 100 ? v : (v || 0) - fx.res[i]), resCut: fx.res});
}
function partyBody(){
  const on = SIM.psup || {}, pid = +on.p || 0, fams = psupFams(pid);
  const pname = id => (D.partners.find(p => p.id == id) || {}).n || "#" + id;
  const row = f => `<label class="pty-row"><span class="pty-n"><span>${esc(f.en || f.j)}</span><span class="mute pty-what">${esc(f.n)}</span></span>
    <select data-psk="${esc(f.k)}" aria-label="${esc(f.n)}"><option value="">Off</option>${f.opts.map(o => `<option value="${o.id}" ${on.s && on.s[f.k] == o.id ? "selected" : ""} title="${esc(o.d || "")}">${esc(o.label)}</option>`).join("")}</select></label>`;
  return `<div class="hint">Your support partner's own skills. Switched on = kept up the whole fight. The same kind of effect doesn't stack in the game, so only the biggest one counts.</div>
    <label class="sim-f"><span>Support partner</span><select id="psupP" aria-label="Support partner"><option value="">None</option>${(D.psup || []).map(p => `<option value="${p.id}" ${p.id == pid ? "selected" : ""}>${esc(pname(p.id))}</option>`).join("")}</select></label>
    ${fams.length ? `${fams.some(f => f.boss) ? `<h4 class="pty-h">On the boss</h4>${fams.filter(f => f.boss).map(row).join("")}` : ""}
      <h4 class="pty-h">On you</h4>${fams.filter(f => !f.boss).map(row).join("")}` : ""}
    <h4 class="pty-h">Your skills on the boss</h4>
    <div class="hint">Resistance down from your own skills (or a party member's). Elemental reductions don't stack: the biggest one per element counts, partner included.</div>
    ${myResFams().map(f => { const inRot = SIM.loadout.some(id => SKBY[id] && SKBY[id].n.replace(/\s*[-–]?\s*[IVX]+$/, "") == f.k);
      return `<label class="pty-row"><span class="pty-n"><a href="#/skill/${f.ex}">${esc(f.n)}</a>${inRot ? `<span class="chip pty-rot">in your rotation</span>` : ""}</span>
      <select data-pmy="${esc(f.k)}" aria-label="${esc(f.n)}"><option value="">Off</option>${f.opts.map(o => `<option value="${o.id}" ${on.my && on.my[f.k] == o.id ? "selected" : ""}>${esc(o.label)}</option>`).join("")}</select></label>`; }).join("")}`;
}
function partyBadge(){
  const fx = partyFx(); if (!fx.n) return "";
  const parts = [];
  fx.res.forEach((v, i) => { if (v) parts.push(`${ATTRS[i][0]} res −${v}`); });
  if (fx.mul) parts.push("ATK +" + fx.mul + "%");
  fx.el.forEach((v, i) => { if (v) parts.push(`${ATTRS[i][0]} +${v}`); });
  if (fx.conv) parts.push(`${ATTRS[fx.conv.r][0]} → ${ATTRS[fx.conv.w][0]}`);
  return `<span class="pos">${esc(parts.join(" · "))}</span>`;
}
const simSec = (k, title, def, body, extra = "") => `<details class="sim-sec" data-sec="${k}" ${simSecOpen(k, def) ? "open" : ""}><summary><span>${title}</span>${extra}</summary><div class="sim-sec-b">${body}</div></details>`;
// re-render without jumping to the top
function simRedraw(){ const y = scrollY; viewSim(); scrollTo(0, y); }

// ---------------------------------------------------------------- target: dungeon / monster / difficulty / party
const simParty = () => Math.min(5, Math.max(1, +SIM.party || +S.party || 1));
// one entry per monster of a dungeon level (boss first, then by HP)
function simDunMons(d, diff){
  const by = new Map();
  for (const fl of dungeonFloors(d, diff, simParty())) for (const m of fl.mons){
    if (m.metal) continue;
    const cur = by.get(m.eid);
    if (!cur || m.v[1] > cur.v[1]) by.set(m.eid, cur && cur.boss ? Object.assign({}, m, {boss:true}) : m);
  }
  // monsters the boss script calls in (Delirium flies, vines, clones): not placed on any floor,
  // but they share the boss's exact version name
  // only on boss-only levels (one monster placed in the whole level), else shared version names pull in strangers
  if (by.size == 1 && d.L[diff].f.length == 1) for (const b of [...by.values()]) for (const eid of (s => s.length <= 12 ? s : [])(simSummons()[b.vname] || [])){
    if (by.has(eid)) continue; const e = E[eid];
    by.set(eid, {eid, e, vname:b.vname, v:e.v[b.vname], pops:0, places:0, boss:false, summon:true});
  }
  return [...by.values()].sort((a, b) => (b.boss || 0) - (a.boss || 0) || b.v[1] - a.v[1]);
}
let SIM_SUMMONS = null;
function simSummons(){   // version name -> monsters that are never placed in a stage
  if (SIM_SUMMONS) return SIM_SUMMONS;
  SIM_SUMMONS = {};
  for (const eid in E){ if (enemyLoc[eid]) continue; for (const vn in E[eid].v || {}) (SIM_SUMMONS[vn] ||= []).push(+eid); }
  return SIM_SUMMONS;
}
// dungeons a monster is placed in (playable ones)
function simEnemyDuns(eid){
  const out = [];
  for (const l of enemyLoc[eid]?.values() || []) if (l.t == "d"){ const d = DUNBY[l.did]; if (d && isPlayable(d) && !out.includes(d)) out.push(d); }
  return out;
}
const simDiffs = d => d.L.map((L, i) => L ? i : -1).filter(i => i >= 0);
const simEidDiffs = (d, eid) => simDiffs(d).filter(i => simDunMons(d, i).some(m => m.eid == eid));
function simDefaultDiff(d, eid){
  const ok = eid != null ? simEidDiffs(d, eid) : simDiffs(d);
  const list = ok.length ? ok : simDiffs(d);
  return list.includes(+S.diff) ? +S.diff : list[list.length - 1];
}
// point the simulator at a monster of a dungeon level. keepDiff: the user picked this difficulty, so fall back to its boss
function simSetTarget(did, diff, eid, keepDiff){
  const d = DUNBY[did]; if (!d) return;
  if (diff == null || !d.L[diff]) diff = simDefaultDiff(d, eid);
  let m = eid != null ? simDunMons(d, diff).find(x => x.eid == eid) : null;
  if (!m && eid != null && !keepDiff){ const ds = simEidDiffs(d, eid); if (ds.length){ diff = ds.includes(+S.diff) ? +S.diff : ds[ds.length - 1]; m = simDunMons(d, diff).find(x => x.eid == eid); } }
  if (!m){ const all = simDunMons(d, diff); m = all.find(x => x.boss) || all[0]; }
  if (!m) return;
  const L = d.L[diff];
  SIM.tgt = {t:"enemy", eid:m.eid, vname:m.vname, did:d.id, diff};
  SIM.players = L.fp > 0 ? Math.min(L.fp, 5) : simParty();
  delete SIM.pickDun;
  saveSim();
}
// a target set from a monster page has no dungeon yet: find the dungeon level that uses this exact version
function simInferDungeon(){
  const t = SIM.tgt;
  // keep the party buttons in step with the version picked elsewhere (dungeon page "Simulate boss")
  if (t.t == "enemy" && t.did != null){ const pm = /_\d_(\d)$/.exec(t.vname || ""), L = DUNBY[t.did]?.L[t.diff];
    if (pm && L && !(L.fp > 0) && +SIM.party != +pm[1]){ SIM.party = +pm[1]; SIM.players = +pm[1]; saveSim(); } }
  if (t.t != "enemy" || t.did != null || !E[t.eid] || t.noDun) return;
  const m = /_(\d)_(\d)$/.exec(t.vname || "");
  const n = m ? +m[2] : simParty();
  for (const d of simEnemyDuns(t.eid)) for (const i of simDiffs(d)){
    const hit = dungeonFloors(d, i, n).some(fl => fl.mons.some(x => x.eid == t.eid && x.vname == t.vname));
    if (hit){ t.did = d.id; t.diff = i; if (m) SIM.party = n; SIM.players = d.L[i].fp > 0 ? Math.min(d.L[i].fp, 5) : n; saveSim(); return; }
  }
  t.noDun = true; saveSim();
}

function simTargetPicker(tg){
  const t = SIM.tgt;
  const search = `<div class="picker sx-search"><input type="text" id="tq" placeholder="Search a monster or a dungeon…" aria-label="Search a monster or a dungeon" autocomplete="off"><div class="sugg" id="tsugg"></div></div>`;
  const partyRow = L => `<div class="sx-row"><span class="sx-k">Party</span>${L && L.fp > 0 ? `<span class="chip">Fixed party of <b>${L.fp}</b></span>`
    : `<div class="seg" role="group" aria-label="Party size">${[1,2,3,4,5].map(n => `<button class="${simParty() == n ? "on" : ""}" data-sparty="${n}" aria-pressed="${simParty() == n}">${n}</button>`).join("")}</div>`}</div>`;
  if (t.t == "enemy" && t.did != null && DUNBY[t.did]){
    const d = DUNBY[t.did], L = d.L[t.diff];
    const duns = simEnemyDuns(t.eid);
    const mons = simDunMons(d, t.diff).slice(0, 14);
    const dup = new Map(); mons.forEach(m => dup.set(m.e.n, (dup.get(m.e.n) || 0) + 1));
    return `${search}<div class="sx-rows">
      <div class="sx-row"><span class="sx-k">Dungeon</span>${duns.length > 1
        ? `<div class="sx-chips">${duns.slice(0, 10).map(x => `<button class="sx-chip ${x.id == d.id ? "on" : ""}" data-sdun="${x.id}" aria-pressed="${x.id == d.id}">${esc(x.n)}</button>`).join("")}${duns.length > 10 ? `<span class="mute">+${duns.length - 10} more</span>` : ""}</div>`
        : `<a class="sx-val" href="#/dungeon/${d.id}">${esc(d.n)}</a>`}</div>
      <div class="sx-row"><span class="sx-k">Monster</span><div class="sx-chips">${mons.map(m => `<button class="sx-chip ${m.eid == t.eid ? "on" : ""}" data-smon="${m.eid}" aria-pressed="${m.eid == t.eid}">${esc(m.e.n)}${dup.get(m.e.n) > 1 ? ` <span class="eid">#${m.eid}</span>` : ""}${m.boss ? ` <span class="badge b-boss">BOSS</span>` : m.summon ? ` <span class="badge b-sum" title="Called in by the boss during the fight">SUMMON</span>` : ""}</button>`).join("")}</div></div>
      <div class="sx-row"><span class="sx-k">Difficulty</span><div class="seg" role="group" aria-label="Difficulty">${simDiffs(d).map(i => `<button class="${i == t.diff ? "on" : ""}" data-sdiff="${i}" aria-pressed="${i == t.diff}">${DIFFS[i]}${d.L[i].lv > 0 ? ` <small>${d.L[i].lv}</small>` : ""}</button>`).join("")}</div></div>
      ${partyRow(L)}
    </div>`;
  }
  if (t.t == "enemy" && E[t.eid]){
    const e = E[t.eid];
    return `${search}<div class="sx-rows">
      <div class="sx-row"><span class="sx-k">Version</span><select id="tvar" aria-label="Monster version">${realVersions(t.eid, t.vname).sort((a, b) => e.v[a][0] - e.v[b][0]).map(nm => `<option value="${esc(nm)}" ${nm == t.vname ? "selected" : ""}>Lv ${e.v[nm][0]} · ${esc(describeVar(nm))}</option>`).join("")}</select></div>
      <div class="sx-row"><span class="sx-k">Players</span><div class="seg" role="group" aria-label="Players">${[1,2,3,4,5].map(n => `<button class="${simPlayers(tg, SIM) == n ? "on" : ""}" data-splayers="${n}">${n}</button>`).join("")}</div></div>
    </div><div class="hint">This monster is not placed in a dungeon, so pick its version by hand.</div>`;
  }
  return `${search}<div class="hint">Search a monster to see the dungeons it is in, or a dungeon to see its monsters (the boss is picked for you). The difficulty and party set the exact version.</div>
    <div class="sim-grid2 sx-dummy">
      <label class="sim-f"><span>HP</span><input type="number" data-dm="hp" value="${SIM.dummy.hp}" step="1000000"></label>
      <label class="sim-f"><span>Defense</span><input type="number" data-dm="def" value="${SIM.dummy.def}"></label>
      <label class="sim-f"><span>Resist (all elem.)</span><input type="number" data-dm="res" value="${SIM.dummy.res}"></label>
      <label class="sim-f"><span>Crit res.</span><input type="number" data-dm="crc" value="${SIM.dummy.crc}"></label>
      <label class="sim-f"><span>Multi-hit cut</span><input type="number" data-dm="mhc" value="${SIM.dummy.mhc}"></label>
      <label class="sim-f"><span>Players</span><select id="dplayers">${[1,2,3,4,5].map(n => `<option ${simPlayers(tg, SIM) == n ? "selected" : ""}>${n}</option>`).join("")}</select></label>
    </div>`;
}

function simTargetSummary(tg){
  const nPh = tg.wcut ? tg.wcut.length : 0;
  const wc = tg.wcut ? tg.wcut[Math.min(LAB.phase, nPh - 1)] || [] : [];
  return `<div class="sx-tgt">
    <div class="sx-name"><div><b>${esc(tg.name)}</b><span class="mute">${esc(tg.sub)}</span></div>
      ${tg.eid != null ? `<a class="btn sm" href="#/monster/${tg.eid}?v=${encodeURIComponent(tg.vname)}">Monster page</a>` : ""}</div>
    <div class="sim-pills">
      <span><i>HP</i><b>${fmtM(tg.hp)}</b></span><span><i>DEF</i><b>${fmtM(tg.def)}</b></span>
      <span><i>Multi-hit cut</i><b>${tg.mhc}</b></span><span><i>Crit res.</i><b>${tg.crc}</b></span>
      ${tg.atkCut ? `<span><i>ATK cut</i><b>${fmtM(tg.atkCut)}</b></span>` : ""}
      <span><i>Players</i><b>${simPlayers(tg, SIM)}</b></span>
    </div>
    <div class="sim-res">${resStrip(tg.res, tg.cov)}</div>
    ${tg.cov ? `<div class="covnote">${covBadge()} Only skills with <b>2+ elements</b> do full damage here; one element = 10%. Already in the numbers.</div>` : ""}
    ${tg.decay ? `<div class="sx-note"><b>Damage decay</b>${tg.decay.map(([th, r]) => `<span>${fmtM(th)}+ ×${r}</span>`).join("")}</div>` : ""}
    ${nPh > 1 || wc.some(Boolean) ? `<div class="sx-note"><b>Weapon cut</b>${nPh > 1 ? `<span class="seg sx-phase" role="group" aria-label="HP phase">${tg.wcut.map((w, i) => `<button class="${LAB.phase == i ? "on" : ""}" data-lph="${i}" aria-pressed="${LAB.phase == i}" title="${w.some(Boolean) ? w.map((v, k) => v ? WCAT[k] + " −" + v + "%" : "").filter(Boolean).join(", ") : "no weapon cut"}">Phase ${i + 1}</button>`).join("")}</span>` : ""}
      ${wc.some(Boolean) ? wc.map((v, k) => v ? `<span class="${k == SIM.cat ? "hit" : ""}">${WCAT[k]} ${v >= 100 ? "immune" : "−" + v + "%"}</span>` : "").join("") : `<span class="mute">none in this phase</span>`}</div>` : ""}
    ${tg.rules && tg.rules.length ? `<div class="rules">${tg.rules.map(ruleText).filter(Boolean).join(" · ")}${tg.timeLimit ? ` · ${Math.round(tg.timeLimit / 60)} min limit` : ""}</div>` : ""}
  </div>`;
}

// ---------------------------------------------------------------- build
// builds saved in the Build Planner (plus the one open there), loaded through the planner's own calculator
function simBuildList(){
  const out = [];
  if (typeof BUILD != "undefined" && BUILD.weapons?.some(Boolean)) out.push({k:"\@@current", n:`${BUILD.name || "Current build"} (open in the planner)`});
  if (typeof SAVED != "undefined") Object.keys(SAVED).sort((a, b) => a.localeCompare(b)).forEach(k => out.push({k, n:k}));
  return out;
}
// The fight situation (seal on/off, HP %) can differ from the planner's: SIM.sit = {seal:"build"|"off", hp:null|n}
// equipment sets (1..10) of a build that have something in them; the open one is the build's own weapons
function simBuildSets(k){
  const b = k == "\@@current" ? (typeof BUILD != "undefined" ? BUILD : null) : SAVED[k];
  if (!b) return [];
  return Array.from({length: SET_N}, (_, n) => ({n, s: n == (b.set | 0) ? {weapons: b.weapons, crys: b.crys, active: b.active} : (b.sets || [])[n]}))
    .filter(x => setFilled(x.s))
    .map(x => { const w = (x.s.weapons || [])[x.s.active | 0] || (x.s.weapons || []).find(Boolean); return {n: x.n, w: w ? WBY[w.id] : null, own: x.n == (b.set | 0)}; });
}
// setN: which equipment set to fight with (undefined = keep the one picked before, null = the build's own)
function simLoadBuild(k, setN){
  const keep = BUILD;
  try {
    BUILD = normalizeBuild(JSON.parse(JSON.stringify(k != "\@@current" ? SAVED[k] : keep)));
    const sn = setN === undefined ? (SIM.fromBuild?.src == k ? SIM.fromBuild.set : null) : setN;
    if (sn != null && sn != (BUILD.set | 0) && setFilled((BUILD.sets || [])[sn])) switchSet(sn);
    if (k != "\@@current") BUILD.name = BUILD.name || k;
    const own = {stigma: BUILD.cond.stigma | 0, hpPct: BUILD.cond.hpPct ?? 100};
    const sit = SIM.sit || {};
    if (sit.seal == "off") BUILD.cond.stigma = 0;
    if (sit.hp != null) BUILD.cond.hpPct = sit.hp;
    const seal = typeof weaponSeal == "function" ? weaponSeal() : null;
    applyBuildToSim(calcBuild());
    Object.assign(SIM.fromBuild, {src: k, set: BUILD.set | 0, own, seal: seal ? {v: seal.v, name: seal.name} : null, sitStigma: BUILD.cond.stigma | 0, sitHp: BUILD.cond.hpPct ?? 100});
    saveSim();
  } catch (err) { console.error(err); alert("Could not load that build."); }
  finally { BUILD = keep; }
}

// ---------------------------------------------------------------- page
function viewSim(){
  simInferDungeon();
  const tg = partyTarget(targetStats());
  if (LAB.phase >= Math.max(tg.wcut ? tg.wcut.length : 0, 1)) LAB.phase = 0;
  const FX = tg.fix || {};
  const effCri = FX[12] != null ? FX[12] : SIM.cri, effCrd = FX[13] != null ? FX[13] : SIM.crd;
  const linked = SIM.useBuild && SIM.fromBuild;
  const cap = (LAB.cap || MAX_DMG) + (linked ? SIM.fromBuild.extraCap || 0 : 0) + capBuffSum(capList(SIM));
  const isDummy = tg.eid == null;

  const plans = simBuildList();
  const statsBody = `
    <div class="sim-grid2">
      <label class="sim-f"><span title="Average of your min/max attack">Attack</span><input type="number" data-b="atk" value="${SIM.atk}" step="1000"></label>
      <label class="sim-f"><span title="Skill Force % for this weapon type (cap 500)">Skill Force %</span>${linked ? `<input type="text" value="${esc(simSfText(true))} (by rank)" disabled>` : `<input type="number" data-b="sf" value="${SIM.sf}" min="0" max="500">`}</label>
      <label class="sim-f"><span>Crit rate %</span><input type="number" data-b="cri" value="${SIM.cri}" min="0" max="100"></label>
      <label class="sim-f"><span>Crit damage %</span><input type="number" data-b="crd" value="${SIM.crd}" min="100"></label>
      <label class="sim-f"><span title="80 means cooldowns are 20% of the base">Cooldown cut %</span><input type="number" data-b="cdc" value="${SIM.cdc}" min="0" max="95"></label>
      <label class="sim-f"><span>Skill level</span><select data-b="lvMax"><option value="1" ${SIM.lvMax ? "selected" : ""}>Max (mastered)</option><option value="0" ${!SIM.lvMax ? "selected" : ""}>Lv 1</option></select></label>
    </div>
    <div class="sim-btns"><button class="btn sm" id="presetSheet" title="150k ATK, 500 SF, 250 element, 100% crit, 300% crit damage vs a dummy with 50 res and 90 crit res">Spreadsheet test build</button>${linked ? `<button class="btn sm" id="unlink">Stop using the planner build</button>` : ""}</div>`;
  const capBody = `<div class="hint">Every buff switched on counts as always active and they add up like in the game. Ougi in your rotation also give their buff for 20s after being cast.</div>
    ${capBuffPicker("data-scap", capList(SIM), SIM.loadout)}`;
  const elemBody = `<div class="elgrid">${ATTRS.slice(0, 13).map((a, i) => `<label style="color:${ATTR_COLORS[i]}">${a[0]}<input type="number" data-el="${i}" value="${SIM.el[i] || 0}"></label>`).join("")}</div>
    <div class="sim-btns"><input type="number" id="elAll" placeholder="set all" aria-label="Value for all elements" style="width:90px"><button class="btn sm" id="elAllBtn">Apply to all</button></div>
    <div class="sim-grid2">
      <label class="sim-f"><span title="Applied per hit as chance × min(hit, limit)">Bonus dmg chance %</span><input type="number" data-b="bdaP" value="${SIM.bdaP}" min="0" max="100"></label>
      <label class="sim-f"><span>Bonus dmg limit</span><input type="number" data-b="bdaL" value="${SIM.bdaL}" min="0" step="100000"></label>
    </div>`;

  app.innerHTML = `
  <div class="bp-top sim-top">
    <div class="bp-title"><h1>Boss Simulator <span class="badge b-wip">WIP</span></h1>
      <details class="sim-wip"><summary>Server damage formula (checked in game) and the hit data from ikzki's Onigiri Skill Database. What's not modeled yet?</summary>
        <div>Kill time splits the boss HP between the players in the party and uses basic combos while skills are on cooldown. Support partner skills (boss resistance down, ATK % and element buffs) count only what you switch on, as active the whole fight. Movement and boss invulnerability phases are not modeled yet. Use it mainly to compare skills and builds.</div></details></div>
  </div>
  <div class="sx-setup">
    <section class="card sx-card sx-foe" aria-labelledby="sx-boss">
      <div class="sx-h"><span class="sx-step">1</span><h2 id="sx-boss">Boss</h2>${!isDummy ? `<button class="linkbtn" id="toDummy">Use test dummy</button>` : `<span class="mute">Test dummy</span>`}</div>
      ${simTargetPicker(tg)}
      ${simTargetSummary(tg)}
      ${simSec("party", "Support partner", false, partyBody(), partyBadge())}
    </section>
    <section class="card sx-card sx-me" aria-labelledby="sx-you">
      <div class="sx-h"><span class="sx-step">2</span><h2 id="sx-you">Your build</h2><a class="linkbtn" href="#/build">Build Planner</a></div>
      ${plans.length ? `<label class="sim-f sx-bpick"><span>Build from the Build Planner</span><select id="bpick" aria-label="Build from the Build Planner">
          <option value="">${linked ? "Pick another build…" : "Pick a build…"}</option>${plans.map(p => `<option value="${esc(p.k)}" ${linked && SIM.fromBuild.src == p.k ? "selected" : ""}>${esc(p.n)}</option>`).join("")}</select></label>`
        : `<div class="sx-empty">No builds yet. <a href="#/build">Make one in the Build Planner</a> and pick it here, or type your stats below.</div>`}
      <div class="sx-who"><b>${linked ? esc(SIM.fromBuild.name || "Build") : "Manual stats"}</b><span class="mute">${linked ? `from the Build Planner${SIM.fromBuild.onHit?.length ? ` · ${SIM.fromBuild.onHit.length} bonus-damage effect(s)` : ""}` : "typed by hand"}</span></div>
      ${linked && SIM.fromBuild.src ? (() => { const sets = simBuildSets(SIM.fromBuild.src); return sets.length > 1 ? `<div class="sx-sets"><span class="mute">Equipment set</span><div class="seg" id="bset" role="group" aria-label="Equipment set">${sets.map(x => `<button data-set="${x.n}" class="${(SIM.fromBuild.set | 0) == x.n ? "on" : ""}" aria-pressed="${(SIM.fromBuild.set | 0) == x.n}" title="${esc(x.w ? x.w.n : "Set " + (x.n + 1))}${x.own ? " (open in the planner)" : ""}">${x.w && catIcon(x.w.c) ? iconOf(catIcon(x.w.c)) : ""}${x.n + 1}</button>`).join("")}</div></div>` : ""; })() : ""}
      ${linked && SIM.fromBuild.src ? simSituation() : ""}
      <div class="seg sim-cats" id="catSeg" role="group" aria-label="Weapon type">${Object.entries(CATS).map(([k, n]) => `<button data-c="${k}" class="${SIM.cat == k ? "on" : ""}" aria-pressed="${SIM.cat == k}">${esc(n)}</button>`).join("")}</div>
      <div class="sim-pills">
        <span><i>ATK</i><b>${linked && SIM.fromBuild.minAtk ? `${fmtM(SIM.fromBuild.minAtk)}–${fmtM(SIM.fromBuild.maxAtk)}` : fmtM(SIM.atk)}</b></span><span><i>Skill Force</i><b>${simSfText(linked)}</b></span>
        <span><i>Crit</i><b class="${FX[12] != null ? "bad" : ""}">${effCri}%</b></span><span><i>Crit dmg</i><b>${effCrd}%</b></span>
        <span><i>CT cut</i><b>${SIM.cdc}%</b></span><span title="Per hit"><i>Damage cap</i><b>${fmtM(cap)}</b></span>
      </div>
      ${FX[12] != null ? `<div class="rules">Crit is fixed to ${FX[12]}% in this dungeon level.</div>` : ""}
      ${simSec("you", "Edit stats", !linked && !plans.length, statsBody)}
      ${simSec("cap", "Damage cap buffs", false, capBody, capList(SIM).length ? `<span class="pos">+${fmtM(capBuffSum(capList(SIM)))}</span>` : "")}
      ${simSec("elem", "Elements & bonus damage", false, elemBody)}
    </section>
  </div>
  <div id="simOut" class="sim-out"></div>`;
  bindSimPanel();
  drawSimResults();
}

function simSituation(){
  const FB = SIM.fromBuild, sit = SIM.sit || {}, own = FB.own || {stigma: FB.sitStigma | 0, hpPct: FB.sitHp ?? 100};
  const sealN = v => v ? (typeof sealName == "function" ? sealName(v) : "Seal " + v) : "none";
  const ownSeal = own.stigma ? "Seal: " + sealN(own.stigma) : null;
  const hp = sit.hp != null ? sit.hp : own.hpPct;
  return `<div class="sx-sit" role="group" aria-label="Fight situation">
    <span class="sx-sit-k tip" title="Effects that need a seal or low HP only count when the fight really is like that. The planner's Situation is the default.">Fight situation</span>
    ${ownSeal || FB.seal ? `<div class="seg" role="group" aria-label="Seal effects">
      <button data-sseal="build" class="${sit.seal != "off" ? "on" : ""}" aria-pressed="${sit.seal != "off"}" title="Count the effects that need ${esc(ownSeal || sealN(FB.seal.v))}">${esc(ownSeal || "Seal")} on</button>
      <button data-sseal="off" class="${sit.seal == "off" ? "on" : ""}" aria-pressed="${sit.seal == "off"}" title="The seal is only used for sealing: its effects don't count">Seal off</button></div>` : ""}
    <label class="sx-opt"><span>HP</span><input type="number" id="ssHp" min="1" max="100" value="${hp}" aria-label="HP % during the fight">%</label>
    ${sit.seal == "off" || sit.hp != null ? `<button class="linkbtn" id="ssReset">Use the planner's (${ownSeal ? esc(ownSeal) + ", " : ""}${own.hpPct}% HP)</button>` : ""}
    ${FB.defIgnore ? `<span class="chip">Ignores DEF</span>` : ""}
  </div>`;
}
function simResit(){ if (SIM.fromBuild?.src){ simLoadBuild(SIM.fromBuild.src); simRedraw(); } }

function bindSimPanel(){
  $$("[data-sseal]").forEach(b => b.onclick = () => { SIM.sit = Object.assign({}, SIM.sit, {seal: b.dataset.sseal}); simResit(); });
  if ($("#ssHp")) $("#ssHp").onchange = e => { const v = Math.max(1, Math.min(100, Math.round(+e.target.value || 100))); SIM.sit = Object.assign({}, SIM.sit, {hp: v}); simResit(); };
  if ($("#ssReset")) $("#ssReset").onclick = () => { SIM.sit = {}; simResit(); };
  $$(".sim-sec").forEach(d => d.ontoggle = () => { SIM.secs = Object.assign({}, SIM.secs, {[d.dataset.sec]: d.open}); saveSim(); });
  $$("#catSeg button").forEach(b => b.onclick = () => { SIM.cat = +b.dataset.c; if (SIM.fromBuild && SIM.cat != SIM.fromBuild.cat) SIM.useBuild = false; saveSim(); simRedraw(); });
  $$("[data-b]").forEach(inp => inp.oninput = () => {
    const k = inp.dataset.b; SIM[k] = k == "lvMax" ? inp.value == "1" : +inp.value; saveSim();
    clearTimeout(bindSimPanel.t); bindSimPanel.t = setTimeout(drawSimResults, 200);
  });
  if ($("#psupP")) $("#psupP").onchange = e => { SIM.psup = {p: +e.target.value || 0, s: {}, my: (SIM.psup || {}).my || {}}; saveSim(); simRedraw(); };
  $$("[data-pmy]").forEach(sel => sel.onchange = () => { const ps = SIM.psup || {p: 0, s: {}}; ps.my = Object.assign({}, ps.my, {[sel.dataset.pmy]: sel.value}); if (!sel.value) delete ps.my[sel.dataset.pmy]; SIM.psup = ps; saveSim(); simRedraw(); });
  $$("[data-psk]").forEach(sel => sel.onchange = () => { const ps = SIM.psup || {p: 0, s: {}}; ps.s = Object.assign({}, ps.s, {[sel.dataset.psk]: sel.value}); if (!sel.value) delete ps.s[sel.dataset.psk]; SIM.psup = ps; saveSim(); simRedraw(); });
  $$("[data-scap]").forEach(b => b.onclick = () => { const id = +b.dataset.scap, l = capList(SIM); SIM.capBuffs = l.includes(id) ? l.filter(x => x != id) : [...l, id]; delete SIM.capBuff; saveSim(); simRedraw(); });
  $$("[data-el]").forEach(inp => inp.oninput = () => { SIM.el[+inp.dataset.el] = +inp.value; saveSim(); clearTimeout(bindSimPanel.t); bindSimPanel.t = setTimeout(drawSimResults, 200); });
  $("#elAllBtn").onclick = () => { const v = +$("#elAll").value; for (let i = 0; i < 11; i++) SIM.el[i] = v; saveSim(); simRedraw(); };
  $$("[data-dm]").forEach(inp => inp.onchange = () => { SIM.dummy[inp.dataset.dm] = +inp.value; saveSim(); simRedraw(); });
  if ($("#dplayers")) $("#dplayers").onchange = e => { SIM.players = SIM.party = +e.target.value; saveSim(); simRedraw(); };
  $$("[data-splayers]").forEach(b => b.onclick = () => { SIM.players = +b.dataset.splayers; saveSim(); simRedraw(); });
  if ($("#toDummy")) $("#toDummy").onclick = () => { SIM.tgt = {t:"dummy"}; saveSim(); simRedraw(); };
  if ($("#unlink")) $("#unlink").onclick = () => { SIM.useBuild = false; saveSim(); simRedraw(); };
  if ($("#bpick")) $("#bpick").onchange = e => { if (e.target.value){ simLoadBuild(e.target.value, null); simRedraw(); } };
  $$("#bset [data-set]").forEach(b => b.onclick = () => { simLoadBuild(SIM.fromBuild.src, +b.dataset.set); SIM.useBuild = true; saveSim(); simRedraw(); });
  if ($("#tvar")) $("#tvar").onchange = e => { SIM.tgt.vname = e.target.value; saveSim(); simRedraw(); };
  const t = SIM.tgt;
  $$("[data-sdun]").forEach(b => b.onclick = () => { simSetTarget(+b.dataset.sdun, t.diff, t.eid, false); simRedraw(); });
  $$("[data-smon]").forEach(b => b.onclick = () => { simSetTarget(t.did, t.diff, +b.dataset.smon, true); simRedraw(); });
  $$("[data-sdiff]").forEach(b => b.onclick = () => { simSetTarget(t.did, +b.dataset.sdiff, t.eid, true); simRedraw(); });
  $$("[data-sparty]").forEach(b => b.onclick = () => { SIM.party = +b.dataset.sparty; simSetTarget(t.did, t.diff, t.eid, true); simRedraw(); });
  $$("[data-lph]").forEach(x => x.onclick = () => { LAB.phase = +x.dataset.lph; saveLab(); simRedraw(); });
  if ($("#presetSheet")) $("#presetSheet").onclick = () => {
    Object.assign(SIM, {atk:150000, sf:500, cri:100, crd:300, cdc:0, lvMax:true, bdaP:0, bdaL:0, useBuild:false, el:[250,250,250,250,250,250,250,250,250,250,250,0,0], tgt:{t:"dummy"}, players:1, dummy:{res:50, def:0, crc:90, mhc:0, hp:100000000, cav:0}});
    saveSim(); simRedraw();
  };
  // search: monsters and dungeons together
  const tq = $("#tq"), box = $("#tsugg");
  const go = () => { box.classList.remove("show"); tq.value = ""; simRedraw(); };
  tq.oninput = () => {
    const q = tq.value.trim().toLowerCase();
    if (q.length < 2){ box.classList.remove("show"); return; }
    const res = Object.entries(E).filter(([id, e]) => e.used && (e.n + " " + e.j + " #" + id).toLowerCase().includes(q)).slice(0, 8);
    const dres = DUN.filter(d => isPlayable(d) && (d.n + " " + d.j).toLowerCase().includes(q)).slice(0, 8);
    box.innerHTML = res.map(([id, e]) => { const n = simEnemyDuns(+id).length;
        return `<a data-t="${id}" tabindex="0"><span><b>${esc(e.n)}</b> <span class="eid">#${id}</span> <span class="jp">${esc(e.j)}</span></span><span class="tag">Monster · ${n ? `${n} dungeon${n > 1 ? "s" : ""}` : "field / other"}</span></a>`; }).join("")
      + dres.map(d => `<a data-td="${d.id}" tabindex="0"><span><b>${esc(d.n)}</b> <span class="jp">${esc(d.j)}</span></span><span class="tag">Dungeon · ${d.L.map((L, i) => L ? DIFFS[i][0] : "").join("")}</span></a>`).join("")
      || `<div class="empty" style="padding:12px">Nothing found</div>`;
    box.classList.add("show");
    box.querySelectorAll("[data-td]").forEach(a => a.onclick = () => { simSetTarget(+a.dataset.td, null, null, false); go(); });
    box.querySelectorAll("[data-t]").forEach(a => a.onclick = () => {
      const eid = +a.dataset.t, duns = simEnemyDuns(eid);
      if (duns.length){ const cur = duns.find(d => d.id == SIM.tgt.did); simSetTarget((cur || duns.find(d => d.L[+S.diff]) || duns[0]).id, null, eid, false); }
      else { const e = E[eid], names = realVersions(eid); const vn = names.find(n => n.endsWith("_" + S.diff + "_" + simParty())) || names.sort((x, y) => e.v[y][0] - e.v[x][0])[0];
        SIM.tgt = {t:"enemy", eid, vname:vn, noDun:true}; SIM.players = simParty(); saveSim(); }
      go();
    });
    box.querySelectorAll("a").forEach(a => a.onkeydown = e => { if (e.key == "Enter") a.click(); });
  };
  tq.onkeydown = e => { if (e.key == "Enter"){ const f = box.querySelector("a"); if (f) f.click(); } else if (e.key == "Escape") box.classList.remove("show"); };
}

// ---------------------------------------------------------------- results
function simOptions(tg){
  const basics = basicSkills(SIM.cat), fsk = simFiller(SIM);
  return `<div class="sx-opts" role="group" aria-label="Fight options">
    <div class="sx-opt"><span class="tip" title="Highest damage one hit can do. 10M is the game's cap; 15M is the ONIGIRI PS pack used for the spreadsheet tests.">Damage cap</span><div class="seg">${LAB_CAPS.map(([v, l, t]) => `<button class="${LAB.cap == v ? "on" : ""}" data-lcap="${v}" title="${t}" aria-pressed="${LAB.cap == v}">${l}</button>`).join("")}</div></div>
    <div class="sx-opt"><span class="tip" title="The server rolls each hit's ATK between your min and max ATK">ATK roll</span><div class="seg">${[["avg", "Average"], ["max", "Max"], ["min", "Min"]].map(([k, l]) => `<button class="${LAB.atkMode == k ? "on" : ""}" data-latk="${k}" aria-pressed="${LAB.atkMode == k}">${l}</button>`).join("")}</div></div>
    <label class="sx-opt"><span class="tip" title="Basic combo used while all skills are on cooldown">Filler</span><select id="sfiller"><option value="0" ${SIM.filler === 0 ? "selected" : ""}>None (wait)</option>${basics.map(s => `<option value="${s.id}" ${fsk && fsk.id == s.id ? "selected" : ""}>${esc(s.n)} (${s.p1}%)</option>`).join("")}</select></label>
    <label class="sx-opt"><span class="tip" title="Extra % some skills deal from behind, added to the total rate">Rear %</span><input type="number" id="lrear" min="0" max="400" step="5" value="${+LAB.rear || 0}"></label>
    <label class="sx-opt sx-chk"><input type="checkbox" id="lsweet" ${LAB.sweet ? "checked" : ""}><span class="tip" title="Hitting at the skill's proper distance adds +20%, added to crit (not multiplied)">Sweet-spot distance</span></label>
    <label class="sx-opt sx-chk"><input type="checkbox" id="ldecay" ${LAB.decay ? "checked" : ""} ${tg.decay ? "" : "disabled"}><span class="tip" title="${tg.decay ? "This boss shrinks big hits before the cap" : "This target has no damage decay"}">Damage decay</span></label>
  </div>`;
}

function drawSimResults(){
  const out = $("#simOut"); if (!out) return;
  const tg = partyTarget(targetStats());
  const sks = SKILLS.filter(s => s.c == SIM.cat && !s.b && !s.nd);
  const res = sks.map(sk => ({sk, r: calcSkill(sk, tg, SIM)}));
  const q = (SIM.q || "").toLowerCase();
  let list = res.filter(x => (!q || (x.sk.n + " " + x.sk.j).toLowerCase().includes(q)) && (SIM.ougi < 0 || (SIM.ougi == 1 ? x.sk.o > 0 : x.sk.o == 0)) && (SIM.elem < 0 || x.sk.a.some(([a]) => a == SIM.elem)) && (!SIM.measuredOnly || x.r.measured));
  const sorters = {sdps:(a, b) => b.r.sustained - a.r.sustained, bdps:(a, b) => b.r.burst - a.r.burst, dmg:(a, b) => b.r.total - a.r.total, cd:(a, b) => a.r.cd - b.r.cd, n:(a, b) => a.sk.n.localeCompare(b.sk.n)};
  list.sort(sorters[SIM.sort] || sorters.sdps);
  const maxS = Math.max(1, ...list.map(x => x.r.sustained));
  const loadout = SIM.loadout.filter(id => SKBY[id] && SKBY[id].c == SIM.cat);
  const players = simPlayers(tg, SIM);
  const rot = loadout.length ? simulateRotation(loadout, tg, SIM, 3600, players) : null;
  if (rot) rot.solo = players > 1 ? simulateRotation(loadout, tg, SIM, 3600, 1) : rot;
  const rotIds = (ROT.ids[SIM.cat] || []).filter(id => SKBY[id] && !SKBY[id].b);
  const elemsUsed = [...new Set(sks.flatMap(s => s.a.map(a => a[0])))];
  const colorOf = new Map(loadout.map((id, i) => [id, SIM_COLORS[i % SIM_COLORS.length]]));
  const full = loadout.length >= SIM_SLOTS;
  const sortTh = (k, label, tip, cls = "r") => `<th class="${cls} s" data-s="${k}" aria-sort="${SIM.sort == k ? "descending" : "none"}">${tip ? `<span class="tip" title="${tip}">${label}</span>` : label}</th>`;

  // one hit, step by step (default: the first skill of the rotation, else the best of the list)
  const stepPool = loadout.length ? loadout.map(id => SKBY[id]).sort((a, b) => (a.seal ? 1 : 0) - (b.seal ? 1 : 0)) : list.slice(0, 30).map(x => x.sk);
  const stepSk = stepPool.find(s => s.id == SIM.stepSel) || stepPool[0];
  let steps = "";
  if (stepSk){
    const r = calcSkill(stepSk, tg, SIM);
    const linked = SIM.useBuild && SIM.fromBuild;
    const lo = linked && SIM.fromBuild.minAtk ? SIM.fromBuild.minAtk : +SIM.atk, hi = linked && SIM.fromBuild.maxAtk ? SIM.fromBuild.maxAtk : +SIM.atk;
    const mid = LAB.atkMode == "max" ? hi : LAB.atkMode == "min" ? lo : (lo + hi) / 2;
    const hitI = Math.max(0, Math.min(+SIM.stepHit || 0, r.hits.length - 1));
    const N = labSteps(stepSk, tg, SIM, r, hitI, mid, false), C = labSteps(stepSk, tg, SIM, r, hitI, mid, true);
    steps = `<details class="card sx-steps" ${SIM.stepsOpen ? "open" : ""} id="stepsBox"><summary><span class="sx-sum">How one hit is computed</span><span class="mute">${esc(stepSk.n)}</span></summary>
      <div class="sx-steps-ctl">
        <label class="sx-opt"><span>Skill</span><select id="stepSel">${stepPool.map(s => `<option value="${s.id}" ${s.id == stepSk.id ? "selected" : ""}>${esc(s.n)}</option>`).join("")}</select></label>
        ${r.hits.length > 1 ? `<label class="sx-opt"><span>Hit</span><select id="stepHit">${r.hits.map((h, i) => `<option value="${i}" ${i == hitI ? "selected" : ""}>#${i + 1} (×${h.rate})</option>`).join("")}</select></label>` : ""}
        <span class="mute">ATK ${LAB.atkMode == "avg" ? "at the middle of the roll" : LAB.atkMode} (${fmt(Math.round(mid))}). Normal hit and critical hit side by side.</span>
      </div>
      <div class="wrap"><table class="tbl lab-st"><thead><tr><th>Step</th><th class="r">Normal</th><th class="r">Critical</th><th>Note</th></tr></thead><tbody>
        ${N.map((x, i) => `<tr class="${x[3] || C[i][3] || ""}"><td>${i + 1}. ${x[0]}</td><td class="r num">${x[1]}</td><td class="r num">${C[i][1]}</td><td class="mute">${C[i][2] != x[2] && i > 0 ? `${x[2]}<br>crit: ${C[i][2]}` : x[2]}</td></tr>`).join("")}
      </tbody></table></div>
    </details>`;
  }

  out.innerHTML = `
  <section class="card sx-fight" aria-labelledby="sx-fight">
    <div class="sx-h"><span class="sx-step">3</span><h2 id="sx-fight">Fight</h2>${loadout.length ? `<button class="linkbtn" id="clearLoad">Clear rotation</button>` : ""}</div>
    ${simOptions(tg)}
    ${loadout.length ? `<div class="sx-sub">Your rotation <span class="mute">${loadout.length}/${SIM_SLOTS}</span></div>
      <div class="sim-slots" aria-label="Skills in the rotation">${loadout.map((id, i) => { const sk = SKBY[id];
      return `<button class="sim-slot on" data-unpick="${i}" style="--c:${colorOf.get(id)}" title="Remove ${esc(sk.n)}"><i>${i + 1}</i><span>${esc(sk.n.replace(/^Ougi /, ""))}</span>${sk.seal ? `<em>SEAL</em>` : sk.o ? `<em>OUGI</em>` : ""}<b aria-hidden="true">✕</b></button>`; }).join("")}
      ${full ? "" : `<button class="sim-slot add" id="toList"><i>+</i><span class="mute">Add a skill</span></button>`}</div>
      ${loadout.some(id => SKBY[id]?.seal) ? `<div class="sx-note sx-sealnote"><span>Seal skills switch the weapon bonuses on. They are not part of the damage rotation.</span>
        <label class="sx-chk"><input type="checkbox" id="sealDmg" ${SIM.sealDmg ? "checked" : ""}> Count them as damage skills</label></div>` : ""}` : ""}
    ${rot ? rotationView(rot, colorOf) : `<div class="sim-empty">Add the skills you have on your weapon (up to ${SIM_SLOTS}) to see the kill time against ${esc(tg.name)}.
      <div class="sim-btns sx-center"><button class="btn pri" id="toList2">Add skills</button>${rotIds.length ? `<button class="btn" id="useRot">Use my Rotation DPS rotation (${rotIds.length})</button>` : ""}</div></div>`}
  </section>
  ${steps}
  <section class="card sim-list" id="skillList">
    <div class="sim-head">
      <h3>Skills <span class="mute">${list.length}</span></h3>
      <div class="sim-head-ctl">
        <input type="text" id="sq" placeholder="Filter skills…" aria-label="Filter skills" value="${esc(SIM.q || "")}">
        <select id="sougi" aria-label="Skill type"><option value="-1">Skills + Ougi</option><option value="0" ${SIM.ougi == 0 ? "selected" : ""}>Skills only</option><option value="1" ${SIM.ougi == 1 ? "selected" : ""}>Ougi only</option></select>
        <select id="selem" aria-label="Element"><option value="-1">Any element</option>${elemsUsed.sort((a, b) => a - b).map(i => `<option value="${i}" ${SIM.elem == i ? "selected" : ""}>${ATTRS[i][0]}</option>`).join("")}</select>
        <label class="chk"><input type="checkbox" id="smeas" ${SIM.measuredOnly ? "checked" : ""}> measured hit data only</label>
      </div>
    </div>
    <div class="wrap sim-tblwrap"><table class="tbl sim-tbl" id="stbl"><thead><tr>
      <th class="c"></th>${sortTh("n", "Skill", "", "")}<th>Elements</th><th class="r c-sm">Hits</th>${sortTh("dmg", "Dmg / cast")}<th class="r c-sm"><span class="tip" title="Time until you can act again: the recovery time (RT) measured in ikzki's sheet, or the full animation (T) when there is no RT">Cast</span></th>${sortTh("cd", "Cooldown")}
      ${sortTh("bdps", "Burst DPS", "Damage ÷ cast time (spamming with no cooldown)")}${sortTh("sdps", "Sustained", "Damage ÷ max(cast time, cooldown) — if you only used this skill")}<th class="r c-sm"><span class="tip" title="Casts of this skill alone to kill the target">Casts</span></th></tr></thead><tbody>
      ${list.slice(0, 200).map(({sk, r}) => { const inRot = loadout.includes(sk.id); return `<tr class="${inRot ? "picked" : ""}" ${inRot ? `style="--c:${colorOf.get(sk.id)}"` : ""}>
        <td class="c">${inRot ? (() => { const n = loadout.filter(x => x == sk.id).length; return `<span class="addgrp" role="group" aria-label="${esc(sk.n)} in rotation"><button class="addbtn on" data-unpick1="${sk.id}" title="Remove one copy from the rotation" aria-label="Remove one copy">−</button><b class="num" title="Copies in the rotation">×${n}</b><button class="addbtn on" data-pick="${sk.id}" ${full ? "disabled" : ""} title="${full ? "Rotation is full" : "Add another copy"}" aria-label="Add another copy">+</button></span>`; })()
          : `<button class="addbtn" data-pick="${sk.id}" ${full ? "disabled" : ""} title="${full ? "Rotation is full" : "Add to rotation"}">+ Add</button>`}</td>
        <td class="name"><a href="#/skill/${sk.id}"><b>${esc(sk.n)}</b></a> ${sk.o ? `<span class="badge b-ougi">${sk.o == 2 ? "SKILL/OUGI" : "OUGI"}</span>` : ""} ${tg.cov && r.covF <= 0.1 ? `<span class="badge b-cov1" title="Covenant: this skill has one usable element, so it deals only 10%">×0.1</span> ` : ""}${r.measured ? "" : `<span class="badge b-est" title="No hit data in the spreadsheet: assumed 1 hit at 100% and ${SIM.defaultTime}s cast">≈</span>`}${r.decayHits ? ` <span class="lab-flag warn" title="${r.decayHits} of ${r.hits.length} hits go over the first decay line">decay −${fmtM(r.decayLost)}</span>` : ""}${r.wc ? ` <span class="lab-flag warn">${r.wc >= 100 ? "weapon immune" : "weapon −" + r.wc + "%"}</span>` : ""}<div class="jp">${esc(sk.j)}</div></td>
        <td>${skillAttrChips(sk.a)}</td><td class="r num c-sm">${r.hits.length}</td><td class="r num"><b>${fmtM(r.total)}</b></td>
        <td class="r num c-sm">${r.time ? (r.rt ? "" : `<span class="mute" title="No RT in the sheet: full animation time">`) + r.time.toFixed(2) + "s" + (r.rt ? "" : "</span>") : `<span class="mute">${(+SIM.defaultTime).toFixed(1)}s?</span>`}</td><td class="r num">${r.cd.toFixed(1)}s</td>
        <td class="r num">${fmtM(r.burst)}</td><td class="r sim-sus"><b class="num">${fmtM(r.sustained)}</b><div class="bar"><i style="width:${(r.sustained / maxS * 100).toFixed(1)}%"></i></div></td>
        <td class="r num c-sm">${isFinite(r.casts) ? fmt(r.casts) : "immune"}</td></tr>`; }).join("") || `<tr><td colspan="10" class="empty">No skills match.</td></tr>`}
    </tbody></table></div>
    ${list.length > 200 ? `<div class="mute" style="margin-top:6px">Showing 200 of ${list.length}. Use the filters to narrow it down.</div>` : ""}
  </section>
  ${sheetCredit()}<details class="note sim-how"><summary>How the damage is computed</summary>Server order, checked in game: ATK rolled between min and max → <code>ATK − ATK cut</code> → multi-hit cut <code>ATK ÷ (hit# × MHC% + 1)</code> blended by the skill's MHC rate → defense curve → × hit rate × skill power × (1 + Skill Force%) → × Σ element% × (1 + your element%) × (1 − boss resist%) → one rate that ADDS body size (+10%), sweet spot, rear and critical damage (reduced by crit res.) → boss damage decay → weapon cut → Covenant → capped at ${fmtM(LAB.cap || MAX_DMG)} per hit → bonus-damage effects. Each cast takes the skill's measured recovery time (RT) from the sheet, so the rotation moves on as soon as you can act again, and skills flagged FIXED_COOLTIME ignore your cooldown cut.</details>`;

  const redraw = () => { const y = scrollY; drawSimResults(); scrollTo(0, y); };
  const toList = () => { $("#skillList").scrollIntoView({behavior: "smooth", block: "start"}); setTimeout(() => $("#sq")?.focus({preventScroll: true}), 350); };
  $$("#stbl th.s").forEach(th => { th.classList.toggle("sorted", th.dataset.s == SIM.sort); th.onclick = () => { SIM.sort = th.dataset.s; saveSim(); redraw(); }; });
  $$("[data-pick]").forEach(c => c.onclick = () => {
    const id = +c.dataset.pick;
    // a skill can sit in the rotation more than once (copies): + always adds one, − removes one
    if (loadout.length >= SIM_SLOTS) return; SIM.loadout = [...SIM.loadout, id];
    saveSim(); redraw();
  });
  $$("[data-unpick1]").forEach(c => c.onclick = () => { const id = +c.dataset.unpick1, at = SIM.loadout.lastIndexOf(id); if (at >= 0) SIM.loadout.splice(at, 1); saveSim(); redraw(); });
  // remove exactly the clicked slot (the n-th skill of this weapon type in SIM.loadout)
  $$("[data-unpick]").forEach(c => c.onclick = () => {
    let n = +c.dataset.unpick;
    const at = SIM.loadout.findIndex(id => SKBY[id] && SKBY[id].c == SIM.cat && n-- == 0);
    if (at >= 0) SIM.loadout.splice(at, 1);
    saveSim(); redraw(); });
  if ($("#toList")) $("#toList").onclick = toList;
  if ($("#toList2")) $("#toList2").onclick = toList;
  if ($("#useRot")) $("#useRot").onclick = () => { SIM.loadout = [...SIM.loadout.filter(id => SKBY[id]?.c != SIM.cat), ...rotIds.slice(0, SIM_SLOTS)]; saveSim(); redraw(); };
  if ($("#clearLoad")) $("#clearLoad").onclick = () => { SIM.loadout = SIM.loadout.filter(id => SKBY[id]?.c != SIM.cat); saveSim(); redraw(); };
  if ($("#sealDmg")) $("#sealDmg").onchange = e => { SIM.sealDmg = e.target.checked; saveSim(); redraw(); };
  $$("[data-rotv]").forEach(b => b.onclick = () => { SIM.rotView = b.dataset.rotv; saveSim(); redraw(); });
  $("#sq").oninput = e => { SIM.q = e.target.value; saveSim(); clearTimeout(drawSimResults.t); drawSimResults.t = setTimeout(() => { redraw(); const i = $("#sq"); i.focus({preventScroll: true}); i.setSelectionRange(i.value.length, i.value.length); }, 250); };
  $("#sougi").onchange = e => { SIM.ougi = +e.target.value; saveSim(); redraw(); };
  $("#selem").onchange = e => { SIM.elem = +e.target.value; saveSim(); redraw(); };
  $("#sfiller").onchange = e => { SIM.filler = +e.target.value; saveSim(); redraw(); };
  $("#smeas").onchange = e => { SIM.measuredOnly = e.target.checked; saveSim(); redraw(); };
  // the cap also shows in the build card, so it re-renders the whole page
  $$("[data-lcap]").forEach(x => x.onclick = () => { LAB.cap = +x.dataset.lcap; saveLab(); simRedraw(); });
  $$("[data-latk]").forEach(x => x.onclick = () => { LAB.atkMode = x.dataset.latk; saveLab(); redraw(); });
  $("#lsweet").onchange = e => { LAB.sweet = e.target.checked; saveLab(); redraw(); };
  $("#ldecay").onchange = e => { LAB.decay = e.target.checked; saveLab(); redraw(); };
  $("#lrear").onchange = e => { LAB.rear = Math.max(0, Math.min(400, +e.target.value || 0)); saveLab(); redraw(); };
  if ($("#stepsBox")) $("#stepsBox").ontoggle = e => { SIM.stepsOpen = e.target.open; saveSim(); };
  if ($("#stepSel")) $("#stepSel").onchange = e => { SIM.stepSel = +e.target.value; SIM.stepHit = 0; saveSim(); redraw(); };
  if ($("#stepHit")) $("#stepHit").onchange = e => { SIM.stepHit = +e.target.value; saveSim(); redraw(); };
}

const ROT_POL_TEXT = {cap:"damage-limit ougi first, then the best damage per second", dps:"best damage per second of animation first", dmg:"biggest hit first",
  cd:"longest cooldown first", nocap:"without the damage-limit ougi"};
function rotationView(party, colorOf){
  const solo = party.solo, two = party.share > 1, rot = two && SIM.rotView == "solo" ? solo : party;
  const col = s => s.filler ? "var(--faint)" : colorOf.get(s.sk.id) || "#777";
  const total = rot.timeline.reduce((a, x) => a + x.d, 0) || 1;
  const ticks = [0, .25, .5, .75, 1].map(f => `<span style="left:${f * 100}%">${fmtS(total * f)}</span>`).join("");
  const rows = rot.sks.slice().sort((a, b) => b.dmg - a.dmg);
  const share = s => s.dmg / Math.max(rot.dealt, 1) * 100;
  const kt = r => r.time != null ? fmtS(r.time) : "> " + fmtS(r.limit);
  const kpi = (r, id, label, tip) => two ? `<button class="sim-kpi sim-kpib ${rot === r ? "main" : ""}" data-rotv="${id}" aria-pressed="${rot === r}" title="${tip}. Click to see this fight below."><span>${label}</span><b>${kt(r)}</b></button>`
    : `<div class="sim-kpi main"><span class="tip" title="${tip}">${label}</span><b>${kt(r)}</b></div>`;
  const unused = rot.sks.filter(s => !s.filler && !s.casts).length;
  return `<div class="sim-kpis">
      ${kpi(party, "party", `Kill time · party of ${party.share}`, `Boss HP split between ${party.share} players, each dealing your DPS`)}
      ${two ? kpi(solo, "solo", "Kill time · solo", "Only you hitting the full boss HP") : ""}
      <div class="sim-kpi"><span>Average DPS</span><b>${fmtM(rot.dps)}</b></div>
      <div class="sim-kpi ${rot.idle > 0.5 ? "warn" : ""}"><span class="tip" title="Time spent waiting because everything was on cooldown (pick a filler to use basic attacks instead)">Idle</span><b>${fmtS(rot.idle)}</b></div>
    </div>
    <div class="sim-tl"><div class="tl" role="img" aria-label="Fight timeline">${rot.timeline.slice(0, 400).map(x => `<i style="width:${(x.d / total * 100).toFixed(3)}%;background:${x.idle ? "transparent" : col(rot.sks.find(s => s.sk.id == x.sk.id) || {sk: x.sk})}" title="${x.idle ? "waiting" : esc(x.sk.n)} @ ${x.t.toFixed(1)}s"></i>`).join("")}</div>
      <div class="sim-ticks">${ticks}</div></div>
    <div class="sx-sub">${two ? (rot === party ? `Party of ${party.share}: you deal 1/${party.share} of the boss HP (${fmtM(party.hp0)})` : `Solo: you deal all of the boss HP (${fmtM(solo.hp0)})`) : `Solo: you deal all of the boss HP (${fmtM(rot.hp0)})`}</div>
    ${unused ? `<div class="sx-note">${unused} skill${unused > 1 ? "s were" : " was"} never cast: the boss died before ${unused > 1 ? "they were" : "it was"} needed${two && rot === party ? ". Open the solo fight to see the whole rotation" : ""}.</div>` : ""}
    <table class="sim-share"><thead><tr><th>Skill</th><th class="r">Casts</th><th>Share of damage</th><th class="r">Damage</th></tr></thead><tbody>
      ${rows.map(s => `<tr><td><i class="dot" style="background:${col(s)}"></i>${esc(s.sk.n)}${s.filler ? ` <span class="mute">(filler ≈)</span>` : ""}</td>
        <td class="r num">${s.filler ? fmtS(s.casts * s.r.castT) : s.casts + "×"}</td>
        <td><div class="sharebar"><i style="width:${share(s).toFixed(1)}%;background:${col(s)}"></i></div><span class="num">${share(s).toFixed(0)}%</span></td>
        <td class="r num">${fmtM(s.dmg)}</td></tr>`).join("")}
    </tbody></table>
    <div class="hint">The fight is simulated with several cast orders and the fastest kill is shown (${esc(ROT_POL_TEXT[rot.pol] || "")}). Timing as in Rotation DPS: the next action starts after a skill's RT, and its damage lands over its T. Skill chain: every skill after another skill takes half its RT, T and CBT; the first cast of the fight is full, and basic combos (cast only while everything is on cooldown) break the chain. The kill time is when the landed damage reaches the boss HP.${rot.hasBuff ? ` A damage-limit ougi raises the cap for its duration (active ${fmtS(rot.buffTime)} of the fight).` : ""}</div>`;
}
