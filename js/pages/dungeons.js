"use strict";
/* OnigiriDex — dungeon list and dungeon page */
// ---------------------------------------------------------------- dungeons
function dungeonCard(d){
  const L0 = d.L.find(Boolean);
  const bosses = L0 ? [...new Set(L0.b)].map(b => E[b]?.n).filter(Boolean).slice(0, 2).join(", ") : "";
  return `<a class="dcard ${d.ev == 1 ? "past-ev" : ""}" href="#/dungeon/${d.id}"><div class="t">${esc(d.n)} ${d.ara ? `<span class="badge b-ara">ARAMITAMA</span>` : ""}${evBadge(d)}</div>
    <div class="jp">${esc(d.j)}</div>${bosses ? `<div class="boss">Boss · ${esc(bosses)}</div>` : ""}<div class="lvpills">${lvPills(d)}</div></a>`;
}
// limited event dungeons: 2 = the event is running now, 1 = not running (hidden unless S.showEv)
// the event each dungeon belongs to comes from the game's event flags (conf/event_flag.nut + event_run.nut)
const EVENTS = (D.meta && D.meta.events) || {};
const evName = d => d.evk && EVENTS[d.evk] ? EVENTS[d.evk][0] : "";
const evBadge = d => { const n = evName(d);
  return d.ev == 2 ? ` <span class="badge b-ev now" title="${esc(n ? n + " event" : "Limited event")}, running now">EVENT</span>`
    : d.ev == 1 ? ` <span class="badge b-ev" title="${esc(n ? n + " event" : "Limited event")}, not running now">PAST EVENT</span>` : ""; };
