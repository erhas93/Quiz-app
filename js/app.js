// Einstieg: Identität, Abo auf den Raum, Rendern, Ereignisse
import { runAnims } from "./views/anim.js";
import { db, ref, get, initIdentity, ROOM_ID, CREATE_MODE, serverNow, goRoom, goOverview, newRoomCode, normCode, clearCreateParam } from "./firebase.js";
import { store, subscribe, onRender, rerender, setLocal, subscribePackData } from "./store.js";
import { syncPresence, watchVisibility } from "./presence.js";
import { DBG } from "./debug.js";
import * as A from "./actions.js";
import { loadPackList } from "./packs.js";
import { skipAt, questionImg, meIn, allAnswered, resultFor, esc, isStale, moderatorAway, timerLeft, isFree, hostUid, hostSuccessor, unjudgedCount, waitingForNext, nextOf, isOpenType, activePlayers, isSoloFree, autoJudge, answerOf, judgmentOf, isDuel, duelOf, freeCells, PICK_SEC, DRAW_MS, PICKED_MS, HOST_AWAY_MS, isYearQ, isHints, HINT_MAX, hintWaiting, hintReqOf } from "./model.js";
import { duelBoardView, drawFrame } from "./views/duel.js";
import { introView, howtoSheet, markCombo } from "./views/howto.js";
import { testSetupView } from "./views/overview.js";
import { statsView } from "./views/stats.js";
import { tick as botTick, startBotClock, createTestRoom, botModActions, ownerSteersBotMod, testOf } from "./bots.js";

// Lobby-Steuerung: im Testraum „Ich spiele“ laufen die Einstellungen über den Bot-Moderator
const C = () => botModActions() || A;
import { overviewView } from "./views/overview.js";
import { ICON, RATE, RATE_TXT, myRating, reportItems } from "./views/common.js";
import { vibrate, keepAwake, share, initNative, isApp, setBarStyle } from "./native.js";
import { homeView } from "./views/home.js";
import { modLobbyView, playerLobbyView, spectatorLobbyView } from "./views/lobby.js";
import { playerGameView } from "./views/player.js";
import { modGameView } from "./views/moderator.js";
import { resultsView } from "./views/results.js";
import { packPickerView } from "./views/packs.js";

import { VERSION } from "./version.js";
export { VERSION };
const $ = id => document.getElementById(id);

// ── Welche Ansicht? Nur aus dem Zustand abgeleitet ─────────────────────────
function pickView(s) {
  if (s.local.stats) return { key: "stats", html: statsView(s) };
  if (!s.loaded) return { key: "loading", html: `<div class="screen"><div class="body center"><div class="spin"></div></div></div>` };
  if (!ROOM_ID) return s.local.testSetup ? { key: "testSetup", html: testSetupView(s) } : { key: "overview", html: overviewView(s, serverNow()) };
  const room = s.room;
  const status = room?.meta?.status || "none";
  const me = meIn(room, s.uid);
  const dismissed = s.local.dismissed && s.local.dismissed === `${room?.meta?.createdAt}:${room?.meta?.finishedAt}`;
  if (!me || status === "none" || status === "abandoned" || (status === "finished" && dismissed)) return { key: "home", html: homeView(s, serverNow()) };
  const steers = me.role === "moderator" || (isFree(room) && hostUid(room) === s.uid && me.role === "player");
  if (status === "lobby") {
    if (steers || ownerSteersBotMod(room, s.uid)) return s.local.picker ? { key: "modLobby", html: packPickerView(s) } : { key: "modLobby", html: modLobbyView(s, me) };
    if (me.role === "spectator") return { key: "specLobby", html: spectatorLobbyView(s, me) };
    return { key: "plLobby", html: playerLobbyView(s, me) };
  }
  if (status === "running" && room.game?.intro) return { key: "intro", html: introView(s, me) };
  if (status === "running" && isDuel(room) && ["board", "drawing", "picked"].includes(room.game?.phase))
    return { key: me.role === "moderator" ? "modGame" : "plGame", html: duelBoardView(s, me) };
  if (status === "running") return me.role === "moderator" ? { key: "modGame", html: modGameView(s, me) } : { key: "plGame", html: playerGameView(s, me) };
  if (status === "finished") return { key: "results", html: resultsView(s, me) };
  return { key: "home", html: homeView(s, serverNow()) };
}

let lastView = "", lastHtml = "";
// Startbildschirm mit Logo: mindestens kurz zeigen, ausblenden sobald die erste echte Ansicht steht
const splashStart = performance.now();
let splashGone = false;
function hideSplash() {
  if (splashGone) return;
  splashGone = true;
  const el = document.getElementById("splash");
  if (!el) return;
  setTimeout(() => { el.classList.add("out"); setTimeout(() => el.remove(), 400); }, Math.max(0, 900 - (performance.now() - splashStart)));
}
setTimeout(hideSplash, 6000);

// Alle Bilder der Runde schon zu Spielbeginn laden
const picCache = new Map();
function preloadPics(room) {
  if (room?.meta?.status !== "running") return;
  for (const q of Object.values(room.questions || {})) {
    const src = questionImg(q);
    if (src && !picCache.has(src)) { const im = new Image(); im.src = src; picCache.set(src, im); }
  }
}

// Bild antippen: groß über allem zeigen, ein weiterer Tipp schließt es. Liegt außerhalb von #app und übersteht Aktualisierungen.
let zoomed = null;
function closeZoom() { zoomed?.el.remove(); zoomed = null; }
document.addEventListener("click", e => {
  if (zoomed) { e.preventDefault(); e.stopPropagation(); closeZoom(); return; }
  const src = e.target.closest?.(".q-pic")?.querySelector("img")?.getAttribute("src");
  if (!src) return;
  const el = document.createElement("div"), im = new Image();
  el.className = "pic-full"; im.src = src; im.alt = "Bild zur Frage"; el.append(im);
  document.body.append(el);
  zoomed = { el, src };
  DBG.log("Bild groß", src);
}, true);

