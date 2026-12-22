"use strict";
/* OnigiriDex — Build Planner: "Support" tab. Heal / buff / debuff / revive numbers for your build.
   Server formulas (lib/src/setting/AttackEffect.nut, stage/stageCharaModel.nut):
   - heal  (HPHealSkillEffect.getHealHp): P = skill power x Skill Force rate; heal = P + P*atan((ATK - basePower) * 0.25 / P),
            ATK rolled between min and max, x MND rate (1 below baseMnd: 0.6, 0.5 ... 0.1), x Healing/100, at least 10
   - buff  (StatusModifierEffect.calcChangeValue, only when basePower is set): ATK / P.DEF / M.DEF buff = v + (max ATK - basePower)/8,
            debuff = v + (max ATK - basePower)/10 (min 10), speeds = v + 10*(max ATK - basePower)/9999; a tier whose baseMnd you
            miss by 1-4 lands 40% of the time, by 5-9 80%, by 10+ never (checkHitEffect)
   - revive (ResurrectionEffect): HP = hpValue + (max ATK - basePower)/4, success 60% + (MND - 10)/3 (max 90% at MND 99) */

const SUP_STAT = {hp:0, sp:1, atk:2, pDef:3, pAtkSpd:4, mDef:7, mAtkSpd:8, cure:11, cri:12, criDmg:13, backAtk:15, ctCutPer:18, spCutPer:19,
  runSpd:20, fire:21, ice:22, elec:23, dark:24, water:25, earth:26, wind:27, holy:28, slash:31, strike:32, pierce:33};
const SUP_WPN = {sword:0, swordL:1, swordW:2, spear:3, axe:4, bow:5, staff:6, wand:7};
const SUP_TG = {SELF:"Self", PARTNER:"Ally", DEAD_PARTNER:"Fallen ally", ENEMY:"Enemy"};
const SUP_MND_RATE = [1, .6, .5, .4, .3, .2, .16, .13, .12, .11];   // heal x rate when MND is 0..9+ below baseMnd

function supStatName(e){
  if (e.m == "wpn") return `${CATS[SUP_WPN[e.s]] || e.s} power`;
  const i = SUP_STAT[e.s];
  return i != null ? SEC_NAMES[i] : e.s;
}
// chance that an effect with baseMnd lands (checkHitEffect)
function supMndChance(need, mnd){
  if (!need) return 1;
  const d = mnd - need;
  return d >= 0 ? 1 : d <= -10 ? 0 : d <= -5 ? .8 : .4;
}
function supHeal(sk, e, st){
  const P = sk.p1 * st.sfRate(sk.r);
  if (!e.bp) return {avg: P * 100, lo: P * 100, hi: P * 100};
  const one = atk => Math.max(10, (P + P * Math.atan((atk - e.bp) * 0.25 / P)) * st.mndRate(e.mnd) * st.cure);
  let sum = 0; const n = 9;
  for (let i = 0; i < n; i++) sum += one(st.minAtk + (st.maxAtk - st.minAtk) * i / (n - 1));
  return {avg: sum / n, lo: one(st.minAtk), hi: one(st.maxAtk)};
}
function supBuffValue(e, st){
  const neg = e.v < 0, v = Math.abs(e.v);
  if (!e.bp || e.m != "add") return e.v;
  const pw = st.maxAtk - e.bp;
  let r = v;
  if (["atk", "pDef", "mDef"].includes(e.s)){
    if (!neg){ r = v + pw / 8; if (e.lv && st.lv < e.lv) r *= st.lv / e.lv; r = Math.max(r, 10); }
    else r = Math.max(v + pw / 10, 10);
  } else if (["pAtkSpd", "mAtkSpd", "runSpd"].includes(e.s)) r = Math.max(v + 10 * pw / 9999, 10);
  r = Math.trunc(r);
  return neg ? -r : r;
}
// group buff tiers of the same stat (the game skips tiers you don't reach); best reachable tier + the next one up
function supBuffGroups(effs, st){
  const g = new Map();
  for (const e of effs){ const k = e.s + "|" + e.m + "|" + (e.v < 0 ? "-" : "+"); if (!g.has(k)) g.set(k, []); g.get(k).push(e); }
  return [...g.values()].map(tiers => {
    tiers.sort((a, b) => (a.mnd || 0) - (b.mnd || 0));
    const sure = tiers.filter(e => supMndChance(e.mnd, st.mnd) == 1);
    const cur = sure[sure.length - 1] || null;
    const next = tiers.find(e => (e.mnd || 0) > st.mnd) || null;
    const maybe = next && supMndChance(next.mnd, st.mnd) > 0 ? next : null;
    return {cur, next, maybe, tiers};
  });
}
function supStats(r){
  const sf = r.skillPow[r.cat] || {};
  const mnd = r.total[3];
  return {
    mnd, lv: r.lv, minAtk: r.minAtk, maxAtk: r.maxAtk, cure: (r.sec[11] || 100) / 100, hp: r.sec[0], cdc: r.sec[18] || 0,
    sfRate: rank => 1 + Math.min(sf[rank] || 0, META.skillPowerMax || 500) / 100,
    mndRate: need => { if (!need || mnd >= need) return 1; return SUP_MND_RATE[Math.min(need - mnd, 9)]; },
  };
}
function supCd(sk, st){ return sk.ct / 1000 * (sk.x?.rot?.fc ? 1 : 1 - Math.min(st.cdc, 95) / 100); }
const supNum = v => Math.abs(v) >= 1e5 ? fmtM(v) : fmt(Math.round(v));
const supSec = ms => ms >= 60000 && ms % 60000 == 0 ? ms / 60000 + " min" : (ms / 1000).toFixed(ms % 1000 ? 1 : 0) + "s";