const evShown = d => S.showEv || d.ev != 1;
// endgame tab: groups matched on the Japanese name (stable across translations)
const ENDGAME = [
  {id:"purg", title:"Purgatorium", jp:"獄", sub:"The -Purgatorium- versions of the raid bosses: Gargoyles, Dragon Arks, Lucifer, Dullahan and Cursect Princess.", test: d => /-獄-$/.test(d.j)},
  {id:"lv150", title:"Lv 150+ raids", jp:"", sub:"The newest high-level dungeons.", test: d => /^狂乱の森 混迷$|^朧影鰐討伐$/.test(d.j)},
];
function viewEndgame(){
  setCrumbs([["Dungeons", "#/dungeons"], ["Endgame"]]);
  const groups = ENDGAME.map(g => ({...g, ds: DUN.filter(d => d.L.some(Boolean) && g.test(d)).sort((a, b) => a.id - b.id)})).filter(g => g.ds.length);
  app.innerHTML = `${ph({title:"Dungeons", sub:"Purgatorium and the newest high-level raids, in one place."})}
  ${dungeonTabs("endgame")}
  ${groups.map(g => `<section class="region endgame"><div class="region-h"><h2>${esc(g.title)}</h2>${g.jp ? `<span class="jp">${esc(g.jp)}</span>` : ""}<span class="count mute" style="font-size:12px">${g.ds.length} dungeons</span></div>
    <p class="mute endgame-sub">${esc(g.sub)}</p>
    <div class="grid">${g.ds.map(dungeonCard).join("")}</div></section>`).join("") || emptyState("No endgame dungeons found", "")}`;
}
const dungeonTabs = active => `<nav class="tabs dtabs-page"><a href="#/dungeons" class="${active == "all" ? "on" : ""}">All dungeons</a><a href="#/dungeons/schedule" class="${active == "schedule" ? "on" : ""}">Schedule</a><a href="#/dungeons/endgame" class="${active == "endgame" ? "on" : ""}">Endgame<span class="n">${DUN.filter(d => d.L.some(Boolean) && ENDGAME.some(g => g.test(d))).length}</span></a></nav>`;
function viewDungeons(sub){
  if (sub == "endgame") return viewEndgame();
  if (sub == "schedule") return viewSchedule();
  setCrumbs([["Dungeons"]]);
  const st = load("od2-dfilter", {q:"", ev:false, sort:"region", maxLv:"", evk:""});
  app.innerHTML = `${ph({title:"Dungeons", sub:"Grouped by the town or field where the entrance is, ordered by level."})}
  ${dungeonTabs("all")}
  <div class="toolbar">
    <input type="text" id="dq" placeholder="Filter by dungeon or region…" value="${esc(st.q)}">
    <label>Max level <input type="number" id="dlv" min="1" max="200" placeholder="any" value="${esc(st.maxLv)}" style="width:80px"></label>
    <label title="Limited event dungeons whose event is not running now"><input type="checkbox" id="dshowev" ${S.showEv ? "checked" : ""}> show past events</label>
    ${(() => { const ks = Object.keys(EVENTS).filter(k => DUN.some(d => d.evk == k && d.L.some(Boolean)));
      const opt = k => `<option value="${esc(k)}" ${st.evk == k ? "selected" : ""}>${esc(EVENTS[k][0])}${EVENTS[k][1] == 2 ? " (running)" : ""}</option>`;
      return ks.length ? `<label>Event <select id="devk"><option value="">Any</option>${ks.filter(k => EVENTS[k][1] == 2).map(opt).join("")}<optgroup label="Past events">${ks.filter(k => EVENTS[k][1] != 2).sort((a, b) => EVENTS[a][0].localeCompare(EVENTS[b][0], "en", {numeric: true})).map(opt).join("")}</optgroup></select></label>` : ""; })()}
    <label><input type="checkbox" id="dev" ${st.ev ? "checked" : ""}> include empty / test</label>
    <span class="sp"></span>
    <div class="seg" id="dsort"><button data-s="region" class="${st.sort=="region"?"on":""}">By region</button><button data-s="lv" class="${st.sort=="lv"?"on":""}">By level</button></div>
  </div>
  <div id="dlist"></div>`;
  const draw = () => {
    const q = st.q.trim().toLowerCase(), maxLv = +st.maxLv || 0;
    let list = DUN.filter(d => d.L.some(Boolean));
    if (!st.ev) list = list.filter(isPlayable);
    const evk = st.evk && EVENTS[st.evk] ? st.evk : "";
    if (evk) list = list.filter(d => d.evk == evk);   // one event picked: its dungeons, running or not
    const nPast = evk ? 0 : list.filter(d => !evShown(d)).length; if (!evk) list = list.filter(evShown);
    if (q) list = list.filter(d => (d.n + " " + d.j + " " + d.gn + " " + d.gj).toLowerCase().includes(q));
    if (maxLv) list = list.filter(d => d.L.some(L => L && L.lv > 0 && L.lv <= maxLv));
    const minLvOf = d => Math.min(...d.L.filter(L => L && L.lv > 0).map(L => L.lv), 9999);
    let html;
    if (st.sort == "lv"){
      list.sort((a, b) => minLvOf(a) - minLvOf(b));
      html = `<div class="grid">${list.map(dungeonCard).join("")}</div>`;
    } else {
      const OTHER = "Other / events / quests", EXPD = "Experience dungeons";
      const reg = new Map();
      list.forEach(d => { const k = d.gn ? d.gn : /Experience/i.test(d.n) || /体験/.test(d.j) ? EXPD : OTHER; (reg.get(k) || reg.set(k, []).get(k)).push(d); });
      const minLv = ds => Math.min(...ds.map(minLvOf));
      const rank = k => k == OTHER ? 2 : k == EXPD ? 1 : 0;
      const regs = [...reg.entries()].map(([k, ds]) => [k, ds.sort((a, b) => minLvOf(a) - minLvOf(b))]).sort((a, b) => rank(a[0]) - rank(b[0]) || minLv(a[1]) - minLv(b[1]));
      html = `<div class="dlayout"><nav class="regnav">${regs.map(([n, ds], i) => `<a href="#reg${i}" data-jump="reg${i}">${esc(n)}<span>${ds.length}</span></a>`).join("")}</nav>
        <div>${regs.map(([n, ds], i) => { const ml = minLv(ds); return `<section class="region" id="reg${i}"><div class="region-h"><h2>${esc(n)}</h2><span class="jp">${esc(ds[0].gn ? ds[0].gj : "")}</span><span class="count mute" style="font-size:12px">${ds.length} dungeons${ml < 9999 ? ` · from Lv ${ml}` : ""}</span></div>
          <div class="grid">${ds.map(dungeonCard).join("")}</div></section>`; }).join("")}</div></div>`;
    }
    $("#dlist").innerHTML = (nPast ? `<div class="note ev-note">${nPast} limited event dungeon${nPast > 1 ? "s are" : " is"} hidden because ${nPast > 1 ? "their events are" : "its event is"} not running now. <button type="button" class="linkbtn" id="dshowev2">Show them</button></div>` : "")
      + (list.length ? html : emptyState("No dungeons match", "Try another name or level."));
    $("#dshowev2")?.addEventListener("click", () => { S.showEv = true; saveS(); $("#dshowev").checked = true; draw(); });
    $$("[data-jump]").forEach(a => a.onclick = ev => { ev.preventDefault(); document.getElementById(a.dataset.jump)?.scrollIntoView({behavior:"smooth"}); });
    store("od2-dfilter", st);
  };
  $("#dq").oninput = e => { st.q = e.target.value; draw(); };
  $("#dlv").oninput = e => { st.maxLv = e.target.value; draw(); };
  $("#dev").onchange = e => { st.ev = e.target.checked; draw(); };
  $("#dshowev").onchange = e => { S.showEv = e.target.checked; saveS(); draw(); };
  if ($("#devk")) $("#devk").onchange = e => { st.evk = e.target.value; draw(); };
  $$("#dsort button").forEach(b => b.onclick = () => { st.sort = b.dataset.s; $$("#dsort button").forEach(x => x.classList.toggle("on", x == b)); draw(); });
  draw();
}

