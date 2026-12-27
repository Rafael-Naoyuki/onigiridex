"use strict";
/* OnigiriDex — Nyankoropon (gacha) history: every machine of the Japanese server, its prizes, rates and dates (gacha.js, made by gacha.py) */
const GA = window.ONIGIRI_GACHA || {b: [], x: [], m: [], now: []};
const GAM = {}; GA.m.forEach(m => GAM[m.i] = m);
const GA_TIER = ["Platinum", "Gold", "Silver", "Red", "Green", "Blue"];
const GA_KINDS = {chars: ["Characters", [30, 32, 34, 35, 24]], outfits: ["Outfits", [3, 4, 5, 6, 7]], mag: ["Magatama", [9]], weapons: ["Weapons", [8, 13]], acc: ["Accessories", [26]], skills: ["Skill cards", [22]], room: ["MyRoom furniture", [37]]};
const GA_DAY = s => new Date(s + "T00:00:00"), GA_TODAY = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; })();
const gaDate = (s, o = {month: "short", day: "numeric", year: "numeric"}) => GA_DAY(s).toLocaleDateString("en-US", o);
// name of a prize part: an item, or only a name (negative) when the game files of the site do not have it
const gaName = r => r < 0 ? GA.x[-r - 1][0] : ITEMS[r][0], gaJp = r => r < 0 ? GA.x[-r - 1][1] : ITEMS[r][1];
const gaPart = ([r, n, pcs]) => `${r < 0 ? `<span class="it none" title="${esc(gaJp(r))}"><span class="ico none"></span><span class="nm">${esc(gaName(r))}</span></span>` : itemLink(r)}${n > 1 ? `<span class="mute">×${fmt(n)}</span>` : ""}${pcs ? `<span class="mute">${pcs} pieces</span>` : ""}`;
const gaWhen = m => !m.s ? "Always open" : m.q ? (m.e ? `${gaDate(m.s, m.s.slice(0, 4) == m.e.slice(0, 4) ? {month: "short", day: "numeric"} : undefined)} – ${gaDate(m.e)}` : `From ${gaDate(m.s)}`) : `Around ${gaDate(m.s, {month: "short", year: "numeric"})}`;
const gaOpen = m => GA.now.includes(m.i) && (!m.s || m.s <= GA_TODAY) && (!m.e || m.e >= GA_TODAY), gaSoon = m => GA.now.includes(m.i) && m.s > GA_TODAY;
const gaBadge = m => (gaOpen(m) ? `<span class="badge b-ev now">OPEN</span>` : gaSoon(m) ? `<span class="badge b-ev">SOON</span>` : "") + (m.t ? `<span class="badge ga-lim">LIMITED</span>` : "");
const gaCat = r => r < 0 ? "" : Object.keys(GA_KINDS).find(k => GA_KINDS[k][1].includes(ITEMS[r][2])) || "";
// main item of each version (male / female) of a prize
const gaMain = b => [...new Set(GA.b[b].filter(v => v.length).map(v => v[0][0]))];
const GA_FROM = {};      // item -> [machine, tier, rate]
GA.m.forEach(m => (m.p || []).forEach(([t, r, b]) => gaMain(b).forEach(i => { if (i >= 0){ const l = GA_FROM[i] ||= [], o = l.find(x => x[0] == m); o ? (o[2] += r) : l.push([m, t, r]); } })));
let gaText = null;       // machine id -> searchable text, made on the first search
const gaFind = () => gaText ||= Object.fromEntries(GA.m.map(m => [m.i, searchNorm([m.n, m.j, ...new Set((m.p || []).flatMap(p => gaMain(p[2]).map(r => gaName(r) + " " + gaJp(r))))].join(" "))]));

