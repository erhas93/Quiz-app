// Gemeinsame Bausteine der Ansichten (Design A · Kompakt)
import { serverNow } from "../firebase.js";
import { an, animKey } from "./anim.js";
import { isFree, hintReqOf, questionImg, isHints, hintLevel, hintPoints, HINT_MAX, esc, activePlayers, spectatorsOf, scoreOf, answersFor, qCount, isOpenType, timerLeft, speedLead, fmtMs, jokerOf, resultFor, ranking, isDuel, playOrder, isStartQ, pickOf, DUEL_TURNS, DIFF_LABEL, pointsOf, fmtNum, isYearQ } from "../model.js";

export const L = i => String.fromCharCode(65 + i);

// ── Symbole (Strich-SVG, erben die Textfarbe) ──
const svg = (d, s = 22) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
export const ICON = {
  dots: s => svg('<circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/>', s),
  check: s => svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>', s),
  x: s => svg('<path d="M6 6l12 12M18 6L6 18"/>', s),
  chev: s => svg('<path d="M9 6l6 6-6 6"/>', s),
  back: s => svg('<path d="M15 6l-6 6 6 6"/>', s),
  clock: s => svg('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', s),
  share: s => svg('<circle cx="18" cy="5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="19" r="2.5"/><path d="M8.2 10.8l7.6-4.4M8.2 13.2l7.6 4.4"/>', s),
  eye: s => svg('<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>', s),
  play: s => svg('<path d="M7 5l12 7-12 7z"/>', s),
  pause: s => svg('<path d="M8 5v14M16 5v14"/>', s),
  reset: s => svg('<path d="M4 12a8 8 0 1 0 2.5-5.8"/><path d="M4 4v4h4"/>', s),
  theme: s => svg('<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 0 0 16z" fill="currentColor"/>', s),
  full: s => svg('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>', s),
  bug: s => svg('<rect x="7" y="8" width="10" height="12" rx="5"/><path d="M12 8V5M9 5l1.5 2M15 5l-1.5 2M3 13h4M17 13h4M4 19l3-2M20 19l-3-2"/>', s),
  trash: s => svg('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>', s),
  bulb: s => svg('<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/>', s),
  search: s => svg('<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>', s)
};

// ── Kopfzeile außerhalb des Spiels ──
export function topBar(title, sub = "", { back = null, connected = true } = {}) {
  const left = back ? `<button class="icon-btn" data-act="${back}" aria-label="Zurück">${ICON.back()}</button>` : "";
  return `<div class="top">${left}
    <div class="top-main"><div class="top-title">${title}</div>${sub ? `<div class="top-sub">${sub}</div>` : ""}</div>
    ${menuBtn(connected)}</div>`;
}
export const helpBtn = () => `<button class="icon-btn help-btn" data-act="howto" aria-label="So läuft's – Kurzanleitung">?</button>`;
export const menuBtn = (connected = true) =>
  `<button class="icon-btn" data-act="menu" aria-label="Menü">${ICON.dots()}${connected ? "" : '<span class="badge"></span>'}</button>`;

// ── Segmentierte Fragenleiste ──
// Spieler: eigene Ergebnisse grün/rot; Moderator/Zuschauer: alle richtig grün, keiner rot, gemischt gold
export function segBar(room, uid, own) {
  if (isDuel(room)) return duelSegBar(room, uid, own);
  const total = qCount(room);
  const g = room.game || {};
  const qi = g.qIndex ?? 0;
  const players = activePlayers(room);
  let html = "";
  for (let i = 0; i < total; i++) {
    const r = resultFor(room, i);
    let cls = "";
    if (r && (i < qi || (i === qi && g.phase === "revealed") || g.phase === "finished")) {
      if (own) cls = r.points?.[uid] ? "ok" : "no";
      else {
        const n = players.filter(p => r.points?.[p.uid]).length;
        cls = n === 0 ? "no" : n === players.length ? "ok" : "mix";
      }
    } else if (i === qi && g.phase !== "finished") cls = "cur";
    html += `<span class="seg ${cls}"></span>`;
  }
  return `<div class="segs" aria-label="Fortschritt: Frage ${qi + 1} von ${total}">${html}</div>`;
}