function viewDungeon(id, qs){
  const d = DUNBY[id]; if (!d) return notFound();
  let diff = S.diff; if (!d.L[diff]) diff = d.L.findIndex(Boolean);
  const L = d.L[diff];
  const fixed = L.fp > 0;
  const floors = dungeonFloors(d, diff, S.party);
  const tab = qs.get("tab") || "monsters";
  setCrumbs([["Dungeons", "#/dungeons"], [d.gn || "Other"], [d.n]]);
  remember(`#/dungeon/${id}`, d.n, "Dungeon");
  const allMons = floors.flatMap(fl => fl.mons);
  const kills = allMons.reduce((s, m) => s + (m.metal ? 0 : m.pops), 0);
  const boss = bossOf(d, diff);
  // drops per run
  const agg = new Map();
  floors.forEach(fl => fl.mons.forEach(m => {
    if (!m.drop) return; const tm = tableMap(m.v[9]); if (!tm) return;
    for (const [it, p] of tm){
      const cur = agg.get(it) || {it, p:0, exp:0, none:1, eid:m.eid, mobs:0, eids:new Set()};
      cur.eids.add(m.eid);
      cur.exp += (tm.exp.get(it) ?? p) * m.pops; cur.none *= Math.pow(1 - p, m.pops); cur.mobs += m.pops;
      if (p > cur.p){ cur.p = p; cur.eid = m.eid; }
      agg.set(it, cur);
    }
  }));
  // smallest party that can drop each item (monster versions change with party size)
  const minParty = new Map();
  if (!fixed) for (let pp = 5; pp >= 1; pp--) dungeonFloors(d, diff, pp).forEach(fl => fl.mons.forEach(m => { if (!m.drop) return; const tm = tableMap(m.v[9]); if (tm) for (const [it] of tm) minParty.set(it, pp); }));
  const drops = [...agg.values()].sort((a, b) => (ITEMS[b.it][4] - ITEMS[a.it][4]) || ((1 - b.none) - (1 - a.none)));
  const base = `#/dungeon/${id}`;
  let body = "";
  const dDrops = () => !drops.length ? `${commonDropsHtml()}<div class="note">Monsters here have no drop list of their own.${L.rr ? " What this dungeon gives comes from its clear rewards." : ""}</div>` : `${commonDropsHtml()}<div class="toolbar"><input type="text" id="dropq" placeholder="Filter drops…">${boostSel()}<span class="sp"></span><span class="mute" style="font-size:12px">≥1 per run = chance in one full clear (party of ${fixed ? L.fp : S.party})</span></div>
      <div class="wrap"><table class="tbl" id="droptbl"><thead><tr><th>Item</th><th>Type</th><th><span class="tip" title="Monsters that can drop it, with their enemy IDs (monsters sharing a name are different enemies)">Dropped by</span></th><th class="r"><span class="tip" title="Monsters in one full clear (party of ${fixed ? L.fp : S.party}) that can drop it">Mobs</span></th><th class="r"><span class="tip" title="Smallest party where it can drop (monster versions change with the party size)">Players</span></th><th class="r">Per kill</th><th class="r">≥1 per run</th><th class="r">Avg / run</th></tr></thead><tbody>
      ${drops.map(x => `<tr data-n="${esc((ITEMS[x.it][0] + " " + ITEMS[x.it][1]).toLowerCase())}"><td>${itemLink(x.it)}</td><td class="mute">${esc(KIND[ITEMS[x.it][2]] || "")}</td>
        <td>${enemyIdList([x.eid, ...[...x.eids].filter(e => e != x.eid)])}</td><td class="r num">${fmt(x.mobs)}</td><td class="r num">${fixed ? `<span class="mute" title="This difficulty always uses a party of ${L.fp}">${L.fp} (fixed)</span>` : minParty.has(x.it) ? (minParty.get(x.it) == 1 ? "1+" : `<b class="meh">${minParty.get(x.it)}+</b>`) : "—"}</td><td class="r">${pct(x.p)}</td><td class="r">${pct(1 - x.none)}</td><td class="r num mute">${x.exp >= 10 ? fmt(x.exp) : x.exp.toFixed(x.exp < 0.01 ? 4 : 2)}</td></tr>`).join("")}
      </tbody></table></div>`;
  const dRewards = () => `<div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(320px,1fr))">${Object.entries(L.rr || {}).map(([rank, refs]) => `<div class="card"><h3 style="margin-bottom:8px">Rank ${esc(rank)}</h3>${refs.map(r => dropList(r, true)).join("")}</div>`).join("")}</div>`;
  const dFloors = () => floors.map((fl, i) => `<div class="floor"><div class="floor-h"><span class="idx">${i + 1}</span><span class="n">${esc(fl.st?.n || "Stage " + fl.sid)}</span><span class="jp">${esc(fl.st?.j || "")}</span></div>${monTable(fl.mons)}</div>`).join("");
  const nBonus = bonusCount(L), wide = isWide();
  if (wide) body = pane("Floors & monsters", dFloors(), allMons.length) + `<div class="panes ${L.rr ? "d-panes" : ""}">${pane("Drops", dDrops(), drops.length)}${L.rr ? pane("Clear rewards", dRewards(), Object.keys(L.rr).length) : ""}</div>${nBonus ? pane("Bonuses", bonusHtml(L)) : ""}`;
  else body = tab == "drops" ? dDrops() : tab == "rewards" && L.rr ? dRewards() : tab == "bonus" && nBonus ? bonusHtml(L) : dFloors();
  app.innerHTML = `${ph({k: esc(d.gn || "Dungeon") + (evName(d) ? ` · ${esc(evName(d))} event${d.ev == 2 ? " (running)" : d.ev == 1 ? " (ended)" : ""}` : ""), title: esc(d.n) + (d.ara ? ` <span class="badge b-ara">ARAMITAMA</span>` : "") + evBadge(d), jp: d.j, sub: d.desc ? esc(d.desc) : "",
      actions: `${(window.MAP_IDS || []).includes(d.id) ? `<a class="btn" href="maps/${d.id}.html" target="_blank" rel="noopener" title="Top-down map of every floor with the spawn spots, aggro areas and a route planner">Spawn map ↗</a>` : ""}${SHOPS.filter(s => d.evk && s.evk == d.evk).map(s => `<a class="btn" href="${shopHref(s)}">Exchange shop</a>`).join("")}${boss ? `<button class="btn pri" data-sim="${boss.eid}|${esc(boss.vname)}|${d.id}|${diff}">Simulate boss</button>` : ""}`})}
    <div class="ctlbar">${diffSeg(diff, d.L.map((x, i) => x ? i : -1).filter(i => i >= 0), i => `${DIFFS[i]} · ${d.L[i].lv > 0 ? "Lv " + d.L[i].lv : "—"}`)}${fixed ? `<span class="chip">Fixed party of <b>${L.fp}</b></span>` : partySeg()}${weekChips(d.id)}</div>
    <div class="tiles">
      ${tile("Recommended Lv", L.lv > 0 ? L.lv : "—", "", "hl")}${tile("Floors", L.f.length)}${tile("Kills / clear", fmt(kills), "real spawn count")}
      ${tile("Boss", boss ? `<a href="#/monster/${boss.eid}?v=${encodeURIComponent(boss.vname)}">${esc(boss.e.n)}</a>` : "—", boss ? `${fmtM(boss.v[1])} HP · DEF ${fmtM(Math.min(boss.v[3], 65535))}` : "", "wide")}
      ${L.st ? tile("Stamina", L.st) : ""}${L.dl ? tile("Daily limit", L.dl + "×") : ""}${(L.tl || d.tl) ? tile("Time limit", Math.round((L.tl || d.tl) / 60) + " min") : ""}${L.cl >= 0 ? tile("Revives", L.cl) : ""}
    </div>
    ${L.rules?.length ? `<div class="callout"><b>Rules for you:</b> ${L.rules.map(ruleText).filter(Boolean).join(" · ")}</div>` : ""}
    ${wide ? "" : tabsBar([{id:"monsters", label:"Floors & monsters", n:allMons.length}, {id:"drops", label:"Drops", n:drops.length}, L.rr ? {id:"rewards", label:"Clear rewards", n:Object.keys(L.rr).length} : null, nBonus ? {id:"bonus", label:"Bonuses"} : null], tab, base)}
    ${body}`;
  if ($("#dropq")) $("#dropq").oninput = e => { const q = e.target.value.toLowerCase(); $$("#droptbl tbody tr").forEach(tr => tr.style.display = tr.dataset.n.includes(q) ? "" : "none"); };
}