const GA_ICO = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 11a7 7 0 0 1 14 0z"/><path d="M5 11h14l-1.5 10h-11z"/><circle cx="12" cy="16" r="2"/></svg>`;
const GA_UI = {q: "", y: "", t: "", k: "", n: 0};
// machines of one update that share a banner go on one card
function gaCards(list){
  const by = new Map();
  list.forEach(m => { const k = `${m.s}|${m.e}|${m.img || m.t + m.n.replace(/\s*\d+$/, "")}`; by.has(k) ? by.get(k).push(m) : by.set(k, [m]); });
  return [...by.values()];
}
function gaCard(ms, toks){
  const f = ms[0], seen = new Set(), hit = [], top = [];
  ms.forEach(m => (m.p || []).forEach(([t, , b]) => gaMain(b).forEach(r => { const n = gaName(r); if (seen.has(n) || (GA_UI.k && gaCat(r) != GA_UI.k)) return; seen.add(n);
    (toks && toks.length && toks.every(x => searchNorm(n + " " + gaJp(r)).includes(x)) ? hit : top).push([t, r]); })));
  const show = [...hit, ...top.sort((a, b) => a[0] - b[0])].slice(0, Math.max(5, Math.min(hit.length, 8)));
  return `<article class="ga-card"><a class="ga-ban${f.img ? "" : " none"}" href="#/gacha/${f.i}" tabindex="-1" aria-hidden="true">${f.img ? `<img src="gacha/${f.img}.webp" alt="" loading="lazy" decoding="async">` : GA_ICO}</a>
    <div class="ga-body"><div class="ga-when">${gaWhen(f)}</div>
      ${ms.map(m => `<a class="ga-name" href="#/gacha/${m.i}">${esc(m.n)} ${gaBadge(m)}</a>`).join("")}
      ${show.length ? `<ul class="ga-top">${show.map(([t, r]) => `<li class="ga-t${t}">${gaPart([r, 1])}</li>`).join("")}</ul>${seen.size > show.length ? `<span class="mute ga-more">+${seen.size - show.length} more prizes</span>` : ""}` : `<span class="mute ga-more">Prize list not published</span>`}</div></article>`;
}
function viewGacha(){
  setCrumbs([["Explore"], ["Gacha history"]]);
  const years = [...new Set(GA.m.filter(m => m.s).map(m => m.s.slice(0, 4)))].sort().reverse(), cur = String(Math.min(+years[0], new Date().getFullYear()));
  const open = GA.now.map(i => GAM[i]).filter(m => m && gaOpen(m)), soon = GA.now.map(i => GAM[i]).filter(m => m && gaSoon(m));
  app.innerHTML = `${ph({title: "Gacha history", sub: `Every Nyankoropon machine of the Japanese server since 2013, with its prizes. ${fmt(GA.m.length)} machines.`})}
    <div class="ctlbar ga-ctl"><input type="text" id="gaq" placeholder="Find a prize or machine…" aria-label="Find a prize or machine" value="${esc(GA_UI.q)}">
      <select id="gay" aria-label="Year"><option value="">Latest</option><option value="all">All years</option>${years.map(y => `<option>${y}</option>`).join("")}</select>
      <select id="gat" aria-label="Machine type"><option value="">Normal and Limited</option><option value="0">Normal</option><option value="1">Limited</option></select>
      <select id="gak" aria-label="Prize type"><option value="">All prizes</option>${Object.entries(GA_KINDS).map(([k, v]) => `<option value="${k}">${v[0]}</option>`).join("")}</select>
      <span class="mute" id="gan" role="status"></span></div>
    <div id="gal"></div>
    <p class="mute ga-src">Dates, banners and featured prizes come from the official Japanese news. Full prize tables and rates come from the test server files, which stop in mid 2022. Newer rates are only shown inside the game.</p>`;
  const sec = (h, sub, l, toks) => l.length ? `<section class="region"><div class="region-h"><h2>${h}</h2><span class="count mute" style="font-size:12px">${sub}</span></div><div class="ga-grid">${gaCards(l).map(c => gaCard(c, toks)).join("")}</div></section>` : "";
  const draw = () => {
    const toks = searchNorm(GA_UI.q).split(" ").filter(Boolean), txt = toks.length ? gaFind() : null, plain = !toks.length && !GA_UI.y && !GA_UI.t && !GA_UI.k;
    const ok = m => (!GA_UI.t || m.t == GA_UI.t) && (!GA_UI.k || (m.p || []).some(p => gaMain(p[2]).some(r => gaCat(r) == GA_UI.k))) && toks.every(t => txt[m.i].includes(t));
    if (plain){
      $("#gan").textContent = "";
      const past = GA.m.filter(m => m.s && m.s <= GA_TODAY && !gaOpen(m) && m.s.slice(0, 4) == cur).reverse();
      $("#gal").innerHTML = sec("Open now", `${open.length} machines`, open) + sec("Opening soon", soon.length ? `from ${gaDate(soon.map(m => m.s).sort()[0])}` : "", soon) + gaMonths(past.slice(0, 40)) + `<button class="btn" id="gaAll">Show all of ${cur}</button>`;
      $("#gaAll").onclick = () => { GA_UI.y = $("#gay").value = cur; draw(); };
      return;
    }
    // a search without a year looks at every year
    const y = GA_UI.y == "all" || (!GA_UI.y && (toks.length || GA_UI.k || GA_UI.t)) ? "" : GA_UI.y, all = GA.m.filter(m => (!y || (m.s || "").startsWith(y)) && ok(m)).reverse();
    const lim = 80 + GA_UI.n * 120;
    $("#gan").textContent = `${fmt(all.length)} machine${all.length == 1 ? "" : "s"}`;
    $("#gal").innerHTML = all.length ? gaMonths(all.slice(0, lim), toks) + (all.length > lim ? `<button class="btn" id="gaMore">Show more</button>` : "") : emptyState("No machine matches", "Try another word, year or prize type.");
    if ($("#gaMore")) $("#gaMore").onclick = () => { GA_UI.n++; draw(); };
  };
  const gaMonths = (l, toks) => { const by = new Map(); l.forEach(m => { const k = m.s ? m.s.slice(0, 7) : ""; by.has(k) ? by.get(k).push(m) : by.set(k, [m]); });
    return [...by].map(([k, v]) => sec(k ? gaDate(k + "-01", {month: "long", year: "numeric"}) : "Always open", `${v.length} machine${v.length > 1 ? "s" : ""}`, v, toks)).join(""); };
  let tm; $("#gaq").oninput = e => { GA_UI.q = e.target.value; GA_UI.n = 0; clearTimeout(tm); tm = setTimeout(() => $("#gal") && draw(), 120); };
  [["#gay", "y"], ["#gat", "t"], ["#gak", "k"]].forEach(([s, k]) => { $(s).value = GA_UI[k]; $(s).onchange = e => { GA_UI[k] = e.target.value; GA_UI.n = 0; draw(); }; });
  draw();
}