function render(s) {
  // Fokus und Cursor eines Eingabefelds über das Neuzeichnen retten
  const ae = document.activeElement;
  const focus = ae && ae.id && ae.tagName === "INPUT" ? { id: ae.id, start: ae.selectionStart, end: ae.selectionEnd, value: ae.value } : null;
  const scroller = document.querySelector("#app .body");
  const scrollTop = scroller?.scrollTop || 0;

  const v = pickView(s);
  const html = banners(s) + v.html + (s.local.menu ? menuSheet(s) : "") + (s.local.howto && s.room ? howtoSheet(s) : "");
  // Unverändertes HTML nicht neu setzen: sonst gehen Taps verloren, die genau während eines Updates passieren
  if (html === lastHtml) { afterRender(s, v.key); return; }
  lastHtml = html;
  // Fragebild über das Neuzeichnen behalten, sonst flackert es bei jeder Aktualisierung
  const pics = [...document.querySelectorAll("#app .q-pic img")];
  $("app").innerHTML = html;
  for (const im of document.querySelectorAll("#app .q-pic img")) {
    const i = pics.findIndex(p => p.getAttribute("src") === im.getAttribute("src"));
    if (i >= 0) im.replaceWith(pics.splice(i, 1)[0]);
  }
  if (zoomed && ![...document.querySelectorAll("#app .q-pic img")].some(im => im.getAttribute("src") === zoomed.src)) closeZoom();   // neue Frage
  preloadPics(s.room);
  if (s.local.factAnim) { s.local.factAnim = false; lastHtml = ""; }

  if (v.key === lastView) { const sc = document.querySelector("#app .body"); if (sc) sc.scrollTop = scrollTop; }
  if (v.key !== lastView) DBG.log("Ansicht", v.key);
  lastView = v.key;
  if (focus) { const el = $(focus.id); if (el) { el.value = focus.value; el.focus(); try { el.setSelectionRange(focus.start, focus.end); } catch {} } }

  afterRender(s, v.key);
}

function banners(s) {
  let h = "";
  if (s.loaded && !s.connected) h += `<div class="banner warn">Verbindung getrennt – verbinde neu …</div>`;
  if (ROOM_ID && testOf(s.room) && !(s.room?.meta?.status === "running" && ["answering", "locked", "shown", "revealed"].includes(s.room.game?.phase))) h += `<div class="test-badge">Testraum</div>`;
  if (s.local.update) h += `<div class="banner warn"><span>Neue Version ${esc(s.local.update)} verfügbar</span><button data-act="reload">Neu laden</button></div>`;
  else if (ROOM_ID && s.room?.players) {
    const odd = Object.entries(s.room.players).filter(([u, p]) => p?.v && p.v !== VERSION && p.role !== "spectator" && !p.left).map(([, p]) => `${esc(p.name)} (${esc(p.v)})`);
    if (odd.length) h += `<div class="banner warn"><span>Andere App-Version bei ${odd.join(", ")} – dort bitte neu laden</span></div>`;
  }
  if (s.local.error) h += `<div class="banner err"><span>${esc(s.local.error)}</span><button data-act="clearError">OK</button></div>`;
  return h;
}

