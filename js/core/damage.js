"use strict";
/* OnigiriDex — damage engine ported from the game + rotation simulation */
// ---------------------------------------------------------------- damage engine (ported from the game: DamageCalculator / StageCharaModel)
function atten(atk, def){ if (atk <= 0) return 0; const r = def / atk; return Math.max(0.3263 * Math.pow(0.55, r) + (Math.atan(3.8 - r * 4.5) + Math.PI/2) / 6.5 + 0.23, 0.45); }
// StageCharaModel.cutAttackPower: attack cut + multi-hit cut (count = hits already landed by this skill use)
function cutAttack(val, atkCut, mhc, mhcr, count){
  val -= atkCut; if (val < 10) return 10;
  if (mhc <= 0 || mhcr <= 0 || count <= 0) return val;
  const v2 = val / (count * (mhc * 0.01) + 1.0);
  const w = Math.min(Math.max(mhcr * 0.01, 0), 1);
  return Math.floor(val + (v2 - val) * w);
}
// ---- Covenant (聖約) monsters: DamageCalculator.calcCovenantDamage, applied after crit and before the damage cap
const PHYS_ATTRS = [0, 1, 2];   // Slash, Strike, Pierce
function covMul(def){            // multiplier for one elemental attribute by the monster's resistance
  if (def >= 100) return 0; if (def >= 90) return 0.1; if (def >= 60) return 0.1 + (90 - def) * 0.03;
  if (def >= 40) return 1.3 + (50 - def) * 0.02; if (def >= -20) return 1.7 + (30 - def) * 0.01;
  if (def >= -60) return 2.25 + (-30 - def) * 0.005; return 2.425 + (-70 - def) * 0.0025;
}
// whole-hit factor for a skill's attribute list [[attr, ratio%], ...]
function covenantFactor(attrs, res){
  const elems = attrs.filter(([a]) => !PHYS_ATTRS.includes(a) && (res[a] || 0) < 100).length;
  if (elems <= 1) return 0.1;     // one (or no) usable element: only 10%
  let f = 0;
  for (const [a, ratio] of attrs){
    const def = res[a] || 0; if (def >= 100) continue;
    const r = PHYS_ATTRS.includes(a) ? (Math.min(10, Math.max(-10, 0.002 * (ratio - def))) + 20) * 0.01 : covMul(def);
    f += ratio / 100 * r;
  }
  return f;
}
function targetStats(){
  if (SIM._pa) SIM._pa = null;   // party ATK buffs only count where the Boss Simulator sets them again (partyTarget)
  const t = SIM.tgt;
  if (t.t == "enemy"){
    const e = E[t.eid]; const v = e?.v[t.vname];
    if (v){
      const d = t.did != null ? DUNBY[t.did] : null, L = d && t.diff != null ? d.L[t.diff] : null;
      const fix = {}; (L?.rules || []).forEach(o => { if (o.p == "SecondaryStatusFixed") fix[o.statusType] = o.fixedValue; });
      const sub = d ? `${d.n} · ${DIFFS[t.diff]} · Lv ${v[0]}` : `${describeVar(t.vname, t.eid)} · Lv ${v[0]}`;
      return {name:e.n, sub, hp:v[1], def:Math.min(v[3], 65535), defRaw:v[3], res:v[5], cov:!!v[18], wcut:v[19]||null, decay:v[20]||null, decayBda:!!v[21], cav:v[14]||0, atkCut:v[15]||0, mhc:v[16]||0, crc:v[17]||0, phases:v[10], eid:t.eid, vname:t.vname,
        did:t.did, diff:t.diff, fix, rules:L?.rules || [], timeLimit:L ? (L.tl || d.tl || 0) : 0};
    }
  }
  const d = SIM.dummy;
  return {name:"Test dummy", sub:"Custom target", hp:+d.hp||1, def:+d.def||0, res:Array(13).fill(+d.res||0), cav:+d.cav||0, atkCut:0, mhc:+d.mhc||0, crc:+d.crc||0, dummy:true};
}
function skillRates(sk){ return sk.x?.rates?.length ? sk.x.rates : null; }
// OLD Dex formula (kept only for the Damage Lab comparison): max ATK, crit multiplied, no body size / decay / weapon cut
function calcSkillLegacy(sk, tg, b, capBuff){
  const measured = skillRates(sk);
  const rates = measured || [1];
  const FB = b.useBuild && b.fromBuild && b.cat == sk.c ? b.fromBuild : null;
  const sf = FB && FB.sfRank ? (FB.sfRank[sk.r] || 0) : (+b.sf || 0);
  const power = (b.lvMax ? sk.p1 : sk.p0) / 100 * (1 + Math.min(sf, META.skillPowerMax||500) / 100);
  const cap = 9999999 + (FB ? FB.extraCap || 0 : 0) + (capBuff != null ? capBuff : capBuffSum(capList(b)));
  const dexCrit = FB ? FB.dexCrit || 0 : 0;
  // attribute mix (DamageCalculator._calcDamage)
  let mix = 0, allImmune = true;
  for (const [a, ratio] of sk.a){
    const def = tg.res[a] || 0; if (def < 100) allImmune = false;
    mix += ratio / 100 * Math.max(1 + (+b.el[a]||0) / 100, 0.1) * Math.max(1 - def / 100, 0.005);
  }
  if (allImmune) mix = 0;
  const covF = tg.cov ? covenantFactor(sk.a, tg.res) : 1;
  // critical (DamageCalculator.checkCriticalHit + crit cut)
  const FX = tg.fix || {};
  const cri = Math.min(1, Math.max(0, (FX[12] != null ? FX[12] : (+b.cri||0)) / 100 * (1 - (tg.cav||0) / 100)));
  const crd = FX[13] != null ? FX[13] : (+b.crd || 170);
  const critF = (crd - Math.floor((crd - 100) * (tg.crc||0) * 0.01)) / 100;
  const atk = +b.atk || 0;
  const hits = [];
  let total = 0;
  const bonusOnHit = d => { let x = 0; if (FB && FB.onHit) for (const h of FB.onHit) x += h.proc / 100 * Math.min(Math.max(d * h.rate * 0.01 * h.value, 100), h.limit); return x; };
  rates.forEach((hr, i) => {
    const a = cutAttack(atk, tg.atkCut||0, tg.mhc||0, sk.mh ?? 50, i);
    const att = atten(a, tg.def);
    const base = Math.floor(a * att) * hr * power * mix;
    // critical hits add the DEX bonus to the attack before the cuts (StageCharaModel dexcarryupdamage)
    const ac = cutAttack(atk + dexCrit, tg.atkCut||0, tg.mhc||0, sk.mh ?? 50, i);
    const baseC = Math.floor(ac * atten(ac, tg.def)) * hr * power * mix;
    let nc = Math.min(base * covF, cap), cr = Math.min(baseC * critF * covF, cap);
    nc += bonusOnHit(nc); cr += bonusOnHit(cr);   // on-hit bonus damage works on Covenant monsters too (checked in game by ikzki)
    let dmg = cri * cr + (1 - cri) * nc;
    if (b.bdaP && b.bdaL) dmg += (+b.bdaP / 100) * Math.min(dmg, +b.bdaL);
    hits.push({rate:hr, atk:a, att, dmg});
    total += dmg;
  });
  // "Damage against <monster>" bonuses from the planner build
  const vsRate = FB && FB.vsCard && tg.eid != null ? FB.vsCard.filter(v => v.eids.includes(+tg.eid)).reduce((a, v) => a + v.rate, 0) : 0;
  if (vsRate){ total *= 1 + vsRate / 100; hits.forEach(h => h.dmg *= 1 + vsRate / 100); }
  // time until you can act again: the sheet's measured RT (recovery time) when there is one, else the full animation
  const rt = sk.x?.rot?.rt || null, time = rt || sk.x?.time || null;
  // FIXED_COOLTIME skills ignore cooldown cut (ikzki)
  const cd = (sk.ct / 1000) * (sk.x?.rot?.fc ? 1 : 1 - Math.min(+b.cdc||0, 95) / 100);
  const castT = time || +SIM.defaultTime || 1.5;
  return {total, hits, measured:!!measured, time, rt:!!rt, castT, cd, mix, covF, critF, cri, power, sf, vsRate,
    burst: total / castT, sustained: total / Math.max(castT, cd), casts: total > 0 ? Math.ceil(tg.hp / total) : Infinity};
}
// greedy rotation: always cast the ready skill with the best damage per second of cast time
// basic combos of a weapon category (b=1, no cooldown) - used as filler between skills
function basicSkills(cat){ return SKILLS.filter(s => s.c == cat && s.b).sort((x, y) => x.id - y.id); }
function simFiller(b){
  const list = basicSkills(b.cat); if (!list.length || b.filler === 0) return null;
  return list.find(s => s.id == b.filler) || list[0];
}
// players sharing the boss: explicit setting, else the party size encoded in the variation name (..._diff_party)
function simPlayers(tg, b){
  if (+b.players > 0) return Math.min(+b.players, 5);
  const m = /_(\d)$/.exec(tg.vname || ""); return m ? Math.max(1, +m[1]) : 1;
}
// expected damage of one cast: the server-order engine (validated in game, Dec 2026) with the Damage Lab options
function calcSkill(sk, tg, b, capBuff){ return calcSkillServer(sk, tg, b, capBuff, typeof LAB != "undefined" ? LAB : null); }
// Cast order: several policies are simulated and the fastest kill wins (a cap-buff ougi first, best damage per
// second of animation, biggest hit, longest cooldown first, or never casting the cap-buff ougi).
const ROT_POLICIES = ["cap", "dps", "dmg", "cd", "nocap"];
function simulateRotation(ids, tg, b, limit=3600, share=1, calc=calcSkill){
  const hasCap = ids.some(id => SKBY[id]?.dl);
  let best = null;
  for (const pol of ROT_POLICIES){
    if ((pol == "cap" || pol == "nocap") && !hasCap) continue;
    const r = simRotOnce(ids, tg, b, limit, share, calc, pol); if (!r) continue;
    const better = !best || (r.time != null && (best.time == null || r.time < best.time - 1e-9)) || (r.time == null && best.time == null && r.dealt > best.dealt);
    if (better) best = r;
  }
  return best;
}
function simRotOnce(ids, tg, b, limit, share, calc, pol){
  const always = capList(b), base = capBuffSum(always);
  const cache = new Map();
  const res = (sk, buff) => { const k = sk.id + ":" + buff; if (!cache.has(k)) cache.set(k, calc(sk, tg, b, buff)); return cache.get(k); };
  // seal skills (grant the "...の刻印" buff) only switch the weapon bonuses on: no damage or time unless asked
  const sks = ids.map(id => SKBY[id]).filter(sk => sk && (!sk.seal || b.sealDmg) && !(pol == "nocap" && sk.dl)).map(sk => ({sk, r:res(sk, base), ready:0, casts:0, dmg:0}));
  if (!sks.length) return null;
  const until = new Map(); let buffTime = 0;           // ougi id -> buff end time (only ougi not already counted as always-on)
  const curBuff = t => base + [...until.entries()].reduce((a, [id, u]) => a + (t < u ? capBuffOf(id) : 0), 0);
  const buffOff = sk => sk.dl && !always.includes(sk.id) && !(t0 => (until.get(sk.id) || -1) > t0)(curT);
  let curT = 0;
  const fsk = simFiller(b), fr = fsk ? calc(fsk, tg, b) : null;
  const fill = fsk && fr.total > 0 ? {sk:fsk, r:fr, casts:0, dmg:0, filler:true} : null;
  const hp0 = tg.hp / share;
  // Timing follows ikzki's Rotation DPS rules: RT = when the next action can start, T = how long the skill's damage
  // keeps landing (spread evenly over T). Skill chain: every skill after another skill takes half RT, T and CBT; only
  // the very first cast of the fight (and the first after a pause or basic combo) is full. Basic combos don't chain.
  const ev = [];   // damage events {s: start, d: duration, v: damage, o: owner}
  const landed = x => { let a = 0; for (const e of ev) a += e.d > 0 ? e.v * Math.min(1, Math.max(0, (x - e.s) / e.d)) : (x >= e.s ? e.v : 0); return a; };
  let t = 0, idle = 0, chained = false, sched = 0, done = 0, act = []; const timeline = [];
  const landedNow = x => {   // same as landed() for a time that only moves forward (finished events are summed once)
    act = act.filter(e => { if (e.s + e.d <= x){ done += e.v; return false; } return true; });
    return done + act.reduce((a, e) => a + (e.d > 0 ? e.v * Math.min(1, Math.max(0, (x - e.s) / e.d)) : (x >= e.s ? e.v : 0)), 0);
  };
  const push = e => { ev.push(e); act.push(e); };
  while (t < limit && landedNow(t) < hp0){
    const ready = sks.filter(s => s.ready <= t + 1e-9 && s.r.total > 0);
    if (!ready.length){
      const next = Math.min(...sks.filter(s => s.r.total > 0).map(s => s.ready));
      if (!isFinite(next)) break;
      if (sched >= hp0){ t = Math.max(t, Math.max(...ev.map(e => e.s + e.d))); break; }   // enough damage already on the way
      if (fill){ // basic attacks until the next skill comes back (damage pro-rated by time)
        const d = next - t, v = fill.r.total / fill.r.castT * d;
        push({s:t, d, v, o:fill}); sched += v; fill.casts += d / fill.r.castT;
        timeline.push({sk:fill.sk, t, d}); t = next; chained = false; continue;
      }
      idle += next - t; timeline.push({idle:true, t, d:next - t}); t = next; chained = false; continue;
    }
    curT = t; const cb = curBuff(t);
    ready.forEach(s => s.cur = res(s.sk, cb));
    // a cap-buff ougi that is ready and not already active goes first
    const score = s => pol == "dmg" ? s.cur.total : pol == "cd" ? s.cur.cd * 1e12 + s.cur.total : s.cur.total / s.cur.castT;
    ready.sort((x, y) => (pol == "cap" ? (buffOff(y.sk) ? 1 : 0) - (buffOff(x.sk) ? 1 : 0) : 0) || score(y) - score(x));
    const s = ready[0], rr = s.cur;
    const ch = chained ? 0.5 : 1, cbt = (s.sk.x?.rot?.cbt || 0) * ch, dt = rr.castT * ch;
    const T = Math.max(s.sk.x?.rot?.t || s.sk.x?.time || rr.castT, rr.castT) * ch;
    s.ready = t + cbt + rr.cd; s.casts++;
    push({s:t, d:T, v:rr.total, o:s}); sched += rr.total;
    timeline.push({sk:s.sk, t, d:dt, buffed: cb > base}); t += dt; chained = true;
    if (s.sk.dl && !always.includes(s.sk.id)){ until.set(s.sk.id, t + s.sk.dl[1] / 1000); buffTime += s.sk.dl[1] / 1000; }
  }
  // exact kill time: landed() is piecewise linear, so solve inside the segment where it crosses the boss HP
  let kill = null;
  if (landed(Math.max(t, ...ev.map(e => e.s + e.d))) >= hp0 - 1e-6){
    const pts = [...new Set(ev.flatMap(e => [e.s, e.s + e.d]))].sort((a, b) => a - b);
    let prev = 0, lp = 0;
    for (const x of pts){ const lx = landed(x); if (lx >= hp0 - 1e-6){ kill = lx > lp ? prev + (x - prev) * (hp0 - lp) / (lx - lp) : x; break; } prev = x; lp = lx; }
  }
  const end = kill != null ? kill : t;
  for (const e of ev) e.o.dmg += e.d > 0 ? e.v * Math.min(1, Math.max(0, (end - e.s) / e.d)) : (end >= e.s ? e.v : 0);
  const dealt = Math.min(hp0, landed(end));
  const tl = timeline.filter(x => x.t < end - 1e-9).map(x => x.t + x.d > end ? Object.assign({}, x, {d: end - x.t}) : x);
  const all = fill && fill.casts ? [...sks, fill] : sks;
  return {pol, time: kill, dealt, hp0, share, idle, sks:all, timeline:tl, limit, buffTime: Math.min(buffTime, end), hasBuff: sks.some(s => s.sk.dl), dps: dealt / Math.max(end, 0.001)};
}