function viewGachaOne(id){
  const m = GAM[id]; if (!m) return notFound();
  setCrumbs([["Gacha history", "#/gacha"], [m.n]]);
  remember(`#/gacha/${id}`, m.n, "Gacha");
  const cur = /両/.test(m.j) ? "ryou" : "OC", rated = (m.p || []).some(p => p[1]);
  const price = (m.pl || []).map((n, k) => { const p = (m.pr || [])[k], d = (m.dl || [])[k]; return n && p > 0 ? `<span class="chip"><b>${fmt(p)} ${cur}</b> for ${n} play${n > 1 ? "s" : ""}</span>${d ? `<span class="chip">first ${d > 1 ? d + " times" : "time"} <b>${fmt(m.dp[k])} ${cur}</b></span>` : ""}` : ""; }).join("");
  const base = s => s.replace(/\s*\d+$/, ""), again = GA.m.filter(x => x != m && x.s && base(x.n) == base(m.n)).reverse();
  const tiers = GA_TIER.map((t, k) => [t, k, (m.p || []).filter(p => p[0] == k)]).filter(t => t[2].length);
  app.innerHTML = `${ph({k: m.t ? "Limited Nyankoropon" : "Nyankoropon", title: `${esc(m.n)} ${gaOpen(m) || gaSoon(m) ? gaBadge({...m, t: 0}) : ""}`, jp: m.j != m.n ? m.j : "",
      chips: `<span class="chip"><b>${gaWhen(m)}</b></span>${price || `<span class="chip">Tickets only</span>`}<span class="chip">Gacha ID <b>${m.i}</b></span>`})}
    <div class="ga-one"><div>
      ${tiers.length ? `${!rated ? `<div class="hint" style="margin:0 0 10px">${m.f ? "Full prize list from the official news." : "Only the prizes shown in the official news. The machine has more."} The rates are not in the files.</div>` : ""}
      <div class="wrap"><table class="tbl ga-tbl"><thead><tr><th>Prize</th><th class="ga-kind">Type</th>${rated ? `<th class="r">Chance per play</th>` : ""}</tr></thead><tbody>
      ${tiers.map(([t, k, l]) => `<tr class="g ga-t${k}"><td><i class="ga-dot"></i>${t}</td><td class="ga-kind"></td>${rated ? `<td class="r">${pct(l.reduce((s, p) => s + p[1], 0) / 1e6)}</td>` : ""}</tr>`
        + l.map(([, r, b]) => { const vs = GA.b[b].filter(v => v.length), twin = vs.length == 2 && gaName(vs[0][0][0]) == gaName(vs[1][0][0]), same = vs.length > 1 && vs.every(v => JSON.stringify(v.slice(1)) == JSON.stringify(vs[0].slice(1))), ex = same || vs.length == 1 ? vs[0].slice(1) : [];
          return `<tr><td><div class="ga-prize">${vs.map((v, n) => `<span>${(same || vs.length == 1 ? v.slice(0, 1) : v).map(gaPart).join(" + ")}${twin ? ` <span class="mute">${n ? "female" : "male"}</span>` : ""}${v[0][0] >= 0 ? oeTryBtn(v[0][0], v[0][2] > 1 || v.filter(z => z[0] >= 0 && oeTry(z[0])).length > 1) : ""}</span>`).join(`<span class="faint">or</span>`)}</div>${ex.length ? `<div class="ga-ex">with ${ex.map(gaPart).join("")}</div>` : ""}</td>
            <td class="mute ga-kind">${esc(vs[0] && vs[0][0][0] >= 0 ? (gaCat(vs[0][0][0]) == "outfits" ? "Outfit" : KIND[ITEMS[vs[0][0][0]][2]] || "") : "")}</td>${rated ? `<td class="r">${pct(r / 1e6)}${oneIn(r / 1e6)}</td>` : ""}</tr>`; }).join("")).join("")}</tbody></table></div>`
      : emptyState("Prize list not published", "The official news did not list the prizes of this machine.")}
      ${rated ? `<p class="mute ga-src">Rates from the test server files.</p>` : ""}</div>
      <aside>${m.img ? `<img class="ga-img" src="gacha/${m.img}.webp" alt="Official banner">` : ""}
        ${again.length ? `<div class="card ga-again"><h3 class="sub-h">Same machine, other dates <span class="count">${again.length}</span></h3><ul>${again.slice(0, 14).map(x => `<li><a href="#/gacha/${x.i}">${gaWhen(x)}</a>${x.n != m.n ? ` <span class="mute">${esc((x.n.match(/\d+$/) || [""])[0] && "No. " + x.n.match(/\d+$/)[0])}</span>` : ""}</li>`).join("")}</ul>${again.length > 14 ? `<span class="mute">and ${again.length - 14} older</span>` : ""}</div>` : ""}</aside></div>`;
}