// Duell: Segmente in Spielreihenfolge (Startfrage + 14 Züge); Farbe = wer die Punkte bekam
function duelSegBar(room, uid, own) {
  const order = playOrder(room), total = qCount(room), g = room.game || {};
  let html = "";
  for (let k = 0; k < total; k++) {
    const qi = order[k];
    const r = qi != null ? resultFor(room, qi) : null;
    let cls = "";
    if (r && !(qi === g.qIndex && g.phase !== "revealed" && g.phase !== "finished" && g.phase !== "board")) {
      const winners = Object.entries(r.points || {}).filter(([, v]) => v > 0).map(([u]) => u);
      if (own) cls = r.points?.[uid] ? "ok" : winners.length ? "no" : "";
      else cls = !winners.length ? "no" : winners.length > 1 ? "mix" : "ok";
      if (!cls) cls = "none";
    } else if (qi != null && qi === g.qIndex) cls = "cur";
    html += `<span class="seg ${cls}"></span>`;
  }
  return `<div class="segs" aria-label="Duell: ${order.length} von ${total} Feldern gespielt">${html}</div>`;
}

// ── Kopf im Spiel: eine Zeile mit Fragenzähler (darunter Timer bzw. Rolle), Spielern und Menü, darunter die Fragenleiste ──
// Timer: Zahl/Balken werden per requestAnimationFrame aktualisiert (ids tchip/tnum/tbar)
function headCount(room, mode) {
  const qi = room.game?.qIndex ?? 0;
  const n = isDuel(room) ? (isStartQ(room, qi) ? "Start" : `${pickOf(room, qi)?.turn || "?"}/${DUEL_TURNS}`) : `${qi + 1}/${qCount(room)}`;
  const specN = spectatorsOf(room).length;
  let sub = "";
  if ((room.settings?.timerMode || "none") !== "none") {
    const off = room.game?.phase !== "answering";
    sub = `<span class="timer-chip${off ? " off" : ""}" id="tchip"><span class="t-num" id="tnum">${Math.ceil(timerLeft(room, Date.now()))}s</span></span>`;
  } else if (room.meta?.test) sub = `<span class="gh-sub test">Test</span>`;
  else if (mode === "spec") sub = `<span class="gh-sub">schaut zu</span>`;
  else if (specN) sub = `<span class="gh-sub" aria-label="${specN} Zuschauer">${ICON.eye(12)} ${specN}</span>`;
  return `<div class="gh-n"><b aria-label="${isDuel(room) ? "Zug" : "Frage"} ${n}">${n}</b>${sub}</div>`;
}
function timerBar(room) {
  if ((room.settings?.timerMode || "none") === "none") return "";
  const sec = room.settings?.timerSec || 30;
  const pct = Math.max(0, Math.min(100, timerLeft(room, Date.now()) / sec * 100));
  return `<div class="tbar"><div class="tbar-fill" id="tbar" style="width:${pct}%"></div></div>`;
}
export function gameHeader(s, mode) {
  const room = s.room, uid = s.uid;
  return `<div class="gh${mode === "mod" ? " mod" : ""}">${headCount(room, mode)}${mode === "mod" ? modChips(room) : playerChips(room, uid)}${menuBtn(s.connected)}</div>
    <div class="gh-line">${segBar(room, uid, mode === "player")}</div>${timerBar(room)}`;
}

// Höchstpunktzahl der Partie – Maß für die Balken in den Spielerkarten
function maxPoints(room) {
  if (isHints(room)) return qCount(room) * (HINT_MAX + 1);
  if (isDuel(room)) return (room.questions || []).reduce((a, q) => a + (q ? pointsOf(q) : 0), 0) || 30;
  return qCount(room);
}
const chipBar = (room, p, max) => `<span class="chip-bar"><i data-bar="cb.${p.uid}" style="width:${Math.max(0, Math.min(100, scoreOf(room, p.uid) / (max || 1) * 100))}%"></i></span>`;