// Menü als Blatt von unten: Design, Vollbild, Debug, Raum zurücksetzen
function menuSheet(s) {
  const light = document.documentElement.getAttribute("data-theme") === "light";
  return `<div class="sheet-bg" data-act="closeMenu"><div class="sheet" role="dialog" aria-label="Menü">
    <div class="sheet-grip"></div>
    ${reportItems(s.room, s.room?.game?.qIndex, s.uid)}
    ${s.room?.game && s.room?.meta?.status === "running" ? `<button class="sheet-item" data-act="howto">${ICON.bulb(22)}So läuft's – Regeln</button>` : ""}
    <button class="sheet-item" data-act="theme">${ICON.theme()}${light ? "Dunkles Design" : "Helles Design"}</button>
    <button class="sheet-item browser-only" data-act="fullscreen">${ICON.full()}Vollbild</button>
    <button class="sheet-item" data-act="stats">${ICON.search()}Statistik</button>
    <button class="sheet-item" data-act="debug">${ICON.bug()}Debug-Log</button>
    ${ROOM_ID ? `<button class="sheet-item" data-act="overview">${ICON.back()}Zur Raumübersicht</button>
    <button class="sheet-item danger" data-act="resetAll">${ICON.trash()}Raum zurücksetzen</button>` : ""}
    <div class="sheet-info"><span class="dot ${s.connected ? "on" : "off"}"></span>${s.connected ? "Verbunden" : "Keine Verbindung"} · ${ROOM_ID ? `Raum ${esc(ROOM_ID)}` : "Übersicht"} · ${VERSION}</div>
  </div></div>`;
}

let revealVibed = null;
let lockRequested = null, abandonChecked = null, createDone = false;
const once = new Set();   // Automatik-Schritte nur einmal je Schlüssel auslösen
// Schlüssel pro Runde: nach „Neue Runde“ im selben Raum gibt es dieselben Fragenummern wieder
const roundKey = room => `${room?.meta?.createdAt}:${room?.meta?.startedAt || 0}`;

const INTRO_OUT_MS = 1600;   // so lange steht „Alle bereit“, bevor die erste Frage kommt
function doOnce(key, fn, delay = 0) {
  if (once.has(key)) return;
  once.add(key);
  delay ? setTimeout(fn, delay) : fn();
}
function afterRender(s, key) {
  runAnims($("app"));
  noteFresh();
  fitScreen(s);
  requestAnimationFrame(updateMore);
  if (key !== "loading") hideSplash();
  // eigene App-Version im Raum vermerken
  { const meP = s.room?.players?.[s.uid]; if (ROOM_ID && meP && meP.v !== VERSION) doOnce(`ver:${s.room?.meta?.createdAt}:${meP.joinedAt || 0}`, () => A.setVersion(VERSION)); }
  syncPresence(s);
  keepAwake(key === "modGame" || key === "plGame");
  if (!ROOM_ID) { if (s.loaded) A.cleanupRooms(s.rooms); return; }
  const room = s.room;
  const g = room?.game;
  const now = serverNow();
  const me = meIn(room, s.uid);

  // Neue Partie aus der Übersicht: Raum anlegen, sobald er geladen ist
  if (CREATE_MODE && s.loaded && !createDone) {
    createDone = true;
    clearCreateParam();
    const st = room?.meta?.status;
    if (st !== "lobby" && st !== "running") {
      if (CREATE_MODE === "test") {
        let cfg = null;
        try { cfg = JSON.parse(sessionStorage.getItem("quiz.v4.testRun") || "null"); } catch {}
        if (cfg) createTestRoom(cfg, s.local.name);
      } else A.createRoom(s.local.name, CREATE_MODE);
    }
  }
  // Testraum: Bots dieses Geräts weiterlaufen lassen
  if (testOf(room)) { startBotClock(); botTick(); }
  // Verlassene Partie (alle seit 10 min offline) als abgebrochen markieren – einmal pro Raum
  if (isStale(room, now)) {
    const k = `${room.meta?.createdAt}`;
    if (abandonChecked !== k) { abandonChecked = k; A.markAbandoned(); }
  }
  // Spieler: kurze Vibration beim Auflösen (richtig: einmal, falsch: doppelt)
  if (key === "plGame" && g?.phase === "revealed" && me?.role === "player") {
    const k = `${roundKey(room)}:${g.qIndex}`;
    if (revealVibed !== k && resultFor(room, g.qIndex)) {
      revealVibed = k;
      vibrate((resultFor(room, g.qIndex)?.points?.[s.uid] || 0) > 0 ? 80 : [60, 80, 60]);
    }
  }
  const free = isFree(room);
  const isHost = free && hostUid(room) === s.uid && me?.role === "player";
  const steers = me?.role === "moderator" || isHost;
  if (steers) A.syncIndex(room);

  // Ohne Moderator: Steuerung geht an den nächsten Spieler, wenn der Host weg ist
  if (free && me?.role === "player" && (room.meta?.status === "lobby" || room.meta?.status === "running")) {
    const succ = hostSuccessor(room, now);
    if (succ === s.uid) doOnce(`claim:${hostUid(room)}:${room.meta?.updatedAt}`, () => A.claimHost(hostUid(room)));
    // Host gerade offline gegangen: genau dann erneut prüfen, wenn die Wartezeit abläuft (nicht erst beim 15-s-Takt)
    const hp = room.presence?.[hostUid(room)];
    if (!succ && hp && !hp.online && hp.lastSeen) {
      const wait = HOST_AWAY_MS - (now - hp.lastSeen) + 500;
      if (wait > 0) doOnce(`hostwait:${hostUid(room)}:${hp.lastSeen}`, () => rerender(), wait);
    }
  }

  // Automatisch sperren, sobald alle eingeloggt haben (Moderator bzw. Host)
  // automatisch sperren, sobald alle eingeloggt sind – nicht im Hinweis-Modus (dort entscheidet der Moderator)
  if (steers && room.meta?.status === "running" && g?.phase === "answering" && room.settings?.game !== "hints" && allAnswered(room)) {
    const k = `${roundKey(room)}:${g.qIndex}`;
    if (lockRequested !== k) { lockRequested = k; A.lockAnswers(g.qIndex); }
  }
  // Duell: Wahl eines Spielers übernehmen (er selbst darf den Spielzustand nicht schreiben)
  if (steers && room.meta?.status === "running" && isDuel(room) && g?.phase === "board") {
    const d = duelOf(room);
    const req = d.picker && room.players?.[d.picker]?.pick;
    if (req && req.turn === (d.turn || 0)) doOnce(`pick:${roundKey(room)}:${d.turn || 0}`, () => A.pickCell(req.cell, d.picker));
  }
  // Kurzanleitung: wenn alle Spieler mit eigenem Gerät „Verstanden“ gedrückt haben, startet die Steuerung die Partie
  if (steers && room.meta?.status === "running" && g?.intro) {
    const ps = activePlayers(room).filter(p => !p.local);
    // „Nur ein Gerät“: niemand bestätigt selbst, der Moderator startet per Knopf
    if (ps.length && ps.every(p => room.players?.[p.uid]?.introOk === (g.startedAt || 0))) doOnce(`intro:${roundKey(room)}`, () => A.endIntro(), INTRO_OUT_MS);
  }
  // Hinweis-Modus ohne Moderator: neuer Hinweis, sobald alle Wartenden ihn angefordert haben
  if (isHost && room.meta?.status === "running" && g?.phase === "answering" && isHints(room) && isFree(room) && (g.hint || 0) < HINT_MAX) {
    const wait = hintWaiting(room);
    if (wait.length && wait.every(p => hintReqOf(room, p.uid))) doOnce(`hint:${roundKey(room)}:${g.qIndex}:${g.hint || 0}`, () => A.nextHint(g.qIndex), 300);
  }
  // Ohne Moderator: Haben alle eingeloggt, erscheinen die Antworten von selbst – aufgelöst wird per Host-Knopf
  if (isHost && room.meta?.status === "running" && g && isFree(room) && !isSoloFree(room) && ["answering", "locked"].includes(g.phase)) {
    const qi = g.qIndex, all = activePlayers(room).every(p => answerOf(room, qi, p.uid));
    if (g.phase === "locked" || (g.phase === "answering" && all && !g.intro)) doOnce(`show:${roundKey(room)}:${qi}`, () => A.showAnswers(qi), 600);
  }
  // „Ohne … weiter“ genau dann anbieten, wenn die Wartezeit abläuft
  if (isHost && room.meta?.status === "running" && g?.phase === "answering" && !g.intro && answerOf(room, g.qIndex, s.uid)) {
    const ts = skipAt(room);
    if (ts != null && ts > now) doOnce(`skip:${roundKey(room)}:${g.qIndex}:${ts}`, () => rerender(), ts - now + 200);
  }
  // Mitspieler möchte einen Hinweis und wartet auf mich: kurz vibrieren
  if (free && g?.phase === "answering" && !g.intro && isHints(room) && (g.hint || 0) < HINT_MAX && me?.role === "player") {
    const w = hintWaiting(room);
    if (w.some(p => p.uid === s.uid) && !hintReqOf(room, s.uid) && w.some(p => hintReqOf(room, p.uid))) doOnce(`want:${roundKey(room)}:${g.qIndex}:${g.hint || 0}`, () => vibrate([40, 60, 40]));
  }
  // Raum merken: aus der Übersicht kann dieses Gerät 30 Minuten lang zurück
  if (me && ["lobby", "running"].includes(room?.meta?.status)) doOnce("last:" + ROOM_ID, () => { try { localStorage.setItem("quiz.v4.lastRoom", ROOM_ID); } catch {} });
  // Letzter ohne Antwort: kurz vibrieren
  if (g?.phase === "answering" && !g.intro && room.players?.[s.uid]?.role === "player" && !answerOf(room, g.qIndex, s.uid)) {
    const ps = activePlayers(room);
    if (ps.length > 1 && ps.filter(p => answerOf(room, g.qIndex, p.uid)).length === ps.length - 1) doOnce(`urge:${roundKey(room)}:${g.qIndex}`, () => vibrate([70, 60, 70]), 0);
  }
  // Einzelspiel: der Host-Ablauf läuft automatisch
  if (isHost && room.meta?.status === "running" && g && isSoloFree(room)) {
    const qi = g.qIndex, base = `${roundKey(room)}:${qi}`;
    const q = room.questions?.[qi];
    if (g.phase === "locked") doOnce(`show:${base}`, () => A.showAnswers(qi), 400);
    if (g.phase === "shown" && q && !isOpenType(q)) doOnce(`reveal:${base}`, () => A.reveal(qi), 2200);
    // Einzelspiel: Schätz- und Freitextantwort automatisch bewerten
    if (g.phase === "shown" && q && isOpenType(q) && isSoloFree(room)) {
      const a = answerOf(room, qi, s.uid);
      if (a && !judgmentOf(room, qi, s.uid)) doOnce(`auto:${base}`, () => A.autoJudgeAnswer(qi, s.uid, autoJudge(q, a.value)));
    }
    if (g.phase === "shown" && q && isOpenType(q) && unjudgedCount(room) === 0) doOnce(`reveal:${base}`, () => A.reveal(qi), 800);
  }
  // Lobby der Steuernden: Packliste einmal laden
  if (key === "modLobby") subscribePackData();
  if (key === "modLobby" && s.local.packs === null && !packsLoading) {
    packsLoading = true;
    loadPackList().then(list => setLocal({ packs: list })).catch(e => setLocal({ packs: { error: e.message } })).finally(() => { packsLoading = false; });
  }
}
let packsLoading = false;

// ── Timer-Anzeige: läuft zwischen den Renders, Moderator sperrt bei Ablauf ──
let expiredFor = null;
function tick() {
  const s = store, room = s.room, g = room?.game;
  const el = $("tnum");
  if (el && g && room?.meta?.status === "running") {
    const sec = room.settings?.timerSec || 30;
    const left = timerLeft(room, serverNow());
    if (left != null) {
      el.textContent = Math.ceil(left) + "s";
      const chip = $("tchip");
      if (chip) chip.className = "timer-chip" + (g.phase !== "answering" ? " off" : g.timer?.running ? (left <= 5 ? " urgent" : left <= 10 ? " warn" : "") : "");
      const bar = $("tbar");
      if (bar) { bar.style.width = Math.max(0, left / sec * 100) + "%"; bar.style.background = left <= 5 ? "var(--c5)" : left <= 10 ? "var(--c4)" : "var(--c2)"; }
      const steers = meIn(room, s.uid)?.role === "moderator" || (isFree(room) && hostUid(room) === s.uid);
      if (left <= 0 && g.phase === "answering" && g.timer?.running && steers) {
        const k = `${roundKey(room)}:${g.qIndex}:${g.timer.startAt}`;
        if (expiredFor !== k) { expiredFor = k; A.timerExpired(g.qIndex); vibrate(200); }
      }
    }
  }
  if (room?.meta?.status === "running" && isDuel(room)) duelTick(s, room, g);
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);

// Duell: Auslos-Animation, Ende der Animation, Wähl-Timer (Zahl im Fuß, Ablauf durch Moderator/Host)
let lastHl = null, drawDoneFor = null, pickExpiredFor = null, pickedDoneFor = null;
function duelTick(s, room, g) {
  const now = serverNow();
  const d = duelOf(room);
  const me = meIn(room, s.uid);
  const steers = me?.role === "moderator" || (isFree(room) && hostUid(room) === s.uid && me?.role === "player");
  if (g?.phase === "drawing") {
    const f = drawFrame(room, now);
    if (f) {
      const key = f.qi + (f.done ? "!" : "");
      if (key !== lastHl || !document.querySelector(".cell.hl")) {
        lastHl = key;
        document.querySelectorAll(".cell.hl").forEach(el => el.classList.remove("hl", "final"));
        const el = $("cell-" + f.qi);
        if (el) { el.classList.add("hl"); if (f.done) el.classList.add("final"); }
        if (!f.done) vibrate(8);
      }
    }
    if (steers && d.drawAt && now - d.drawAt >= DRAW_MS) {
      const k = `${room.meta?.createdAt}:${d.drawAt}`;
      if (drawDoneFor !== k) { drawDoneFor = k; A.duelDrawDone(); }
    }
  }
  // mit Moderator gibt er die Frage selbst frei, ohne Moderator geht es nach der Pause automatisch weiter
  if (g?.phase === "picked" && steers && isFree(room) && now - (g.phaseAt || now) >= PICKED_MS) {
    const k = `${roundKey(room)}:${d.turn || 0}`;
    if (pickedDoneFor !== k) { pickedDoneFor = k; A.duelPickedDone(); }
  }
  if (g?.phase === "board" && d.startQ != null) {
    const picker = room.players?.[d.picker];
    const pickerOffline = !room.presence?.[d.picker]?.online;
    const limited = room.settings?.pickTimer || (isFree(room) && pickerOffline);
    if (!limited) return;
    const left = Math.max(0, PICK_SEC - (now - (g.phaseAt || now)) / 1000);
    const el = $("pnum");
    if (el) el.textContent = Math.ceil(left);
    if (left <= 0 && steers && picker) {
      const k = `${roundKey(room)}:${d.turn || 0}`;
      if (pickExpiredFor !== k) {
        pickExpiredFor = k;
        const cells = freeCells(room);
        if (cells.length) A.pickCell(cells[Math.floor(Math.random() * cells.length)], d.picker);
      }
    }
  }
}

// ── Eine Frage, ein Bildschirm: passt der Inhalt nicht, erst Abstände (fit1), dann Schrift (fit2), dann Bild und Knöpfe (fit3) verkleinern.
// Ist viel Platz, wird umgekehrt alles etwas größer (roomy). Innerhalb einer Frage wird es nie wieder größer, damit nichts hin und her springt.
let fitKey = "", fitLvl = 0;
function fitScreen(s) {
  const scr = document.querySelector("#app .screen"), body = scr?.querySelector(".body");
  if (!body || !scr.querySelector(".q-card")) { fitKey = ""; return; }
  const k = `${roundKey(s.room)}:${s.room?.game?.qIndex}:${innerWidth}x${innerHeight}`;
  if (k !== fitKey) { fitKey = k; fitLvl = -1; }
  const set = l => { scr.classList.toggle("roomy", l < 0); for (let i = 1; i <= 3; i++) scr.classList.toggle("fit" + i, l >= i); };
  set(fitLvl);
  // Viel Platz (-1): größere Schrift und Bilder – aber nur, wenn auch noch Hinweise bzw. die Antworten der anderen darunter passen
  if (fitLvl < 0) {
    const free = body.querySelector(".spacer")?.offsetHeight ?? 0;
    const open = isOpenType(s.room?.questions?.[s.room?.game?.qIndex]);
    const need = (isHints(s.room) && (s.room.game?.hint || 0) < HINT_MAX && s.room.game?.phase === "answering" ? 70 : 0) + (open && !body.querySelector(".prow") ? 62 * activePlayers(s.room).length : 0) + 8;
    if (body.scrollHeight > body.clientHeight + 1 || free < need) set(fitLvl = 0);
  }
  while (fitLvl < 3 && body.scrollHeight > body.clientHeight + 1) set(++fitLvl);
}
window.addEventListener("resize", () => requestAnimationFrame(() => fitScreen(store)));

// ── Schwierigkeits-Regler: ziehen oder tippen ──
let railDrag = null;
const railLevel = (el, y) => { const d = [...el.querySelectorAll("i")], a = d[0].getBoundingClientRect().top, n = d.length, z = d[n - 1].getBoundingClientRect().bottom; return Math.max(1, Math.min(n, n - Math.floor((y - a) / ((z - a) / n)))); };
function railShow(v, tip) {
  const el = document.querySelector("#app .rail"); if (!el) return;
  el.className = `rail v${v}${tip ? " drag" : ""}`;
  el.querySelectorAll("i").forEach((d, i) => d.classList.toggle("on", 3 - i <= v));
  el.querySelector(".rail-tip").textContent = RATE_TXT[v];
}
function railSave(v) {
  const qi = store.room?.game?.qIndex, cur = myRating(store.room, qi, store.uid);
  if (v === cur) return;
  store.local.rate = { qi, v };
  A.giveFeedback(RATE[v || cur]).finally(() => { if (store.local.rate?.qi === qi) store.local.rate = null; rerender(); });
}
document.addEventListener("pointerdown", e => {
  const el = e.target.closest?.(".rail"); if (!el) return;
  e.preventDefault();
  const qi = store.room?.game?.qIndex, v = railLevel(el, e.clientY);
  railDrag = { qi, id: e.pointerId, start: myRating(store.room, qi, store.uid), first: v, v, moved: false };
  store.local.rate = { qi, v };
  railShow(v, true); vibrate(8);
});
document.addEventListener("pointermove", e => {
  if (!railDrag || e.pointerId !== railDrag.id) return;
  const el = document.querySelector("#app .rail"); if (!el) return;
  const v = railLevel(el, e.clientY);
  if (v !== railDrag.v) { railDrag.v = v; railDrag.moved = true; store.local.rate = { qi: railDrag.qi, v }; railShow(v, true); vibrate(8); }
});
for (const t of ["pointerup", "pointercancel"]) document.addEventListener(t, e => {
  if (!railDrag || e.pointerId !== railDrag.id) return;
  const d = railDrag; railDrag = null; store.local.rate = null;
  if (t === "pointercancel" || d.qi !== store.room?.game?.qIndex) return rerender();
  const v = !d.moved && d.first === d.start ? 0 : d.v;   // auf die eigene Stufe tippen = zurücknehmen
  railShow(v, false);
  railSave(v); rerender();
});
document.addEventListener("keydown", e => {
  if (!e.target.classList?.contains("rail") || !["ArrowUp", "ArrowDown"].includes(e.key)) return;
  e.preventDefault();
  const cur = myRating(store.room, store.room?.game?.qIndex, store.uid);
  railSave(Math.max(1, Math.min(3, (cur || 2) + (e.key === "ArrowUp" ? 1 : -1))));
});

// ── Scroll-Hinweis: farbiger Verlauf + Pfeil am unteren Rand, solange unten noch etwas kommt ──
function updateMore() {
  document.querySelectorAll("#app .body").forEach(el => {
    el.classList.toggle("more", el.scrollHeight - el.scrollTop - el.clientHeight > 14);
  });
}
document.addEventListener("scroll", e => { if (e.target?.classList?.contains("body")) updateMore(); }, true);
window.addEventListener("resize", () => requestAnimationFrame(updateMore));

// ── Eingaben ───────────────────────────────────────────────────────────────
// „1234567,5“ → „1.234.567,5“ (nur Ziffern, ein Komma, optional Minus)
function groupDigits(raw) {
  let t = String(raw).replace(/[^\d,\-]/g, "");
  const neg = t.startsWith("-"); t = t.replace(/-/g, "");
  const [i, ...rest] = t.split(",");
  const int = i.replace(/^0+(?=\d)/, "").replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return (neg ? "-" : "") + int + (rest.length ? "," + rest.join("").slice(0, 3) : "");
}
function parseEstimate(raw) {
  let t = raw.trim().replace(/\s/g, "");
  if (/,/.test(t)) t = t.replace(/\./g, "").replace(",", ".");
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, "");
  const n = Number(t);
  return t !== "" && isFinite(n) ? n : raw.trim();
}

// Fakten-Seite: hereinschieben bzw. hinausschieben, dann zurück zum vorherigen Bildschirm
function toggleFact() {
  const qi = store.room?.game?.qIndex;
  if (store.local.factOpen !== qi) return setLocal({ factOpen: qi, factAnim: true });
  const page = $("fact-page");
  if (page) { page.classList.remove("in"); page.classList.add("out"); setTimeout(() => setLocal({ factOpen: null }), 180); }
  else setLocal({ factOpen: null });
}

// Name merken, bevor die Seite für einen anderen Raum neu lädt
function saveName() { const n = String(store.local.name || "").trim(); if (n) try { localStorage.setItem("quiz.v4.name", n); } catch {} }

const handlers = {
  clearError: () => setLocal({ error: null }),
  createRoom: (el) => A.createRoom(store.local.name, el.dataset.arg || "moderated"),
  openRoom: (el) => { saveName(); goRoom(el.dataset.arg); },
  joinCode: () => { const c = normCode(store.local.code); if (c.length < 3) return setLocal({ error: "Bitte einen Raumcode eingeben" }); saveName(); goRoom(c); },
  newRoom: (el) => {
    if (!String(store.local.name || "").trim()) return setLocal({ error: "Bitte zuerst deinen Namen eingeben" });
    saveName();
    let code = newRoomCode();
    while (store.rooms?.[code]) code = newRoomCode();
    goRoom(code, el.dataset.arg);
  },
  overview: () => goOverview(),
  useJoker: () => A.useJoker(),
  override: (el) => A.overrideJudgment(store.room.game.qIndex, store.uid, el.dataset.val === "1"),
  markNext: (el) => { el.disabled = true; A.markNext(store.room.game.qIndex); },
  joinPlayer: () => A.joinAsPlayer(store.local.name),
  joinModerator: () => A.joinAsModerator(store.local.name),
  watch: () => A.joinAsSpectator(store.local.name),
  takeover: () => {
    if (!moderatorAway(store.room, serverNow())) return setLocal({ error: "Der Moderator ist wieder online." });
    if (confirm("Moderation übernehmen? Der bisherige Moderator wird zum Zuschauer.")) A.joinAsModerator(store.local.name, true);
  },
  leave: () => A.leaveRoom(),
  dismiss: () => setLocal({ dismissed: `${store.room?.meta?.createdAt}:${store.room?.meta?.finishedAt}` }),
  toggleReady: () => A.setReady(!store.room?.players?.[store.uid]?.ready),
  choosePack: (el) => { const p = (store.local.packs || []).find(x => x.id === el.dataset.arg); if (p) A.choosePack(p); },
  openPicker: () => setLocal({ picker: { q: "", filter: "all", showHidden: false } }),
  closePicker: () => setLocal({ picker: null }),
  pickPack: (el) => { const p = (store.local.packs || []).find(x => x.id === el.dataset.arg); if (p) { C().choosePack(p); setLocal({ picker: null }); } },
  packFilter: (el) => setLocal({ picker: { ...store.local.picker, filter: el.dataset.arg } }),
  toggleHidden: () => setLocal({ picker: { ...store.local.picker, showHidden: !store.local.picker?.showHidden } }),
  packFav: (el) => A.setPackPref(el.dataset.arg, "fav", !store.packPrefs?.[el.dataset.arg]?.fav),
  packHide: (el) => A.setPackPref(el.dataset.arg, "hidden", !store.packPrefs?.[el.dataset.arg]?.hidden),
  startGame: (el) => { el.disabled = true; C().startGame(); },
  closeRoom: () => { if (confirm(`Raum ${ROOM_ID} für alle auflösen? Alle landen wieder in der Raumübersicht.`)) C().resetRoom(); },
  newRound: () => C().newRound(),
  timerMode: (el) => C().setTimer(el.dataset.arg),
  timerSec: (el) => C().setTimer(null, Number(el.dataset.arg)),
  timerStart: () => A.timerStart(),
  timerPause: () => A.timerPause(),
  timerReset: () => A.timerReset(),
  joker: (el) => A.grantJoker(el.dataset.arg),
  bonus: (el) => A.setBonus(el.dataset.arg || null),
  pick: (el) => { const qi = store.room?.game?.qIndex; setLocal({ pending: { qi, value: Number(el.dataset.arg), t: Date.now() } }); vibrate(15); },
  commitPick: async (el) => {
    const p = store.local.pending; if (!p) return;
    el.disabled = true;
    await A.submitAnswer(p.qi, p.value, store.local.bet?.qi === p.qi);
  },
  commitDraft: async (el) => {
    const d = store.local.draft; if (!d || !String(d.value).trim()) return;
    const q = store.room?.questions?.[d.qi];
    el.disabled = true;
    await A.submitAnswer(d.qi, q?.type === "estimate" ? parseEstimate(d.value) : String(d.value).trim(), store.local.bet?.qi === d.qi);
  },
  showAnswers: () => A.showAnswers(store.room.game.qIndex),
  requestHint: () => { A.requestHint(); vibrate(15); },
  ackIntro: () => { markCombo(store.room); A.ackIntro(); vibrate(15); },
  endIntro: () => { markCombo(store.room); C().endIntro(); },
  howtoFull: (el) => setLocal({ howtoFull: el.dataset.arg }),
  howto: () => setLocal({ howto: !store.local.howto, menu: false }),
  howtoBg: (el, e) => { if (e.target === el) setLocal({ howto: false }); },
  // Nur ein Gerät
  addLocal: () => { const n = store.local.localName; A.addLocalPlayer(n).then(ok => { if (ok) { store.local.localName = ""; const el = $("in-local"); if (el) el.value = ""; rerender(); } }); },
  removeLocal: (el) => A.removeLocalPlayer(el.dataset.arg),
  modPick: (el) => {
    const qi = store.room.game.qIndex, pid = el.dataset.arg;
    A.modAnswer(qi, pid, Number(el.dataset.val), !!store.local.modBet?.[qi + ":" + pid] || !!store.room.answers?.[qi]?.[pid]?.b); vibrate(15);
  },
  modBet: (el) => {
    const qi = store.room.game.qIndex, pid = el.dataset.arg, a = store.room.answers?.[qi]?.[pid];
    if (a) return A.modAnswer(qi, pid, a.value, !a.b);
    const k = qi + ":" + pid;
    setLocal({ modBet: { ...(store.local.modBet || {}), [k]: !store.local.modBet?.[k] } });
  },
  modAns: (el) => {
    const qi = store.room.game.qIndex, pid = el.dataset.arg, q = store.room.questions?.[qi];
    const k = qi + ":" + pid, raw = store.local.modDraft?.[k] ?? $("ent-" + pid)?.value ?? "";
    if (!String(raw).trim()) return;
    const bet = !!store.local.modBet?.[k] || !!store.room.answers?.[qi]?.[pid]?.b;
    A.modAnswer(qi, pid, q?.type === "estimate" ? parseEstimate(String(raw)) : String(raw).trim(), bet).then(ok => {
      if (ok) { const d = { ...(store.local.modDraft || {}) }; delete d[k]; store.local.modDraft = d; rerender(); }
    });
  },
  hintTab: (el) => { const g = store.room.game; setLocal({ hintTab: { qi: g.qIndex, lvl: g.hint || 0, over: g.phase === "shown" || g.phase === "revealed", i: Number(el.dataset.arg) } }); },
  bet: () => { const qi = store.room.game.qIndex; setLocal({ bet: store.local.bet?.qi === qi ? null : { qi } }); vibrate(15); },
  bets: () => C().setBets(!store.room.settings?.bets),
  reveal: () => A.reveal(store.room.game.qIndex),
  next: (el) => { el.disabled = true; A.nextQuestion(store.room.game.qIndex); },
  judge: (el) => A.judge(store.room.game.qIndex, el.dataset.arg, el.dataset.val === "1"),
  resetAll: () => { setLocal({ menu: false }); if (confirm(`Raum „${ROOM_ID}“ komplett zurücksetzen? Eine laufende Partie geht verloren.`)) A.resetRoom(); },
  theme: () => {
    const d = document.documentElement, light = d.getAttribute("data-theme") === "light";
    d.setAttribute("data-theme", light ? "dark" : "light");
    setBarStyle(!light);
    lastHtml = ""; rerender();
    try { localStorage.setItem("quiz.v4.theme", light ? "dark" : "light"); } catch {}
  },
  fullscreen: () => { if (!document.fullscreenElement) document.documentElement.requestFullscreen?.(); else document.exitFullscreen?.(); },
  debug: () => { setLocal({ menu: false }); DBG.toggle(); },
  menu: () => setLocal({ menu: true }),
  closeMenu: (el, e) => { if (e.target === el) setLocal({ menu: false }); },
  toggleFact: () => toggleFact(),
  factBg: (el, e) => { if (e.target === el) toggleFact(); },
  gameMode: (el) => C().setGameMode(el.dataset.arg),
  pickTimer: () => C().setPickTimer(!store.room?.settings?.pickTimer),
  duelRule: (el) => C().setDuelRule(el.dataset.arg),
  testSetup: () => {
    let t = null;
    try { t = JSON.parse(localStorage.getItem("quiz.v4.testSetup") || "null"); } catch {}
    setLocal({ testSetup: t || { scenario: "mod", bots: 2, acc: "mid", speed: "normal" } });
  },
  reload: () => location.reload(),
  stats: async () => {
    setLocal({ menu: false, stats: { loading: true } });
    try {
      const [snap, list] = await Promise.all([get(ref(db, "questionStats")), loadPackList().catch(() => [])]);
      const names = Object.fromEntries((Array.isArray(list) ? list : []).map(p => [p.id, `${p.emoji ? p.emoji + " " : ""}${p.name}`]));
      setLocal({ stats: { data: snap.val() || {}, names } });
    } catch (e) { setLocal({ stats: { error: e.message } }); }
  },
  closeStats: () => setLocal({ stats: null }),
  statsOpen: (el) => setLocal({ stats: { ...store.local.stats, open: store.local.stats?.open === el.dataset.arg ? null : el.dataset.arg } }),
  statsCopy: async () => {
    const txt = JSON.stringify(store.local.stats?.data || {});
    try { await navigator.clipboard.writeText(txt); setLocal({ error: "Rohdaten kopiert – einfach im Chat einfügen." }); }
    catch { await share(txt, ""); }
  },
  closeTestSetup: () => setLocal({ testSetup: null }),
  testScenario: (el) => setLocal({ testSetup: { ...store.local.testSetup, scenario: el.dataset.arg } }),
  testBots: (el) => setLocal({ testSetup: { ...store.local.testSetup, bots: Number(el.dataset.arg) } }),
  testAcc: (el) => setLocal({ testSetup: { ...store.local.testSetup, acc: el.dataset.arg } }),
  testSpeed: (el) => setLocal({ testSetup: { ...store.local.testSetup, speed: el.dataset.arg } }),
  testStart: () => {
    if (!String(store.local.name || "").trim()) return setLocal({ error: "Bitte zuerst deinen Namen eingeben", testSetup: null });
    saveName();
    const cfg = store.local.testSetup;
    try { localStorage.setItem("quiz.v4.testSetup", JSON.stringify(cfg)); sessionStorage.setItem("quiz.v4.testRun", JSON.stringify(cfg)); } catch {}
    let code = newRoomCode();
    while (store.rooms?.[code]) code = newRoomCode();
    goRoom(code, "test");
  },
  fav: (el) => A.setFav(el.dataset.arg === "1"),
  favCat: (el) => { vibrate(10); A.toggleFavCat(Number(el.dataset.arg)); },
  confirmFavs: () => A.confirmFavs(true),
  unconfirmFavs: () => A.confirmFavs(false),
  duelDraw: (el) => { el.disabled = true; A.duelDraw(); },
  badQ: () => A.toggleBad(store.room.game.qIndex),
  unclear: () => A.toggleUnclear(store.room.game.qIndex),
  nextHint: (el) => { el.disabled = true; A.nextHint(store.room.game.qIndex); },
  releaseQ: (el) => { el.disabled = true; A.duelPickedDone(); },
  pickCell: (el) => {
    const room = store.room, d = duelOf(room), cell = Number(el.dataset.arg);
    const me = meIn(room, store.uid);
    const canWriteGame = me?.role === "moderator" || (isFree(room) && hostUid(room) === store.uid);
    vibrate(15);
    document.querySelectorAll(".cell").forEach(c => c.disabled = true);
    el.classList.add("hl");
    if (canWriteGame) A.pickCell(cell, d.picker);
    else if (d.picker === store.uid) A.requestPick(cell);
  },
  invite: async () => {
    const url = `https://erhas93.github.io/Quiz-app/?room=${ROOM_ID}`;
    const r = await share(`Komm in meinen Raum bei „15 Fragen“: ${ROOM_ID}${store.local.name ? ` (${store.local.name})` : ""}`, url);
    if (r === "kopiert") setLocal({ error: "Link kopiert – einfach verschicken." });
  }
};