function supRow(sk, st, opts){
  const su = sk.su, cd = supCd(sk, st), lines = [];
  for (const e of su.e.filter(e => e.k == "heal")){
    const h = supHeal(sk, e, st), pen = st.mndRate(e.mnd);
    const spread = h.avg > 0 && (h.hi - h.lo) / h.avg > 0.02;
    lines.push(`<div class="su-l"><span class="su-k heal">Heal</span><b>${supNum(h.avg)} HP</b><span class="mute su-d">${(h.avg / st.hp * 100).toFixed(1)}% of your HP · ${supNum(h.avg / cd)} HP/s${spread ? ` · ${supNum(h.lo)}–${supNum(h.hi)} by ATK roll` : ""}</span>
      ${e.mnd && pen < 1 ? `<span class="su-m bad" title="Heal is multiplied by ${pen} when your MND is below ${e.mnd}">MND ${st.mnd}/${e.mnd} · ×${pen}</span>` : ""}</div>`);
  }
  for (const grp of supBuffGroups(su.e.filter(e => e.k == "buff"), st)){
    const any = grp.cur || grp.maybe || grp.tiers[0], neg = any.v < 0, pct = any.m != "add" || (SUP_STAT[any.s] != null && PCT_SEC.has(SUP_STAT[any.s]));
    const show = e => { const v = supBuffValue(e, st); return `${v > 0 ? "+" : "−"}${fmt(Math.abs(v))}${pct || e.m == "wpn" ? "%" : ""}`; };
    const tierTxt = grp.tiers.length > 1 ? `<span class="mute su-tiers">${grp.tiers.map(e => `<span class="${e == grp.cur ? "on" : ""}" title="${e.mnd ? "MND " + e.mnd : "no MND needed"}">${show(e)}${e.mnd ? ` @${e.mnd}` : ""}</span>`).join(" · ")}</span>` : "";
    const ch = grp.cur ? 1 : grp.maybe ? supMndChance(grp.maybe.mnd, st.mnd) : 0, use = grp.cur || grp.maybe;
    const prob = use && use.p != null && use.p < 100 ? ` · ${use.p}% chance` : "";
    lines.push(`<div class="su-l"><span class="su-k ${neg ? "debuff" : "buff"}">${neg ? "Debuff" : "Buff"}</span>${use ? `<b>${esc(supStatName(any))} ${show(use)}</b>` : `<b class="mute">${esc(supStatName(any))}</b>`}<span class="mute">${use && use.t ? ` · ${supSec(use.t)}` : ""}${prob}</span>
      ${!grp.cur && !grp.maybe ? `<span class="su-m bad">needs MND ${grp.tiers[0].mnd} (you have ${st.mnd})</span>` : !grp.cur ? `<span class="su-m bad" title="MND below ${grp.maybe.mnd}: the game rolls whether it lands">${Math.round(ch * 100)}% to land · MND ${st.mnd}/${grp.maybe.mnd}</span>`
        : grp.next ? `<span class="su-m" title="Next tier at MND ${grp.next.mnd}">MND ${grp.next.mnd} → ${show(grp.next)}</span>` : any.mnd ? `<span class="su-m ok">top tier</span>` : ""}
      ${tierTxt}</div>`);
  }
  for (const e of su.e.filter(e => e.k == "rez")){
    const hp = e.bp ? Math.max(Math.trunc((e.hp || 0) + (st.maxAtk - e.bp) / 4), 10) : e.hpr ? null : e.hp;
    const ch = st.mnd < 10 ? 60 : st.mnd >= 99 ? 90 : 60 + Math.floor((st.mnd - 10) / 3), land = supMndChance(e.mnd, st.mnd);
    lines.push(`<div class="su-l"><span class="su-k heal">Revive</span><b>${hp != null ? supNum(hp) + " HP" : e.hpr + "% HP"}</b><span class="mute">${e.sp ? ` · SP ${e.sp}%` : ""} · ${Math.round(ch * land)}% success</span>
      ${e.mnd ? `<span class="su-m ${land < 1 ? "bad" : ""}">MND ${st.mnd}/${e.mnd}</span>` : ""}</div>`);
  }
  for (const e of su.e.filter(e => e.k == "regen")){
    lines.push(`<div class="su-l"><span class="su-k heal">HP regen</span><b>+${fmt(e.h || 0)}</b><span class="mute"> every second${e.t ? ` for ${supSec(e.t)}` : ""}${e.self ? " (on you)" : ""}</span><span class="su-m" title="Raw value from the skill file; not checked in game yet">unconfirmed unit</span></div>`);
  }
  for (const e of su.e.filter(e => e.k == "spregen")){
    // server (AttackEffect SP_HEALING): heal + 10 x (max ATK - base ATK) / 9999 per tick, at least 2, kept as a whole number;
    // one tick every second. Checked in game: Meditation V at 80,801 max ATK = 15 + 79.8 -> +94 per second
    const per = Math.trunc(e.bp ? Math.max((e.h || 0) + 10 * (st.maxAtk - e.bp) / 9999, 2) : (e.h || 0));
    const ticks = e.t ? Math.floor(e.t / 1000) : 0, land = supMndChance(e.mnd, st.mnd);
    const n1 = v => { const r = Math.round(v * 10) / 10; return Number.isInteger(r) ? fmt(r) : r.toFixed(1); };
    lines.push(`<div class="su-l"><span class="su-k heal">SP regen</span><b>+${n1(per)} SP/s</b> <span class="mute su-d">${[ticks ? `${fmt(Math.round(per * ticks))} total over ${supSec(e.t)}` : "", e.bp && per - (e.h || 0) >= 1 ? `${fmt(e.h || 0)} base + ${n1(per - (e.h || 0))} from ATK` : ""].filter(Boolean).join(" · ")}${e.self ? " (on you)" : ""}</span>
      ${e.mnd && land < 1 ? `<span class="su-m bad">${Math.round(land * 100)}% to land · MND ${st.mnd}/${e.mnd}</span>` : ""}</div>`);
  }
  return `<div class="su-row"><div class="su-n"><a href="#/skill/${sk.id}">${esc(sk.n)}</a>${sk.o ? ` <span class="badge b-elite">OUGI</span>` : ""}${opts.n > 1 ? ` <span class="su-x" title="This skill is on your bar ${opts.n} times">×${opts.n}</span>` : ""}
      <div class="mute dm-sub">${SUP_TG[su.tg] || esc(su.tg)} · ${cd.toFixed(1)}s cooldown${opts.own ? "" : ` · rank ${sk.r}`}</div></div>
    <div class="su-fx">${lines.join("")}</div></div>`;
}