// Stand eines Spielers bei offener Frage: eingeloggt, möchte einen Hinweis oder überlegt noch
function answerState(room, p, a) {
  if (a) return "in";
  if (room.game?.phase !== "answering") return "none";
  return isHints(room) && isFree(room) && hintLevel(room) < HINT_MAX && hintReqOf(room, p.uid) ? "want" : "think";
}
const STATE_TXT = { in: "hat eingeloggt", want: "möchte einen Hinweis", think: "überlegt noch", none: "keine Antwort" };

function playerChips(room, uid) {
  const g = room.game || {};
  const qi = g.qIndex ?? 0;
  const answers = answersFor(room, qi);
  const open = g.phase === "answering" || g.phase === "locked";
  const lead = isHints(room) ? null : speedLead(room)?.leader?.uid;
  const K = animKey(room);
  const ps = activePlayers(room), max = maxPoints(room);
  return `<div class="chips n${ps.length}">${ps.map((p, pi) => {
    let st = "";
    const state = open ? answerState(room, p, answers[p.uid]) : "";
    // Haken = hat getippt. Hinweis-Modus: bei wie vielen Punkten, sehen die Mitspieler nicht
    if (open) st = `<span class="chip-st st-${state}${state === "in" || state === "want" ? " an-chk" : ""}" role="img" aria-label="${STATE_TXT[state]}"${state === "in" || state === "want" ? an(K + ":chk:" + p.uid + state + (state === "want" ? hintLevel(room) : "")) : ""}>${state === "in" ? ICON.check(16) : state === "want" ? "💡" : state === "think" ? "⏳" : "–"}</span>`;
    if (open && jokerOf(room, p.uid)?.q === qi) st = `<span class="chip-st gold">50:50</span>` + st;
    return `<div class="chip c${pi}${state ? " is-" + state : ""}${p.uid === uid ? " me" : ""}${p.online ? "" : " away"}">
      <span class="chip-name">${esc(p.name)}${lead === p.uid ? " ⚡" : ""}</span><span class="chip-r">${st}${ptsHtml(room, p.uid)}</span>${chipBar(room, p, max)}</div>`;
  }).join("")}</div>`;
}

// Moderator: Zeit und Joker direkt in der Karte des Spielers
function modChips(room) {
  const g = room.game || {};
  const qi = g.qIndex ?? 0;
  const q = room.questions?.[qi];
  const answers = answersFor(room, qi);
  const res = resultFor(room, qi);
  const mcOpen = q && !isOpenType(q) && g.phase === "answering" && !isHints(room);
  const ps = activePlayers(room), max = maxPoints(room);
  return `<div class="chips n${ps.length}">${ps.map((p, pi) => {
    const a = answers[p.uid];
    const j = jokerOf(room, p.uid);
    let sub = a ? (isHints(room) ? `✓ ${hintPoints(a.h)} P` : (typeof a.ms === "number" ? `${fmtMs(a.ms)} ✓` : "✓")) : (g.phase === "answering" ? "denkt …" : "–");
    if (a && !isHints(room) && res?.fastestUid === p.uid) sub = `${fmtMs(a.ms)} ⚡`;
    let jk = "";
    if (j && j.q === qi) jk = `<span class="chip-st gold">50:50</span>`;
    else if (mcOpen && !j) jk = `<button class="mini-btn" data-act="joker" data-arg="${p.uid}" ${a ? "disabled" : ""} aria-label="50:50-Joker für ${esc(p.name)}">50:50</button>`;
    return `<div class="chip2 c${pi}${p.online ? "" : " away"}">
      <div class="chip2-r"><span class="chip-name">${esc(p.name)}</span>${ptsHtml(room, p.uid)}</div>
      <div class="chip2-r"><span class="chip2-sub${a ? " an-chk" : ""}"${a ? an(animKey(room) + ":chk:" + p.uid) : ""}>${sub}</span>${jk}</div>${chipBar(room, p, max)}</div>`;
  }).join("")}</div>`;
}

