// Online-Status: nur wer im Raum eingetragen ist, meldet Präsenz.
// Bei jedem (Wieder-)Verbinden wird sie neu gesetzt, beim Trennen setzt der Server sie auf offline.
import { db, ref, ROOM_ID, roomRef, set, update, onDisconnect, serverTimestamp } from "./firebase.js";
import { DBG } from "./debug.js";

let registeredFor = null; // "uid@roomCreatedAt" der aktuellen Verbindung
let inFlight = false;

export function syncPresence(store) {
  const { uid, room, connected } = store;
  const member = uid && room?.players?.[uid];
  if (!connected) { registeredFor = null; return; }
  if (!member) { registeredFor = null; return; }
  const key = `${uid}@${room?.meta?.createdAt || ""}`;
  const online = room?.presence?.[uid]?.online;
  // Bereits gemeldet (oder Meldung unterwegs) → nichts tun; nur erneut melden, wenn der Server "offline" zeigt
  if (registeredFor === key && (online || inFlight)) return;
  registeredFor = key;
  inFlight = true;
  const pRef = roomRef(`presence/${uid}`);
  onDisconnect(pRef).set({ online: false, lastSeen: serverTimestamp() })
    .then(() => set(pRef, { online: true, lastSeen: serverTimestamp() }))
    // dieselbe Angabe klein in der Raumliste, damit die Übersicht verlassene Räume selbst erkennt
    .then(() => { const ix = ref(db, `roomIndex/${ROOM_ID}`); return onDisconnect(ix).update({ [`on/${uid}`]: null, offAt: serverTimestamp() }).then(() => update(ix, { [`on/${uid}`]: true })); })
    .then(() => DBG.log("Präsenz gesetzt"))
    .catch(e => { registeredFor = null; DBG.log("Präsenz-Fehler", e.message); })
    .finally(() => { inFlight = false; });
}

// Beim Zurückkehren in die App (Tab/App im Vordergrund) Präsenz erneut prüfen
export function watchVisibility(store, rerender) {
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") { registeredFor = null; rerender(); }
  });
}