// ---------------------------------------------------------------- server-order engine (Damage Lab)
// Follows StageCharaModel.checkAttackHit step by step:
// ATK roll (min..max) -> attack/multi-hit cut -> attenuation -> × skill power -> element mix ->
// ADDITIVE rate (1 + body size 10% + sweet spot 20% + rear + crit) -> boss damage decay ->
// weapon cut (per HP phase) -> Covenant -> cap -> on-hit / "vs monster" bonuses.
const LAB_SYS_SIZE = 0.10;   // weaponCategorySettings: every weapon is 110% against every body size
const LAB_SWEET = 0.20;      // systemSetting.effectiveDamageRate 1.2 (hit at the skill's proper distance)
function decayDamage(dmg, tab){
  if (!tab) return dmg;
  for (const [th, r] of tab) if (dmg > th) dmg = th + (dmg - th) * r;
  return dmg;
}
// Bonus damage (BDA) from gear, after the cap, in the server order (stageCharaModel): on crit -> on hit -> HP-scaled
// (full HP: base chance) -> from behind. Each group reads the hit plus the bonus that REALLY procced in the groups
// before it (totalDmg += attrDmg only on a proc), so the average walks every proc outcome, not the average bonus
// (that would feed a "partial proc" into the next min(..., limit) and inflate it). One effect adds
// min(max(hit x rate% x your element value, 100), limit). Only bosses whose decay is set with latestDecay=true
// (DamageDecayParameter(t, true)) also shrink it, with thresholds x0.1; the others leave bonus damage whole.
const BDA_ORDER = ["crit", "hit", "up", "down", "back"];
function bdaCalc(FB, d, crit, decay, rear){
  const lines = [];
  if (!FB || !FB.onHit || !FB.onHit.length) return {d, add:0, lines};
  const dec = decay ? decay.map(([t, r]) => [t * 0.1, r]) : null;
  const one = (h, base) => { const raw = Math.min(Math.max(base * h.rate * 0.01 * h.value, 100), h.limit); return [raw, dec ? decayDamage(raw, dec) : raw]; };
  let st = [[d, 1]];   // possible totals so far: [damage, probability]
  for (const k of BDA_ORDER){
    const hs = FB.onHit.filter(h => (h.k || "hit") == k); if (!hs.length) continue;
    const on = k == "crit" ? crit : k == "back" ? !!rear : true;
    const ps = hs.map(h => k == "crit" ? 1 : bdaProc(h, FB.hpPct) / 100);
    const eb = st.reduce((a, [v, q]) => a + v * q, 0);
    hs.forEach((h, j) => {   // per effect: averages over the earlier outcomes
      let raw = 0, full = 0; for (const [v, q] of st){ const [r, f] = one(h, v); raw += r * q; full += f * q; }
      lines.push({h, k, base:eb, raw, full, avg: on ? ps[j] * full : 0, on, p:ps[j], spread: st.length > 1});
    });
    if (!on) continue;
    const nx = new Map();
    for (const [v, q] of st){
      const adds = hs.map(h => one(h, v)[1]);
      for (let m = 0; m < 1 << hs.length; m++){
        let pr = q, add = 0;
        for (let j = 0; j < hs.length; j++){ if (m >> j & 1){ pr *= ps[j]; add += adds[j]; } else pr *= 1 - ps[j]; }
        if (pr <= 0) continue;
        const key = v + add; nx.set(key, (nx.get(key) || 0) + pr);
      }
    }
    st = [...nx];
    if (st.length > 4096){ const b = new Map(); for (const [v, q] of st){ const kk = Math.round(v / 1000) * 1000; b.set(kk, (b.get(kk) || 0) + q); } st = [...b]; }
  }
  const tot = st.reduce((a, [v, q]) => a + v * q, 0);
  return {d:tot, add:tot - d, lines};
}
// chance % of one BDA effect at the build's HP (server: lost = 100 - int(hp%), min 1% hp; steps of procPer)
function bdaProc(h, hpPct){
  const k = h.k || "hit"; if (k != "up" && k != "down") return Math.min(100, Math.max(0, h.proc));
  let hp = hpPct == null ? 100 : +hpPct; hp = hp < 1 ? 1 : Math.floor(hp);
  const steps = Math.floor((100 - hp) / (h.procPer || 1));
  return Math.min(100, Math.max(0, k == "up" ? h.proc + (h.procUp || 0) * steps : h.proc - (h.procDown || 0) * steps));
}
// atk samples across the roll: the curve is not linear (attenuation, decay, cap), so average real rolls
function labAtkSamples(lo, hi, mode){
  if (mode == "max" || hi <= lo) return [hi];
  if (mode == "min") return [lo];
  const n = 9; return Array.from({length:n}, (_, i) => lo + (hi - lo) * i / (n - 1));
}
function calcSkillServer(sk, tg, b, capBuff, L){
  L = L || {};
  // support partner element change (ENCHANT): the first attribute of the skill that matches becomes the new one
  if (b._pa && b._pa.conv){ const c = b._pa.conv, i = sk.a.findIndex(([a]) => a == c.r); if (i >= 0){ const a2 = sk.a.map(x => x.slice()); a2[i][0] = c.w; sk = Object.assign({}, sk, {a: a2}); } }
  const measured = skillRates(sk);
  const rates = measured || [1];
  const FB = b.useBuild && b.fromBuild && b.cat == sk.c ? b.fromBuild : null;
  const sf = FB && FB.sfRank ? (FB.sfRank[sk.r] || 0) : (+b.sf || 0);
  const power = (b.lvMax ? sk.p1 : sk.p0) / 100 * (1 + Math.min(sf, META.skillPowerMax||500) / 100);
  const cap = (L.cap || MAX_DMG) + (FB ? FB.extraCap || 0 : 0) + (capBuff != null ? capBuff : capBuffSum(capList(b)));
  const dexCrit = FB ? FB.dexCrit || 0 : 0;
  let mix = 0, allImmune = true;
  for (const [a, ratio] of sk.a){
    const def = tg.res[a] || 0; if (def < 100) allImmune = false;
    mix += ratio / 100 * Math.max(1 + ((+b.el[a]||0) + (b._pa && b._pa.el ? b._pa.el[a] || 0 : 0)) / 100, 0.1) * Math.max(1 - def / 100, 0.005);
  }
  if (allImmune) mix = 0;
  const covF = tg.cov ? covenantFactor(sk.a, tg.res) : 1;
  const FX = tg.fix || {};
  const cri = Math.min(1, Math.max(0, (FX[12] != null ? FX[12] : (+b.cri||0)) / 100 * (1 - (tg.cav||0) / 100)));
  const crd = FX[13] != null ? FX[13] : (+b.crd || 170);
  const critF = (crd - Math.floor((crd - 100) * (tg.crc||0) * 0.01)) / 100;
  const baseRate = 1 + LAB_SYS_SIZE + (L.sweet ? LAB_SWEET : 0) + (+L.rear || 0) / 100;
  const rateN = baseRate, rateC = baseRate + critF - 1;
  let hiAtk = FB && FB.maxAtk ? FB.maxAtk : +b.atk || 0, loAtk = FB && FB.minAtk ? FB.minAtk : hiAtk;
  if (b._pa){ const pa = x => Math.floor(x * (1 + b._pa.mul / 100) + b._pa.add); hiAtk = pa(hiAtk); loAtk = pa(loAtk); }   // party ATK buffs (Boss Simulator)
  const samples = labAtkSamples(loAtk, hiAtk, L.atkMode || "avg");
  const decay = L.decay !== false ? tg.decay : null;
  const tdef = FB && FB.defIgnore ? 0 : tg.def;   // DEFENSE_IGNORE from gear (stageCharaModel: pDef = mDef = 0)
  const wc = tg.wcut ? (tg.wcut[Math.min(L.phase || 0, tg.wcut.length - 1)] || [])[sk.c] || 0 : 0;
  const after = d => {                  // decay -> weapon cut -> covenant -> cap
    const pre = d;
    d = decayDamage(d, decay);
    const lostDecay = pre - d;
    if (wc >= 100) d = 0; else if (wc > 0) d -= d / 100 * wc;
    d *= covF;
    const capped = d > cap;
    return {d: Math.min(d, cap), pre, lostDecay, capped};
  };
  const bonusOnHit = d => { let x = 0; if (FB && FB.onHit) for (const h of FB.onHit) x += h.proc / 100 * Math.min(Math.max(d * h.rate * 0.01 * h.value, 100), h.limit); return x; };
  const hits = []; let total = 0, rawTotal = 0, decayLost = 0, decayHits = 0, capHits = 0;
  rates.forEach((hr, i) => {
    let nc = 0, cr = 0, rawN = 0, rawC = 0, lost = 0, capN = 0, capC = 0, decN = 0, decC = 0;
    for (const s of samples){
      const a = cutAttack(s, tg.atkCut||0, tg.mhc||0, sk.mh ?? 50, i);
      const ac = cutAttack(s + dexCrit, tg.atkCut||0, tg.mhc||0, sk.mh ?? 50, i);
      const n0 = Math.floor(Math.floor(a * atten(a, tdef)) * hr * power * mix * rateN);
      const c0 = Math.floor(Math.floor(ac * atten(ac, tdef)) * hr * power * mix * rateC);
      const N = after(n0), C = after(c0);
      nc += N.d; cr += C.d; rawN += n0; rawC += c0;
      lost += (1 - cri) * N.lostDecay + cri * C.lostDecay;
      if (N.lostDecay > 0) decN++; if (C.lostDecay > 0) decC++;
      if (N.capped) capN++; if (C.capped) capC++;
    }
    const k = samples.length; nc /= k; cr /= k; rawN /= k; rawC /= k; lost /= k;
    const bdec = tg.decayBda ? decay : null;
    nc = bdaCalc(FB, nc, false, bdec, L.rear).d; cr = bdaCalc(FB, cr, true, bdec, L.rear).d;   // Covenant monsters get it too (checked in game)
    let dmg = cri * cr + (1 - cri) * nc;
    if (b.bdaP && b.bdaL) dmg += (+b.bdaP / 100) * Math.min(dmg, +b.bdaL);
    const decayShare = (1 - cri) * decN / k + cri * decC / k, capShare = (1 - cri) * capN / k + cri * capC / k;
    hits.push({rate:hr, nc, cr, rawN, rawC, dmg, lost, decayShare, capShare});
    total += dmg; rawTotal += cri * rawC + (1 - cri) * rawN; decayLost += lost;
    if (decayShare > 0) decayHits++; if (capShare > 0) capHits++;
  });
  const vsRate = FB && FB.vsCard && tg.eid != null ? FB.vsCard.filter(v => v.eids.includes(+tg.eid)).reduce((a, v) => a + v.rate, 0) : 0;
  if (vsRate){ total *= 1 + vsRate / 100; hits.forEach(h => h.dmg *= 1 + vsRate / 100); }
  const rt = sk.x?.rot?.rt || null, time = rt || sk.x?.time || null;
  const cd = (sk.ct / 1000) * (sk.x?.rot?.fc ? 1 : 1 - Math.min(+b.cdc||0, 95) / 100);
  const castT = time || +SIM.defaultTime || 1.5;
  return {total, hits, measured:!!measured, time, rt:!!rt, castT, cd, mix, covF, critF, cri, power, sf, vsRate,
    rateN, rateC, wc, cap, decayLost, decayHits, capHits, rawTotal, loAtk, hiAtk,
    burst: total / castT, sustained: total / Math.max(castT, cd), casts: total > 0 ? Math.ceil(tg.hp / total) : Infinity};
}