// Punktzahl in der Spielerkarte: zählt nach dem Auflösen hoch, darüber steigt kurz „+N“ auf
function ptsHtml(room, uid) {
  const g = room.game || {}, qi = g.qIndex ?? 0;
  const K = animKey(room);
  const got = g.phase === "revealed" ? resultFor(room, qi)?.points?.[uid] || 0 : 0;
  const fl = got ? `<span class="pts-float an-float${got < 0 ? " neg" : ""}"${an(K + ":fl:" + uid, 250)}>${got > 0 ? "+" : "−"}${Math.abs(got)}</span>` : "";
  return `<span class="chip-pts${got > 0 ? " an-pts" : got < 0 ? " an-pts neg" : ""}"${got ? an(K + ":pp:" + uid, 250) : ""} data-cnt="${room.meta?.createdAt || 0}.${room.game?.startedAt || 0}.${uid}">${scoreOf(room, uid)}</span>${fl}`;
}

// ── Frage, Hintergrund, Ergebnis ──
// Bild zur Frage in einem Kasten mit fester Höhe, damit beim Laden nichts verrutscht. Der Alternativtext verrät nichts.
// row: Bild links neben dem Text (platzsparend; auf niedrigen Bildschirmen immer, siehe app.css)
export const withPic = (q, text, row = false) => questionImg(q)
  ? `<div class="q-withpic${row ? " row" : ""}"><div class="q-pic" role="button" aria-label="Bild vergrößern"><img src="${esc(q.img)}" alt="Bild zur Frage" decoding="sync" draggable="false"><span class="pic-zoom" aria-hidden="true">🔍</span></div>${text}</div>` : text;
// Rechts in der Karte sitzt der Schwierigkeits-Regler (nicht für Zuschauer). „Fakten“ steht erst nach dem Auflösen unten bei den Knöpfen.
export function questionCard(q, { room = null, picRow = false, rate = "" } = {}) {
  let type = q.type === "estimate" ? `<span class="q-type">Schätzfrage</span>` : q.type === "open" ? `<span class="q-type">Freitext</span>` : "";
  if (q.diff) type += `<span class="q-type diff d${q.diff}">${DIFF_LABEL[q.diff] || ""} · ${pointsOf(q)} P</span>`;
  const K = room ? animKey(room) : "x";
  const cat = q.cat || type ? `<div class="q-cat">${q.cat ? `<span>${esc(q.cat)}</span>` : ""}${type}</div>` : "";
  return `<div class="q-card an-qin"${an(K + ":q")}><div class="q-main">${cat}${withPic(q, `<div class="q-text">${esc(q.q)}</div>`, picRow)}</div>${rate}</div>`;
}
export const factButton = q => q?.fact || q?.erklaerung
  ? `<button class="btn-sq factb" data-act="toggleFact" aria-label="Fakten zur Frage anzeigen">${ICON.bulb(20)}<span>Fakten</span></button>` : "";

// Schwierigkeit bewerten: drei Stufen von unten (leicht) über passt nach oben (schwer), ziehen oder tippen, nochmal tippen = zurücknehmen.
// Gespeichert werden die drei alten Kennungen weiter, damit die Statistik zusammenpasst.
export const RATE = [null, "easy", "ok", "hard"];
export const RATE_TXT = ["", "leicht", "passt", "schwer"];
export function myRating(room, qi, uid) {
  const v = room?.players?.[uid]?.role === "moderator" ? room.feedback?.[qi] : room?.players?.[uid]?.fb?.["q" + qi];
  return Math.max(0, RATE.indexOf(v || "–"));
}
export function rateRail(room, qi, uid, live = null) {
  const v = live ?? myRating(room, qi, uid);
  return `<div class="rail v${v}" role="slider" tabindex="0" aria-orientation="vertical" aria-label="Schwierigkeit der Frage bewerten" aria-valuemin="0" aria-valuemax="3" aria-valuenow="${v}" aria-valuetext="${v ? RATE_TXT[v] : "nicht bewertet"}">
    <span class="rail-l">schwer</span>${[3, 2, 1].map(i => `<i class="${i <= v ? "on" : ""}"></i>`).join("")}<span class="rail-l">leicht</span><span class="rail-tip"></span></div>`;
}
// „Fehler“ und „unverständlich“ stehen im Menü ⋯
export function reportItems(room, qi, uid) {
  if (qi == null || qi < 0 || !room?.questions?.[qi] || room.meta?.status !== "running" || room.game?.intro) return "";
  const me = room.players?.[uid];
  if (!me || me.role === "spectator") return "";
  const bad = !!me.bad?.["q" + qi], unc = !!me.unclear?.["q" + qi];
  const box = on => `<span class="mi-box${on ? " on" : ""}">${on ? ICON.check(16) : ""}</span>`;
  return `<div class="sheet-lab">Diese Frage melden</div>
    <button class="sheet-item" data-act="badQ" aria-pressed="${bad}">${box(bad)}Enthält einen Fehler</button>
    <button class="sheet-item" data-act="unclear" aria-pressed="${unc}">${box(unc)}Ist unverständlich</button>`;
}

