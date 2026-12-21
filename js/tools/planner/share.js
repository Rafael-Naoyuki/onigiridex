"use strict";
/* OnigiriDex — share a build: a link that opens it (the build is packed into the URL, nothing is uploaded)
   and a picture of its summary for Discord. */
let BUILD_SHARE_PENDING = null;   // ?b=… of the page being opened

const b64url = bytes => { let s = ""; bytes.forEach(b => s += String.fromCharCode(b)); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
const unb64url = t => { const s = atob(t.replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from(s, c => c.charCodeAt(0)); };
async function packBuild(b){
  const json = new TextEncoder().encode(JSON.stringify(b));
  if (typeof CompressionStream == "undefined") return "j" + b64url(json);
  const out = await new Response(new Blob([json]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer();
  return "z" + b64url(new Uint8Array(out));
}
async function unpackBuild(code){
  const bytes = unb64url(code.slice(1));
  const raw = code[0] == "z" ? new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer()) : bytes;
  return normalizeBuild(JSON.parse(new TextDecoder().decode(raw)));
}
const shareUrl = code => location.href.split("#")[0] + "#/build?b=" + code;

// ---------------------------------------------------------------- picture
function buildCardCanvas(r){
  const light = document.documentElement.dataset.theme == "light";
  const C = light ? {bg: "#f3f1ec", card: "#fffdf9", line: "#e1dacb", ink: "#2a2118", mute: "#7a6c5a", acc: "#b3362c", gold: "#a67c1b"}
                  : {bg: "#0e1117", card: "#171d28", line: "#2a3242", ink: "#e8e3d8", mute: "#8b93a3", acc: "#e06a4f", gold: "#d9b25a"};
  const W = 1200, pad = 36, sec = r.sec;
  const weapons = BUILD.weapons.map((w, i) => ({w, i})).filter(x => x.w && WBY[x.w.id]);
  const crys = BUILD.crys.map((c, i) => c ? CBY[(c.k || (i >= 4 ? 26 : 9)) + ":" + c.id] : null);
  const H = 300 + Math.max(1, weapons.length) * 92 + 14 + 12 + 2 * 58 + 26;
  const cv = document.createElement("canvas"); cv.width = W * 2; cv.height = H * 2;
  const g = cv.getContext("2d"); g.scale(2, 2);
  const font = (w, s) => `${w} ${s}px "Segoe UI", system-ui, sans-serif`;
  const text = (t, x, y, f, col, max) => { g.font = f; g.fillStyle = col; let s = String(t);
    if (max) while (s.length > 1 && g.measureText(s).width > max) s = s.slice(0, -2) + "…"; g.fillText(s, x, y); return g.measureText(s).width; };
  const box = (x, y, w, h, fill) => { g.fillStyle = fill; g.beginPath(); g.roundRect(x, y, w, h, 12); g.fill(); g.strokeStyle = C.line; g.lineWidth = 1; g.stroke(); };
  g.fillStyle = C.bg; g.fillRect(0, 0, W, H);
  g.fillStyle = C.acc; g.fillRect(0, 0, W, 6);
  // title
  const pers = BDB.pers.find(p => p.id == BUILD.pers);
  text(BUILD.name || "Build", pad, 62, font(700, 34), C.ink, W - 2 * pad - 260);
  text(`Lv ${BUILD.lv}${pers ? " · " + pers.n : ""}${r.weapon ? " · " + (CATS[r.cat] || "") : ""}`, pad, 94, font(500, 18), C.mute);
  g.textAlign = "right"; text("OnigiriDex", W - pad, 58, font(700, 22), C.gold); text("Build Planner", W - pad, 84, font(500, 15), C.mute); g.textAlign = "left";
  // key numbers
  const caps = buildCaps(), dmgCap = MAX_DMG + r.extraDmgLimit + capBuffSum(caps);
  const tiles = [["Attack", r.weapon ? `${fmt(r.minAtk)} – ${fmt(r.maxAtk)}` : "—"], ["Damage cap", dmgCap < 1e8 ? fmt(dmgCap) : fmtM(dmgCap)],
    ["Critical", sec[12] + "%"], ["Crit dmg", sec[13] + "%"], ["CT cut", sec[18] + "%"], ["Max HP", fmt(sec[0])], ["Max SP", fmt(sec[1])], ["P/M Def", `${fmtM(sec[3])} / ${fmtM(sec[7])}`]];
  const wt = [1.75, 1.25, .8, .8, .8, 1, .8, 1.45], unit = (W - 2 * pad - 7 * 10) / wt.reduce((a, b) => a + b, 0);
  let tx = pad;
  tiles.forEach(([k, v], n) => { const tw = wt[n] * unit; box(tx, 116, tw, 70, C.card);
    text(k.toUpperCase(), tx + 12, 138, font(600, 11), C.mute); text(v, tx + 12, 170, font(700, 20), n == 0 ? C.acc : C.ink, tw - 20); tx += tw + 10; });
  // elements
  let x = pad; const ey = 214;
  text("ELEMENTS", pad, ey, font(600, 11), C.mute);
  ATTRS.forEach(([n], i) => { const v = sec[ATTR_SEC[i]] || 0; const cw = (W - 2 * pad - 12 * 6) / 13;
    const cx = pad + i * (cw + 6); box(cx, ey + 10, cw, 44, C.card);
    g.textAlign = "center"; text(n, cx + cw / 2, ey + 28, font(600, 11), C.mute); text(v, cx + cw / 2, ey + 47, font(700, 15), v >= 250 ? C.gold : v < 0 ? C.acc : C.ink); g.textAlign = "left"; });
  // weapons
  let y = 300;
  text("WEAPONS", pad, y - 12, font(600, 11), C.mute);
  weapons.forEach(({w, i}) => {
    const d = WBY[w.id]; box(pad, y, W - 2 * pad, 80, C.card);
    if (i == BUILD.active){ g.fillStyle = C.acc; g.fillRect(pad, y + 10, 4, 60); }
    text(d.n, pad + 18, y + 30, font(700, 18), C.ink, 520);
    text(`${CATS[d.c] || ""} · Lv ${d.lv} · grade ${w.grade ?? 100}${w.enh ? ` · +${w.enh}` : ""}${w.smelt ? ` · smelt ${w.smelt}` : ""}${i == BUILD.active ? " · active" : ""}`, pad + 18, y + 56, font(500, 14), C.mute, 520);
    const sk = (w.skills || []).filter(id => SKBY[id]).map(id => SKBY[id].n), og = (w.ougi || []).filter(id => SKBY[id]).map(id => SKBY[id].n);
    text("Skills", pad + 560, y + 28, font(600, 12), C.mute); text(sk.join(" · ") || "—", pad + 610, y + 28, font(500, 14), C.ink, W - 2 * pad - 630);
    text("Ougi", pad + 560, y + 56, font(600, 12), C.mute); text(og.join(" · ") || "—", pad + 610, y + 56, font(500, 14), C.ink, W - 2 * pad - 630);
    y += 92;
  });
  if (!weapons.length){ text("No weapons", pad, y + 20, font(500, 15), C.mute); y += 40; }
  // magatama + accessories
  y += 14; text("MAGATAMA & ACCESSORIES", pad, y, font(600, 11), C.mute); y += 12;
  const cw = (W - 2 * pad - 2 * 10) / 3;
  crys.forEach((c, n) => { const cx = pad + (n % 3) * (cw + 10), cy = y + Math.floor(n / 3) * 58; box(cx, cy, cw, 48, C.card);
    text(n >= 4 ? "ACC" : "MAG", cx + 12, cy + 29, font(700, 11), n >= 4 ? C.gold : C.mute);
    text(c ? c.n : "—", cx + 52, cy + 30, font(600, 15), c ? C.ink : C.mute, cw - 64); });
  return cv;
}
const canvasBlob = cv => new Promise(ok => cv.toBlob(ok, "image/png"));

// ---------------------------------------------------------------- planner hooks
function shareAfterRender(r){
  const on = (sel, ev, fn) => { const el = $(sel); if (el) el[ev] = fn; };
  const flash = (el, msg) => { const t = el.textContent; el.textContent = msg; setTimeout(() => el.textContent = t, 1600); };
  on("#bsharelink", "onclick", async e => { const el = e.currentTarget; const url = shareUrl(await packBuild(BUILD));
    try { await navigator.clipboard.writeText(url); flash(el, "Link copied"); } catch(_) { prompt("Copy this link:", url); } });
  on("#bshareimg", "onclick", async e => { const el = e.currentTarget; const blob = await canvasBlob(buildCardCanvas(calcBuild()));
    try { await navigator.clipboard.write([new ClipboardItem({"image/png": blob})]); flash(el, "Picture copied — paste it in Discord"); }
    catch(_) { const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = (BUILD.name || "build").replace(/[^\w-]+/g, "_") + ".png"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); flash(el, "Picture saved"); } });
  on("#bsharedl", "onclick", async () => { const blob = await canvasBlob(buildCardCanvas(calcBuild()));
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = (BUILD.name || "build").replace(/[^\w-]+/g, "_") + ".png"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); });
  // a shared link was opened: offer to load it (the build open now is kept in the saved builds)
  const code = BUILD_SHARE_PENDING; if (!code) return;
  BUILD_SHARE_PENDING = null;
  unpackBuild(code).then(b => {
    const box = $("#bshare"); if (!box) return;
    const w = b.weapons.find(Boolean), d = w ? WBY[w.id] : null;
    box.innerHTML = `<div class="note bshare-note"><b>Shared build: ${esc(b.name || "Build")}</b> <span class="mute">Lv ${b.lv}${d ? " · " + esc(d.n) : ""}</span>
      <span class="sp"></span><button class="btn sm pri" id="bshareopen">Open it</button><button class="btn sm" id="bsharenot">Not now</button>
      <div class="mute" style="font-size:12px;width:100%">Opening it keeps the build you have open now in your saved builds.</div></div>`;
    $("#bsharenot").onclick = () => { box.innerHTML = ""; history.replaceState(null, "", "#/build"); };
    $("#bshareopen").onclick = () => {
      if (BUILD.weapons.some(Boolean)){ syncSet(); let n = BUILD.name || "My build";
        if (SAVED[n] && JSON.stringify(SAVED[n]) != JSON.stringify(BUILD)) n = n + " (before shared build)";
        SAVED[n] = JSON.parse(JSON.stringify(BUILD)); try { localStorage.setItem("od2-builds", JSON.stringify(SAVED)); } catch(_){} }
      BUILD = b; saveBuild(); history.replaceState(null, "", "#/build"); viewBuild(); };
  }).catch(() => { const box = $("#bshare"); if (box) box.innerHTML = `<div class="note">That shared build link is broken or incomplete.</div>`; });
}

// ---------------------------------------------------------------- damage of the active weapon's skills (Damage tab)
// Same formula as the Boss Simulator (calcSkillServer), against a test target, so gear changes show up as damage.
// "Set as base" keeps today's numbers to compare the next changes with.
// Skill Force with the game's cap (SKILL_POWER_MAX): "500% MAX" badge instead of the raw sum
function sfCapped(v){
  const cap = META.skillPowerMax || 500;
  if (v <= cap) return fmt(v) + "%";
  return `${cap}% <span class="sf-max" title="Skill Force is capped at ${cap}%. Your items give ${fmt(v)}%, so ${fmt(v - cap)}% is wasted and could go to another stat.">MAX</span>`;
}
let DMG_BASE = (() => { try { return JSON.parse(localStorage.getItem("od2-dmgbase") || "null"); } catch(e){ return null; } })();
function buildDamageRows(r){
  const W = BUILD.weapons[BUILD.active];
  const ids = W ? [...(W.skills || []), ...(W.ougi || [])].filter(id => SKBY[id] && !SKBY[id].nd) : [];
  if (!ids.length || !r.weapon) return [];
  const T = UI.dmgT || {def: 0, res: 50};
  const tg = {name: "Test target", hp: 1e12, def: +T.def || 0, res: Array(13).fill(+T.res || 0), cav: 0, atkCut: 0, mhc: 0, crc: 90, dummy: true};
  const FB = {cat: r.cat, sfRank: r.skillPow[r.cat], dexCrit: r.dexCrit, extraCap: r.extraDmgLimit, defIgnore: !!r.defIgnore, hpPct: r.ctx ? r.ctx.hpPct : 100,
    onHit: r.onHit.map(h => ({k: h.k, attr: ATTR_ENUM[h.attr], proc: h.proc, procUp: h.procUp, procDown: h.procDown, procPer: h.procPer, rate: h.rate, limit: h.limit, value: r.sec[ATTR_SEC[ATTR_ENUM[h.attr]]] || 0})),
    minAtk: r.minAtk, maxAtk: r.maxAtk, vsCard: []};
  const b = {useBuild: true, fromBuild: FB, cat: r.cat, atk: r.maxAtk, sf: 0, lvMax: true, cri: r.sec[12], crd: r.sec[13], cdc: r.sec[18],
    el: ATTR_SEC.map(i => r.sec[i] || 0), bdaP: 0, bdaL: 0, capBuffs: buildCaps()};
  const capBuff = capBuffSum(buildCaps());
  return ids.map(id => { const sk = SKBY[id], d = calcSkillServer(sk, tg, b, capBuff, {cap: MAX_DMG, atkMode: "avg", decay: false});
    return {id, sk, total: d.total, hits: d.hits.length, perHit: d.hits.length ? d.total / d.hits.length : 0, capHits: d.capHits, ougi: (W.ougi || []).includes(id), sf: d.sf}; });
}
function buildDamagePanel(r){
  const T = UI.dmgT || {def: 0, res: 50};
  const rows = buildDamageRows(r);
  const base = DMG_BASE && DMG_BASE.v && rows.some(x => DMG_BASE.v[x.id]) ? DMG_BASE : null;
  const baseW = base && base.w != (BUILD.weapons[BUILD.active] || {}).id && WBY[base.w] ? WBY[base.w].n : "";
  const delta = row => { const b0 = base?.v?.[row.id]; if (!b0 || !row.total) return `<span class="mute" title="This skill was not in the base">—</span>`;
    const p = (row.total / b0 - 1) * 100; if (Math.abs(p) < 0.05) return `<span class="dm-d">±0%</span>`;
    return `<span class="dm-d ${p > 0 ? "up" : "down"}">${p > 0 ? "+" : "−"}${Math.abs(p).toFixed(1)}%</span>`; };
  return `<div class="dm-tgt">
      <label>Target DEF <input type="number" id="dmdef" min="0" max="65535" value="${+T.def || 0}"></label>
      <label>Resistance <input type="number" id="dmres" min="-100" max="100" value="${+T.res || 0}">%</label>
      ${rows.length ? `<button class="btn sm" id="dmbase" title="Keep these numbers to compare your next changes with">${base ? "Update base" : "Set as base"}</button>` : ""}
    </div>
    ${rows.length ? `<table class="dm-tbl"><thead><tr><th>Skill</th><th class="r">Hits</th><th class="r">Per use</th>${base ? `<th class="r">vs base</th>` : ""}</tr></thead><tbody>
      ${rows.map(x => `<tr><td><a href="#/skill/${x.id}">${esc(x.sk.n)}</a>${x.ougi ? ` <span class="badge b-elite">OUGI</span>` : ""}<div class="mute dm-sub">Skill Force ${sfCapped(x.sf)}${x.capHits ? ` · ${x.capHits} hit${x.capHits > 1 ? "s" : ""} at the damage cap` : ""}</div></td>
        <td class="r num">${x.hits}</td><td class="r num"><b>${fmtM(x.total)}</b><div class="mute dm-sub">${fmtM(x.perHit)} / hit</div></td>${base ? `<td class="r">${delta(x)}</td>` : ""}</tr>`).join("")}
    </tbody></table>` : `<div class="mute" style="padding:10px 2px">${!r.weapon ? "Pick a weapon first." : [...(BUILD.weapons[BUILD.active]?.skills || []), ...(BUILD.weapons[BUILD.active]?.ougi || [])].some(id => SKBY[id]?.nd) ? "These skills heal or buff instead of dealing damage: see the Support tab." : "Give the active weapon some skills or ougi to see their damage."}</div>`}
    <div class="hint">Average per use (crit chance included) against a test target with the DEF and resistance above, damage cap ${fmtM(MAX_DMG + r.extraDmgLimit + capBuffSum(buildCaps()))}. Same formula as the Boss Simulator, which also handles real bosses.${base ? ` Base${baseW ? `: <b>${esc(baseW)}</b>,` : ""} set ${esc(base.when)}.` : ""}</div>`;
}
function bindDamagePanel(re){
  const set = () => { UI.dmgT = {def: +($("#dmdef")?.value || 0), res: +($("#dmres")?.value || 0)}; store("od2-bui", UI); };
  const t = fn => { clearTimeout(bindDamagePanel.t); bindDamagePanel.t = setTimeout(fn, 350); };
  if ($("#dmdef")) $("#dmdef").oninput = () => t(() => { set(); re(); });
  if ($("#dmres")) $("#dmres").oninput = () => t(() => { set(); re(); });
  if ($("#dmbase")) $("#dmbase").onclick = () => { const rows = buildDamageRows(calcBuild());
    const v = {}; rows.forEach(x => v[x.id] = x.total);
    const nb = {w: (BUILD.weapons[BUILD.active] || {}).id, v, when: new Date().toLocaleString("en-US", {month: "short", day: "numeric", hour: "2-digit", minute: "2-digit"})};
    try { localStorage.setItem("od2-dmgbase", JSON.stringify(nb)); } catch(e){}
    DMG_BASE = nb; re(); };
}
