"use strict";
/* OnigiriDex — dungeon schedule: weekday dungeons. The game day changes at 00:00 in Japan (UTC+9, no DST),
   everything shown to the player is converted to the clock of their own device. */
const WK = D.weekly || {days: {}, always: []};
const DAY_N = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"], DAY_S = DAY_N.map(x => x.slice(0, 3));
const DAY_MS = 864e5, JST_MS = 9 * 36e5;
// instant the current game day started, and its weekday (0 = Sunday)
const gameDayStart = (now = Date.now()) => Math.floor((now + JST_MS) / DAY_MS) * DAY_MS - JST_MS;
const gameWday = (now = Date.now()) => new Date(now + JST_MS).getUTCDay();
const localAt = ms => new Date(ms).toLocaleString("en-US", {weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23"}).replace(",", "");
const leftTxt = ms => { const m = Math.max(0, Math.ceil(ms / 6e4)); return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`; };
const SC_GROUPS = [
  ["Purgatorium", d => /-獄-$/.test(d.j)],
  ["Limited entries", d => /回数限定/.test(d.j)],
  ["Raids (Reward UP)", d => /討伐.*報酬UP/.test(d.j)],
  ["Raids", d => /討伐|狂乱の森|壊境/.test(d.j)],
  ["Skill cards, EXP and weapons", d => /探索|修練場/.test(d.j)],
  ["Defiled orbs", () => true],
];
const scGroup = d => SC_GROUPS.findIndex(g => g[1](d));
const scSort = (a, b) => scGroup(a) - scGroup(b) || Math.max(...b.L.map(L => L ? L.lv : 0)) - Math.max(...a.L.map(L => L ? L.lv : 0)) || a.n.localeCompare(b.n);
const scAll = () => Object.keys(WK.days).map(id => DUNBY[id]).filter(Boolean).sort(scSort);
const scOf = w => scAll().filter(d => WK.days[d.id].includes(w));
const scAlways = () => WK.always.map(id => DUNBY[id]).filter(Boolean);
const SCH = {day: null, view: "day"};

// dungeon page: the days it opens
function weekChips(id){
  if (WK.always.includes(id)) return `<span class="chip">Open every day</span>`;
  const ds = WK.days[id]; if (!ds) return "";
  const t = gameWday();
  return `<a class="sc-chips" href="#/dungeons/schedule" title="Game days (they change at ${localAt(gameDayStart()).split(" ").pop()} your time)">${[1,2,3,4,5,6,0].filter(w => ds.includes(w)).map(w => `<span class="chip ${w == t ? "now" : ""}">${DAY_S[w]}${w == t ? " · open now" : ""}</span>`).join("")}</a>`;
}
// home: what is open right now
function homeSchedule(){
  const t = gameWday(), list = scOf(t); if (!list.length) return "";
  const end = gameDayStart() + DAY_MS;
  return `<h2 class="home-h">Today's dungeons</h2><div class="card sc-home" data-sched>
    <div class="sc-home-h"><b>${DAY_N[t]} in game</b><span class="mute">changes in <span data-left>${leftTxt(end - Date.now())}</span> (${localAt(end)} your time)</span><a href="#/dungeons/schedule">Full schedule</a></div>
    <div class="chips">${list.map(d => `<span class="chip">${dunLink(d.id)}</span>`).join("")}</div></div>`;
}
function viewSchedule(){
  setCrumbs([["Dungeons", "#/dungeons"], ["Schedule"]]);
  const start = gameDayStart(), t = gameWday(), end = start + DAY_MS, sel = SCH.day == null ? t : SCH.day;
  const always = scAlways(), order = [0,1,2,3,4,5,6].map(k => (t + k) % 7);
  const groups = list => SC_GROUPS.map((g, k) => [g[0], list.filter(d => scGroup(d) == k)]).filter(g => g[1].length);
  let body;
  if (SCH.view == "week"){
    const wk = [1,2,3,4,5,6,0];
    body = `<div class="wrap"><table class="tbl sc-tbl"><thead><tr><th>Dungeon</th>${wk.map(w => `<th class="d">${DAY_S[w]}${w == t ? "<br>today" : ""}</th>`).join("")}</tr></thead><tbody>
      ${groups(scAll()).map(([n, ds]) => `<tr class="g"><td colspan="8">${n}</td></tr>` + ds.map(d => `<tr><td>${dunLink(d.id)}</td>${wk.map(w => `<td class="d ${w == t ? "now" : ""}">${WK.days[d.id].includes(w) ? `<span class="dot" role="img" aria-label="${DAY_N[w]}"></span>` : ""}</td>`).join("")}</tr>`).join("")).join("")}
      </tbody></table></div>`;
  } else {
    const list = scOf(sel);
    body = `<div class="sc-days" role="group" aria-label="Game day">${order.map((w, k) => `<button class="sc-day ${w == sel ? "on" : ""}" data-scday="${w}" aria-pressed="${w == sel}"><b>${DAY_N[w]}</b><em>${k == 0 ? "Open now" : k == 1 ? "Next" : "&nbsp;"}</em><span>${localAt(start + k * DAY_MS)} → ${localAt(start + (k + 1) * DAY_MS)}</span></button>`).join("")}</div>
      ${groups(list).map(([n, ds]) => `<section class="region"><div class="region-h"><h2>${n}</h2><span class="count mute" style="font-size:12px">${ds.length}</span></div><div class="grid">${ds.map(dungeonCard).join("")}</div></section>`).join("")}`;
  }
  app.innerHTML = `${ph({title: "Dungeons", sub: "Which weekday dungeons are open on each game day."})}
  ${dungeonTabs("schedule")}
  <div class="sc-now" data-sched><div><span>Game day now</span><b>${DAY_N[t]}</b></div><div><span>Changes in</span><b data-left>${leftTxt(end - Date.now())}</b></div>
    <p>The game day changes at midnight in Japan, which is <b style="font-size:inherit">${localAt(end).split(" ").pop()}</b> on your clock. All times below are in your own time zone.</p>
    <div class="seg" role="group" aria-label="View"><button data-scview="day" class="${SCH.view == "day" ? "on" : ""}">By day</button><button data-scview="week" class="${SCH.view == "week" ? "on" : ""}">Whole week</button></div></div>
  ${body}
  ${always.length ? `<section class="region"><div class="region-h"><h2>Open every day</h2><span class="count mute" style="font-size:12px">${always.length}</span></div><div class="grid">${always.map(dungeonCard).join("")}</div></section>` : ""}
  <p class="faint" style="font-size:12px">From the Japanese client's game files. Events can open extra dungeons.</p>`;
  $$("[data-scday]").forEach(b => b.onclick = () => { SCH.day = +b.dataset.scday == gameWday() ? null : +b.dataset.scday; viewSchedule(); bindSchedule(); $(`[data-scday="${b.dataset.scday}"]`)?.focus({preventScroll: true}); });
  $$("[data-scview]").forEach(b => b.onclick = () => { SCH.view = b.dataset.scview; viewSchedule(); bindSchedule(); });
}
// countdown; when the game day turns, the page is drawn again
function bindSchedule(){
  clearInterval(bindSchedule.t);
  if (!$("[data-sched]")) return;
  const day = gameDayStart();
  bindSchedule.t = setInterval(() => {
    if (!$("[data-sched]")) return clearInterval(bindSchedule.t);
    if (gameDayStart() != day){ SCH.day = null; return route(); }
    $$("[data-sched] [data-left]").forEach(e => e.textContent = leftTxt(day + DAY_MS - Date.now()));
  }, 10000);
}