// a skill someone can really have: in ikzki's sheet, on a weapon, or its skill card drops / is sold somewhere.
// Higher ranks that only exist in the game files (Rapid Storm VII / IX…) fail all three.
let SK_KNOWN = null;
function skKnown(sk){
  if (!SK_KNOWN){
    SK_KNOWN = new Set(BDB.weapons.flatMap(w => [...(w.sk || []), ...(w.ek || [])]));
    for (const it of ITEMS) if (it[2] == 22) SK_KNOWN.add(it[3]);
  }
  return !!sk.x || SK_KNOWN.has(sk.id);
}
function buildSupportPanel(r){
  const W = BUILD.weapons[BUILD.active];
  if (!r.weapon) return `<div class="mute" style="padding:10px 2px">Pick a weapon first.</div>`;
  const st = supStats(r);
  // one row per skill; copies on the bar are counted, not repeated
  const ownN = new Map();
  for (const id of W ? [...(W.skills || []), ...(W.ougi || [])] : []){ const sk = SKBY[id]; if (sk && sk.su) ownN.set(sk, (ownN.get(sk) || 0) + 1); }
  const own = [...ownN.keys()];
  const ownIds = new Set(own.map(s => s.id));
  const showAll = !!UI.supAll;
  // other support skills of this weapon type: highest rank of each skill line (same name without the roman numeral)
  let others = [], unknown = [];
  const showUnk = !!UI.supUnk;
  if (showAll){
    const best = new Map(), bestU = new Map();
    for (const sk of SKILLS){
      if (sk.c != r.cat || !sk.su || ownIds.has(sk.id) || /^SA /.test(sk.n) || / - 0$/.test(sk.n)) continue;
      if (!sk.su.e.some(e => e.k != "buff" || e.v > 0 || sk.su.tg != "ENEMY")) continue;   // skip pure enemy slows/debuffs of damage skills
      const line = sk.n.replace(/\s*-\s*[IVX]+$/, ""), m = skKnown(sk) ? best : bestU;
      const cur = m.get(line); if (!cur || sk.r > cur.r || (sk.r == cur.r && sk.p1 > cur.p1)) m.set(line, sk);
    }
    // ranks with no known source: only the ones above the best known rank of their line
    for (const [line, sk] of bestU) if (!best.has(line) || best.get(line).r < sk.r) unknown.push(sk);
    const ord = (a, b) => (a.o - b.o) || (b.r - a.r) || a.n.localeCompare(b.n);
    others = [...best.values()].sort(ord); unknown.sort(ord);
  }
  const head = `<div class="su-stats">
      <span><i>MND</i><b>${st.mnd}</b></span><span><i>ATK</i><b>${fmt(st.minAtk)}–${fmt(st.maxAtk)}</b></span><span><i>Max HP</i><b>${fmt(st.hp)}</b></span><span><i>CT cut</i><b>${st.cdc}%</b></span>
      <label class="chk su-all"><input type="checkbox" id="supall" ${showAll ? "checked" : ""}> Every ${esc(CATS[r.cat])} support skill</label>
    </div>`;
  const tbl = list => `<div class="su-list">${list.map(sk => supRow(sk, st, {own: ownIds.has(sk.id), n: ownN.get(sk) || 1})).join("")}</div>`;
  return `${head}
    ${own.length ? tbl(own) : `<div class="mute" style="padding:10px 2px">None of the active weapon's skills heal, buff or revive.${showAll ? "" : " Tick the box above to see every one this weapon type has."}</div>`}
    ${showAll ? `<h4 class="su-h">Other ${esc(CATS[r.cat])} support skills <span class="count">${others.length}</span></h4>${others.length ? tbl(others) : `<div class="mute">None.</div>`}
      ${unknown.length ? `<label class="chk su-unk"><input type="checkbox" id="supunk" ${showUnk ? "checked" : ""}> Also show ${unknown.length} higher rank${unknown.length == 1 ? "" : "s"} with no known way to get ${unknown.length == 1 ? "it" : "them"} <span class="mute">(only in the game files, like Rapid Storm IX)</span></label>
        ${showUnk ? tbl(unknown) : ""}` : ""}` : ""}
    <div class="hint">Numbers use the game server's formulas with your MND, ATK, Skill Force and cooldown cut. Heals grow with ATK above the skill's base ATK, with diminishing returns. Buff tiers need MND: 1–4 short lands 40% of the time, 5–9 short 80%, 10+ short never.</div>`;
}
function bindSupportPanel(re){
  const c = $("#supall");
  if (c) c.onchange = () => { UI.supAll = c.checked; store("od2-bui", UI); re(); };
  const u = $("#supunk");
  if (u) u.onchange = () => { UI.supUnk = u.checked; store("od2-bui", UI); re(); };
}

// skill page: the raw effects (no build needed)
function supRawHtml(sk){
  const su = sk.su; if (!su) return "";
  const li = [];
  for (const e of su.e){
    const mnd = e.mnd ? ` · needs MND ${e.mnd}` : "", bp = e.bp ? ` · base ATK ${fmt(e.bp)}` : "";
    if (e.k == "heal") li.push(`<li><span class="su-k heal">Heal</span> grows with your ATK and Skill Force${bp}${mnd}</li>`);
    else if (e.k == "buff"){ const pct = e.m != "add" || (SUP_STAT[e.s] != null && PCT_SEC.has(SUP_STAT[e.s])) ? "%" : "";
      li.push(`<li><span class="su-k ${e.v < 0 ? "debuff" : "buff"}">${e.v < 0 ? "Debuff" : "Buff"}</span> ${esc(supStatName(e))} ${e.v > 0 ? "+" : "−"}${fmt(Math.abs(e.v))}${pct}${e.t ? ` · ${supSec(e.t)}` : ""}${e.p != null && e.p < 100 ? ` · ${e.p}% chance` : ""}${bp}${mnd}</li>`); }
    else if (e.k == "rez") li.push(`<li><span class="su-k heal">Revive</span> ${e.hp ? fmt(e.hp) + " HP" : e.hpr ? e.hpr + "% HP" : ""}${e.sp ? ` · SP ${e.sp}%` : ""}${bp}${mnd}</li>`);
    else li.push(`<li><span class="su-k heal">${e.k == "regen" ? "HP regen" : "SP regen"}</span> +${fmt(e.h || 0)} every second${e.t ? ` for ${supSec(e.t)}` : ""}</li>`);
  }
  return `<h2 style="margin-top:0">Support effects <span class="count">${SUP_TG[su.tg] || esc(su.tg)}</span></h2><ul class="su-raw">${li.join("")}</ul>
    <div class="note">See the numbers for your own build in Build Planner → Support. When an effect is listed more than once, the game uses the highest tier your MND reaches.</div>`;
}