// ---------------------------------------------------------------- item page
const gaItemRows = i => (GA_FROM[i] || []).slice().sort((a, b) => (b[0].s || "9999").localeCompare(a[0].s || "9999") || b[0].i - a[0].i);
const gaItemChip = i => { const l = gaItemRows(i); if (!l.length) return ""; const o = l.find(x => gaOpen(x[0]));
  return `<a class="chip" href="#/item/${i}?tab=gacha">Gacha <b>${o ? "open now" : `last listed ${gaDate(l.find(x => x[0].s <= GA_TODAY)?.[0].s || l[0][0].s, {month: "short", year: "numeric"})}`}</b></a>`; };
const gaItemTab = i => { const l = gaItemRows(i), rated = l.some(x => x[2]);
  return `<div class="wrap"><table class="tbl"><thead><tr><th>Machine</th><th>When</th><th>Tier</th>${rated ? `<th class="r">Chance per play</th>` : ""}</tr></thead><tbody>${l.map(([m, t, r]) => `<tr><td><a href="#/gacha/${m.i}">${esc(m.n)}</a> ${gaBadge(m)}</td><td>${gaWhen(m)}</td><td class="ga-t${t}"><i class="ga-dot"></i>${GA_TIER[t]}</td>${rated ? `<td class="r">${r ? pct(r / 1e6) + oneIn(r / 1e6) : `<span class="faint">not published</span>`}</td>` : ""}</tr>`).join("")}</tbody></table></div><p class="mute ga-src">Since 2023 the official news only lists the featured prizes, so newer machines can have it without being on this list.</p>`; };
