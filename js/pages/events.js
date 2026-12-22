"use strict";
/* OnigiriDex — limited events: running events on Home, exchange shops, dungeon bonuses and drops shared by every monster */
// ---------------------------------------------------------------- running events (conf/event_flag.nut + event_run.nut)
const evEnd = k => EVENTS[k] && EVENTS[k][3] || 0;
const evLive = k => EVENTS[k] && EVENTS[k][1] == 2 && (!evEnd(k) || evEnd(k) > Date.now());
const evLeft = k => { const h = Math.max(0, Math.floor((evEnd(k) - Date.now()) / 36e5)), d = Math.floor(h / 24); return d > 0 ? `${d} day${d > 1 ? "s" : ""}` : `${h}h`; };
const evEndTxt = k => new Date(evEnd(k)).toLocaleString("en-US", {month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23"});
function homeEvents(){
  return Object.keys(EVENTS).filter(k => evEnd(k) && evLive(k)).map(k => {
    const ds = DUN.filter(d => d.evk == k && isPlayable(d)), sh = SHOPS.filter(s => s.evk == k);
    if (!ds.length && !sh.length) return "";
    return `<h2 class="home-h">Event running now</h2><div class="card sc-home">
      <div class="sc-home-h"><b>${esc(EVENTS[k][0])}</b><span class="mute">ends in ${evLeft(k)} (${evEndTxt(k)} your time)</span>${sh[0] ? `<a href="${shopHref(sh[0])}">Exchange shop</a>` : ""}</div>
      <div class="chips">${ds.map(d => `<span class="chip">${dunLink(d.id)}</span>`).join("")}</div></div>`; }).join("");
}

// ---------------------------------------------------------------- exchange shops
const shopSlug = sh => sh.n.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const shopHref = sh => `#/shop/${shopSlug(sh)}`;
const SHOP_UI = {q: "", k: "", of: null};
function viewShop(slug){
  const sh = SHOPS.find(s => shopSlug(s) == slug); if (!sh) return notFound();
  if (SHOP_UI.of != slug) Object.assign(SHOP_UI, {q: "", k: "", of: slug});
  setCrumbs([["Items", "#/items"], ["Exchange shops", "#/shops"], [sh.n]]);
  remember(shopHref(sh), sh.n, "Shop");
  const ds = sh.evk ? DUN.filter(d => d.evk == sh.evk && isPlayable(d)) : [], live = sh.evk && evLive(sh.evk);
  const kinds = [...new Set(sh.it.map(([i]) => ITEMS[i][2]))].sort((a, b) => (KIND[a] || "").localeCompare(KIND[b] || ""));
  const cur = [...new Set(sh.it.flatMap(([, c]) => c.map(([i]) => i)))];
  app.innerHTML = `${ph({k: sh.ev ? "Event exchange" : "Exchange shop", title: esc(sh.n) + (live ? ` <span class="badge b-ev now">RUNNING</span>` : ""),
      sub: `${sh.it.length} items${live && evEnd(sh.evk) ? ` · event ends in ${evLeft(sh.evk)} (${evEndTxt(sh.evk)} your time)` : ""}`})}
    ${cur.length && cur.length <= 8 ? `<div class="ev-line"><b>Pay with</b>${cur.map(i => `<span class="chip">${itemLink(i)}</span>`).join("")}</div>` : ""}
    ${ds.length ? `<div class="ev-line"><b>Event dungeons</b>${ds.map(d => `<span class="chip">${dunLink(d.id)}</span>`).join("")}</div>` : ""}
    <div class="ctlbar"><input type="text" id="shq" placeholder="Filter items…" aria-label="Filter items" value="${esc(SHOP_UI.q)}">
      ${kinds.length > 1 ? `<select id="shk" aria-label="Item type"><option value="">All types</option>${kinds.map(k => `<option value="${k}" ${SHOP_UI.k == String(k) ? "selected" : ""}>${esc(KIND[k] || "Other")}</option>`).join("")}</select>` : ""}<span class="mute" id="shn"></span></div>
    <div class="wrap"><table class="tbl shop-tbl"><thead><tr><th>You get</th><th>Type</th><th>Price</th></tr></thead><tbody id="shb"></tbody></table></div>`;
  const draw = () => { const q = SHOP_UI.q.toLowerCase();
    const rows = sh.it.filter(([i]) => (!SHOP_UI.k || ITEMS[i][2] == SHOP_UI.k) && (!q || (ITEMS[i][0] + " " + ITEMS[i][1]).toLowerCase().includes(q)));
    $("#shn").textContent = rows.length == sh.it.length ? "" : `${rows.length} of ${sh.it.length}`;
    $("#shb").innerHTML = rows.map(([i, c, r]) => `<tr><td>${itemLink(i)}</td><td class="mute">${esc(KIND[ITEMS[i][2]] || "")}</td><td>${costTxt(c, r)}</td></tr>`).join("") || `<tr><td colspan="3" class="empty">No match.</td></tr>`; };
  $("#shq").oninput = e => { SHOP_UI.q = e.target.value; draw(); };
  if ($("#shk")) $("#shk").onchange = e => { SHOP_UI.k = e.target.value; draw(); };
  draw();
}
function viewShops(){
  setCrumbs([["Items", "#/items"], ["Exchange shops"]]);
  const vis = SHOPS.filter(s => s.n != "Test exchange"), live = s => s.evk && evLive(s.evk);
  const card = s => `<a class="dcard" href="${shopHref(s)}"><div class="t">${esc(s.n)}${live(s) ? ` <span class="badge b-ev now">RUNNING</span>` : ""}</div><div class="lvpills"><span class="lvpill"><b>${s.it.length}</b> items</span></div></a>`;
  const sec = (t, sub, l) => l.length ? `<section class="region"><div class="region-h"><h2>${t}</h2><span class="count mute" style="font-size:12px">${sub}</span></div><div class="grid">${l.map(card).join("")}</div></section>` : "";
  app.innerHTML = `${ph({title: "Exchange shops", sub: "What each shop gives and what it asks for."})}
    ${sec("Running now", "open while the event runs", vis.filter(live))}
    ${sec("Other event shops", "from the game files, may be closed", vis.filter(s => !live(s) && !s.npc))}
    ${sec("Regular shop", "", vis.filter(s => s.npc))}`;
}

// ---------------------------------------------------------------- dungeon bonuses (the in-game "Dungeon Bonus" window)
// row: [type, partner ids or items, whole partner type, damage %, damage taken -%, gauge %, [rank, reward line, extra], enemies, state]
const BONUS_LISTS = D.dunBonus || [];
const PT_OF = {}; (D.partners || []).forEach(p => (p.v ? p.v.map(v => v.id) : [p.id]).forEach(i => PT_OF[i] = p));
const BONUS_T = {2: "Own the partner", 3: "Swapped to the partner", 1: "Partner summoned", 4: "Partner summoned when you enter", 7: "Accessory equipped", 5: "Magatama equipped", 6: "Weapon equipped"};
// items a reward bonus adds to: the same line of the clear reward table
function bonusItems(L, r){
  const refs = (L.rr || {})[r[0]] || (L.rr || {})[r[0] == "ALL" ? "SS" : "ALL"] || [];
  const out = new Set(); refs.forEach(t => { const e = DROPS[t][r[1]]; if (e && !Array.isArray(e[1])) out.add(e[1]); });
  return [...out];
}
function bonusFx(L, r){
  const o = [];
  if (r[6]){ const its = bonusItems(L, r[6]); if (its.length) o.push(`<span class="bn-fx"><b>+${r[6][2]}</b> ${its.map(i => itemLink(i)).join(" / ")}${r[6][0] != "ALL" ? ` <span class="mute">(rank ${esc(r[6][0])})</span>` : ""}</span>`); }
  if (r[3]) o.push(`<span class="bn-fx"><b>+${r[3]}%</b> damage</span>`);
  if (r[4]) o.push(`<span class="bn-fx"><b>−${r[4]}%</b> damage taken</span>`);
  if (r[5]) o.push(`<span class="bn-fx"><b>+${r[5]}%</b> swap gauge</span>`);
  return o;
}
// {type: [{ids, fx}]}: everything one partner or item gives on one row, the ones that give the same together
function bonusGroups(L){
  const by = new Map();
  (BONUS_LISTS[L.bx] || []).forEach(r => { const fx = bonusFx(L, r); if (!fx.length) return;
    r[1].forEach(id => { if (r[0] < 5 && !PT_OF[id]) return; const k = r[0] + "|" + id; by.set(k, (by.get(k) || []).concat(fx)); }); });
  const out = {};
  for (const [k, fx] of by){ const [t, id] = k.split("|").map(Number), l = out[t] ||= [], key = fx.join(""), g = l.find(x => x.key == key); g ? g.ids.push(id) : l.push({ids: [id], fx, key}); }
  return out;
}
const bonusCount = L => L.bx == null ? 0 : Object.values(bonusGroups(L)).reduce((s, l) => s + l.length, 0);
const ptBonusLink = id => { const p = PT_OF[id]; return `<a href="#/partner/${p.t}/${p.id}">${esc(p.n)}</a>`; };
function bonusHtml(L){
  const g = bonusGroups(L);
  return `<div class="hint" style="margin:0 0 10px">Bonuses only for this dungeon and difficulty. They add up, and each partner or item on a line counts on its own.</div>
    <div class="wrap"><table class="tbl bn-tbl"><thead><tr><th>With</th><th>You get</th></tr></thead><tbody>${[2, 3, 1, 4, 7, 5, 6].filter(t => g[t]).map(t => `<tr class="g"><td colspan="2">${BONUS_T[t]}</td></tr>`
      + g[t].map(x => `<tr><td><div class="bn-who">${[...new Set(x.ids.map(id => t < 5 ? ptBonusLink(id) : itemLink(id)))].map(h => `<span>${h}</span>`).join("")}</div></td><td>${x.fx.join("")}</td></tr>`).join("")).join("")}</tbody></table></div>`;
}
// dungeons where a partner (types 1-4) or an equipped item (5-7) gives a bonus; ended events left out
function bonusDungeons(id, item){
  return DUN.filter(d => d.ev != 1 && isPlayable(d) && d.L.some(L => L && (BONUS_LISTS[L.bx] || []).some(r => (r[0] >= 5) == !!item && r[1].includes(id) && bonusFx(L, r).length)));
}
const bonusChips = (id, item) => { const l = bonusDungeons(id, item); return l.length ? `<div class="ev-line"><b>Gives a bonus in</b>${l.map(d => `<a class="chip" href="#/dungeon/${d.id}?tab=bonus">${esc(d.n)}</a>`).join("")}</div>` : ""; };

// ---------------------------------------------------------------- drops shared by every monster
function commonDropsHtml(field){
  if (!COMMON_DROPS) return "";
  return `<div class="ev-line common-line"><b>Every monster can also drop</b>${COMMON_DROPS.items.map(([i]) => `<span class="chip">${itemLink(i)} ${pct(boostP(field ? COMMON_FROM[i].field : COMMON_FROM[i].dun))}</span>`).join("")}<span class="mute">per kill, each rolled on its own</span></div>`;
}

// ---------------------------------------------------------------- skill cards that teach a skill
const CARDS_OF = {};
ITEMS.forEach((it, i) => { if (it[2] == 22) ((D.cardSkills || {})[i] || [it[3]]).forEach(id => (CARDS_OF[id] ||= []).push(i)); });