// Kurze Antworten passen zu zweit nebeneinander (A B / C D)
export const shortAnswers = q => (q?.a || []).length === 4 && q.a.every(t => { const x = String(t); return x.length <= 24 && x.split(/[\s-]+/).every(w => w.length <= 13); });

// Hinweis-Modus: eingeblendete Hinweise (Moderator sieht alle vorab, abgedunkelt) und aktuelle Punktzahl
export function hintsBlock(room, q, { all = false, local = {} } = {}) {
  if (!isHints(room) || !Array.isArray(q?.hints)) return "";
  // Ein Hinweisfeld fester Höhe statt einer Liste: zeigt den neuesten Hinweis, ältere über die Reiter 1–3.
  // So rutschen die Antworten nicht weiter nach unten, wenn Hinweise dazukommen.
  const n = hintLevel(room), phase = room.game?.phase, qi = room.game?.qIndex ?? 0;
  const over = phase === "shown" || phase === "revealed";
  const shown = over ? HINT_MAX : n;                       // so viele sind für Spieler sichtbar
  const t = local.hintTab;
  const def = all && !over && n < HINT_MAX ? n : shown - 1; // Moderator: nächster Hinweis als Vorschau
  let cur = t && t.qi === qi && t.lvl === n && t.over === over ? t.i : def;
  if (cur >= HINT_MAX) cur = HINT_MAX - 1;
  const K = animKey(room);
  const tabs = n || all || over ? q.hints.slice(0, HINT_MAX).map((_, i) => {
    const vis = i < shown;
    const cls = [vis ? "vis" : all ? "ahead" : "hid", i === cur ? "on" : ""].join(" ");
    return `<button class="hb-tab ${cls}" ${vis || all ? `data-act="hintTab" data-arg="${i}"` : "disabled"} aria-label="Hinweis ${i + 1}${vis ? "" : " (noch verdeckt)"}">${i + 1}</button>`;
  }).join("") : "";
  let text = "";
  if (cur >= 0) text = cur < shown ? esc(q.hints[cur]) : `<span class="hb-ahead">Als Nächstes · nur du siehst ihn:</span> ${esc(q.hints[cur])}`;
  const pts = hintPoints(n);
  const head = phase === "answering" ? `<b>${pts} ${pts === 1 ? "Punkt" : "Punkte"}</b>${n || all ? "" : " · noch kein Hinweis"}` : "Alle Hinweise";
  const isNew = cur === n - 1 && !over;
  // Ohne Hinweis nur eine Zeile; mit Hinweis wächst das Feld nach unten in den freien Platz, die Antworten bleiben stehen
  return `<div class="hintbox${text ? "" : " empty"}"><div class="hb-top"><span class="hb-pts">${head}</span><span class="hb-tabs">${tabs}</span></div>
    ${text ? `<div class="hb-text${cur >= shown ? " ahead" : ""}${isNew ? " an-hint" : ""}"${isNew ? an(K + ":h" + n) : ""}><span>${text}</span></div>` : ""}</div>`;
}