// Schutz vor Doppeltipps: Knöpfe, die für alle weiterschalten, reagieren erst kurz nachdem sie erschienen sind.
// „Weiter“ etwas länger, damit die Lösung nicht versehentlich übersprungen wird.
const FRESH_MS = { showAnswers: 450, reveal: 450, nextHint: 450, next: 700 };
const shownSince = {};
function noteFresh() {
  const g = store.room?.game;
  for (const act in FRESH_MS) {
    const key = `${g?.qIndex}:${g?.phase}:${g?.hint || 0}`;
    if (!document.querySelector(`#app .actions [data-act="${act}"]:not(:disabled)`)) delete shownSince[act];
    else if (shownSince[act]?.key !== key) shownSince[act] = { key, t: performance.now() };
  }
}

document.addEventListener("click", e => {
  const el = e.target.closest("[data-act]");
  if (!el || el.disabled) return;
  const fresh = shownSince[el.dataset.act];
  if (fresh && el.closest(".actions") && performance.now() - fresh.t < FRESH_MS[el.dataset.act]) return DBG.log("Klick zu früh, ignoriert", el.dataset.act);
  const h = handlers[el.dataset.act];
  if (h) { DBG.log("Klick", el.dataset.act); h(el, e); }
});

document.addEventListener("input", e => {
  const el = e.target;
  const kind = el.dataset?.input;
  if (kind === "name") store.local.name = el.value;
  if (kind === "code") store.local.code = el.value;
  if (kind === "packSearch") setLocal({ picker: { ...store.local.picker, q: el.value } });
  if (kind === "localName") store.local.localName = el.value;
  if (kind === "modAns") {
    const q = store.room?.questions?.[store.room?.game?.qIndex];
    if (q?.type === "estimate" && !isYearQ(q)) {
      const f = groupDigits(el.value);
      if (f !== el.value) { el.value = f; try { el.setSelectionRange(f.length, f.length); } catch {} }
    }
    store.local.modDraft = { ...(store.local.modDraft || {}), [store.room?.game?.qIndex + ":" + el.dataset.arg]: el.value };
    const b = el.parentElement?.querySelector('[data-act="modAns"]');
    if (b) { b.disabled = !el.value.trim(); b.classList.remove("on"); b.textContent = "OK"; }
  }
  if (kind === "draft") {
    // Schätzfragen: Tausenderpunkte schon beim Tippen (außer bei Jahreszahlen)
    const q = store.room?.questions?.[store.room?.game?.qIndex];
    if (q?.type === "estimate" && !isYearQ(q)) {
      const f = groupDigits(el.value);
      if (f !== el.value) { el.value = f; try { el.setSelectionRange(f.length, f.length); } catch {} }
    }
    store.local.draft = { qi: store.room?.game?.qIndex, value: el.value };
    const b = document.querySelector('[data-act="commitDraft"]');
    if (b) b.disabled = !el.value.trim();
  }
});
document.addEventListener("change", e => {
  if (e.target.dataset?.commit === "setName") A.setName(e.target.value);
  if (e.target.dataset?.commit === "timerSec") { const v = Number(e.target.value); if (v >= 5 && v <= 300) A.setTimer(null, v); }
});
document.addEventListener("keydown", e => {
  if (e.key !== "Enter" || e.target.tagName !== "INPUT") return;
  const map = { draft: "commitDraft", code: "joinCode", localName: "addLocal", modAns: "modAns" };
  const act = map[e.target.dataset.input];
  if (act === "modAns") {
    // Eintragen und gleich zum nächsten Spieler springen
    e.target.parentElement?.querySelector('[data-act="modAns"]')?.click();
    const all = [...document.querySelectorAll(".ent-in")], i = all.indexOf(e.target);
    if (all[i + 1]) all[i + 1].focus(); else e.target.blur();
  }
  else if (act) document.querySelector(`[data-act="${act}"]`)?.click();
  else e.target.blur();
});