// Hintergrund: Blatt von unten über dem Spielbildschirm. Öffnen über den Fakten-Knopf in der Fragekarte,
// schließen über „Schließen“, einen Tipp daneben oder die Zurück-Taste
export function factPanel(q, open, { title = "Hintergrund", animate = false } = {}) {
  const fact = q?.fact || q?.erklaerung;
  if (!fact || !open) return "";
  const sol = q.type === "estimate" || q.type === "open" ? formatValue(q, q.answer) : esc(q.a?.[q.r] ?? "");
  return `<div class="fact-bg${animate ? " in" : ""}" id="fact-page" data-act="factBg"><div class="fact-sheet" role="dialog" aria-label="${esc(title)}">
      <div class="sheet-grip"></div>
      <div class="fact-head"><div class="fact-h">${ICON.bulb(16)} ${esc(title)}</div><button class="btn btn-ghost btn-sm" data-act="toggleFact">Schließen</button></div>
      <div class="fact-scroll">
        ${withPic(q, `<div class="fact-q">${esc(q.q)}</div>`, true)}
        ${sol ? `<div class="fact-sol"><b>Richtig:</b> ${sol}</div>` : ""}
        <div class="fact-text">${esc(fact)}</div>
      </div>
    </div></div>`;
}

// Ergebnis im festen Fußbereich: eine Zeile so hoch wie ein Knopf, optional mit Knopf rechts (Host)
export function resultSlot(kind, big, sub, key, btn = "") {
  const ico = kind === "ok" ? ICON.check(18) : kind === "no" ? ICON.x(18) : "–";
  return `<div class="actions-row"><div class="result slim ${kind} an-res"${an(key)}><span class="result-ico">${ico}</span>
    <div class="result-tx"><div class="result-big">${big}</div>${sub ? `<div class="result-sub">${sub}</div>` : ""}</div></div>${btn}</div>`;
}

// Zwischenstand in einem Satz
export function standing(room, uid) {
  const rk = ranking(room);
  if (!rk.length) return "";
  if (rk.length === 1) { const p = rk[0]; return `${p.correct} von ${(room.game?.qIndex ?? 0) + 1} richtig`; }
  const top = rk[0], second = rk[1];
  if (top.score === second.score) {
    const tied = rk.filter(p => p.score === top.score);
    return tied.length === rk.length ? `Gleichstand ${top.score} : ${second.score}` : `Gleichstand vorne: ${tied.map(p => esc(p.name)).join(" & ")}`;
  }
  const pair = `${top.score} : ${second.score}`;
  return top.uid === uid ? `Du führst ${pair}` : `${esc(top.name)} führt ${pair}`;
}

export function resultBanner(kind, big, sub) {
  const ico = kind === "ok" ? ICON.check(20) : kind === "no" ? ICON.x(20) : "–";
  return `<div class="result ${kind}"><span class="result-ico">${ico}</span>
    <div style="flex:1;min-width:0"><div class="result-big">${big}</div>${sub ? `<div class="result-sub">${sub}</div>` : ""}</div></div>`;
}

// ── Lobby: Plätze 2×2 ──
export function slots(room, uid, max = 4) {
  const ps = activePlayers(room);
  let html = ps.map(p => `<div class="slot${p.ready ? " ready" : ""}${p.uid === uid ? " me" : ""}">
      <span class="dot ${p.online ? "on" : "off"}"></span><span class="slot-name">${esc(p.name)}</span>
      <span class="slot-tag">${p.ready ? "Bereit ✓" : "wartet"}</span></div>`).join("");
  for (let i = ps.length; i < max; i++) html += `<div class="slot empty">frei</div>`;
  return `<div class="slots">${html}</div>`;
}
export function spectatorLine(room) {
  const sp = spectatorsOf(room);
  if (!sp.length) return "";
  return `<div class="meta-line">${ICON.eye(16)} ${sp.length === 1 ? "1 Zuschauer" : `${sp.length} Zuschauer`}: ${sp.map(p => esc(p.name)).join(", ")}</div>`;
}

export const shortName = n => esc(String(n || "").slice(0, 6));

export function formatValue(q, v) {
  if (v == null) return "";
  if (!isOpenType(q)) return esc(q.a?.[v] ?? v);
  if (q.type === "estimate" && typeof v === "number") return fmtNum(q, v);
  return esc(v);
}