// ── Start ──────────────────────────────────────────────────────────────────
(async function main() {
  try { const t = localStorage.getItem("quiz.v4.theme"); if (t) document.documentElement.setAttribute("data-theme", t); } catch {}
  onRender(render);
  rerender();
  const id = await initIdentity();
  store.uid = id.uid;
  store.authMode = id.mode;
  DBG.log("Start", { version: VERSION, room: ROOM_ID, auth: id.mode });
  subscribe();
  watchVisibility(store, rerender);
  // Android-App: Zurück-Taste schließt erst Overlays, sonst App minimieren; Rückkehr frischt auf
  initNative({
    onBack: () => {
      if (store.local.menu) { setLocal({ menu: false }); return true; }
      if (store.local.howto) { setLocal({ howto: false }); return true; }
      if (store.local.picker) { setLocal({ picker: null }); return true; }
      if (store.local.stats) { setLocal({ stats: null }); return true; }
      if (!ROOM_ID && store.local.testSetup) { setLocal({ testSetup: null }); return true; }
      if (zoomed) { closeZoom(); return true; }
      if (store.local.factOpen != null && store.local.factOpen === store.room?.game?.qIndex) { toggleFact(); return true; }
      const dbg = $("dbg-panel"); if (dbg && dbg.style.display !== "none") { DBG.toggle(); return true; }
      if (store.local.error) { setLocal({ error: null }); return true; }
      // In einem Raum, aber nicht mitten in einer eigenen Partie: zurück zur Übersicht
      const me = meIn(store.room, store.uid);
      if (ROOM_ID && !(me && store.room?.meta?.status === "running")) { goOverview(); return true; }
      return false;
    },
    onResume: () => { DBG.log("App wieder im Vordergrund"); checkUpdate(); rerender(); }
  });
  if (isApp()) { DBG.log("läuft in der Android-App"); setBarStyle(document.documentElement.getAttribute("data-theme") === "light"); }
  // Zeitabhängige Anzeigen (offline seit …, abgebrochen) regelmäßig auffrischen
  setInterval(rerender, 15000);
  checkUpdate();
  setInterval(checkUpdate, 5 * 60 * 1000);
})();

// Neue Version auf dem Server? (version.json ohne Cache, Vergleich mit der Build-Kennung aus index.html)
async function checkUpdate() {
  try {
    const r = await fetch(`version.json?t=${Date.now()}`, { cache: "no-store" });
    const j = await r.json();
    if (window.__BUILD && j.build && j.build !== window.__BUILD) {
      if (store.local.update !== j.version) { DBG.log("Neue Version verfügbar", j); store.local.update = j.version || "neu"; rerender(); }
    }
  } catch {}
}
