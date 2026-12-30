// Kassenbuch der FF Pichl – statische Web-App (GitHub Pages) mit Firebase Auth + Firestore.
import { initializeApp, deleteApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import {
  getAuth, connectAuthEmulator, onAuthStateChanged, signInWithEmailAndPassword, signOut,
  sendPasswordResetEmail, createUserWithEmailAndPassword,
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import {
  initializeFirestore, connectFirestoreEmulator, persistentLocalCache, persistentMultipleTabManager,
  collection, doc, onSnapshot, query, where, orderBy, limit, getDoc, getDocs, setDoc, updateDoc, deleteDoc,
  writeBatch, serverTimestamp, deleteField, runTransaction,
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import {
  getStorage, connectStorageEmulator, ref as sRef, uploadBytes, getDownloadURL, getBlob, deleteObject,
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-storage.js';
import { FIREBASE_CONFIG } from './firebase-config.js';
import {
  fmt, eur, parseAmount, parseDate, deDate, norm, decodeText, parseCsv, detectColumns, applyMapping,
  ROLES, ibanFromName, cleanIban, importIds, matchRule, DEFAULT_KATEGORIEN, DEFAULT_KONTEN, DEFAULT_REGELN, parts,
  splitBankText, suchbegriff, belegNummern, chronoSort, gemeindeAbschluss, hatVp, excelKontierung, zuordnenKontierung,
  isKontiert, jahresabschluss, POSTEN_ARTEN,
  festArtVorschlag, veranstaltungImText, zahlwegName, festkassaExcel, bankAbgleich,
  sponsorPosten, sponsorZahlungen, sponsorKandidaten, fuelleVorlage, rechnungsNummer, sponsorTabelle, ueberweisungVorschlaege, aehnlich, transparentAbgleich, istTransparentPosten, sponsorAusPosten, belegDateiname, rechnungsNrAus,
  veranstaltungsAbrechnung, toCsv, kontoVerlauf, monatsSummen, kategorieSummen, topMitRest, jahresVergleich,
  belegAusDateiname, belegAusText, belegVorschlaege, fehltBeleg,
} from './lib.js?v=2026-12-30';

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const money = c => `<span class="${c < 0 ? 'minus' : c > 0 ? 'plus' : ''}">${fmt(c)}</span>`;
const ROLE_NAMES = { admin: 'Admin', kassier: 'Kassier', fest: 'Festkassa', pruefer: 'Kassaprüfer', kommando: 'Kommando (nur lesen)' };

// ── Firebase ─────────────────────────────────────────────────────────────────

const USE_EMULATOR = new URLSearchParams(location.search).has('emulator');
const CONFIGURED = FIREBASE_CONFIG.apiKey && !FIREBASE_CONFIG.apiKey.includes('HIER');
if (!CONFIGURED && !USE_EMULATOR) {
  $('#setup').classList.remove('hidden');
  throw new Error('firebase-config.js ist noch nicht ausgefüllt.');
}
const app = initializeApp(USE_EMULATOR ? { ...FIREBASE_CONFIG, apiKey: FIREBASE_CONFIG.apiKey || 'demo', projectId: 'demo-kassenbuch', storageBucket: 'demo-kassenbuch.appspot.com' } : FIREBASE_CONFIG);
const auth = getAuth(app);
const db = initializeFirestore(app, USE_EMULATOR ? {} : { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
if (USE_EMULATOR) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
}
const storage = getStorage(app);
if (USE_EMULATOR) connectStorageEmulator(storage, '127.0.0.1', 9199);

// ── Zustand ──────────────────────────────────────────────────────────────────

const S = {
  uid: null, me: null, unsub: [], yearUnsub: [], postenUnsub: {}, sponsoring: {}, sponsorUnsub: {},
  tab: 'uebersicht',   // beim Öffnen immer die Übersicht
  jahr: Number(localStorage.getItem('kb.jahr')) || new Date().getFullYear(),
  users: [], konten: [], kategorien: DEFAULT_KATEGORIEN, kategorienGeladen: false, regeln: [],
  buchungen: [], jahrDoc: null, vorjahrDoc: null, veranstaltungen: [], posten: {},
  filter: { konto: '', kat: '', ver: '', q: '', richtung: '' }, sel: new Set(), belegNr: new Map(),
  allgemein: { ffName: 'Pichl', gemeinde: 'Puchkirchen am Trattberg', ort: 'Pichl' }, xl: null,
  festSel: null, imp: null, log: null,
};

const role = () => S.me?.role;
const isAdmin = () => role() === 'admin';
const canBook = () => ['admin', 'kassier'].includes(role());
const canFest = () => ['admin', 'kassier', 'fest'].includes(role());
const canLog = () => ['admin', 'kassier', 'pruefer'].includes(role());
const locked = () => S.jahrDoc?.gesperrt === true;
const katById = id => S.kategorien.find(k => k.id === id);
const kontoById = id => S.konten.find(k => k.id === id);
const verById = id => S.veranstaltungen.find(v => v.id === id);
const userName = uid => S.users.find(u => u.id === uid)?.name || '–';

function toast(msg, err = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = err ? 'err' : '';
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.add('hidden'), err ? 6000 : 3000);
}
function fail(e) {
  console.error(e);
  toast(e?.code === 'permission-denied' ? 'Keine Berechtigung (oder Jahr ist abgeschlossen).' : (e?.message || String(e)), true);
}

// ── Ausführliche Protokolltexte: immer mit Datum, Konto, Betrag, Text und Weg ─────────────
const kontoKz = id => { const n = kontoById(id)?.name || id || ''; return /^feuerwehr/i.test(n) ? 'FW' : /^mannschaft/i.test(n) ? 'MS' : n; };
const kurzBank = t => { const { partner, zweck } = splitBankText(t || ''); return ([partner, zweck].filter(Boolean).join(' – ') || t || '').slice(0, 70); };
/** Bankbuchung: „23.06.2026 MS -3.055,00 „Wechselgeld für Sonnwendfeuer““ */
const logB = b => `${deDate(b.datum)} ${kontoKz(b.konto)} ${fmt(b.betrag)} „${kurzBank(b.text)}“`;
/** Festkassa-Position mit Herkunft */
const logP = p => `${POSTEN_ARTEN[p.art]?.name || p.art} ${fmt(p.betrag)} vom ${deDate(p.datum)}${p.text ? ` „${String(p.text).slice(0, 70)}“` : ''}`
  + `${p.bereich ? ' · ' + p.bereich : ''} (${zahlwegName(p.art, p.zahlweg)}${p.ergebnis === false && p.zahlweg === 'ueberweisung' ? ', zählt nicht' : ''})`
  + ` – ${p.quelle === 'excel' ? 'aus Excel übernommen' : p.buchungId ? 'aus Bankbuchung' : p.weg ? `erfasst über „${p.weg}“` : 'von Hand erfasst'}`
  + `${p.erfasstVon ? `, ursprünglich von ${userName(p.erfasstVon)}${p.erfasstAm?.toDate ? ' am ' + p.erfasstAm.toDate().toLocaleString('de-AT') : ''}` : ''}`;
/** Liste mit Zeilenumbrüchen, passend auf die 2000 Zeichen eines Protokolleintrags gekürzt */
const logListe = (kopf, zeilen) => {
  let t = kopf;
  for (const [i, z] of zeilen.entries()) {
    if ((t + '\n• ' + z).length > 1900) { t += `\n… und ${zeilen.length - i} weitere`; break; }
    t += '\n• ' + z;
  }
  return t;
};
const katKz = id => { const k = katById(id); return k ? `${k.nr ? k.nr + ' ' : ''}${k.name}` : 'unkontiert'; };

/** Protokolleintrag in einen Batch (oder einzeln) schreiben. */
function logTo(batch, aktion, text) {
  const ref = doc(collection(db, 'log'));
  const data = { uid: S.uid, name: S.me?.name || '', wann: serverTimestamp(), aktion, text: String(text).slice(0, 2000) };
  if (batch) batch.set(ref, data); else setDoc(ref, data).catch(console.error);
}

// ── Dialog ───────────────────────────────────────────────────────────────────

/**
 * Öffnet einen Dialog. onOk() darf false zurückgeben, um offen zu bleiben.
 * extra: [{label, cls, onClick}] zusätzliche Knöpfe links.
 */
function modal(title, html, { ok = 'Speichern', onOk, wide = false, extra = [], cancel = 'Abbrechen', onOpen } = {}) {
  const dlg = $('#dlg');
  dlg.classList.toggle('wide', wide);
  // Fokus auf die Überschrift statt aufs erste Feld – sonst springt am Handy sofort Tastatur/Auswahlliste auf
  $('#dlgBody').innerHTML = `<h2 tabindex="-1" autofocus>${esc(title)}</h2><form id="dlgForm" novalidate>${html}
    <div class="actions">
      ${extra.map((x, i) => `<button type="button" class="btn ${x.cls || ''} ${i === 0 ? 'left' : ''}" data-extra="${i}">${esc(x.label)}</button>`).join('')}
      ${cancel ? `<button type="button" class="btn" data-close>${esc(cancel)}</button>` : ''}
      ${onOk ? `<button type="submit" class="btn primary">${esc(ok)}</button>` : ''}
    </div></form>`;
  $('#dlgBody [data-close]')?.addEventListener('click', () => dlg.close());
  extra.forEach((x, i) => $(`#dlgBody [data-extra="${i}"]`).addEventListener('click', async () => {
    try { if (await x.onClick() !== false) dlg.close(); } catch (e) { fail(e); }
  }));
  $('#dlgForm').addEventListener('submit', async e => {
    e.preventDefault();
    const btn = $('#dlgForm button[type=submit]');
    btn.disabled = true;
    if (!onOk) return;
    try { if (await onOk() !== false) dlg.close(); } catch (err) { fail(err); } finally { btn.disabled = false; }
  });
  if (!dlg.open) dlg.showModal();
  onOpen?.();
}
const confirmDlg = (title, text, ok = 'OK') => new Promise(res => {
  modal(title, `<p>${text}</p>`, { ok, onOk: () => res(true) });
  $('#dlg').addEventListener('close', () => res(false), { once: true });
});

function katOptions(selected, betrag, konto = '') {
  if (konto && kontoById(konto)?.ohneKontierung) return '<option value="">— keine Kontierung —</option>';
  const groups = [['E', 'Einnahmen'], ['A', 'Ausgaben'], ['F', 'Festkassa'], ['U', 'Umbuchung']];
  // passende Gruppe zuerst
  if (betrag < 0) groups.unshift(groups.splice(1, 1)[0]);
  return `<option value="">— nicht kontiert —</option>` + groups.map(([art, name]) => {
    const ks = S.kategorien.filter(k => k.art === art && (!k.inaktiv || k.id === selected)
      && (!konto || !k.konto || k.konto === konto || k.id === selected))
      .sort((a, b) => String(a.nr).localeCompare(String(b.nr), 'de', { numeric: true }));
    return ks.length ? `<optgroup label="${name}">${ks.map(k =>
      `<option value="${esc(k.id)}" ${k.id === selected ? 'selected' : ''}>${esc(k.nr ? k.nr + ' ' : '')}${esc(k.name)}</option>`).join('')}</optgroup>` : '';
  }).join('');
}
function verOptions(selected, empty = '— keine —') {
  return `<option value="">${empty}</option>` + S.veranstaltungen.map(v =>
    `<option value="${esc(v.id)}" ${v.id === selected ? 'selected' : ''}>${esc(v.name)}</option>`).join('');
}
function kontoOptions(selected, empty) {
  return (empty ? `<option value="">${empty}</option>` : '') + S.konten.map(k =>
    `<option value="${esc(k.id)}" ${k.id === selected ? 'selected' : ''}>${esc(k.name)}</option>`).join('');
}

// ── Anmeldung ────────────────────────────────────────────────────────────────

function show(id) {
  for (const s of ['login', 'noAccess', 'app']) $('#' + s).classList.toggle('hidden', s !== id);
}

$('#loginForm').addEventListener('submit', async e => {
  e.preventDefault();
  $('#loginErr').textContent = '';
  try {
    await signInWithEmailAndPassword(auth, $('#loginEmail').value.trim(), $('#loginPw').value);
  } catch (err) {
    $('#loginErr').textContent = ({
      'auth/invalid-credential': 'E-Mail oder Passwort falsch.',
      'auth/wrong-password': 'E-Mail oder Passwort falsch.',
      'auth/user-not-found': 'E-Mail oder Passwort falsch.',
      'auth/too-many-requests': 'Zu viele Versuche – bitte später erneut probieren.',
      'auth/user-disabled': 'Dieser Zugang ist gesperrt.',
    })[err.code] || err.message;
  }
});
$('#forgotLink').addEventListener('click', async e => {
  e.preventDefault();
  const email = $('#loginEmail').value.trim();
  if (!email) { $('#loginErr').textContent = 'Bitte zuerst die E-Mail-Adresse eingeben.'; return; }
  try { await sendPasswordResetEmail(auth, email); } catch { /* keine Auskunft, ob es den Zugang gibt */ }
  $('#loginErr').textContent = '';
  toast('Falls ein Zugang existiert, wurde ein Link zum Passwort-Setzen gesendet.');
});
$('#logoutBtn').addEventListener('click', () => signOut(auth));
$('#noAccessLogout').addEventListener('click', () => signOut(auth));
$('#pwBtn').addEventListener('click', async () => {
  if (!await confirmDlg('Passwort ändern', `Wir schicken einen Link zum Passwort-Ändern an <b>${esc(auth.currentUser.email)}</b>.`, 'Link senden')) return;
  await sendPasswordResetEmail(auth, auth.currentUser.email);
  toast('Link wurde gesendet.');
});

function stopAll() {
  S.unsub.forEach(u => u()); S.unsub = [];
  S.log = null; S.imp = null; S.festSel = null;
  stopYear();
}
function stopYear() {
  S.yearUnsub.forEach(u => u()); S.yearUnsub = [];
  Object.values(S.postenUnsub).forEach(u => u()); S.postenUnsub = {}; S.posten = {};
  Object.values(S.sponsorUnsub).forEach(u => u()); S.sponsorUnsub = {}; S.sponsoring = {};
  S.buchungen = []; S.veranstaltungen = []; S.jahrDoc = null; S.vorjahrDoc = null; S.sel.clear();
}

onAuthStateChanged(auth, user => {
  stopAll();
  S.uid = user?.uid || null;
  S.me = null;
  if (!user) { show('login'); return; }
  $('#noAccessUid').textContent = user.uid;
  $('#noAccessTitle').textContent = 'Verbinde …';
  $('#noAccessMsg').textContent = 'Dein Profil wird geladen.';
  show('noAccess');
  clearTimeout(S.connectTimer);
  S.connectTimer = setTimeout(() => {
    if (S.me) return;
    $('#noAccessTitle').textContent = 'Keine Verbindung';
    $('#noAccessMsg').textContent = 'Die Datenbank ist nicht erreichbar. Bitte Internetverbindung prüfen. '
      + 'Inhaltsblocker oder VPN können die Verbindung blockieren – testweise ausschalten und neu laden.';
  }, 12000);
  let started = false;
  S.unsub.push(onSnapshot(doc(db, 'users', user.uid), { includeMetadataChanges: true }, snap => {
    if (!snap.exists() && snap.metadata.fromCache) return;
    clearTimeout(S.connectTimer);
    S.me = snap.exists() ? { id: snap.id, ...snap.data() } : null;
    if (!S.me || S.me.active === false) {
      $('#noAccessTitle').textContent = 'Kein Zugriff';
      $('#noAccessMsg').textContent = S.me
        ? 'Dein Zugang ist deaktiviert. Bitte wende dich an den Kassier oder Kommandanten.'
        : 'Für deinen Login ist noch kein Profil angelegt. Bitte die unten stehende Benutzer-ID an den Admin schicken.';
      show('noAccess');
      return;
    }
    if (!started) { started = true; startData(); }
    $('#whoami').textContent = `${S.me.name} · ${ROLE_NAMES[role()] || role()}`;
    $$('.kassier-only').forEach(el => el.classList.toggle('hidden', !canBook()));
    $$('.log-only').forEach(el => el.classList.toggle('hidden', !canLog()));
    show('app');
    render();
  }, e => {
    clearTimeout(S.connectTimer);
    $('#noAccessTitle').textContent = 'Kein Zugriff';
    $('#noAccessMsg').textContent = `Zugriff verweigert (${e.code || e.message}).`;
    show('noAccess');
  }));
});

function startData() {
  S.unsub.push(onSnapshot(collection(db, 'users'), snap => {
    S.users = snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (a.name || '').localeCompare(b.name || '', 'de'));
    render();
  }, fail));
  S.unsub.push(onSnapshot(collection(db, 'konten'), snap => {
    S.konten = snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (a.order ?? 99) - (b.order ?? 99) || a.name.localeCompare(b.name, 'de'));
    render();
  }, fail));
  S.unsub.push(onSnapshot(doc(db, 'config', 'kategorien'), snap => {
    const list = snap.exists() ? snap.data().list : null;
    S.kategorien = list?.length ? list : DEFAULT_KATEGORIEN;
    S.kategorienGeladen = !!list?.length;
    render();
  }, fail));
  S.unsub.push(onSnapshot(doc(db, 'config', 'allgemein'), snap => {
    if (snap.exists()) S.allgemein = { ...S.allgemein, ...snap.data() };
    render();
  }, fail));
  S.unsub.push(onSnapshot(doc(db, 'config', 'regeln'), snap => {
    S.regeln = snap.exists() ? (snap.data().list || []) : [];
    render();
  }, fail));
  startYear();
}

function startYear() {
  stopYear();
  const y = S.jahr;
  S.yearUnsub.push(onSnapshot(query(collection(db, 'buchungen'), where('jahr', '==', y)), snap => {
    S.buchungen = snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => chronoSort(b, a));
    S.belegNr = belegNummern(S.buchungen);
    for (const id of [...S.sel]) if (!S.buchungen.some(b => b.id === id)) S.sel.delete(id);
    render();
  }, fail));
  S.yearUnsub.push(onSnapshot(doc(db, 'jahre', String(y)), snap => { S.jahrDoc = snap.exists() ? snap.data() : null; render(); }, fail));
  S.yearUnsub.push(onSnapshot(doc(db, 'jahre', String(y - 1)), snap => { S.vorjahrDoc = snap.exists() ? snap.data() : null; render(); }, fail));
  S.yearUnsub.push(onSnapshot(query(collection(db, 'veranstaltungen'), where('jahr', '==', y)), snap => {
    S.veranstaltungen = snap.docs.map(d => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (a.von || '').localeCompare(b.von || '') || a.name.localeCompare(b.name, 'de'));
    // Festkassa-Posten aller Veranstaltungen des Jahres mitlesen (für Abrechnung und Jahresabschluss)
    const ids = new Set(S.veranstaltungen.map(v => v.id));
    for (const id of Object.keys(S.postenUnsub)) if (!ids.has(id)) { S.postenUnsub[id](); delete S.postenUnsub[id]; delete S.posten[id]; }
    for (const id of Object.keys(S.sponsorUnsub)) if (!ids.has(id)) { S.sponsorUnsub[id](); delete S.sponsorUnsub[id]; delete S.sponsoring[id]; }
    for (const id of ids) {
      if (S.sponsorUnsub[id]) continue;
      S.sponsorUnsub[id] = onSnapshot(collection(db, 'veranstaltungen', id, 'sponsoring'), ps => {
        S.sponsoring[id] = ps.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (a.name || '').localeCompare(b.name || '', 'de'));
        render();
      }, fail);
    }
    for (const id of ids) {
      if (S.postenUnsub[id]) continue;
      S.postenUnsub[id] = onSnapshot(collection(db, 'veranstaltungen', id, 'posten'), ps => {
        S.posten[id] = ps.docs.map(d => ({ id: d.id, ...d.data() }));
        render();
      }, fail);
    }
    render();
  }, fail));
}

// ── Kopfzeile, Tabs ──────────────────────────────────────────────────────────

function renderHeader() {
  const now = new Date().getFullYear();
  const years = [];
  for (let y = Math.max(now + 1, S.jahr); y >= Math.min(now - 6, S.jahr); y--) years.push(y);
  $('#yearSel').innerHTML = years.map(y => `<option ${y === S.jahr ? 'selected' : ''}>${y}</option>`).join('');
  $('#yearNext').disabled = S.jahr >= now + 1;
  $('#lockChip').innerHTML = locked() ? '<span class="chip lock">🔒 abgeschlossen</span>' : '';
  const unk = S.buchungen.filter(b => !isKontiert(b, S.konten)).length;
  $('#badgeUnk').innerHTML = unk ? `<span class="badge">${unk}</span>` : '';
  $$('#tabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === S.tab));
}
function setJahr(y) {
  if (!y || y === S.jahr || y > new Date().getFullYear() + 1 || y < 2000) return;
  S.jahr = y;
  localStorage.setItem('kb.jahr', S.jahr);
  S.festSel = null;
  startYear();
  render();
}
$('#yearSel').addEventListener('change', e => setJahr(Number(e.target.value)));

// Hell / Dunkel / Automatisch (System) – gespeichert im Browser
const THEMES = [['', 'Automatisch (wie System)'], ['hell', 'Hell'], ['dunkel', 'Dunkel']];
function themeSetzen(t) {
  if (t) document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme;
  try { t ? localStorage.setItem('theme', t) : localStorage.removeItem('theme'); } catch { /* privat */ }
  $('#themeBtn').title = `Darstellung: ${THEMES.find(x => x[0] === t)[1]} – antippen zum Wechseln`;
}
$('#themeBtn').addEventListener('click', () => {
  const akt = document.documentElement.dataset.theme || '';
  const neu = THEMES[(THEMES.findIndex(x => x[0] === akt) + 1) % THEMES.length][0];
  themeSetzen(neu);
  toast(`Darstellung: ${THEMES.find(x => x[0] === neu)[1]}`);
});
themeSetzen(document.documentElement.dataset.theme || '');
$('#yearPrev').addEventListener('click', () => setJahr(S.jahr - 1));
$('#yearNext').addEventListener('click', () => setJahr(S.jahr + 1));
// Tasten ← / → wechseln das Jahr – nicht beim Tippen in einem Feld und nicht in einem offenen Dialog
document.addEventListener('keydown', e => {
  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || !S.uid) return;
  if (e.target.closest?.('input, select, textarea, [contenteditable]') || $('#dlg').open || $('#druckVorschau')) return;
  if (e.key === 'ArrowLeft') { e.preventDefault(); setJahr(S.jahr - 1); }
  if (e.key === 'ArrowRight') { e.preventDefault(); setJahr(S.jahr + 1); }
});
$('#tabs').addEventListener('click', e => {
  const b = e.target.closest('button[data-tab]');
  if (!b) return;
  S.tab = b.dataset.tab;
  if (S.tab !== 'festkassa') S.festSel = null;
  render(true);
});

// render()      – Daten haben sich geändert: gebündelt im nächsten Frame neu zeichnen
// render(true)  – Aktion der Benutzerin/des Benutzers: sofort neu zeichnen
let renderQueued = false;
function render(user = false) {
  if (!S.me) return;
  if (!user) {
    if (renderQueued) return;
    renderQueued = true;
    requestAnimationFrame(() => { renderQueued = false; draw(false); });
    return;
  }
  draw(true);
}
function draw(user) {
  if (!S.me) return;
  // Während jemand in ein Feld tippt, Datenänderungen nicht hineinzeichnen (Eingabe ginge sonst verloren)
  const active = document.activeElement;
  const inView = active && active !== document.body && $('#view').contains(active);
  renderHeader();
  if (inView && S.dirty && !user) { render.pending = true; return; }
  // Fokus über das Neuzeichnen hinweg erhalten
  const key = inView ? focusKey(active) : null;
  const selStart = inView && typeof active.selectionStart === 'number' ? active.selectionStart : null;
  const allowed = { import: canBook(), verwaltung: canBook(), statistik: canBook(), protokoll: canLog() };
  if (allowed[S.tab] === false) S.tab = 'uebersicht';
  const views = { uebersicht: viewUebersicht, buchungen: viewBuchungen, import: viewImport, festkassa: viewFestkassa, sponsoren: viewSponsoren, abschluss: viewAbschluss, verwaltung: viewVerwaltung, statistik: viewStatistik, protokoll: viewProtokoll };
  (views[S.tab] || viewUebersicht)();
  if (key) {
    const el = $('#view').querySelector(key);
    if (el) { el.focus(); if (selStart !== null) try { el.setSelectionRange(selStart, selStart); } catch { /* z. B. type=date */ } }
  }
}
function focusKey(el) {
  if (el.id) return '#' + CSS.escape(el.id);
  const attr = [...el.attributes].find(a => a.name.startsWith('data-'));
  return attr ? `[${attr.name}="${CSS.escape(attr.value)}"]` : null;
}
// S.dirty: im aktuell fokussierten Feld wurde getippt, aber noch nicht gespeichert
document.addEventListener('input', e => { if ($('#view').contains(e.target) && e.target.tagName !== 'SELECT') S.dirty = true; });
document.addEventListener('focusin', () => { S.dirty = false; });
document.addEventListener('focusout', () => {
  S.dirty = false;
  if (render.pending) { render.pending = false; setTimeout(() => render(), 0); }
});

// ── Salden ───────────────────────────────────────────────────────────────────

/** Anfangsbestände des gewählten Jahres: gespeichert, sonst Endsalden des abgeschlossenen Vorjahres. */
function anfangsbestaende() {
  const out = {};
  for (const k of S.konten) {
    const own = S.jahrDoc?.anfang?.[k.id];
    out[k.id] = Number.isInteger(own) ? own : (S.vorjahrDoc?.endsalden?.[k.id] ?? 0);
  }
  return out;
}
function abschlussDaten() {
  return jahresabschluss({ buchungen: S.buchungen, konten: S.konten, kategorien: S.kategorien, anfang: anfangsbestaende() });
}
/** Bankbuchungs-Teile einer Veranstaltung */
function bankTeileVon(vid) {
  const out = [];
  for (const b of S.buchungen) for (const p of parts(b)) if (p.veranstaltung === vid) out.push({ ...p, buchung: b });
  return out;
}
function abrechnungVon(v) {
  return veranstaltungsAbrechnung(eigenePosten(v), bankTeileVon(v.id));
}
/** Festkassa-Posten einer Veranstaltung inkl. bezahlter Sponsoren */
function eigenePosten(v) {
  return [...(S.posten[v.id] || []), ...sponsorPosten(S.sponsoring[v.id])];
}

// ── Übersicht ────────────────────────────────────────────────────────────────

function viewUebersicht() {
  const r = abschlussDaten();
  const unk = S.buchungen.filter(b => !isKontiert(b, S.konten));
  const lastImport = S.buchungen.filter(b => b.quelle === 'import').map(b => b.datum).sort().at(-1);
  let html = '';
  if (!S.konten.length) {
    html += `<div class="card"><h2>Willkommen!</h2>
      <p>Es sind noch keine Bankkonten angelegt.</p>
      ${isAdmin() ? `<button class="btn primary" id="initKonten">Feuerwehrkassa und Mannschaftskassa anlegen</button>` : '<p class="muted">Bitte den Admin, die Konten anzulegen.</p>'}</div>`;
  }
  html += `<div class="grid">` + S.konten.map(k => {
    const pk = r.proKonto[k.id];
    return `<div class="stat click" data-konto="${esc(k.id)}">
      <div class="lbl">${esc(k.name)} · Stand lt. Buchungen ${S.jahr}</div>
      <div class="val">${eur(pk.ende)}</div>
      <div class="sub">Anfang ${fmt(pk.anfang)} · Einnahmen <span class="plus">${fmt(pk.einnahmen)}</span> · Ausgaben <span class="minus">${fmt(-pk.ausgaben)}</span></div>
      <div class="sub">${pk.anzahl} Buchungen${pk.unkontiert ? ` · <span class="chip warn">${pk.unkontiert} unkontiert</span>` : ''}</div>
    </div>`;
  }).join('') + `
    <div class="stat click" data-goto="buchungen-unk">
      <div class="lbl">Noch zu kontieren</div>
      <div class="val">${unk.length}</div>
      <div class="sub">${unk.length ? 'Antippen zum Kontieren' : 'Alles kontiert 👍'}${lastImport ? ` · letzte Bankbuchung ${deDate(lastImport)}` : ''}</div>
    </div>
    ${(() => {
      const fehlt = S.buchungen.filter(b => fehltBeleg(b, S.kategorien));
      return `<div class="stat click" data-goto="buchungen-beleg">
      <div class="lbl">Ausgaben ohne Beleg</div>
      <div class="val">${fehlt.length}</div>
      <div class="sub">${fehlt.length ? `zusammen ${fmt(-fehlt.reduce((a, b) => a + b.betrag, 0))} € · antippen für die Liste` : 'Alle Belege da 👍'}</div>
    </div>`;
    })()}</div>`;
  if (S.konten.length > 1) {
    const g = r.gesamt;
    html += `<div class="stat gesamt">
      <div class="lbl">Gesamt alle Konten · Stand ${S.jahr}</div>
      <div class="val">${eur(g.ende)}</div>
      <div class="sub">Anfang ${fmt(g.anfang)} · Einnahmen <span class="plus">${fmt(g.einnahmen)}</span> · Ausgaben <span class="minus">${fmt(-g.ausgaben)}</span>${g.umbuchungen ? ` · Umbuchungen ${fmt(g.umbuchungen)}` : ''}</div>
    </div>`;
  }

  html += `<div class="card" style="margin-top:16px"><h2>Veranstaltungen ${S.jahr}</h2>`;
  if (!S.veranstaltungen.length) html += `<p class="muted">Noch keine Veranstaltungen angelegt – unter „Festkassa“.</p>`;
  else {
    html += `<div class="tablewrap"><table class="t"><thead><tr><th>Veranstaltung</th><th>Datum</th><th class="r">Einnahmen</th><th class="r">Ausgaben</th><th class="r">Ergebnis</th><th></th></tr></thead><tbody>`
      + S.veranstaltungen.map(v => {
        const a = abrechnungVon(v);
        return `<tr class="click" data-ver="${esc(v.id)}"><td>${esc(v.name)}</td><td class="nowrap">${deDate(v.von)}${v.bis && v.bis !== v.von ? '–' + deDate(v.bis) : ''}</td>
          <td class="r">${fmt(a.einnahmen)}</td><td class="r">${fmt(a.ausgaben)}</td><td class="r"><b>${money(a.ergebnis)}</b></td>
          <td>${v.status === 'abgeschlossen' ? '<span class="chip ok">abgeschlossen</span>' : '<span class="chip">offen</span>'}</td></tr>`;
      }).join('') + `</tbody></table></div>`;
  }
  html += `</div>`;
  $('#view').innerHTML = html;
  $('#initKonten')?.addEventListener('click', initKonten);
  $$('#view [data-konto]').forEach(el => el.addEventListener('click', () => { S.filter = { ...S.filter, konto: el.dataset.konto, kat: '' }; goTab('buchungen'); }));
  $('#view [data-goto="buchungen-beleg"]')?.addEventListener('click', () => { S.filter = { konto: '', kat: '', ver: '', q: '', richtung: '', beleg: 'fehlt' }; S.filterOffen = true; goTab('buchungen'); });
  $('#view [data-goto="buchungen-unk"]').addEventListener('click', () => { S.filter = { konto: '', kat: '__none', ver: '', q: '', richtung: '' }; goTab('buchungen'); });
  $$('#view [data-ver]').forEach(el => el.addEventListener('click', () => { S.festSel = el.dataset.ver; goTab('festkassa'); }));
}
function goTab(t) { S.tab = t; render(true); }

async function initKonten() {
  const batch = writeBatch(db);
  for (const k of DEFAULT_KONTEN) batch.set(doc(db, 'konten', k.id), { name: k.name, iban: '', order: k.order, ohneKontierung: !!k.ohneKontierung });
  if (!S.kategorienGeladen) batch.set(doc(db, 'config', 'kategorien'), { list: DEFAULT_KATEGORIEN });
  if (!S.regeln.length) batch.set(doc(db, 'config', 'regeln'), { list: DEFAULT_REGELN });
  logTo(batch, 'konten', 'Standard-Konten und Kategorien angelegt');
  await batch.commit().catch(fail);
  toast('Konten angelegt. IBANs bitte unter Verwaltung eintragen.');
}

// ── Buchungen ────────────────────────────────────────────────────────────────

function gefiltert(verweise) {
  const f = S.filter;
  const q = norm(f.q);
  return S.buchungen.filter(b => {
    if (f.konto && b.konto !== f.konto) return false;
    if (f.richtung === '+' && b.betrag < 0) return false;
    if (f.richtung === '-' && b.betrag > 0) return false;
    const ps = parts(b);
    if (f.kat === '__none' && isKontiert(b, S.konten)) return false;
    if (f.kat && f.kat !== '__none' && !ps.some(p => p.kategorie === f.kat)) return false;
    const vw = verweise?.get(b.id) || [];
    if (f.ver === '__any' && !ps.some(p => p.veranstaltung) && !vw.length) return false;
    if (f.ver && f.ver !== '__any' && !ps.some(p => p.veranstaltung === f.ver) && !vw.some(x => x.v.id === f.ver)) return false;
    if (f.beleg === 'mit' && !b.belege?.length) return false;
    if (f.beleg === 'ohne' && b.belege?.length) return false;
    if (f.beleg === 'fehlt' && !fehltBeleg(b, S.kategorien)) return false;
    if (q && !norm(`${b.text} ${b.notiz || ''} ${b.beleg || ''} ${fmt(b.betrag)} ${deDate(b.datum)}`).includes(q)) return false;
    return true;
  });
}

function katLabel(b) {
  const ps = parts(b);
  if (ps.length > 1) return `<span class="chip split" title="${esc(ps.map(p => `${katById(p.kategorie)?.name || 'unkontiert'}: ${fmt(p.betrag)}`).join('\n'))}">aufgeteilt (${ps.length})</span>${isKontiert(b, S.konten) ? '' : ' <span class="chip warn">Rest offen</span>'}`;
  const k = katById(b.kategorie);
  if (k) return `<span class="chip">${esc(k.nr ? k.nr + ' ' : '')}${esc(k.name)}</span>`;
  return kontoById(b.konto)?.ohneKontierung ? '' : '<span class="chip warn">unkontiert</span>';
}

/** am Handy „Feuerwehr“ statt „Feuerwehrkassa“ – die Endung „kassa“ nur auf großen Bildschirmen */
const kurzName = n => { const m = String(n).match(/^(.+?)(s?kassa)$/i); return m ? `${esc(m[1])}<span class="nur-gross">${esc(m[2])}</span>` : esc(n); };

function viewBuchungen() {
  const f = S.filter;
  const verweise = festVerweise();
  const list = gefiltert(verweise);
  const ohneKatSpalte = !!(f.konto && kontoById(f.konto)?.ohneKontierung);
  const sum = list.reduce((a, b) => a + b.betrag, 0);
  const edit = canBook() && !locked();
  const sel = [...S.sel].filter(id => list.some(b => b.id === id));
  const aktiv = [f.kat && (f.kat === '__none' ? 'unkontiert' : katById(f.kat)?.name), f.ver && (f.ver === '__any' ? 'mit Fest' : verById(f.ver)?.name),
    f.richtung && (f.richtung === '+' ? 'Einnahmen' : 'Ausgaben'), f.beleg && ({ ohne: 'ohne Beleg', mit: 'mit Beleg', fehlt: 'Beleg fehlt' })[f.beleg], f.q && `„${f.q}“`].filter(Boolean);
  const filterOffen = S.filterOffen ?? window.innerWidth > 700;
  $('#view').innerHTML = `
    <div class="card">
      <div class="segment" id="kontoTabs" role="tablist">
        ${[{ id: '', name: 'Alle' }, ...S.konten].map(k => {
          const n = S.buchungen.filter(b => !k.id || b.konto === k.id).length;
          return `<button type="button" class="${(f.konto || '') === k.id ? 'aktiv' : ''}" data-konto-tab="${esc(k.id)}">${kurzName(k.name)}<span class="muted small nur-gross"> ${n}</span></button>`;
        }).join('')}
      </div>
      <details class="filter" id="filterBox" ${filterOffen ? 'open' : ''}><summary>Filter${aktiv.length ? `: <span class="muted" style="font-weight:400">${esc(aktiv.join(' · '))}</span>` : ''}</summary>
      <div class="toolbar">
        <label>Kategorie<select id="fKat"><option value="">alle</option><option value="__none" ${f.kat === '__none' ? 'selected' : ''}>⚠ nur unkontierte</option>
          ${S.kategorien.filter(k => !f.konto || !k.konto || k.konto === f.konto).map(k => `<option value="${esc(k.id)}" ${k.id === f.kat ? 'selected' : ''}>${esc(k.nr ? k.nr + ' ' : '')}${esc(k.name)}</option>`).join('')}</select></label>
        <label>Veranstaltung<select id="fVer"><option value="">alle</option><option value="__any" ${f.ver === '__any' ? 'selected' : ''}>nur mit Veranstaltung</option>
          ${S.veranstaltungen.map(v => `<option value="${esc(v.id)}" ${v.id === f.ver ? 'selected' : ''}>${esc(v.name)}</option>`).join('')}</select></label>
        <label>Beleg<select id="fBeleg"><option value="">alle</option><option value="fehlt" ${f.beleg === 'fehlt' ? 'selected' : ''}>⚠ Beleg fehlt (Ausgaben)</option><option value="ohne" ${f.beleg === 'ohne' ? 'selected' : ''}>📎 ohne Beleg</option><option value="mit" ${f.beleg === 'mit' ? 'selected' : ''}>📎 mit Beleg</option></select></label>
        <label>Richtung<select id="fRicht"><option value="">alle</option><option value="+" ${f.richtung === '+' ? 'selected' : ''}>Einnahmen</option><option value="-" ${f.richtung === '-' ? 'selected' : ''}>Ausgaben</option></select></label>
        <label class="grow">Suche<input id="fQ" value="${esc(f.q)}" placeholder="Text, Betrag, Beleg …"></label>
      </div></details>
      <div class="toolbar">
        ${edit ? `<button class="btn primary" id="belegEingang" title="Viele Belege auf einmal hochladen – die App ordnet sie den Buchungen zu">📥 Belege-Eingang</button>` : ''}
        ${edit ? `<button class="btn" id="applyRules" title="Regeln aus der Verwaltung auf alle unkontierten Buchungen anwenden">⚙ Regeln anwenden</button>` : ''}
        ${f.beleg === 'fehlt' ? `<button class="btn" id="printFehlt">🖨 Liste fehlende Belege</button>` : ''}
        <button class="btn" id="exportBuch">⬇ CSV</button>
        <button class="btn" id="printKassabuch" title="Kassabuch des gewählten Kontos mit Belegnummern und laufendem Saldo">🖨 Kassabuch</button>
        <span class="spacer" style="flex:1"></span>
        <span class="muted">${list.length} Buchungen · Summe <b>${money(sum)}</b></span>
      </div>
      ${edit && sel.length ? `<div class="infobox row" style="align-items:center">
        <b>${sel.length} ausgewählt:</b>
        <select id="bulkKat" style="flex:1 1 220px"><option value="__keep">Kategorie: unverändert</option>${katOptions('', list.find(b => b.id === sel[0])?.betrag, list.find(b => b.id === sel[0])?.konto).replace('<option value="">', '<option value="__none">')}</select>
        <select id="bulkVer" style="flex:1 1 160px">${verOptions('', 'Festkassabuch: unverändert')}<option value="__clear">Zuordnung entfernen</option></select>
        <button class="btn primary small" id="bulkApply">Zuweisen</button>
        <button class="btn small" id="bulkClear">Auswahl aufheben</button>
        ${isAdmin() ? '<button class="btn small danger" id="bulkDel" title="Nur für Admins">🗑 Löschen</button>' : ''}</div>` : ''}
      ${locked() ? `<div class="infobox">🔒 Das Jahr ${S.jahr} ist abgeschlossen – Buchungen können nur noch angesehen werden.</div>` : ''}
      <div class="tablewrap"><table class="t karten">
        <thead><tr>${edit ? `<th><input type="checkbox" id="selAll" ${sel.length && sel.length === list.length ? 'checked' : ''}></th>` : ''}
          <th class="r">Nr.</th><th>Datum</th><th>Konto</th><th>Buchungstext</th>${ohneKatSpalte ? '' : '<th>Kategorie</th>'}<th>Festkassabuch</th><th>Beleg</th><th class="r">Betrag</th></tr></thead>
        <tbody>${list.map(b => {
          // je Fest nur ein Kennzeichen – auch wenn die Buchung direkt zugeordnet UND z. B. Zahlung eines Sponsors ist
          const direkt = parts(b).filter(p => p.veranstaltung);
          const vw = verweise.get(b.id) || [];
          const vs = [...new Set(direkt.map(p => p.veranstaltung))].map(vid => {
            const p = direkt.find(x => x.veranstaltung === vid), auch = vw.find(x => x.v.id === vid);
            return auch ? festLabel(p).replace('title="', `title="Zählt einmal – ${auch.typ === 'sponsor' ? 'über den Sponsor ' + esc(auch.name) : 'als Position ' + esc(auch.name)}. Zusätzlich direkt zugeordnet. `) : festLabel(p);
          }).concat(vw.filter(x => !direkt.some(p => p.veranstaltung === x.v.id)).map(verweisLabel));
          return `<tr class="click ${S.sel.has(b.id) ? 'sel' : ''}" data-id="${esc(b.id)}">
            ${edit ? `<td class="k-a"><input type="checkbox" class="selOne" ${S.sel.has(b.id) ? 'checked' : ''}></td>` : ''}
            <td class="r small muted k-weg">${S.belegNr.get(b.id) || ''}</td>
            <td class="nowrap k-b">${deDate(b.datum)}<span class="nur-klein muted small" style="font-weight:400"> · Nr. ${S.belegNr.get(b.id) || ''} · ${esc(kontoById(b.konto)?.name || b.konto)}</span></td>
            <td class="nowrap small k-weg">${esc(kontoById(b.konto)?.name || b.konto)}</td>
            <td class="text k-voll">${bankText(b.text)}${b.notiz ? `<div class="muted small">📝 ${esc(b.notiz)}</div>` : ''}${b.quelle === 'manuell' ? ' <span class="chip">manuell</span>' : ''}${b.belege?.length ? ` <span class="chip" title="Belege">📎 ${b.belege.length}</span>` : ''}</td>
            ${ohneKatSpalte ? '' : `<td class="k-zeile">${katLabel(b)}</td>`}
            <td class="small k-zeile">${vs.join(' ')}</td>
            <td class="small k-weg">${esc(b.beleg || '')}</td>
            <td class="r k-c">${money(b.betrag)}</td></tr>`;
        }).join('') || `<tr><td colspan="9" class="muted">Keine Buchungen${S.buchungen.length ? ' für diesen Filter' : ` im Jahr ${S.jahr} – unter „Raika-Import“ die CSV-Datei einlesen`}.</td></tr>`}</tbody>
      </table></div>
    </div>`;

  const setF = (k, v) => { S.filter[k] = v; S.sel.clear(); render(true); };
  $('#filterBox').addEventListener('toggle', e => { S.filterOffen = e.target.open; });
  $$('#kontoTabs [data-konto-tab]').forEach(btn => btn.addEventListener('click', () => setF('konto', btn.dataset.kontoTab)));
  $('#fKat').addEventListener('change', e => setF('kat', e.target.value));
  $('#fVer').addEventListener('change', e => setF('ver', e.target.value));
  $('#fRicht').addEventListener('change', e => setF('richtung', e.target.value));
  $('#fBeleg').addEventListener('change', e => setF('beleg', e.target.value));
  $('#fQ').addEventListener('input', e => {
    S.filter.q = e.target.value;
    clearTimeout(viewBuchungen.t);
    viewBuchungen.t = setTimeout(() => { S.dirty = false; render(true); }, 250);
  });
  $('#applyRules')?.addEventListener('click', regelnAnwenden);
  $('#belegEingang')?.addEventListener('click', belegEingang);
  $('#printFehlt')?.addEventListener('click', () => druckFehlendeBelege(list));
  $('#exportBuch').addEventListener('click', () => exportBuchungen(list));
  $('#printKassabuch').addEventListener('click', () => {
    if (!f.konto) { toast('Bitte zuerst oben ein Konto wählen.', true); return; }
    modal(`Kassabuch ${kontoById(f.konto)?.name || ''} drucken`, `<p class="muted">Wie soll das Kassabuch aussehen?</p>`, {
      cancel: 'Abbrechen',
      extra: [
        { label: '📅 Chronologisch mit Saldo', onClick: () => druckKassabuch(f.konto) },
        { label: '⚖ Einnahmen / Ausgaben je eine Seite (wie Excel)', cls: 'primary', onClick: () => druckKassabuchGetrennt(f.konto) },
      ],
    });
  });
  $('#selAll')?.addEventListener('click', e => { e.stopPropagation(); if (e.target.checked) list.forEach(b => S.sel.add(b.id)); else S.sel.clear(); render(true); });
  $$('#view tr[data-id]').forEach(tr => tr.addEventListener('click', e => {
    const id = tr.dataset.id;
    if (e.target.classList.contains('selOne')) { e.target.checked ? S.sel.add(id) : S.sel.delete(id); render(true); return; }
    buchungDialog(S.buchungen.find(b => b.id === id));
  }));
  $('#bulkClear')?.addEventListener('click', () => { S.sel.clear(); render(true); });
  $('#bulkDel')?.addEventListener('click', () => buchungenLoeschen(S.buchungen.filter(b => S.sel.has(b.id))).catch(fail));
  $('#bulkApply')?.addEventListener('click', async () => {
    const kat = $('#bulkKat').value, ver = $('#bulkVer').value;
    const ids = sel;
    const batch = writeBatch(db);
    if (kat === '__keep' && !ver) { toast('Bitte eine Kategorie oder ein Festkassabuch wählen.', true); return; }
    for (const id of ids) {
      const b = S.buchungen.find(x => x.id === id);
      const upd = { geaendertAm: serverTimestamp(), geaendertVon: S.uid };
      if (kat !== '__keep' && !kontoById(b.konto)?.ohneKontierung) { upd.kategorie = kat === '__none' ? '' : kat; upd.splits = deleteField(); }
      if (ver === '__clear') { upd.veranstaltung = ''; upd.festArt = ''; }
      else if (ver) { upd.veranstaltung = ver; upd.festArt = festArtVorschlag(b); upd.splits = deleteField(); }
      batch.update(doc(db, 'buchungen', id), upd);
    }
    logTo(batch, 'kontieren', logListe(`${ids.length} Buchungen (Auswahl in „Buchungen“)${kat !== '__keep' ? ' → ' + (kat === '__none' ? 'unkontiert' : katKz(kat)) : ''}${ver === '__clear' ? ' · Festkassabuch-Zuordnung entfernt' : ver ? ' · Festkassabuch ' + (verById(ver)?.name || '') : ''}:`,
      ids.map(id => S.buchungen.find(x => x.id === id)).filter(Boolean).map(logB)));
    try { await batch.commit(); S.sel.clear(); toast(`${ids.length} Buchungen kontiert.`); } catch (e) { fail(e); }
  });
}

function exportBuchungen(list) {
  const rows = [['Nr.', 'Datum', 'Valuta', 'Konto', 'Buchungstext', 'Betrag', 'Kontierung', 'Kategorie', 'Veranstaltung', 'Beleg', 'Notiz', 'Quelle']];
  for (const b of [...list].sort(chronoSort)) {
    for (const p of parts(b)) {
      const k = katById(p.kategorie);
      rows.push([S.belegNr.get(b.id) || '', deDate(b.datum), deDate(b.valuta), kontoById(b.konto)?.name || b.konto, b.text, fmt(p.betrag), k?.nr || '', k?.name || '',
        verById(p.veranstaltung)?.name || '', b.beleg || '', [b.notiz, p.notiz].filter(Boolean).join(' / '), b.quelle || '']);
    }
  }
  download(`Buchungen_${S.jahr}.csv`, toCsv(rows));
}
function download(name, text, type = 'text/csv;charset=utf-8') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// ── Belege (PDF/Fotos in Firebase Storage) ───────────────────────────────────
//
// Dateien liegen unter belege/{jahr}/buchung/{buchungId}/… bzw. belege/{jahr}/posten/{veranstaltung}/{postenId}/…
// Am Dokument steht die Liste belege: [{ id, name, pfad, typ, groesse, am, von }].

const MAX_BELEG = 15 * 1024 * 1024;
const dateiName = n => norm(n).replace(/[^a-z0-9._-]+/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '').slice(-80) || 'beleg';
/** lesbarer Name für Ordner/Dateien im ZIP (Groß/Klein und Umlaute bleiben) */
const lesbar = t => String(t || '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').trim().replace(/\s+/g, '_').slice(0, 50) || 'Beleg';
const groesse = n => n >= 1048576 ? `${(n / 1048576).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;

/** Fotos vom Handy verkleinern (max. 2000 px, JPEG) – spart Speicher und Zeit beim Hochladen. */
// Gescannte PDFs (ohne Text) über dieser Größe werden verkleinert; PDFs mit Text (Rechnungen) bleiben unverändert.
const PDF_VERKLEINERN_AB = 1.5 * 1024 * 1024;
const PDF_MAX_ORIGINAL = 40 * 1024 * 1024;   // größere Scans werden nach dem Verkleinern meist kleiner als 15 MB
const PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js';
const PDFJS_WORKER = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js';
const PDFLIB = 'https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js';

/** Skript nur bei Bedarf laden (pdf.js und pdf-lib sind groß) */
const ladeSkript = src => new Promise((res, rej) => {
  if (document.querySelector(`script[src="${src}"]`)?.dataset.geladen) return res();
  const s = document.createElement('script');
  s.src = src;
  s.onload = () => { s.dataset.geladen = '1'; res(); };
  s.onerror = () => rej(new Error('Laden fehlgeschlagen: ' + src));
  document.head.appendChild(s);
});

/**
 * Gescanntes PDF verkleinern: jede Seite mit etwa 150 dpi als JPEG (Qualität 75 %) in ein neues PDF,
 * Seitengröße bleibt gleich. Hat das PDF Text (Rechnung aus einem Programm, OCR-Scan), bleibt es unverändert.
 * Ist das Ergebnis nicht deutlich kleiner, ebenfalls das Original.
 */
async function pdfVerkleinern(file, fortschritt) {
  await Promise.all([ladeSkript(PDFJS), ladeSkript(PDFLIB)]);
  window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;
  const pdf = await window.pdfjsLib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  try {
    for (let i = 1; i <= Math.min(pdf.numPages, 3); i++) {
      const t = await (await pdf.getPage(i)).getTextContent();
      if (t.items.some(x => (x.str || '').trim())) return file;
    }
    const neu = await window.PDFLib.PDFDocument.create();
    for (let i = 1; i <= pdf.numPages; i++) {
      fortschritt?.(`PDF wird verkleinert … Seite ${i}/${pdf.numPages}`);
      const page = await pdf.getPage(i);
      const vp1 = page.getViewport({ scale: 1 });                         // Punkte (1/72 Zoll)
      const vp = page.getViewport({ scale: Math.min(150 / 72, 1754 / Math.max(vp1.width, vp1.height)) });
      const c = document.createElement('canvas');
      c.width = Math.round(vp.width); c.height = Math.round(vp.height);
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
      const jpg = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.75));
      const img = await neu.embedJpg(await jpg.arrayBuffer());
      neu.addPage([vp1.width, vp1.height]).drawImage(img, { x: 0, y: 0, width: vp1.width, height: vp1.height });
      c.width = c.height = 0;                                              // Speicher am Handy freigeben
    }
    const bytes = await neu.save();
    return bytes.length < file.size * 0.8 ? new File([bytes], file.name, { type: 'application/pdf' }) : file;
  } finally { pdf.destroy(); }
}

/**
 * Foto eines Belegs als PDF auf dem Beleg-Formular der FF Pichl (wie die Word-Vorlage „Eigenbeleg“):
 * Kopf mit Logo, links Beleg/Betrag, Kassa (angekreuzt), Beschreibung, Datum/Unterschrift – rechts das Foto.
 * info: { kassa: 'Feuerwehrkassa' | 'Mannschaftskassa' | '', beschreibung, datum (ISO), betrag (Cent) }
 * Nur für Belege; Transparent-Fotos der Sponsoren bleiben Bilder (sie kommen ins Dankesschreiben).
 */
async function bildAlsPdf(file, info = {}) {
  await ladeSkript(PDFLIB);
  const { PDFDocument, StandardFonts, rgb } = window.PDFLib;
  const bmp = await createImageBitmap(file);
  const f = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * f); c.height = Math.round(bmp.height * f);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  const jpg = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.82));
  const pdf = await PDFDocument.create();
  const img = await pdf.embedJpg(await jpg.arrayBuffer());
  const normal = await pdf.embedFont(StandardFonts.Helvetica), fett = await pdf.embedFont(StandardFonts.HelveticaBold);
  const W = 595.28, H = 841.89, page = pdf.addPage([W, H]);
  const schwarz = rgb(0, 0, 0), grau = rgb(0.45, 0.45, 0.45);
  // nur Zeichen, die die Standardschrift kann
  const sauber = t => String(t || '').replace(/[^\x20-\x7E\xA0-\xFF€„“”‚‘’–—…•]/g, '');
  const text = (t, x, y, size = 10, font = normal, color = schwarz) => page.drawText(sauber(t), { x, y, size, font, color });
  const linie = (x1, y1, x2, y2, d = 0.8) => page.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: d, color: schwarz });
  const umbrechen = (t, breite, size, font = normal) => {
    const zeilen = [];
    for (const absatz of String(t || '').split('\n').map(sauber)) {
      let z = '';
      for (const wort of absatz.split(/\s+/).filter(Boolean)) {
        const probe = z ? z + ' ' + wort : wort;
        if (font.widthOfTextAtSize(probe, size) <= breite) z = probe; else { if (z) zeilen.push(z); z = wort; }
      }
      zeilen.push(z);
    }
    return zeilen;
  };

  // Kopf: Logo links, Adresse rechts, Linie
  try {
    const logo = await pdf.embedJpg(await (await fetch('beleg-logo.jpg')).arrayBuffer());
    page.drawImage(logo, { x: 40, y: H - 92, width: 190, height: 190 * logo.height / logo.width });
  } catch { text('FREIWILLIGE FEUERWEHR PICHL', 40, H - 70, 14, fett); }
  const adr = '4849 Puchkirchen, Pichl 6';
  text(adr, W - 40 - normal.widthOfTextAtSize(adr, 9), H - 52, 9);
  linie(40, H - 102, W - 40, H - 102, 1.2);

  // Rahmen mit linker Spalte
  const x0 = 40, x1 = 190, x2 = W - 40, oben = H - 115, unten = 70;
  page.drawRectangle({ x: x0, y: unten, width: x2 - x0, height: oben - unten, borderColor: schwarz, borderWidth: 0.8 });
  linie(x1, oben, x1, unten);
  const y1 = oben - 70, y2 = y1 - 70;
  linie(x0, y1, x1, y1); linie(x0, y2, x1, y2);
  // Beleg + Betrag
  text('Beleg', x0 + 8, oben - 30, 12, fett);
  if (info.betrag) text(`${fmt(Math.abs(info.betrag))} €`, x0 + 8, oben - 52, 12);
  // Kassa: Kästchen, gewählte angekreuzt
  ['Feuerwehrkassa', 'Mannschaftskassa'].forEach((k, i) => {
    const y = y1 - 26 - i * 24;
    page.drawRectangle({ x: x0 + 14, y: y - 1, width: 9, height: 9, borderColor: schwarz, borderWidth: 0.8 });
    if (info.kassa === k) { linie(x0 + 15, y, x0 + 22, y + 7, 1.2); linie(x0 + 15, y + 7, x0 + 22, y, 1.2); }
    text(k, x0 + 30, y, 10.5, fett);
  });
  // Beschreibung
  text('Beschreibung', x0 + 8, y2 - 22, 11, fett);
  umbrechen(info.beschreibung, x1 - x0 - 16, 10).slice(0, 30).forEach((z, i) => text(z, x0 + 8, y2 - 42 - i * 13, 10));
  // Datum, Unterschrift
  linie(x0 + 8, unten + 28, x1 - 8, unten + 28, 0.6);
  if (info.datum) text(deDate(info.datum), x0 + 8, unten + 33, 10);
  text('Datum, Unterschrift', x0 + 8, unten + 12, 10, fett);

  // Foto rechts einpassen
  const bx = x1 + 8, by = unten + 8, bw = x2 - x1 - 16, bh = oben - unten - 16;
  const s = Math.min(bw / c.width, bh / c.height);
  const w = c.width * s, h = c.height * s;
  page.drawImage(img, { x: bx + (bw - w) / 2, y: by + (bh - h) / 2, width: w, height: h });

  text('Freiwillige Feuerwehr Pichl – Beleg aus dem Kassenbuch', x0, 50, 7.5, normal, grau);
  c.width = c.height = 0;
  return new File([await pdf.save()], file.name.replace(/\.\w+$/, '') + '.pdf', { type: 'application/pdf' });
}

async function verkleinern(file, fortschritt) {
  if (file.type === 'application/pdf') {
    if (file.size < PDF_VERKLEINERN_AB) return file;
    try { return await pdfVerkleinern(file, fortschritt); } catch (e) { console.warn('PDF nicht verkleinert', e); return file; }
  }
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 700 * 1024) return file;
  try {
    const bmp = await createImageBitmap(file);
    const f = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * f); c.height = Math.round(bmp.height * f);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.82));
    return blob && blob.size < file.size ? new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' }) : file;
  } catch { return file; }
}

async function belegOeffnen(x) {
  const w = window.open('', '_blank');   // sofort öffnen, sonst blockiert der Browser das Fenster
  try {
    const url = await getDownloadURL(sRef(storage, x.pfad));
    if (w) w.location.href = url; else location.href = url;
  } catch (e) { w?.close(); fail(e); }
}

/**
 * Belegbereich in einem Dialog. opts: { basis, liste, edit, speichern?: async liste => … }
 * Ohne speichern (neues Dokument) werden Dateien beim Abbrechen wieder gelöscht.
 */
/**
 * Eine Datei als Beleg hochladen: prüfen, verkleinern, Foto → PDF (opts.alsPdf, opts.formular), nach dem Schema benennen
 * (opts.dateiname(), opts.nr für _2, _3 …) und unter opts.basis speichern. Liefert den Eintrag für die Liste belege oder null.
 */
async function belegHochladen(orig, opts) {
  const status = opts.status || (() => {});
  if (orig.size > (orig.type === 'application/pdf' ? PDF_MAX_ORIGINAL : MAX_BELEG)) { toast(`${orig.name}: zu groß (höchstens 15 MB, gescannte PDFs bis 40 MB).`, true); return null; }
  if (!/^application\/pdf$|^image\//.test(orig.type)) { toast(`${orig.name}: nur PDF oder Bilder.`, true); return null; }
  status('Lade hoch …');
  let f = await verkleinern(orig, status);
  // Fotos von Belegen als PDF speichern (Sponsor-Fotos bleiben Bilder)
  if (opts.alsPdf && /^image\//.test(f.type)) {
    status('Foto wird zu PDF …');
    try { f = await bildAlsPdf(f, opts.formular ? opts.formular() : {}); } catch (e) { console.warn('Foto nicht als PDF gespeichert', e); }
  }
  status('Lade hoch …');
  if (f.size > MAX_BELEG) { toast(`${orig.name}: auch verkleinert noch größer als 15 MB.`, true); return null; }
  if (f !== orig && f.size < orig.size) toast(`${orig.name}: ${(orig.size / 1048576).toFixed(1).replace('.', ',')} MB → ${(f.size / 1048576).toFixed(1).replace('.', ',')} MB`);
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  // sprechender Name nach dem Beleg-Schema (Datum_Partner_RE-Nr_Betrag), bei mehreren Belegen _2, _3 …
  if (opts.dateiname) {
    const ext = (f.name.match(/\.(\w{2,5})$/) || [, f.type === 'application/pdf' ? 'pdf' : 'jpg'])[1].toLowerCase();
    const nr = opts.nr || 1;
    f = new File([f], `${opts.dateiname()}${nr > 1 ? '_' + nr : ''}.${ext}`, { type: f.type });
  }
  const pfad = `${opts.basis}/${id}-${dateiName(f.name)}`;
  await uploadBytes(sRef(storage, pfad), f, {
    contentType: f.type || 'application/pdf',
    // beim Öffnen/Speichern den ursprünglichen Dateinamen verwenden
    contentDisposition: `inline; filename*=UTF-8''${encodeURIComponent(f.name.slice(0, 120))}`,
  });
  logTo(null, 'beleg', `Hochgeladen: ${f.name}${f.name !== orig.name ? ` (Original: ${orig.name})` : ''} · ${groesse(f.size)} · ${opts.basis.split('/').slice(1).join('/')}`);
  return { id, name: f.name.slice(0, 120), pfad, typ: f.type || 'application/pdf', groesse: f.size, am: Date.now(), von: S.uid, original: orig.name.slice(0, 120) };
}

function belegeBox(sel, opts) {
  let liste = [...(opts.liste || [])];
  const neu = [];
  let fertig = false;
  const draw = () => {
    const box = $(sel);
    if (!box) return;
    box.innerHTML = `<div class="belege"><div class="muted small">${esc(opts.titel || 'Belege (PDF oder Foto)')}</div>
      ${liste.map((x, i) => `<div class="beleg"><a href="#" data-bo="${i}">📎 ${esc(x.name)}</a> <span class="muted small">${groesse(x.groesse || 0)}</span>
        ${opts.edit ? `<button type="button" class="btn small danger" data-bx="${i}" title="Beleg löschen">✕</button>` : ''}</div>`).join('') || '<div class="muted small">– noch kein Beleg –</div>'}
      ${opts.edit ? `<div class="row" style="margin-top:6px;align-items:center">
        <label class="btn small upl">📄 Datei wählen<input type="file" accept="application/pdf,image/*" multiple data-bf style="display:none"></label>
        <label class="btn small upl">📷 Foto<input type="file" accept="image/*" capture="environment" data-bf style="display:none"></label>
        <span class="small muted" data-bs></span></div>` : ''}</div>`;
    box.querySelectorAll('[data-bo]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); belegOeffnen(liste[+a.dataset.bo]); }));
    box.querySelectorAll('[data-bx]').forEach(btn => btn.addEventListener('click', async () => {
      const x = liste[+btn.dataset.bx];
      if (!confirm(`Beleg „${x.name}“ löschen?`)) return;
      try {
        await deleteObject(sRef(storage, x.pfad)).catch(e => { if (e.code !== 'storage/object-not-found') throw e; });
        liste = liste.filter(y => y.id !== x.id);
        if (opts.speichern) await opts.speichern(liste);
        logTo(null, 'beleg', `Gelöscht: ${x.name}`);
        draw();
      } catch (e) { fail(e); }
    }));
    box.querySelectorAll('[data-bf]').forEach(inp => inp.addEventListener('change', async () => {
      const files = [...inp.files];
      const status = box.querySelector('[data-bs]');
      for (const [n, orig] of files.entries()) {
        try {
          const x = await belegHochladen(orig, { ...opts, nr: liste.length + 1, status: t => { status.textContent = `${t} (${n + 1}/${files.length})`; } });
          if (!x) continue;
          liste.push(x);
          neu.push(x.pfad);
          if (opts.speichern) await opts.speichern(liste);
        } catch (e) { fail(e); }
      }
      status.textContent = '';
      draw();
    }));
  };
  draw();
  // neues Dokument nicht gespeichert → hochgeladene Dateien wieder entfernen
  $('#dlg').addEventListener('close', () => {
    if (!fertig && !opts.speichern) neu.forEach(p => deleteObject(sRef(storage, p)).catch(() => {}));
  }, { once: true });
  return { liste: () => liste, gespeichert: () => { fertig = true; } };
}

async function belegeLoeschen(liste) {
  for (const x of liste || []) await deleteObject(sRef(storage, x.pfad)).catch(() => {});
}

/**
 * Mehrere Bankbuchungen löschen (z. B. einen falschen Import). Verknüpfungen werden mit aufgeräumt:
 * Sponsoren mit dieser Zahlung werden wieder „offen“, Festkassa-Positionen aus diesen Buchungen („+ als Position“)
 * werden entfernt, Belege (PDF/Fotos) gelöscht. Liefert true, wenn gelöscht wurde.
 */
async function buchungenLoeschen(liste, was) {
  if (!liste.length || !isAdmin()) return false;
  const ids = new Set(liste.map(b => b.id));
  const sponsoren = [], posten = [];
  for (const v of S.veranstaltungen) {
    for (const e of S.sponsoring[v.id] || []) if (e.buchungId && ids.has(e.buchungId)) sponsoren.push({ v, e });
    for (const p of S.posten[v.id] || []) if (p.buchungId && ids.has(p.buchungId)) posten.push({ v, p });
  }
  const belege = liste.flatMap(b => b.belege || []);
  const kontiert = liste.filter(b => b.kategorie || b.veranstaltung || b.splits?.length).length;
  const summe = liste.reduce((x, b) => x + b.betrag, 0);
  const hinweise = [
    kontiert && `${kontiert} davon sind schon kontiert oder einem Fest zugeordnet`,
    sponsoren.length && `${sponsoren.length} Sponsor(en) werden wieder „offen“ (${sponsoren.slice(0, 3).map(x => esc(x.e.name)).join(', ')}${sponsoren.length > 3 ? ' …' : ''})`,
    posten.length && `${posten.length} Position(en) im Festkassabuch werden entfernt`,
    belege.length && `${belege.length} Beleg(e) werden gelöscht`,
  ].filter(Boolean);
  if (!await confirmDlg(`${liste.length} Buchung(en) löschen?`, `${was ? esc(was) + '<br>' : ''}
    <b>${liste.length}</b> Buchung(en), Summe <b>${money(summe)}</b> (${deDate(liste.map(b => b.datum).sort()[0])} – ${deDate(liste.map(b => b.datum).sort().at(-1))}).
    ${hinweise.length ? `<ul class="small">${hinweise.map(h => `<li>${h}</li>`).join('')}</ul>` : ''}
    <p class="muted small">Das lässt sich nicht rückgängig machen – die richtige Datei kann danach einfach neu importiert werden.</p>`, 'Löschen')) return false;
  const ops = [
    ...liste.map(b => bt => bt.delete(doc(db, 'buchungen', b.id))),
    ...sponsoren.map(({ v, e }) => bt => bt.update(spRef(v, e.id), { status: 'offen', bezahltAm: '', buchungId: '' })),
    ...posten.filter(({ v }) => v.status === 'offen').map(({ v, p }) => bt => bt.delete(doc(db, 'veranstaltungen', v.id, 'posten', p.id))),
  ];
  for (let i = 0; i < ops.length; i += 400) {
    const batch = writeBatch(db);
    ops.slice(i, i + 400).forEach(f => f(batch));
    if (i === 0) logTo(batch, 'löschen', logListe(`${liste.length} Buchungen gelöscht${was ? ' – ' + was : ' (Auswahl in „Buchungen“)'}, Summe ${fmt(summe)}`
      + `${sponsoren.length ? `; Sponsoren wieder offen: ${sponsoren.map(x => x.e.name).join(', ')}` : ''}${posten.length ? `; Positionen entfernt: ${posten.map(x => `${x.v.name} ${fmt(x.p.betrag)}`).join(', ')}` : ''}:`, liste.map(logB)));
    await batch.commit();
  }
  await belegeLoeschen(belege);
  S.sel.clear();
  const zu = posten.filter(({ v }) => v.status !== 'offen').length;
  toast(`${liste.length} Buchung(en) gelöscht.${zu ? ` ${zu} Position(en) in abgeschlossenen Festen bitte dort prüfen.` : ''}`);
  return true;
}

/** Bankbuchung kontieren. Neue Buchungen entstehen nur durch den Raika-Import. */
function buchungDialog(b) {
  if (!b) return;
  const edit = canBook() && !locked();
  const imported = b.quelle === 'import';
  let splits = (b.splits || []).map(s => ({ ...s }));
  // Steht die Buchung über eine Position („+ als Position“, Abgleich) oder einen Sponsor im Festkassabuch,
  // zeigt die Auswahl dieses Fest – „nicht zugeordnet“ entfernt die Position bzw. löst den Sponsor.
  const link = b.veranstaltung ? null : (() => {
    const s = sponsorZuBuchung(b.id);
    if (s) return { typ: 'sponsor', v: s.v, e: s.e };
    const p = postenZuBuchung(b.id)[0];
    return p ? { typ: 'posten', v: p.v, p: p.p } : null;
  })();
  const ro = !edit ? 'disabled' : '';
  const ohneKont = !!kontoById(b.konto)?.ohneKontierung;
  const html = `
    ${imported ? `<dl class="kv">
        <dt>Konto</dt><dd>${esc(kontoById(b.konto)?.name || b.konto)} · lfd. Nr. ${S.belegNr.get(b.id) || '–'}</dd>
        <dt>Datum</dt><dd>${deDate(b.datum)}${b.valuta && b.valuta !== b.datum ? ` (Valuta ${deDate(b.valuta)})` : ''}</dd>
        <dt>Betrag</dt><dd><b>${money(b.betrag)} €</b></dd>
        <dt>Bank-Text</dt><dd>${esc(b.text)}</dd>
        <dt>Import</dt><dd class="small muted">${esc(b.datei || '')} ${b.importiertVon ? '· ' + esc(userName(b.importiertVon)) : ''}</dd></dl>`
    : `<div class="row">
        <label>Konto<select id="bKonto" ${ro}>${kontoOptions(b.konto)}</select></label>
        <label>Datum<input type="date" id="bDatum" value="${esc(b.datum)}" ${ro}></label>
        <label>Betrag (Ausgaben mit −)<input id="bBetrag" class="num" inputmode="decimal" value="${fmt(b.betrag)}" placeholder="-12,50" ${ro}></label>
      </div>
      <label>Buchungstext<input id="bText" value="${esc(b.text)}" maxlength="500" ${ro}></label>`}
    <div id="singleKat" class="${splits.length ? 'hidden' : ''}">
      <div class="row ${ohneKont ? 'hidden' : ''}" id="katRow">
        <label>Kategorie (V-P)<select id="bKat" ${ro}>${katOptions(b.kategorie || '', b.betrag, b.konto)}</select></label>
      </div>
      <div class="infobox" style="margin-top:10px">
        <div class="row">
          <label>Festkassabuch der Veranstaltung<select id="bVer" ${ro}>${verOptions(b.veranstaltung || link?.v.id || '', '— nicht zugeordnet —')}</select></label>
          <input type="hidden" id="bFestArt" value="${esc(b.festArt || festArtVorschlag(b))}">
          <label id="bFestBerLbl" style="flex:0 1 200px">Bereich im Festkassabuch<input id="bFestBereich" list="bereiche" maxlength="60" value="${esc(b.festBereich || '')}" placeholder="z. B. Transparente" ${ro}></label>
        </div>
        <div class="small" id="bFestHint" style="margin-top:6px"></div>
      </div>
    </div>
    <div id="splitBox" class="${splits.length ? '' : 'hidden'}">
      <div class="muted" style="margin-top:10px">Aufteilung auf mehrere Kategorien:</div>
      <div id="splitRows"></div>
      <div class="row" style="margin-top:6px;align-items:center">
        ${edit ? `<button type="button" class="btn small" id="splitAdd">+ Zeile</button>` : ''}
        <span class="muted small" id="splitRest"></span>
      </div>
    </div>
    ${edit && !ohneKont ? `<p style="margin:8px 0 0"><a href="#" id="splitToggle" class="small">${splits.length ? 'Aufteilung entfernen' : 'Auf mehrere Kategorien aufteilen …'}</a></p>` : ''}
    <div class="row">
      <label style="flex:0 1 140px">Beleg-Nr.<input id="bBeleg" value="${esc(b.beleg || '')}" maxlength="40" ${ro}></label>
      <label>Notiz<input id="bNotiz" value="${esc(b.notiz || '')}" maxlength="1000" ${ro}></label>
    </div>
    <div id="bBelege"></div>
    ${b.betrag < 0 ? `<label class="check" style="margin-top:8px"><input type="checkbox" id="bOhneBeleg" ${b.ohneBeleg ? 'checked' : ''} ${ro}> kein Beleg nötig (z. B. Bankspesen, Dauerauftrag ohne Rechnung)</label>` : ''}
    ${edit && imported && !ohneKont ? `<label class="check" style="margin-top:12px"><input type="checkbox" id="bRegel"> Für künftige Importe merken, wenn der Text enthält:</label>
      <input id="bRegelText" style="width:100%;margin-top:4px" value="${esc(suchbegriff(b.text))}">` : ''}
    ${b.geaendertVon ? `<p class="muted small">Zuletzt geändert von ${esc(userName(b.geaendertVon))}</p>` : ''}`;

  const extra = [];
  if (edit) extra.push({
    label: 'Löschen', cls: 'danger', onClick: async () => {
      if (imported && !confirm('Diese Buchung kommt aus dem Bank-Import. Wirklich löschen? (Beim nächsten Import derselben Datei wird sie wieder angelegt.)')) return false;
      if (!imported && !confirm('Buchung löschen?')) return false;
      const batch = writeBatch(db);
      batch.delete(doc(db, 'buchungen', b.id));
      logTo(batch, 'löschen', `Buchung gelöscht (Buchungsdialog): ${logB(b)}${b.kategorie ? ' · ' + katKz(b.kategorie) : ''}${b.veranstaltung ? ' · Festkassabuch ' + (verById(b.veranstaltung)?.name || '') : ''}${b.datei ? ' · Import ' + b.datei : ''}`);
      await batch.commit();
      await belegeLoeschen(b.belege);
      toast('Gelöscht.');
    },
  });

  modal(edit ? 'Buchung kontieren' : 'Buchung', html, {
    wide: true, extra, ok: 'Speichern', cancel: edit ? 'Abbrechen' : 'Schließen',
    onOk: edit ? async () => {
      const data = { ...b };
      delete data.id;
      if (!imported) {
        data.konto = $('#bKonto').value;
        data.datum = $('#bDatum').value;
        data.betrag = parseAmount($('#bBetrag').value);
        data.text = $('#bText').value.trim();
        data.valuta = data.datum;
        if (!data.konto || !parseDate(data.datum) || data.betrag === null || !data.betrag) { toast('Bitte Konto, Datum und Betrag angeben.', true); return false; }
        if (!data.text) { toast('Bitte einen Buchungstext angeben.', true); return false; }
        data.jahr = Number(data.datum.slice(0, 4));
        if (data.jahr !== S.jahr && !confirm(`Das Datum liegt im Jahr ${data.jahr}. Trotzdem speichern?`)) return false;
      }
      data.beleg = $('#bBeleg').value.trim();
      data.notiz = $('#bNotiz').value.trim();
      data.belege = belegeUi.liste();
      if ($('#bOhneBeleg')) data.ohneBeleg = $('#bOhneBeleg').checked;
      if (splits.length) {
        readSplits();
        const clean = splits.filter(s => s.betrag);
        if (clean.reduce((a, s) => a + s.betrag, 0) !== data.betrag && !confirm('Die Aufteilung ergibt nicht den vollen Betrag. Der Rest bleibt unkontiert. Trotzdem speichern?')) return false;
        data.splits = clean;
        data.kategorie = ''; data.veranstaltung = ''; data.festArt = '';
      } else {
        data.kategorie = kontoById(data.konto)?.ohneKontierung ? '' : $('#bKat').value;
        const sel = $('#bVer').value;
        // bleibt beim verknüpften Fest: nicht zusätzlich direkt zuordnen (sonst doppelt)
        data.veranstaltung = link && sel === link.v.id ? '' : sel;
        data.festArt = data.veranstaltung ? $('#bFestArt').value : '';
        data.festBereich = data.veranstaltung ? $('#bFestBereich').value.trim().slice(0, 60) : '';
        delete data.splits;
      }
      const loesen = link && !data.splits && $('#bVer').value !== link.v.id;
      if (loesen && link.typ === 'posten' && link.v.status !== 'offen') { toast(`Das Festkassabuch ${link.v.name} ist abgeschlossen – zuerst wieder öffnen.`, true); return false; }
      data.geaendertAm = serverTimestamp();
      data.geaendertVon = S.uid;
      const batch = writeBatch(db);
      {
        // splits entfernen, falls es vorher welche gab
        batch.set(doc(db, 'buchungen', b.id), data.splits ? data : { ...data, splits: deleteField() }, { merge: true });
        const aend = [];
        if (data.splits) aend.push(`aufgeteilt: ${data.splits.map(s => `${fmt(s.betrag)} ${katKz(s.kategorie)}${s.veranstaltung ? ' / ' + (verById(s.veranstaltung)?.name || '') : ''}`).join('; ')}`);
        else {
          if ((b.kategorie || '') !== (data.kategorie || '')) aend.push(`Kategorie ${katKz(b.kategorie)} → ${katKz(data.kategorie)}`);
          if ((b.veranstaltung || '') !== (data.veranstaltung || '')) aend.push(`Festkassabuch ${verById(b.veranstaltung)?.name || '–'} → ${verById(data.veranstaltung)?.name || '–'}`);
          if ((b.festBereich || '') !== (data.festBereich || '')) aend.push(`Bereich ${b.festBereich || '–'} → ${data.festBereich || '–'}`);
        }
        if ((b.beleg || '') !== (data.beleg || '')) aend.push(`Beleg-Nr. ${data.beleg || '–'}`);
        if ((b.notiz || '') !== (data.notiz || '')) aend.push('Notiz geändert');
        logTo(batch, 'kontieren', `${logB(imported ? b : data)} (Buchungsdialog): ${aend.join(' · ') || 'gespeichert, ohne Änderung'}`);
      }
      if (loesen && link.typ === 'posten') {
        batch.delete(doc(db, 'veranstaltungen', link.v.id, 'posten', link.p.id));
        logTo(batch, 'festkassa', `${link.v.name}: Position entfernt (Buchungsdialog „nicht zugeordnet“): ${logP(link.p)} · Bankbuchung ${logB(b)}`);
      }
      if (loesen && link.typ === 'sponsor') {
        batch.update(spRef(link.v, link.e.id), { status: 'offen', bezahltAm: '', buchungId: '' });
        logTo(batch, 'sponsoring', `${link.v.name}: Zahlung ${logB(b)} vom Sponsor ${link.e.name} gelöst (Buchungsdialog)`);
      }
      if ($('#bRegel')?.checked && $('#bRegelText').value.trim() && !data.splits && (data.kategorie || data.festArt === 'kassa')) {
        const regel = { muster: $('#bRegelText').value.trim(), kategorie: data.kategorie, richtung: data.betrag < 0 ? '-' : '+', konto: data.konto,
          ...(data.festArt === 'kassa' ? { fest: 'kassa' } : {}) };
        batch.set(doc(db, 'config', 'regeln'), { list: [...S.regeln, regel] });
      }
      await batch.commit();
      belegeUi.gespeichert();
      toast('Gespeichert.');
    } : null,
  });
  const belegeUi = belegeBox('#bBelege', {
    basis: `belege/${b.jahr || S.jahr}/buchung/${b.id}`, liste: b.belege, edit, alsPdf: true,
    dateiname: () => {
      const { partner, zweck } = splitBankText(b.text || '');
      const fest = verById($('#bVer')?.value || b.veranstaltung);
      return belegDateiname({ datum: b.datum || $('#bDatum')?.value, partner: partner || zweck,
        zusatz: fest ? fest.name.replace(/\s*\d{4}$/, '') : '', betrag: b.betrag || parseAmount($('#bBetrag')?.value) || 0, rechnungsNr: rechnungsNrAus(b.text) });
    },
    // Beleg-Formular für Fotos: Kassa = Konto der Buchung, Beschreibung = Bank-Text, Kategorie und Fest
    formular: () => {
      const fest = verById($('#bVer')?.value || b.veranstaltung);
      const kat = katById($('#bKat')?.value || b.kategorie);
      return { kassa: kontoById(b.konto)?.name || '', datum: b.datum || $('#bDatum')?.value,
        betrag: b.betrag || parseAmount($('#bBetrag')?.value) || 0,
        beschreibung: [kurzBank(b.text || $('#bText')?.value), kat ? `Kontierung: ${kat.nr ? kat.nr + ' ' : ''}${kat.name}` : '', fest ? `Fest: ${fest.name}` : ''].filter(Boolean).join('\n') };
    },
    speichern: liste => updateDoc(doc(db, 'buchungen', b.id), { belege: liste }),
  });

  function readSplits() {
    $$('#splitRows .splitrow').forEach((row, i) => {
      splits[i].kategorie = row.querySelector('.sKat').value;
      splits[i].veranstaltung = row.querySelector('.sVer').value;
      splits[i].betrag = parseAmount(row.querySelector('.sBet').value) || 0;
      // Vorzeichen der Buchung übernehmen, falls nur der Betrag eingegeben wurde
      const total = imported ? b.betrag : (parseAmount($('#bBetrag')?.value) || 0);
      if (total < 0 && splits[i].betrag > 0) splits[i].betrag = -splits[i].betrag;
    });
  }
  function drawSplits() {
    const total = imported ? b.betrag : (parseAmount($('#bBetrag')?.value) || 0);
    $('#splitRows').innerHTML = splits.map((s, i) => `<div class="splitrow">
      <select class="sKat" ${ro}>${katOptions(s.kategorie, total, imported ? b.konto : $('#bKonto')?.value)}</select>
      <select class="sVer" ${ro}>${verOptions(s.veranstaltung)}</select>
      <input class="sBet num" inputmode="decimal" value="${s.betrag ? fmt(s.betrag) : ''}" ${ro}>
      ${edit ? `<button type="button" class="btn small danger" data-del="${i}">✕</button>` : '<span></span>'}</div>`).join('');
    const rest = total - splits.reduce((a, s) => a + (s.betrag || 0), 0);
    $('#splitRest').innerHTML = rest ? `Noch aufzuteilen: <b>${fmt(rest)}</b>` : '✓ vollständig aufgeteilt';
    $$('#splitRows [data-del]').forEach(x => x.addEventListener('click', () => { readSplits(); splits.splice(+x.dataset.del, 1); drawSplits(); }));
    $$('#splitRows .sBet').forEach(x => x.addEventListener('change', () => { readSplits(); drawSplits(); }));
  }
  if (splits.length) drawSplits();
  // Hinweis, wie die Buchung im Festkassabuch erscheint
  const festHint = () => {
    const betrag = imported ? b.betrag : (parseAmount($('#bBetrag')?.value) || 0);
    const v = $('#bVer').value, art = $('#bFestArt').value;
    $('#bFestBerLbl').classList.toggle('hidden', !v || (link && v === link.v.id));
    if (v && !$('#bereiche')) $('#bFestBerLbl').insertAdjacentHTML('beforeend', bereichListe(verById(v)));
    if (link && v === link.v.id) {
      $('#bFestHint').innerHTML = link.typ === 'sponsor'
        ? `🤝 Zahlung vom Sponsor <b>${esc(link.e.name)}</b> – steht über den Reiter Sponsoren im Festkassabuch und zählt dort einmal. „— nicht zugeordnet —“ löst die Zuordnung (der Sponsor wird wieder offen).`
        : `📒 Steht im Festkassabuch als Position „${esc(link.p.text || link.p.bereich || '')}“ (${fmt(link.p.betrag)}). „— nicht zugeordnet —“ und Speichern entfernt sie aus dem Festkassabuch.`;
      return;
    }
    if (link && v) { $('#bFestHint').innerHTML = `⚠ Steht schon im Festkassabuch <b>${esc(link.v.name)}</b> – beim Speichern wird es dort entfernt und diesem Fest zugeordnet.`; return; }
    const spz = imported && sponsorZuBuchung(b.id);
    if (v && spz) { $('#bFestHint').innerHTML = `⚠ Diese Zahlung gehört schon zum Sponsor <b>${esc(spz.e.name)}</b> und steht damit im Festkassabuch – sie zählt nicht noch einmal. Am besten „—“ (keine Veranstaltung) wählen.`; return; }
    $('#bFestHint').innerHTML = !v ? 'Wechselgeld-Abhebungen, Einzahlungen von Festerlösen oder Rechnungen eines Festes hier einer Veranstaltung zuordnen.'
      : `➜ Steht im Festkassabuch als <b>${betrag < 0 ? 'Ausgabe' : 'Einnahme'}</b> (Art „${art === 'kassa' ? 'Bank' : 'Überweisung'}“${art === 'kassa' ? (betrag < 0 ? ', Wechselgeld' : ', Bankeinzahlung') : ''}) und zählt zum Ergebnis.`;
  };
  $('#bVer').addEventListener('change', () => {
    const ver = verById($('#bVer').value);
    if (ver && !b.festArt) $('#bFestArt').value = festArtVorschlag({ ...b, betrag: imported ? b.betrag : (parseAmount($('#bBetrag')?.value) || 0) }, !!veranstaltungImText(b.text, [ver]));
    festHint();
  });
  $('#bBetrag')?.addEventListener('input', festHint);
  festHint();
  // Kategorien passend zum Konto anbieten
  $('#bKonto')?.addEventListener('change', () => {
    const cur = $('#bKat').value;
    $('#bKat').innerHTML = katOptions(cur, parseAmount($('#bBetrag').value) || 0, $('#bKonto').value);
    $('#katRow').classList.toggle('hidden', !!kontoById($('#bKonto').value)?.ohneKontierung);
    if (splits.length) { readSplits(); drawSplits(); }
  });
  $('#splitAdd')?.addEventListener('click', () => {
    readSplits();
    const total = imported ? b.betrag : (parseAmount($('#bBetrag')?.value) || 0);
    splits.push({ kategorie: '', veranstaltung: '', betrag: total - splits.reduce((a, s) => a + (s.betrag || 0), 0) });
    drawSplits();
  });
  $('#splitToggle')?.addEventListener('click', e => {
    e.preventDefault();
    if (splits.length) { splits = []; $('#splitBox').classList.add('hidden'); $('#singleKat').classList.remove('hidden'); e.target.textContent = 'Auf mehrere Kategorien aufteilen …'; return; }
    const total = imported ? b.betrag : (parseAmount($('#bBetrag')?.value) || 0);
    splits = [{ kategorie: $('#bKat').value, veranstaltung: $('#bVer').value, betrag: total }, { kategorie: '', veranstaltung: '', betrag: 0 }];
    $('#splitBox').classList.remove('hidden'); $('#singleKat').classList.add('hidden');
    e.target.textContent = 'Aufteilung entfernen';
    drawSplits();
  });
}

/**
 * Automatische Festkassabuch-Zuordnung (Import, Regeln): nur Geld zwischen Bank und Festkassa
 * (Wechselgeld, Erlös, Einzahlung vom Fest) und nur, wenn der Name der Veranstaltung im Text steht.
 * Fest-Rechnungen oder Sponsoring ordnet man bei Bedarf selbst zu.
 */
function festVorschlag(b, regel) {
  const jahr = Number(String(b.datum).slice(0, 4));
  const v = veranstaltungImText(b.text, S.veranstaltungen.filter(x => x.jahr === jahr));
  if (!v) return null;
  const art = regel?.fest || festArtVorschlag(b, true);
  return art === 'kassa' ? { veranstaltung: v.id, festArt: 'kassa' } : null;
}
/**
 * Bankbuchungen, die über das Festkassabuch zu einem Fest gehören, ohne direkt zugeordnet zu sein:
 * Zahlung eines Sponsors (🤝) oder per Abgleich gefundene Überweisungs-Position (📒).
 * Map buchungId → [{ v, typ, name }]
 */
function festVerweise() {
  const m = new Map();
  const add = (id, x) => { if (!m.has(id)) m.set(id, []); if (!m.get(id).some(y => y.v.id === x.v.id)) m.get(id).push(x); };
  for (const v of S.veranstaltungen) {
    for (const e of S.sponsoring[v.id] || []) if (e.status === 'bezahlt' && e.buchungId) add(e.buchungId, { v, typ: 'sponsor', name: e.name });
    for (const z of bankAbgleich(eigenePosten(v), S.buchungen, v).zeilen) {
      for (const b of z.buchungen) if (!b.veranstaltung) add(b.id, { v, typ: 'posten', name: z.posten.text || '', sicher: z.sicher });
    }
  }
  return m;
}
function verweisLabel(x) {
  // gleiches Kennzeichen wie bei direkt zugeordneten Buchungen; wie es zugeordnet ist, steht im Tooltip
  const wie = x.typ === 'sponsor' ? `über den Sponsor ${x.name}` : `als Position „${x.name}“${x.sicher ? '' : ' – nur über den Betrag gefunden, bitte prüfen'}`;
  const unsicher = x.typ !== 'sponsor' && !x.sicher;
  return `<span class="chip ${unsicher ? '' : 'ok'}" title="Steht im Festkassabuch ${esc(wie)}">🏦 ${esc(x.v.name)}${unsicher ? ' ?' : ''}</span>`;
}

function festLabel(p) {
  const v = verById(p.veranstaltung);
  if (!v) return '';
  return `<span class="chip ok" title="Dem Fest zugeordnet – Art „${p.festArt === 'kassa' ? 'Bank' : 'Überweisung'}“">🏦 ${esc(v.name)}</span>`;
}

/** Bank-Text kompakt: Auftraggeber/Empfänger fett, dann Verwendungszweck. Voller Text als Tooltip. */
function bankText(text) {
  const { partner, zweck } = splitBankText(text);
  if (!partner && !zweck) return esc(text);
  return `<span title="${esc(text)}">${partner ? `<b>${esc(partner)}</b>` : ''}${partner && zweck ? '<br>' : ''}${zweck ? `<span class="muted">${esc(zweck)}</span>` : ''}</span>`;
}

async function regelnAnwenden() {
  if (!S.regeln.length) { toast('Es sind noch keine Regeln angelegt (Verwaltung → Kontierungsregeln).', true); return; }
  const treffer = [];
  for (const b of S.buchungen) {
    if (b.splits?.length) continue;
    const r = matchRule(S.regeln, b);
    const upd = {};
    if (!isKontiert(b, S.konten) && r?.kategorie && !kontoById(b.konto)?.ohneKontierung) upd.kategorie = r.kategorie;
    const f = !b.veranstaltung && festVorschlag(b, r);
    if (f) Object.assign(upd, f);
    if (Object.keys(upd).length) treffer.push([b, upd]);
  }
  if (!treffer.length) { toast('Keine offene Buchung passt zu einer Regel oder Veranstaltung.'); return; }
  if (!await confirmDlg('Regeln anwenden', `${treffer.length} Buchungen werden kontiert bzw. einem Festkassabuch zugeordnet (nur bisher offene).`, 'Anwenden')) return;
  for (let i = 0; i < treffer.length; i += 200) {
    const batch = writeBatch(db);
    for (const [b, upd] of treffer.slice(i, i + 200)) {
      batch.update(doc(db, 'buchungen', b.id), { ...upd, geaendertAm: serverTimestamp(), geaendertVon: S.uid });
    }
    if (i === 0) logTo(batch, 'kontieren', logListe(`${treffer.length} Buchungen per „Regeln anwenden“ kontiert/zugeordnet:`,
      treffer.map(([b, u]) => `${logB(b)}${u.kategorie ? ' → ' + katKz(u.kategorie) : ''}${u.veranstaltung ? ' · Festkassabuch ' + (verById(u.veranstaltung)?.name || '') + (u.festArt === 'kassa' ? ' (Bank)' : '') : ''}`)));
    await batch.commit().catch(fail);
  }
  toast(`${treffer.length} Buchungen aktualisiert.`);
}

// ── Raika-Import ─────────────────────────────────────────────────────────────

/** Bisherige Importe des Jahres: je Datei, Konto und Importzeitpunkt (auf die Minute) */
function bisherigeImporte() {
  // Ein Import = gleiche Lauf-ID; ältere Importe ohne ID: gleiches Konto + gleiche Datei, innerhalb von 15 Minuten
  // (ein großer Import wird in mehreren Paketen gespeichert und kann über einen Minutenwechsel laufen)
  const gruppen = [];
  const importe = S.buchungen.filter(b => b.quelle === 'import')
    .map(b => ({ b, t: b.importiertAm?.toMillis?.() || Date.now() }))
    .sort((x, y) => x.t - y.t);
  for (const { b, t } of importe) {
    const g = b.importLauf ? gruppen.find(x => x.lauf === b.importLauf)
      : gruppen.find(x => !x.lauf && x.konto === b.konto && x.datei === (b.datei || '(ohne Dateiname)') && t - x.bis <= 15 * 60000);
    if (g) { g.liste.push(b); g.bis = Math.max(g.bis, t); continue; }
    gruppen.push({ lauf: b.importLauf || '', konto: b.konto, datei: b.datei || '(ohne Dateiname)', am: t, bis: t, von: b.importiertVon, liste: [b] });
  }
  return gruppen.sort((x, y) => y.am - x.am);
}

function importListe() {
  const imp = bisherigeImporte();
  if (!imp.length) return '';
  const edit = isAdmin() && !locked();
  return `<div class="card"><h2>Bisherige Importe ${S.jahr}</h2>
    <p class="muted small">Falsche Datei erwischt? ${isAdmin() ? 'Hier den ganzen Import löschen und danach die richtige Datei importieren.' : 'Einen falschen Import kann ein Admin hier löschen.'}</p>
    <div class="tablewrap"><table class="t karten"><thead><tr><th>Importiert</th><th>Konto</th><th>Datei</th><th>Zeitraum</th><th class="r">Buchungen</th><th></th></tr></thead><tbody>
    ${imp.map((x, i) => {
      const d = x.liste.map(b => b.datum).sort();
      return `<tr><td class="small nowrap k-a">${x.am ? new Date(x.am).toLocaleString('de-AT', { dateStyle: 'short', timeStyle: 'short' }) : '–'}${x.von ? `<br><span class="muted">${esc(userName(x.von))}</span>` : ''}</td>
        <td class="small k-b">${esc(kontoById(x.konto)?.name || x.konto)}</td><td class="small k-voll">${esc(x.datei)}</td>
        <td class="small nowrap k-zeile">${deDate(d[0])} – ${deDate(d.at(-1))}</td><td class="r k-c">${x.liste.length}</td>
        <td class="r k-zeile">${edit ? `<button class="btn small danger" data-impdel="${i}">Import löschen</button>` : ''}</td></tr>`;
    }).join('')}</tbody></table></div>
    ${locked() ? '<p class="muted small">Das Jahr ist abgeschlossen – Löschen nicht möglich.</p>' : ''}</div>`;
}

function viewImport() {
  const I = S.imp;
  let html = `<div class="card"><h2>Kontoumsätze von der Raika importieren</h2>
    <p class="muted">In <b>ELBA</b> (bzw. Mein ELBA) beim gewünschten Konto die Umsätze für einen Zeitraum anzeigen und als <b>CSV exportieren</b>.
    Die Datei hier auswählen. Bereits importierte Umsätze werden automatisch erkannt und übersprungen – überlappende Zeiträume sind also kein Problem.</p>
    <div class="row">
      <label>In welches Konto?<select id="impKonto">${kontoOptions(I?.konto || '', '— Konto wählen —')}</select></label>
      <label>CSV-Datei<input type="file" id="impFile" accept=".csv,.txt,text/csv"></label>
    </div></div>`;
  if (I?.table) {
    const cols = I.mapping.length;
    const preview = I.table.slice(0, 4);
    html += `<div class="card"><h2>Spalten zuordnen</h2>
      <p class="muted">Automatisch erkannt${I.header ? ' (mit Kopfzeile)' : ' (ELBA-Format ohne Kopfzeile)'}. Bitte kurz prüfen und bei Bedarf ändern.</p>
      <div class="tablewrap"><table class="t"><thead><tr>${Array.from({ length: cols }, (_, i) => `<th><select data-col="${i}">${Object.entries(ROLES).map(([k, n]) => `<option value="${k}" ${I.mapping[i] === k ? 'selected' : ''}>${n}</option>`).join('')}</select></th>`).join('')}</tr></thead>
      <tbody>${preview.map(r => `<tr>${Array.from({ length: cols }, (_, i) => `<td class="small">${esc((r[i] || '').slice(0, 80))}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
      <label class="check" style="margin-top:8px"><input type="checkbox" id="impHeader" ${I.header ? 'checked' : ''}> Erste Zeile ist eine Kopfzeile</label></div>`;
    if (I.result) {
      const rows = I.result.rows;
      const neu = rows.filter(r => r.status === 'neu');
      const dup = rows.filter(r => r.status === 'vorhanden');
      const gesp = rows.filter(r => r.status === 'gesperrt');
      const auto = neu.filter(r => r.kategorie);
      html += `<div class="card"><h2>Vorschau</h2>
        ${I.result.errors.map(e => `<div class="warnbox">${esc(e)}</div>`).join('')}
        ${I.ibanWarn ? `<div class="warnbox">${esc(I.ibanWarn)}</div>` : ''}
        <p><b>${neu.length}</b> neue Umsätze${auto.length ? ` (davon <b>${auto.length}</b> automatisch kontiert)` : ''}${neu.some(r => r.veranstaltung) ? ` · <b>${neu.filter(r => r.veranstaltung).length}</b> einem Festkassabuch zugeordnet` : ''} · ${dup.length} bereits vorhanden${gesp.length ? ` · <span class="minus">${gesp.length} in abgeschlossenen Jahren (werden nicht importiert)</span>` : ''}</p>
        <div class="row" style="margin-bottom:10px"><button class="btn primary" id="impGo" ${neu.length && I.konto ? '' : 'disabled'}>${neu.length} Umsätze importieren</button>
          ${!I.konto ? '<span class="minus">Bitte oben das Konto wählen.</span>' : ''}</div>
        <div class="tablewrap"><table class="t"><thead><tr><th>Status</th><th>Datum</th><th>Text</th><th>Kategorie (Regel)</th><th>Festkassabuch</th><th class="r">Betrag</th></tr></thead><tbody>
        ${rows.map(r => `<tr class="${r.status !== 'neu' ? 'muted' : ''}"><td>${r.status === 'neu' ? '<span class="chip ok">neu</span>' : r.status === 'vorhanden' ? '<span class="chip">vorhanden</span>' : '<span class="chip lock">gesperrt</span>'}</td>
          <td class="nowrap">${deDate(r.datum)}</td><td class="text small">${bankText(r.text)}</td><td class="small">${esc(katById(r.kategorie)?.name || '')}</td><td class="small">${festLabel(r)}</td><td class="r">${money(r.betrag)}</td></tr>`).join('')}
        </tbody></table></div></div>`;
    }
  }
  $('#view').innerHTML = html;
  $('#view').insertAdjacentHTML('beforeend', importListe());
  const importe = bisherigeImporte();
  $$('#view [data-impdel]').forEach(btn => btn.addEventListener('click', () => {
    const x = importe[+btn.dataset.impdel];
    buchungenLoeschen(x.liste, `Import „${x.datei}“ (${kontoById(x.konto)?.name || x.konto})`).catch(fail);
  }));
  $('#view').insertAdjacentHTML('beforeend', excelKarte());
  $('#xlKonto').addEventListener('change', e => { S.xl = { ...(S.xl || {}), konto: e.target.value }; pruefeExcel(); });
  $('#xlFile').addEventListener('change', leseExcel);
  $('#xlSheet')?.addEventListener('change', e => { S.xl.sheet = e.target.value; pruefeExcel(); });
  $('#xlOver')?.addEventListener('change', e => { S.xl.over = e.target.checked; render(true); });
  $('#xlGo')?.addEventListener('click', uebernehmeExcel);
  $('#impKonto').addEventListener('change', e => { S.imp = { ...(S.imp || {}), konto: e.target.value }; if (S.imp.table) pruefeImport(); else render(true); });
  $('#impFile').addEventListener('change', leseImportDatei);
  $$('#view [data-col]').forEach(sel => sel.addEventListener('change', () => { S.imp.mapping[+sel.dataset.col] = sel.value; pruefeImport(); }));
  $('#impHeader')?.addEventListener('change', e => { S.imp.header = e.target.checked; pruefeImport(); });
  $('#impGo')?.addEventListener('click', importieren);
}

// ── Kontierung aus der bisherigen Excel übernehmen ───────────────────────────

function excelKarte() {
  const X = S.xl;
  let html = `<div class="card"><h2>Kontierung aus der bisherigen Excel übernehmen</h2>
    <p class="muted">Für Jahre, die schon in der Excel-Liste (Spalten <b>Belegnr., Datum, Bezeichnung, Betrag, Kontierung</b>) kontiert wurden:
      zuerst die Raika-CSV des Jahres importieren, dann hier die Excel wählen. Buchungen werden über Datum und Betrag zugeordnet,
      die Kontierungs-Nummer (V-P) wird zur Kategorie. Gilt für das oben gewählte Jahr <b>${S.jahr}</b>.</p>
    <div class="row">
      <label>Konto<select id="xlKonto">${kontoOptions(X?.konto || '', '— Konto wählen —')}</select></label>
      <label>Excel-Datei<input type="file" id="xlFile" accept=".xlsx,.xls,.ods"></label>
      ${X?.sheets ? `<label>Blatt<select id="xlSheet">${X.sheets.map(n => `<option ${n === X.sheet ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label>` : ''}
    </div>`;
  const R = X?.result;
  if (R) {
    const neu = R.treffer.filter(t => X.over ? t.buchung.kategorie !== t.kategorie || t.buchung.splits?.length : !isKontiert(t.buchung, S.konten));
    html += `<p><b>${R.zeilen}</b> kontierte Zeilen im Blatt · <b>${R.treffer.length}</b> Buchungen gefunden · davon <b>${neu.length}</b> zu ändern
      ${R.ohneBuchung.length ? ` · <span class="minus">${R.ohneBuchung.length} ohne passende Buchung</span>` : ''}
      ${R.unbekannt.length ? ` · <span class="minus">${R.unbekannt.length} mit unbekannter Kontierung (${[...new Set(R.unbekannt.map(z => z.kontierung))].map(esc).join(', ')})</span>` : ''}</p>
      ${R.ohneBuchung.length ? `<div class="warnbox">Ohne passende Buchung (Raika-CSV noch nicht importiert oder anderes Jahr/Konto?): ${R.ohneBuchung.slice(0, 8).map(z => `${deDate(z.datum)} ${fmt(z.betrag)}`).join(', ')}${R.ohneBuchung.length > 8 ? ' …' : ''}</div>` : ''}
      <label class="check"><input type="checkbox" id="xlOver" ${X.over ? 'checked' : ''}> auch bereits kontierte Buchungen überschreiben</label>
      <div class="row" style="margin-top:8px"><button class="btn primary" id="xlGo" ${neu.length ? '' : 'disabled'}>${neu.length} Kontierungen übernehmen</button></div>`;
  } else if (X?.sheets && X.konto) html += `<div class="warnbox">In diesem Blatt gibt es für ${S.jahr} keine kontierten Zeilen (nötig: Kopfzeile mit „Datum“, „Betrag“ und „Kontierung“).</div>`;
  return html + '</div>';
}

async function leseExcel(e) {
  const file = e.target.files[0];
  if (!file) return;
  if (!window.XLSX) { toast('Excel-Bibliothek nicht geladen – bitte Seite neu laden.', true); return; }
  try {
    const wb = window.XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
    const tables = Object.fromEntries(wb.SheetNames.map(n => [n, window.XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: '' })]));
    // Blatt vorschlagen: passend zum Kontonamen (z. B. „FW Kassa“), sonst das erste mit Kontierungen
    const konto = S.xl?.konto || '';
    const withData = wb.SheetNames.filter(n => (excelKontierung(tables[n]) || []).some(z => z.kontierung));
    const kn = norm(kontoById(konto)?.name || '');
    const guess = withData.find(n => kn && (norm(n).includes(kn.slice(0, 4)) || (kn.startsWith('feuerwehr') && /^fw/.test(norm(n))) || (kn.startsWith('mannschaft') && /^ms/.test(norm(n)))));
    S.xl = { konto, datei: file.name, tables, sheets: wb.SheetNames, sheet: guess || withData[0] || wb.SheetNames[0], over: false };
    pruefeExcel();
  } catch (err) { fail(err); }
}

function pruefeExcel() {
  const X = S.xl;
  if (!X?.tables) { render(true); return; }
  const zeilen = (excelKontierung(X.tables[X.sheet]) || []).filter(z => z.kontierung && z.datum.startsWith(String(S.jahr)));
  X.result = X.konto && zeilen.length ? { zeilen: zeilen.length, ...zuordnenKontierung(zeilen, S.buchungen, S.kategorien, X.konto) } : null;
  render(true);
}

async function uebernehmeExcel() {
  const X = S.xl;
  const todo = X.result.treffer.filter(t => X.over ? t.buchung.kategorie !== t.kategorie || t.buchung.splits?.length : !isKontiert(t.buchung, S.konten));
  try {
    for (let i = 0; i < todo.length; i += 200) {
      const batch = writeBatch(db);
      for (const t of todo.slice(i, i + 200)) {
        batch.update(doc(db, 'buchungen', t.buchung.id), { kategorie: t.kategorie, splits: deleteField(), geaendertAm: serverTimestamp(), geaendertVon: S.uid });
      }
      if (i === 0) logTo(batch, 'kontieren', `${todo.length} Kontierungen aus ${X.datei} (${X.sheet}) übernommen`);
      await batch.commit();
    }
    toast(`${todo.length} Kontierungen übernommen.`);
    S.filter = { konto: X.konto, kat: '', ver: '', q: '', richtung: '' };
    S.xl = { konto: X.konto };
    goTab('buchungen');
  } catch (e) { fail(e); }
}

async function leseImportDatei(e) {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const text = decodeText(await file.arrayBuffer());
    const table = parseCsv(text);
    if (!table.length) throw new Error('Die Datei ist leer.');
    const det = detectColumns(table);
    let konto = S.imp?.konto || '';
    let ibanWarn = '';
    const iban = ibanFromName(file.name);
    if (iban) {
      const k = S.konten.find(x => cleanIban(x.iban) === iban);
      if (k) konto = k.id;
      else ibanWarn = `Der Dateiname enthält die IBAN ${iban}, die keinem Konto zugeordnet ist. Bitte prüfen, ob das gewählte Konto stimmt.`;
    }
    S.imp = { konto, datei: file.name, table, header: det.header, mapping: det.mapping, ibanWarn, iban };
    await pruefeImport();
  } catch (err) { fail(err); }
}

async function pruefeImport() {
  const I = S.imp;
  const { rows, errors } = applyMapping(I.table, I.mapping, I.header);
  if (!I.konto) { I.result = { rows: rows.map(r => ({ ...r, status: 'neu' })), errors }; render(true); return; }
  const ids = await importIds(I.konto, rows);
  const jahre = [...new Set(rows.map(r => Number(r.datum.slice(0, 4))))];
  // vorhandene IDs und Sperren der betroffenen Jahre laden
  const existing = new Set();
  const gesperrt = new Set();
  for (const y of jahre) {
    if (y === S.jahr) S.buchungen.forEach(b => existing.add(b.id));
    else {
      const snap = await getDocs(query(collection(db, 'buchungen'), where('jahr', '==', y), where('konto', '==', I.konto)));
      snap.forEach(d => existing.add(d.id));
    }
    const jd = y === S.jahr ? S.jahrDoc : (await getDoc(doc(db, 'jahre', String(y)))).data();
    if (jd?.gesperrt) gesperrt.add(y);
  }
  I.result = {
    errors,
    rows: rows.map((r, i) => {
      const id = ids[i];
      const status = existing.has(id) ? 'vorhanden' : gesperrt.has(Number(r.datum.slice(0, 4))) ? 'gesperrt' : 'neu';
      const regel = matchRule(S.regeln, { ...r, konto: I.konto });
      const fest = festVorschlag(r, regel);
      return { ...r, id, status, kategorie: kontoById(I.konto)?.ohneKontierung ? '' : (regel?.kategorie || ''),
        veranstaltung: fest?.veranstaltung || '', festArt: fest?.festArt || '' };
    }).sort((a, b) => b.datum.localeCompare(a.datum)),
  };
  render(true);
}

async function importieren() {
  const I = S.imp;
  const neu = I.result.rows.filter(r => r.status === 'neu');
  $('#impGo').disabled = true;
  const importLauf = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);   // hält den Import zusammen (zum Löschen)
  try {
    for (let i = 0; i < neu.length; i += 100) {
      const batch = writeBatch(db);
      for (const r of neu.slice(i, i + 100)) {
        batch.set(doc(db, 'buchungen', r.id), {
          konto: I.konto, datum: r.datum, valuta: r.valuta, betrag: r.betrag, text: r.text, zeitstempel: r.zeitstempel || '', seq: r.zeile,
          jahr: Number(r.datum.slice(0, 4)), quelle: 'import', datei: I.datei.slice(0, 120),
          kategorie: r.kategorie, veranstaltung: r.veranstaltung || '', festArt: r.festArt || '',
          importiertAm: serverTimestamp(), importiertVon: S.uid, importLauf,
        });
      }
      if (i === 0) {
        const fest = neu.filter(r => r.veranstaltung);
        logTo(batch, 'import', logListe(`${neu.length} Umsätze aus ${I.datei} in ${kontoById(I.konto)?.name} importiert (Summe ${fmt(neu.reduce((x, r) => x + r.betrag, 0))}), `
          + `${neu.filter(r => r.kategorie).length} per Regel kontiert, ${fest.length} automatisch einem Festkassabuch zugeordnet${fest.length ? ':' : '.'}`,
          fest.map(r => `${logB({ ...r, konto: I.konto })} → ${verById(r.veranstaltung)?.name || ''}${r.festArt === 'kassa' ? ' (Bank)' : ''}`)));
      }
      await batch.commit();
    }
    toast(`${neu.length} Umsätze importiert.`);
    // IBAN aus dem Dateinamen beim Konto merken, damit es beim nächsten Import automatisch gewählt wird
    if (I.iban && isAdmin() && !kontoById(I.konto)?.iban && !S.konten.some(k => cleanIban(k.iban) === I.iban)) {
      updateDoc(doc(db, 'konten', I.konto), { iban: I.iban }).then(() => toast(`IBAN ${I.iban} bei ${kontoById(I.konto)?.name} gespeichert.`)).catch(() => {});
    }
    S.imp = { konto: I.konto };
    S.filter = { konto: I.konto, kat: kontoById(I.konto)?.ohneKontierung ? '' : '__none', ver: '', q: '', richtung: '' };
    goTab('buchungen');
  } catch (e) { fail(e); render(true); }
}

// ── Festkassa / Veranstaltungen ──────────────────────────────────────────────

const BEREICHE = ['Schank', 'Küche', 'Bar', 'Kaffee & Kuchen', 'Eintritt', 'Tombola', 'Einkauf Getränke', 'Einkauf Lebensmittel', 'Musik', 'Miete / Zelt', 'Sonstiges'];

function viewFestkassa() {
  const v = S.festSel && verById(S.festSel);
  if (v) return viewVeranstaltung(v);
  const edit = canBook() && !locked();
  $('#view').innerHTML = `<div class="card">
    <div class="toolbar"><h2 style="margin:0;flex:1">Veranstaltungen ${S.jahr}</h2>${edit ? '<button class="btn primary" id="newVer">+ Veranstaltung</button>' : ''}</div>
    <p class="muted">Pro Veranstaltung (Zeltfest, Florianifeier, Ball, Frühschoppen …) wird ein eigenes Festkassabuch geführt:
      Wechselgeld, Einnahmen, Ausgaben und die Bankeinzahlung.
      Rechnungen, die über die Bank bezahlt werden, ordnet man beim Kontieren der Veranstaltung zu.</p>
    <div class="grid">${S.veranstaltungen.map(v => {
      const a = abrechnungVon(v);
      return `<div class="stat click" data-ver="${esc(v.id)}">
        <div class="lbl">${deDate(v.von)}${v.bis && v.bis !== v.von ? ' – ' + deDate(v.bis) : ''} ${v.status === 'abgeschlossen' ? '<span class="chip ok">abgeschlossen</span>' : '<span class="chip">offen</span>'}</div>
        <div style="font-weight:700;font-size:1.1rem">${esc(v.name)}</div>
        <div class="val">${money(a.ergebnis)} €</div>
        <div class="sub">Einnahmen ${fmt(a.einnahmen)} · Ausgaben ${fmt(a.ausgaben)}</div>
      </div>`;
    }).join('') || '<p class="muted">Noch keine Veranstaltung angelegt.</p>'}</div></div>`;
  $('#newVer')?.addEventListener('click', () => veranstaltungDialog(null));
  $$('#view [data-ver]').forEach(el => el.addEventListener('click', () => { S.festSel = el.dataset.ver; render(true); }));
}

function veranstaltungDialog(v) {
  const neu = !v;
  v = v || { name: '', von: '', bis: '', ort: '', notiz: '', status: 'offen', konto: S.konten.find(k => k.id === 'mannschaft')?.id || S.konten[0]?.id || '' };
  modal(neu ? 'Neue Veranstaltung' : 'Veranstaltung bearbeiten', `
    <label>Name<input id="vName" value="${esc(v.name)}" maxlength="80" placeholder="z. B. Zeltfest ${S.jahr}" required></label>
    <div class="row">
      <label>von<input type="date" id="vVon" value="${esc(v.von || '')}"></label>
      <label>bis<input type="date" id="vBis" value="${esc(v.bis || '')}"></label>
    </div>
    <div class="row">
      <label>Ort<input id="vOrt" value="${esc(v.ort || '')}" maxlength="80"></label>

    </div>
    <label>Verantwortlich / Festkassier<input id="vVerantw" value="${esc(v.verantwortlich || '')}" maxlength="80"></label>
    <label>Weitere Suchbegriffe für Bankbuchungen<input id="vSuch" value="${esc(v.suchbegriffe || '')}" maxlength="300" placeholder="z. B. Wiesn, Oktoberfest, Frühschoppen"></label>
    <p class="muted small" style="margin:4px 0 0">Mit Komma trennen. Steht einer dieser Begriffe (oder ein Wort aus dem Namen) im Bank-Text, wird die Buchung diesem Fest
      zugeordnet bzw. vorgeschlagen. Kurze Begriffe (3–4 Buchstaben) zählen nur als ganzes Wort.<span id="vSuchTest"></span></p>
    <label>Notiz<textarea id="vNotiz" rows="2" maxlength="1000">${esc(v.notiz || '')}</textarea></label>`, {
    extra: !neu && isAdmin() ? [{
      label: 'Löschen', cls: 'danger', onClick: async () => {
        if ((S.posten[v.id] || []).length) { toast('Bitte zuerst alle Festkassa-Posten löschen.', true); return false; }
        if (!confirm(`Veranstaltung „${v.name}“ löschen?`)) return false;
        await deleteDoc(doc(db, 'veranstaltungen', v.id));
        logTo(null, 'veranstaltung', `Gelöscht: ${v.name}`);
        S.festSel = null; render(true);
      },
    }] : [],
    onOpen: () => {
      // Vorschau: welche Bankbuchungen des Jahres würden mit Name + Suchbegriffen gefunden?
      const test = () => {
        const probe = { ...v, id: v.id || '__neu', name: $('#vName').value, suchbegriffe: $('#vSuch').value };
        const andere = S.veranstaltungen.filter(x => x.id !== v.id);
        const treffer = S.buchungen.filter(b => veranstaltungImText(b.text, [probe, ...andere])?.id === probe.id);
        $('#vSuchTest').innerHTML = probe.name.trim() || probe.suchbegriffe.trim()
          ? ` <b>Findet ${treffer.length} Bankbuchung(en) im Jahr ${S.jahr}</b>${treffer.length ? ': ' + treffer.slice(0, 4).map(b => `${deDate(b.datum)} ${fmt(b.betrag)} ${esc(splitBankText(b.text).zweck.slice(0, 30))}`).join(' · ') + (treffer.length > 4 ? ' …' : '') : ''}.`
          : '';
      };
      ['#vName', '#vSuch'].forEach(x => $(x).addEventListener('input', test));
      test();
    },
    onOk: async () => {
      const von = $('#vVon').value;
      const data = {
        name: $('#vName').value.trim(), von, bis: $('#vBis').value || von, ort: $('#vOrt').value.trim(),
        verantwortlich: $('#vVerantw').value.trim(), notiz: $('#vNotiz').value.trim(),
        suchbegriffe: $('#vSuch').value.trim(),
        status: v.status || 'offen', jahr: von ? Number(von.slice(0, 4)) : S.jahr,
      };
      if (!data.name) { toast('Bitte einen Namen eingeben.', true); return false; }
      if (data.jahr !== S.jahr && !confirm(`Die Veranstaltung liegt im Jahr ${data.jahr} und erscheint dann dort. Fortfahren?`)) return false;
      if (neu) {
        const ref = doc(collection(db, 'veranstaltungen'));
        await setDoc(ref, { ...data, erstelltAm: serverTimestamp(), erstelltVon: S.uid });
        logTo(null, 'veranstaltung', `Neu: ${data.name}`);
        S.festSel = ref.id;
      } else {
        await updateDoc(doc(db, 'veranstaltungen', v.id), data);
        logTo(null, 'veranstaltung', `Geändert: ${data.name}`);
      }
      render(true);
    },
  });
}

function viewVeranstaltung(v) {
  const offen = v.status === 'offen' && !locked();
  const edit = canFest() && offen;
  const a = abrechnungVon(v);
  const buch = a.buch;
  const herkunft = herkunftVon(v);
  const mitBeleg = buch.some(p => p.beleg);
  $('#view').innerHTML = `
    <div class="card">
      <div class="toolbar">
        <button class="btn small" id="back">← Alle Veranstaltungen</button>
        <h2 style="margin:0;flex:1">${esc(v.name)} <span class="muted" style="font-weight:400">${deDate(v.von)}${v.bis && v.bis !== v.von ? ' – ' + deDate(v.bis) : ''}${v.ort ? ' · ' + esc(v.ort) : ''}</span></h2>
        ${v.status === 'abgeschlossen' ? '<span class="chip ok">abgeschlossen</span>' : '<span class="chip">offen</span>'}
      </div>
      <div class="toolbar">
        ${edit ? `<button class="btn primary" data-neu="einnahme">+ Einnahme</button>
          <button class="btn primary" data-neu="ausgabe">+ Ausgabe</button>` : ''}
        ${canBook() && !locked() ? `<button class="btn" id="bankZuordnen">🏦 Bankbuchung zuordnen</button>` : ''}
        <button class="btn" id="verPrint">🖨 Drucken</button>
        <details class="mehr"><summary class="btn">Mehr ▾</summary><div class="mehr-liste">
          ${edit ? `<button class="btn" data-neu="wechselgeld" title="Nur für Bargeld, das nicht vom Bankkonto kommt">+ Wechselgeld (bar, ohne Bank)</button>
            <button class="btn" data-neu="ablieferung" title="Nur für Bargeld, das nicht über ein Bankkonto läuft">+ Bankeinzahlung (bar, ohne Bank)</button>
            <button class="btn" id="fkExcel" title="Bisheriges Festkassabuch aus Excel übernehmen">⬆ Excel-Festkassabuch übernehmen</button>` : ''}
          <button class="btn" id="verCsv">⬇ CSV exportieren</button>
          ${canBook() && !locked() ? `<button class="btn" id="verEdit">✎ Veranstaltung bearbeiten</button>` : ''}
        </div></details>
        <span style="flex:1"></span>
        ${canBook() && !locked() ? `<button class="btn" id="verStatus">${v.status === 'offen' ? '✓ Abschließen' : 'Wieder öffnen'}</button>` : ''}
      </div>
      <div class="grid">
        <div class="stat"><div class="lbl">Ergebnis (Gewinn/Verlust)</div><div class="val">${money(a.ergebnis)} €</div><div class="sub">Bank + Überweisung: Einnahmen ${fmt(a.einnahmen)} − Ausgaben ${fmt(a.ausgaben)}</div></div>
        <div class="stat"><div class="lbl">Bank: Einzahlung / Wechselgeld</div><div class="val" style="font-size:1.2rem">${fmt(a.ablieferung)} / ${fmt(a.wechselgeld)}</div><div class="sub">zählt ✓</div></div>
        <div class="stat"><div class="lbl">Überweisung: Einnahmen / Ausgaben</div><div class="val" style="font-size:1.2rem">${fmt(a.ueberwEinnahmen + a.bankEinnahmen)} / ${fmt(a.ueberwAusgaben + a.bankAusgaben)}</div>
          <div class="sub">zählt ✓${a.neutralEin || a.neutralAus ? ` · zählt nicht: +${fmt(a.neutralEin)} / −${fmt(a.neutralAus)}` : ''}</div></div>
        <div class="stat"><div class="lbl">bar in / aus Geldtasche</div><div class="val muted" style="font-size:1.2rem">${fmt(a.barEinnahmen)} / ${fmt(a.barAusgaben)}</div><div class="sub">zählt nicht – steckt in der Bankeinzahlung</div></div>
      </div>
      ${a.doppelt.length ? `<div class="warnbox">⚠ Möglicherweise doppelt erfasst: ${a.doppelt.map(p => `${esc(p.text || p.bereich || POSTEN_ARTEN[p.art].name)} ${fmt(p.betrag)}`).join(', ')} –
        steht als Überweisung im Festkassabuch und ist zusätzlich als Bankbuchung (🏦) zugeordnet. Eines davon entfernen.</div>` : ''}
      ${a.doppeltSponsor.length ? `<div class="warnbox">⚠ Doppelt: ${a.doppeltSponsor.length} eingetragene Transparent-Positionen gibt es auch als Sponsor
        (${a.doppeltSponsor.slice(0, 5).map(p => esc(p.text)).join(', ')}${a.doppeltSponsor.length > 5 ? ' …' : ''}) – im Reiter <b>Sponsoren</b> mit „Abgleichen“ zusammenführen.</div>` : ''}
      ${a.verknuepft.length ? `<p class="muted small">ℹ ${a.verknuepft.length} Bankbuchung(en) sind dem Fest zugeordnet, gehören aber schon zu einem Sponsor
        (${a.verknuepft.slice(0, 4).map(t => esc(splitBankText(t.buchung.text).partner || t.buchung.text).slice(0, 40)).join(', ')}) – sie zählen nur einmal, über den Sponsor.</p>` : ''}
    </div>

    <div class="card"><h2>Festkassabuch</h2>
      <div class="tablewrap"><table class="t karten"><thead><tr><th>Nr.</th><th>Datum</th><th>Bereich</th><th>Text</th>${mitBeleg ? '<th>Beleg</th>' : ''}<th>Art</th><th>Zählt</th><th class="r">Einnahmen</th><th class="r">Ausgaben</th><th class="r">Kassa&shy;bestand</th></tr></thead>
      <tbody>${buch.map(p => `<tr class="click" ${p.bank ? `data-bid="${esc(p.buchung.id)}"` : `data-posten="${esc(p.id)}"`}><td class="k-a muted small">${p.lfd}</td><td class="nowrap k-b">${deDate(p.datum)}${p.zeit ? ' ' + esc(p.zeit) : ''}<span class="nur-klein muted small" style="font-weight:400"> · ${esc(POSTEN_ARTEN[p.art]?.name || p.art)}</span></td>
        <td class="small k-zeile">${herkunft(p).chip}${p.bereich ? ` <span class="muted">${esc(p.bereich)}</span>` : ''}</td>
        <td class="small k-voll">${esc(p.text || '')}${(p.bank ? p.buchung?.belege : p.belege)?.length ? ` <span class="chip">📎 ${(p.bank ? p.buchung.belege : p.belege).length}</span>` : ''}</td>${mitBeleg ? `<td class="small k-weg">${esc(p.beleg || '')}</td>` : ''}
        <td class="small k-zeile">${zahlwegLabel(p)}<span class="nur-klein">${p.ergebnis ? ' · zählt' : ' · zählt nicht'} · Bestand ${fmt(p.bestand)}</span></td><td class="small k-weg">${p.ergebnis ? '✓' : '<span class="muted">–</span>'}</td>
        <td class="r k-weg ${p.ergebnis ? '' : 'muted'}">${p.betragErg > 0 ? fmt(p.betragErg) : ''}</td><td class="r k-weg ${p.ergebnis ? '' : 'muted'}">${p.betragErg < 0 ? fmt(-p.betragErg) : ''}</td>
        <td class="r k-c"><b class="nur-gross">${fmt(p.bestand)}</b><span class="nur-klein ${p.betragErg < 0 ? 'minus' : 'plus'} ${p.ergebnis ? '' : 'muted'}">${p.betragErg > 0 ? '+' : '−'}${fmt(Math.abs(p.betragErg))}</span></td></tr>`).join('')
        || `<tr><td colspan="10" class="muted">Noch keine Einträge. Üblicher Ablauf: Wechselgeld von der Bank abheben (Bankbuchung zuordnen) → <b>Einnahmen</b> und <b>Ausgaben</b> mit Beleg erfassen → Geld auf die Bank einzahlen (Bankbuchung zuordnen).</td></tr>`}</tbody></table></div>
      <p class="muted small">Wie im bisherigen Excel zählen nur <b>Bank</b> (Wechselgeld −, Bankeinzahlung +) und <b>Überweisung</b>; „bar in/aus Geldtasche“ (grau) steckt schon in der Bankeinzahlung.
        <b>Kassabestand</b> = laufende Summe der zählenden Zeilen, in der letzten Zeile steht das Ergebnis. 🏦 = aus dem Raika-Import.</p>
    </div>

    <div class="card"><h2>Abrechnung nach Bereichen</h2>
      <div class="tablewrap"><table class="t"><thead><tr><th>Bereich</th><th class="r">Einnahmen</th><th class="r">Ausgaben</th><th class="r">Ergebnis</th></tr></thead><tbody>
      ${a.ablieferung || a.wechselgeld ? `<tr><td>Bank: Einzahlung / Wechselgeld</td><td class="r">${fmt(a.ablieferung)}</td><td class="r">${fmt(a.wechselgeld)}</td><td class="r">${money(a.ablieferung - a.wechselgeld)}</td></tr>` : ''}
      ${a.bereiche.map(x => `<tr><td>Überweisung: ${esc(x.bereich)}</td><td class="r">${fmt(x.einnahmen)}</td><td class="r">${fmt(x.ausgaben)}</td><td class="r">${money(x.einnahmen - x.ausgaben)}</td></tr>`).join('')}
      ${a.bankRestEin || a.bankRestAus ? `<tr><td>Überweisung: Bankbuchungen ohne Bereich</td><td class="r">${fmt(a.bankRestEin)}</td><td class="r">${fmt(a.bankRestAus)}</td><td class="r">${money(a.bankRestEin - a.bankRestAus)}</td></tr>` : ''}
      <tr class="sum"><td>Ergebnis</td><td class="r">${fmt(a.einnahmen)}</td><td class="r">${fmt(a.ausgaben)}</td><td class="r">${money(a.ergebnis)}</td></tr>
      ${a.neutralEin || a.neutralAus ? `<tr><td class="muted">Überweisung, zählt nicht (Durchlaufposten)</td><td class="r muted">${fmt(a.neutralEin)}</td><td class="r muted">${fmt(a.neutralAus)}</td><td></td></tr>` : ''}
      ${a.barBereiche.map(x => `<tr><td class="muted">bar: ${esc(x.bereich)} <span class="small">(zählt nicht)</span></td><td class="r muted">${fmt(x.einnahmen)}</td><td class="r muted">${fmt(x.ausgaben)}</td><td class="r muted">${money(x.einnahmen - x.ausgaben)}</td></tr>`).join('')}</tbody></table></div>
    </div>

    ${sponsorKurz(v)}

    ${abgleichKarte(v, edit)}`;

  $('#back').addEventListener('click', () => { S.festSel = null; render(true); });
  $$('#view details.mehr .mehr-liste .btn').forEach(x => x.addEventListener('click', () => { x.closest('details').open = false; }));
  $$('#view [data-neu]').forEach(b => b.addEventListener('click', () => postenDialog(v, { art: b.dataset.neu })));
  $('#bankZuordnen')?.addEventListener('click', () => bankZuordnenDialog(v));
  $('#fkExcel')?.addEventListener('click', () => festkassaExcelDialog(v));
  bindAbgleich(v);
  $('#zuSponsoren')?.addEventListener('click', () => { S.spFest = v.id; goTab('sponsoren'); });
  $$('#view [data-posten]').forEach(tr => tr.addEventListener('click', () => {
    if (tr.dataset.posten.startsWith('sp_')) { sponsorDialog(v, (S.sponsoring[v.id] || []).find(x => 'sp_' + x.id === tr.dataset.posten)); return; }
    const p = (S.posten[v.id] || []).find(x => x.id === tr.dataset.posten);
    postenDialog(v, p);
  }));
  $$('#view [data-bid]').forEach(tr => tr.addEventListener('click', () => buchungDialog(S.buchungen.find(b => b.id === tr.dataset.bid))));
  $('#verEdit')?.addEventListener('click', () => veranstaltungDialog(v));
  $('#verStatus')?.addEventListener('click', async () => {
    const zu = v.status === 'offen';
    try {
      await updateDoc(doc(db, 'veranstaltungen', v.id), { status: zu ? 'abgeschlossen' : 'offen', ...(zu ? { abgeschlossenAm: serverTimestamp(), abgeschlossenVon: S.uid } : {}) });
      logTo(null, 'veranstaltung', `${v.name} ${zu ? 'abgeschlossen' : 'wieder geöffnet'}`);
    } catch (e) { fail(e); }
  });
  $('#verPrint').addEventListener('click', () => druckVeranstaltung(v));
  $('#verCsv').addEventListener('click', () => {
    const rows = [['Nr', 'Datum', 'Zeit', 'Art', 'Bereich', 'Text', 'Beleg', 'Art', 'Zählt', 'Einnahmen', 'Ausgaben', 'Kassabestand']];
    buch.forEach(p => rows.push([p.lfd, deDate(p.datum), p.zeit || '', POSTEN_ARTEN[p.art]?.name, p.bank ? 'Bank' : p.bereich || '', p.text || '', p.beleg || '',
      p.artName + (p.bank ? ' ' + (kontoById(p.buchung?.konto)?.name || '') : ''), p.ergebnis ? 'ja' : 'nein',
      p.betragErg > 0 ? fmt(p.betragErg) : '', p.betragErg < 0 ? fmt(-p.betragErg) : '', fmt(p.bestand)]));
    download(`Festkassa_${v.name.replace(/[^\wäöüÄÖÜß-]+/g, '_')}.csv`, toCsv(rows));
  });
}

/** Bankbuchungen (beider Konten) dem Festkassabuch dieser Veranstaltung zuordnen */
function bankZuordnenDialog(v) {
  const tage = d => Math.abs((new Date(d) - new Date(v.von || d)) / 864e5);
  const sponsorZahlungIds = vergebeneZahlungen();
  // Zahlungen, die schon einem Sponsor gehören, stehen bereits im Festkassabuch – nicht noch einmal anbieten
  const offen = S.buchungen.filter(b => !b.veranstaltung && !b.splits?.length && !sponsorZahlungIds.has(b.id));
  const info = b => {
    const name = !!veranstaltungImText(b.text, [v]);
    const art = festArtVorschlag(b, name);
    const nah = tage(b.datum) <= 21;
    // vorausgewählt: Festkassa-Bewegung rund um das Fest (Wechselgeld, Erlös, Einzahlung …)
    const sc = (art === 'kassa' && (name || nah)) ? 0 : name ? 1 : nah ? 2 : 9;
    return { b, art, sc };
  };
  const liste = offen.map(info).sort((x, y) => x.sc - y.sc || tage(x.b.datum) - tage(y.b.datum));
  const zeige = alle => (alle ? liste : liste.filter(x => x.sc <= 2)).slice(0, 150);
  const artText = (b, art) => art === 'kassa' ? (b.betrag < 0 ? 'Bank (Wechselgeld)' : 'Bank (Einzahlung)') : 'Überweisung';
  const artVon = new Map(liste.map(x => [x.b.id, x.art]));
  const draw = alle => {
    $('#zuoRows').innerHTML = zeige(alle).map(({ b, sc, art }) => `<tr><td><input type="checkbox" data-zb="${esc(b.id)}" ${sc === 0 ? 'checked' : ''}></td>
      <td class="nowrap small">${deDate(b.datum)}</td><td class="small">${esc(kontoById(b.konto)?.name || '')}</td><td class="small">${bankText(b.text)}</td>
      <td class="small">${artText(b, art)}</td>
      <td class="r">${money(b.betrag)}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">Keine passenden offenen Bankbuchungen.</td></tr>';
  };
  modal(`Bankbuchungen „${v.name}“ zuordnen`, `
    <p class="muted small">Vorausgewählt sind Festkassa-Bewegungen beider Konten rund um das Fest (Wechselgeld, Erlös, Einzahlung).
      Darunter weitere Buchungen, die das Fest erwähnen oder zeitlich nah sind – z. B. Rechnungen, die man ebenfalls zuordnen kann (Art „Überweisung“).
      Die Kontierung (V-P) der Feuerwehrkassa bleibt unverändert. Zahlungen von Sponsoren fehlen hier absichtlich –
      sie stehen schon über den Reiter Sponsoren im Festkassabuch.</p>
    <label class="check"><input type="checkbox" id="zuoAlle"> alle offenen Bankbuchungen ${S.jahr} anzeigen</label>
    <div class="tablewrap" style="margin-top:8px"><table class="t"><thead><tr><th></th><th>Datum</th><th>Konto</th><th>Text</th><th>Art</th><th class="r">Betrag</th></tr></thead><tbody id="zuoRows"></tbody></table></div>`, {
    wide: true, ok: 'Zuordnen',
    onOk: async () => {
      const ids = $$('#zuoRows [data-zb]:checked').map(c => c.dataset.zb);
      if (!ids.length) { toast('Bitte mindestens eine Buchung auswählen.', true); return false; }
      const batch = writeBatch(db);
      for (const id of ids) {
        batch.update(doc(db, 'buchungen', id), { veranstaltung: v.id, festArt: artVon.get(id) || 'bank', geaendertAm: serverTimestamp(), geaendertVon: S.uid });
      }
      logTo(batch, 'festkassa', logListe(`${v.name}: ${ids.length} Bankbuchung(en) zugeordnet („🏦 Bankbuchung zuordnen“):`,
        ids.map(id => S.buchungen.find(x => x.id === id)).filter(Boolean).map(b => `${logB(b)}${artVon.get(b.id) === 'kassa' ? ' (Bank)' : ' (Überweisung)'}`)));
      await batch.commit();
      toast(`${ids.length} Bankbuchung(en) zugeordnet.`);
    },
    onOpen: () => { draw(false); $('#zuoAlle').addEventListener('change', e => draw(e.target.checked)); },
  });
}

/**
 * Herkunft einer Festkassabuch-Zeile: Bankkonto (ELBA-Import – direkt zugeordnet, Sponsor-Zahlung oder per Abgleich
 * gefundene Überweisung), sonst „manuell“ bzw. „Excel“.
 */
function herkunftVon(v) {
  // Abgleich: nur über den Betrag gefunden (nicht sicher) → mit „?“
  const ab = new Map(bankAbgleich(eigenePosten(v), S.buchungen, v).zeilen.filter(z => z.buchungen.length)
    .map(z => [z.posten.id, { b: z.buchungen[0], unsicher: z.status === 'ok' && !z.sicher }]));
  return p => {
    const fest = p.bank ? p.buchung : p.buchungId && S.buchungen.find(x => x.id === p.buchungId);
    const t = fest ? { b: fest } : ab.get(p.id);
    const k = t?.b && kontoById(t.b.konto)?.name;
    if (k) return { text: k + (t.unsicher ? ' ?' : ''), chip: `<span class="chip" ${t.unsicher ? 'title="nur über den Betrag gefunden – im Abgleich prüfen"' : ''}>🏦 ${esc(k)}${t.unsicher ? ' ?' : ''}</span>` };
    const q = p.quelle === 'excel' ? 'Excel' : 'manuell';
    return { text: q, chip: `<span class="chip">${p.quelle === 'excel' ? '📄' : '✍'} ${q}</span>` };
  };
}

const istSponsorText = t => /transparent|trasparent|sponsor|werbebeitrag|werbung|banner/.test(norm(t || ''));

function zahlwegLabel(p) {
  // Konto steht in der Spalte „Bereich“; bei „Bank“ dazu, ob Wechselgeld oder Bankeinzahlung
  return esc(p.artName) + (p.fluss ? '' : ` <span class="muted">(${p.art === 'wechselgeld' ? 'Wechselgeld' : 'Einzahlung'})</span>`);
}

// ── Abgleich Festkassabuch ↔ Bank ────────────────────────────────────────────

function abgleichKarte(v, edit) {
  const ab = bankAbgleich(eigenePosten(v), S.buchungen, v);
  if (!ab.zeilen.length && !ab.offen.length) return '';
  const n = s => ab.zeilen.filter(z => z.status === s).length;
  const bu = b => `<span class="nowrap">${esc(kontoById(b.konto)?.name || '')} ${deDate(b.datum)}</span> ${fmt(Math.abs(b.betrag))} <span class="muted">${esc((splitBankText(b.text).partner || '').slice(0, 30))} ${esc(splitBankText(b.text).zweck.slice(0, 40))}</span>`;
  const status = { ok: '✓ gleicher Betrag', summe: '✓ Summe mehrerer Buchungen', diff: '⚠ Betrag weicht ab', fehlt: '✗ keine Bankbuchung gefunden' };
  const probleme = ab.zeilen.filter(z => z.status === 'diff' || z.status === 'fehlt' || (z.status === 'ok' && !z.sicher));
  const passt = ab.zeilen.filter(z => (z.status === 'ok' && z.sicher) || z.status === 'summe');
  const zeile = z => `<tr><td class="small">${z.status === 'ok' && !z.sicher ? '≈ nur der Betrag passt – Name prüfen' : status[z.status]}</td>
    <td class="small">${esc(z.posten.text || z.posten.bereich)}</td><td class="r">${z.posten.art === 'ausgabe' ? '−' : ''}${fmt(z.posten.betrag)}</td>
    <td class="small">${z.buchungen.map(bu).join('<br>')}${z.status === 'diff' ? `<br><b class="${z.differenz > 0 ? 'minus' : 'plus'}">Differenz ${fmt(z.differenz)}</b>` : ''}</td>
    <td>${edit && z.status === 'diff' && !z.posten.sponsor ? `<button class="btn small" data-abg-betrag="${esc(z.posten.id)}" data-abg-wert="${Math.abs(z.buchungen[0].betrag)}">Bankbetrag übernehmen</button>` : ''}</td></tr>`;
  return `<details class="card abgleich" ${probleme.length ? 'open' : ''}><summary><h2 style="display:inline">Abgleich mit der Bank</h2>
      <span class="muted small"> · ${probleme.length ? `<b class="minus">${probleme.length} zu prüfen</b>` : 'alles gefunden ✓'}${ab.offen.length ? ` · ${ab.offen.length} Bankbuchungen ohne Position` : ''}</span></summary>
    <p class="muted small">Positionen mit Zahlweg „Überweisung“ im Vergleich mit den Bankbuchungen beider Konten (60 Tage vor bis 120 Tage nach dem Fest).
      ${n('ok') + n('summe')} von ${ab.zeilen.length} gefunden${ab.zeilen.some(z => z.status === 'ok' && !z.sicher) ? ` (davon ${ab.zeilen.filter(z => z.status === 'ok' && !z.sicher).length} nur über den Betrag)` : ''}${n('diff') ? `, <b>${n('diff')} mit abweichendem Betrag</b>` : ''}${n('fehlt') ? `, <b>${n('fehlt')} ohne Bankbuchung</b>` : ''}.</p>
    ${probleme.length ? `<div class="tablewrap"><table class="t"><thead><tr><th>Status</th><th>Position</th><th class="r">Betrag</th><th>Bankbuchung</th><th></th></tr></thead><tbody>${probleme.map(zeile).join('')}</tbody></table></div>` : ''}
    ${ab.offen.length ? `<h3>Bankbuchungen zum Fest ohne Position im Festkassabuch</h3>
      <div class="tablewrap"><table class="t"><tbody>${ab.offen.map(b => `<tr><td class="small">${bu(b)}</td><td class="r">${money(b.betrag)}</td>
        <td class="r nowrap">${edit ? (b.betrag > 0 && istSponsorText(b.text)
          ? `<button class="btn small" data-abg-sp="${esc(b.id)}">+ als Sponsor</button>`
          : `<button class="btn small" data-abg-neu="${esc(b.id)}">+ als Position (Überweisung)</button>`) : ''}
          ${canBook() && !locked() ? `<button class="btn small" data-bid="${esc(b.id)}">Öffnen</button>` : ''}</td></tr>`).join('')}</tbody></table></div>
      <p class="muted small">Gehört eine davon zu einem anderen Jahr oder Fest (z. B. „… Wiesenfest 2024“), einfach ignorieren oder beim Kontieren das richtige Fest wählen.</p>` : ''}
    ${passt.length ? `<details style="margin-top:8px"><summary class="small">Gefundene Zuordnungen anzeigen (${passt.length})</summary>
      <div class="tablewrap"><table class="t"><tbody>${passt.map(zeile).join('')}</tbody></table></div></details>` : ''}
  </details>`;
}

function bindAbgleich(v) {
  $$('#view [data-abg-betrag]').forEach(btn => btn.addEventListener('click', async () => {
    const p = (S.posten[v.id] || []).find(x => x.id === btn.dataset.abgBetrag);
    const neu = Number(btn.dataset.abgWert);
    if (!confirm(`„${p.text}“ von ${fmt(p.betrag)} auf ${fmt(neu)} (Betrag laut Bank) ändern?`)) return;
    await updateDoc(doc(db, 'veranstaltungen', v.id, 'posten', p.id), { betrag: neu, geaendertVon: S.uid }).catch(fail);
    logTo(null, 'festkassa', `${v.name}: Betrag ${fmt(p.betrag)} → ${fmt(neu)} lt. Bank („Bankbetrag übernehmen“): ${logP(p)}`);
  }));
  // Transparent-/Sponsoring-Eingang: einem offenen Sponsor zuordnen (Name) oder neuen Sponsor anlegen – nicht als Position
  $$('#view [data-abg-sp]').forEach(btn => btn.addEventListener('click', async () => {
    const b = S.buchungen.find(x => x.id === btn.dataset.abgSp);
    const name = (splitBankText(b.text).partner || splitBankText(b.text).zweck || b.text).replace(/\s+(IBAN|BIC)\b.*$/i, '').slice(0, 120);
    const offen = (S.sponsoring[v.id] || []).filter(e => e.status !== 'bezahlt');
    const [vor] = ueberweisungVorschlaege([{ buchung: b, name, betrag: b.betrag }], offen);
    const e = offen.find(x => x.id === vor.aktion);
    if (e) {
      if (!confirm(`Zahlung ${fmt(b.betrag)} von „${name}“ dem Sponsor „${e.name}“ zuordnen?`)) return;
      await updateDoc(spRef(v, e.id), { status: 'bezahlt', bezahltAm: b.datum, buchungId: b.id, betrag: b.betrag, zahlweg: 'ueberweisung' }).catch(fail);
      toast(`${e.name}: bezahlt (${fmt(b.betrag)}).`);
    } else {
      await setDoc(doc(collection(db, 'veranstaltungen', v.id, 'sponsoring')), {
        name, zusatz: '', strasse: '', plzOrt: '', email: '', leistung: `Transparentwerbung ${v.name}`, betrag: b.betrag, zahlweg: 'ueberweisung',
        status: 'bezahlt', bezahltAm: b.datum, buchungId: b.id, rechnungsNr: '', erfasstAm: serverTimestamp(), erfasstVon: S.uid,
      }).catch(fail);
      toast(`Neuer Sponsor „${name}“ angelegt.`);
    }
    logTo(null, 'sponsoring', `${v.name}: Zahlung ${logB(b)} → ${e ? 'Sponsor ' + e.name : 'neuer Sponsor ' + name} („+ als Sponsor“ im Abgleich)`);
  }));
  $$('#view [data-abg-neu]').forEach(btn => btn.addEventListener('click', async () => {
    const b = S.buchungen.find(x => x.id === btn.dataset.abgNeu);
    const { partner, zweck } = splitBankText(b.text);
    await setDoc(doc(collection(db, 'veranstaltungen', v.id, 'posten')), {
      art: b.betrag < 0 ? 'ausgabe' : 'einnahme', betrag: Math.abs(b.betrag), datum: b.datum, zeit: '', zahlweg: 'ueberweisung', ergebnis: true, buchungId: b.id,
      text: [partner, zweck].filter(Boolean).join(' – ').slice(0, 300), bereich: '', beleg: '', erfasstAm: serverTimestamp(), erfasstVon: S.uid,
    }).catch(fail);
    logTo(null, 'festkassa', `${v.name}: Position angelegt über „+ als Position“ (Abgleich mit der Bank) aus ${logB(b)}`);
  }));
}

/** Bisheriges Festkassabuch (Excel) in diese Veranstaltung übernehmen */
function festkassaExcelDialog(v) {
  let X = null;
  const vorhanden = (S.posten[v.id] || []).filter(p => p.quelle === 'excel');
  const zeichne = () => {
    if (!X) { $('#fxPrev').innerHTML = ''; return; }
    if (!X.res) { $('#fxPrev').innerHTML = '<div class="warnbox">In diesem Blatt wurde keine Kopfzeile mit „Text“, „Einnahmen“ und „Ausgaben“ gefunden.</div>'; return; }
    const z = X.res.zeilen, uebern = z.filter(r => !r.skip);
    const s = (f, a) => fmt(uebern.filter(r => r.art === a && f(r)).reduce((x, r) => x + r.betrag, 0));
    $('#fxPrev').innerHTML = `<p><b>${uebern.length}</b> Positionen werden übernommen, <b>${z.length - uebern.length}</b> übersprungen.<br>
        Überweisung (zählt): Einnahmen ${s(r => r.zahlweg === 'ueberweisung' && r.ergebnis, 'einnahme')} · Ausgaben ${s(r => r.zahlweg === 'ueberweisung' && r.ergebnis, 'ausgabe')}<br>
        bar in/aus Geldtasche (zählt nicht): Einnahmen ${s(r => r.zahlweg === 'bar', 'einnahme')} · Ausgaben ${s(r => r.zahlweg === 'bar', 'ausgabe')}</p>
      <div class="tablewrap" style="max-height:340px;overflow:auto"><table class="t"><thead><tr><th>Zeile</th><th>Text</th><th>Bereich</th><th>Art</th><th>Zählt</th><th class="r">Betrag</th><th></th></tr></thead><tbody>
      ${z.map(r => `<tr class="${r.skip ? 'muted' : ''}"><td class="small">${r.quellZeile}</td><td class="small">${esc(r.text)}</td><td class="small">${esc(r.bereich)}</td>
        <td class="small">${zahlwegName(r.art, r.zahlweg)}</td><td class="small">${r.zahlweg === 'ueberweisung' && r.ergebnis ? 'ja' : 'nein'}</td>
        <td class="r">${fmt(r.betrag)}</td><td class="small">${r.skip ? '⏭ ' + esc(r.skip) : r.hinweis ? esc(r.hinweis) : ''}</td></tr>`).join('')}</tbody></table></div>`;
  };
  const lesen = () => {
    const t = X.tables[$('#fxSheet').value];
    X.res = festkassaExcel(t, { datumStandard: v.bis || v.von || today() });
    zeichne();
  };
  modal(`Festkassabuch „${v.name}“ aus Excel übernehmen`, `
    <p class="muted small">Erwartet wird der Aufbau eures bisherigen Festkassabuchs: <b>Datum | Text | Einnahmen | Ausgaben | Zahlweg</b>
      („Überweisung“, „bar in/aus Geldtasche“, „Bank“) | Zählt. Wie im Excel zählt nur „Überweisung“ (außer Zählt = 0) – „bar in/aus
      Geldtasche“ zählt nicht. Zeilen mit „Bank“ und die Bankeinzahlung werden übersprungen: die kommen über die
      zugeordneten Bankbuchungen (🏦) und zählen dann als „Bank“. <b>Das Ergebnis stimmt also erst, wenn die Raika-Buchungen importiert
      und dem Fest zugeordnet sind.</b></p>
    <div class="row"><label>Excel-Datei<input type="file" id="fxFile" accept=".xlsx,.xls,.ods"></label>
      <label>Blatt<select id="fxSheet"></select></label></div>
    ${vorhanden.length ? `<label class="check" style="margin-top:8px"><input type="checkbox" id="fxErsetzen" checked> ${vorhanden.length} früher aus Excel übernommene Positionen vorher löschen</label>` : ''}
    <div id="fxPrev" style="margin-top:10px"></div>`, {
    wide: true, ok: 'Übernehmen',
    onOk: async () => {
      const neu = X?.res?.zeilen?.filter(r => !r.skip) || [];
      if (!neu.length) { toast('Keine Positionen zum Übernehmen.', true); return false; }
      const ops = [];
      if ($('#fxErsetzen')?.checked) vorhanden.forEach(p => ops.push(b => b.delete(doc(db, 'veranstaltungen', v.id, 'posten', p.id))));
      neu.forEach((r, i) => ops.push(b => b.set(doc(collection(db, 'veranstaltungen', v.id, 'posten')), {
        art: r.art, betrag: r.betrag, datum: r.datum, zeit: '', text: r.text.slice(0, 300), bereich: r.bereich.slice(0, 60), beleg: '',
        zahlweg: r.zahlweg, ergebnis: r.ergebnis, quelle: 'excel', nr: i + 1, erfasstAm: serverTimestamp(), erfasstVon: S.uid,
      })));
      for (let i = 0; i < ops.length; i += 200) {
        const batch = writeBatch(db);
        ops.slice(i, i + 200).forEach(f => f(batch));
        if (i === 0) logTo(batch, 'festkassa', logListe(`${v.name}: ${neu.length} Positionen aus Excel ${X.datei} übernommen („⬆ Excel-Festkassabuch übernehmen“):`,
          neu.map(r => logP({ ...r, quelle: 'excel' }))));
        await batch.commit();
      }
      toast(`${neu.length} Positionen übernommen.`);
    },
    onOpen: () => {
      $('#fxFile').addEventListener('change', async e => {
        const f = e.target.files[0];
        if (!f) return;
        if (!window.XLSX) { toast('Excel-Bibliothek nicht geladen – bitte Seite neu laden.', true); return; }
        const wb = window.XLSX.read(await f.arrayBuffer(), { type: 'array', cellDates: true });
        const tables = Object.fromEntries(wb.SheetNames.map(n => [n, window.XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: '' })]));
        const passend = wb.SheetNames.find(n => festkassaExcel(tables[n])?.zeilen?.length) || wb.SheetNames[0];
        X = { tables, datei: f.name };
        $('#fxSheet').innerHTML = wb.SheetNames.map(n => `<option ${n === passend ? 'selected' : ''}>${esc(n)}</option>`).join('');
        lesen();
      });
      $('#fxSheet').addEventListener('change', lesen);
    },
  });
}

function bereichListe(v) {
  const used = (S.posten[v.id] || []).map(p => p.bereich).filter(Boolean);
  return `<datalist id="bereiche">${[...new Set([...used, ...BEREICHE])].map(b => `<option value="${esc(b)}">`).join('')}</datalist>`;
}

function postenDialog(v, p) {
  const neu = !p.id;
  const edit = canFest() && v.status === 'offen' && !locked();
  const ro = edit ? '' : 'disabled';
  const art = p.art;
  modal(`${POSTEN_ARTEN[art].name}${neu ? ' erfassen' : ''}`, `
    <div class="row">
      <label>Art<select id="pArt" ${ro}>${Object.entries(POSTEN_ARTEN).map(([k, x]) => `<option value="${k}" ${k === art ? 'selected' : ''}>${x.name}</option>`).join('')}</select></label>
      <label>Datum<input type="date" id="pDatum" value="${esc(p.datum || (art === 'wechselgeld' ? v.von : v.bis || v.von) || today())}" ${ro}></label>
      <label style="flex:0 1 110px">Uhrzeit<input type="time" id="pZeit" value="${esc(p.zeit || '')}" ${ro}></label>
    </div>
    <div class="row">
      <label>Betrag €<input id="pBetrag" class="num" inputmode="decimal" value="${p.betrag ? fmt(p.betrag) : ''}" required ${ro}></label>
      <label>Bereich / Stand<input id="pBereich" list="bereiche" value="${esc(p.bereich || '')}" maxlength="60" ${ro}></label>
      <label style="flex:0 1 120px">Beleg-Nr.<input id="pBeleg" value="${esc(p.beleg || '')}" maxlength="40" ${ro}></label>
    </div>
    <label>Text<input id="pText" value="${esc(p.text || '')}" maxlength="300" placeholder="${art === 'ausgabe' ? 'z. B. Eis, Musikkapelle, Kleinmaterial' : art === 'ablieferung' ? 'z. B. Einzahlung Raika, übergeben an Kassier' : ''}" ${ro}></label>
    <div id="pFluss" class="infobox" style="margin-top:10px">
      <div class="row">
        <label>Art<select id="pZahlweg" ${ro}>${['bar', 'ueberweisung'].map(k => `<option value="${k}" ${(p.zahlweg || 'bar') === k ? 'selected' : ''}>${zahlwegName(art === 'ausgabe' ? 'ausgabe' : 'einnahme', k)}</option>`).join('')}</select></label>
        <label class="check" id="pErgLbl" style="flex:1 1 200px;margin-bottom:8px"><input type="checkbox" id="pErgebnis" ${p.ergebnis === false ? '' : 'checked'} ${ro}> zählt (JA)</label>
      </div>
      <div class="small" id="pHint" style="margin-top:4px"></div>
    </div>
    ${bereichListe(v)}
    ${art === 'wechselgeld' || art === 'ablieferung' ? '<p class="muted small">Läuft das Geld über die Feuerwehr- oder Mannschaftskassa, nicht hier eintragen, sondern die Bankbuchung zuordnen (🏦) – sonst steht es doppelt im Festkassabuch.</p>' : ''}
    <div id="pBelege"></div>
    ${p.erfasstVon ? `<p class="muted small">Erfasst von ${esc(userName(p.erfasstVon))}</p>` : ''}`, {
    cancel: edit ? 'Abbrechen' : 'Schließen',
    extra: edit && !neu ? [{
      label: 'Löschen', cls: 'danger', onClick: async () => {
        if (!confirm('Eintrag löschen?')) return false;
        await deleteDoc(doc(db, 'veranstaltungen', v.id, 'posten', p.id));
        await belegeLoeschen(p.belege);
        logTo(null, 'festkassa', `${v.name}: Position gelöscht: ${logP(p)}`);
      },
    }] : [],
    onOk: edit ? async () => {
      const betrag = Math.abs(parseAmount($('#pBetrag').value) || 0);
      if (!betrag) { toast('Bitte einen Betrag eingeben.', true); return false; }
      const data = {
        art: $('#pArt').value, datum: $('#pDatum').value || v.von || today(), zeit: $('#pZeit').value, betrag,
        bereich: $('#pBereich').value.trim(), beleg: $('#pBeleg').value.trim(), text: $('#pText').value.trim(),
      };
      const fluss = data.art === 'einnahme' || data.art === 'ausgabe';
      data.zahlweg = fluss ? $('#pZahlweg').value : 'bar';
      data.ergebnis = fluss ? $('#pErgebnis').checked : false;
      if (!parseDate(data.datum)) { toast('Bitte ein Datum angeben.', true); return false; }
      data.belege = postenBelege.liste();
      if (neu) {
        // über welchen Knopf die Position entstanden ist – fürs Protokoll und zur Nachverfolgung
        data.weg = ({ einnahme: '+ Einnahme', ausgabe: '+ Ausgabe', wechselgeld: '+ Wechselgeld (bar)', ablieferung: '+ Bankeinzahlung (bar)' })[art] || '';
        await setDoc(neuPosten, { ...data, erfasstAm: serverTimestamp(), erfasstVon: S.uid });
      } else {
        await updateDoc(doc(db, 'veranstaltungen', v.id, 'posten', p.id), { ...data, geaendertVon: S.uid });
      }
      postenBelege.gespeichert();
      if (neu) logTo(null, 'festkassa', `${v.name}: Position angelegt: ${logP({ ...data, weg: data.weg })}`);
      else {
        const aend = ['art', 'betrag', 'datum', 'text', 'bereich', 'zahlweg', 'ergebnis', 'beleg'].filter(k => String(p[k] ?? '') !== String(data[k] ?? ''))
          .map(k => k === 'betrag' ? `Betrag ${fmt(p.betrag)} → ${fmt(data.betrag)}` : k === 'art' ? `${POSTEN_ARTEN[p.art]?.name} → ${POSTEN_ARTEN[data.art]?.name}` : `${k} „${p[k] ?? ''}“ → „${data[k] ?? ''}“`);
        logTo(null, 'festkassa', `${v.name}: Position geändert (${aend.join(' · ') || 'ohne Änderung'}): ${logP({ ...p, ...data })}`);
      }
    } : null,
    onOpen: () => {
      const upd = () => {
        const art = $('#pArt').value, fluss = art === 'einnahme' || art === 'ausgabe';
        $('#pFluss').querySelector('.row').classList.toggle('hidden', !fluss);
        // Bezeichnung „bar in“ bzw. „bar aus Geldtasche“ je nach Einnahme/Ausgabe
        const bo = $('#pZahlweg').querySelector('option[value="bar"]');
        if (bo && fluss) bo.textContent = zahlwegName(art, 'bar');
        const ue = $('#pZahlweg').value === 'ueberweisung', erg = $('#pErgebnis').checked;
        $('#pErgLbl').classList.toggle('hidden', !ue);
        $('#pHint').innerHTML = !fluss ? '➜ Art „Bank“: zählt zum Ergebnis.' : ue
          ? '➜ Läuft über ein Bankkonto. '
            + (erg ? `Zählt als ${art === 'einnahme' ? 'Einnahme' : 'Ausgabe'} zum Ergebnis. Die zugehörige Bankbuchung dann nicht zusätzlich dem Fest (🏦) zuordnen.`
              : 'Zählt <b>nicht</b> (Durchlaufposten, z. B. Pfand, Kaution, weitergeleitetes Geld).')
          : `➜ ${art === 'einnahme' ? 'Geld kommt in' : 'Geld geht aus'} die Geldtasche: zählt <b>nicht</b> zum Ergebnis – das Bargeld kommt mit der Bankeinzahlung ins Ergebnis.`;
      };
      ['#pArt', '#pZahlweg', '#pErgebnis'].forEach(x => $(x).addEventListener('change', upd));
      upd();
    },
  });
  const neuPosten = neu ? doc(collection(db, 'veranstaltungen', v.id, 'posten')) : null;
  const postenBelege = belegeBox('#pBelege', {
    basis: `belege/${v.jahr}/posten/${v.id}/${neu ? neuPosten.id : p.id}`, liste: p.belege, edit, alsPdf: true,
    dateiname: () => belegDateiname({ datum: $('#pDatum')?.value || p.datum, partner: $('#pText')?.value || p.text || $('#pBereich')?.value,
      zusatz: v.name.replace(/\s*\d{4}$/, ''), betrag: parseAmount($('#pBetrag')?.value) || p.betrag || 0, rechnungsNr: $('#pBeleg')?.value || '' }),
    formular: () => ({ kassa: '', datum: $('#pDatum')?.value || p.datum, betrag: parseAmount($('#pBetrag')?.value) || p.betrag || 0,
      beschreibung: [$('#pText')?.value || p.text, $('#pBereich')?.value || p.bereich, `Fest: ${v.name}`].filter(Boolean).join('\n') }),
    speichern: neu ? null : liste => updateDoc(doc(db, 'veranstaltungen', v.id, 'posten', p.id), { belege: liste }),
  });
}

// ── Jahresabschluss ──────────────────────────────────────────────────────────

function viewAbschluss() {
  const r = abschlussDaten();
  const K = S.konten;
  const edit = canBook() && !locked();
  const anfang = anfangsbestaende();
  const bankEnde = S.jahrDoc?.bankEnde || {};
  const offeneVer = S.veranstaltungen.filter(v => v.status !== 'abgeschlossen');
  const vorjahrOffen = !S.vorjahrDoc?.gesperrt;
  const warn = [];
  if (r.gesamt.unkontiert) warn.push(`<a href="#" id="toUnk">${r.gesamt.unkontiert} Buchung(en)</a> sind noch nicht kontiert.`);
  if (r.summeUmbuchungen.summe) warn.push(`Umbuchungen zwischen den eigenen Konten ergeben in Summe ${fmt(r.summeUmbuchungen.summe)} € statt 0 – eine Gegenbuchung fehlt oder ist falsch kontiert.`);
  const offeneSp = S.veranstaltungen.flatMap(v => (S.sponsoring[v.id] || []).filter(e => e.status !== 'bezahlt' && e.betrag > 0).map(e => ({ v, e })));
  if (offeneSp.length) warn.push(`${offeneSp.length} Sponsor-Rechnung(en) noch nicht bezahlt (${fmt(offeneSp.reduce((a, x) => a + x.e.betrag, 0))} €): ${offeneSp.slice(0, 6).map(x => esc(x.e.name)).join(', ')}${offeneSp.length > 6 ? ' …' : ''}.`);
  if (offeneVer.length) warn.push(`Noch offene Veranstaltungen: ${offeneVer.map(v => esc(v.name)).join(', ')}.`);
  K.forEach(k => {
    if (Number.isInteger(bankEnde[k.id]) && bankEnde[k.id] !== r.proKonto[k.id].ende)
      warn.push(`${esc(k.name)}: Endbestand lt. Buchungen (${fmt(r.proKonto[k.id].ende)}) ≠ Kontoauszug (${fmt(bankEnde[k.id])}) – Differenz ${fmt(r.proKonto[k.id].ende - bankEnde[k.id])} €.`);
    if (!Number.isInteger(bankEnde[k.id])) warn.push(`${esc(k.name)}: Saldo laut Kontoauszug per 31.12. noch nicht eingetragen.`);
  });

  const katTable = (title, rows, sum) => `<tr class="sub"><td colspan="${K.length + 3}">${title}</td></tr>`
    + rows.map(x => `<tr><td class="small">${esc(x.nr)}</td><td>${esc(x.name)}</td>${K.map(k => `<td class="r">${x.werte[k.id] ? fmt(x.werte[k.id]) : ''}</td>`).join('')}<td class="r"><b>${fmt(x.summe)}</b></td></tr>`).join('')
    + `<tr class="sum"><td></td><td>Summe ${title}</td>${K.map(k => `<td class="r">${fmt(sum.werte[k.id])}</td>`).join('')}<td class="r">${fmt(sum.summe)}</td></tr>`;

  $('#view').innerHTML = `
    <div class="card">
      <div class="toolbar"><h2 style="margin:0;flex:1">Jahresabschluss ${S.jahr}</h2>
        <button class="btn" id="absPrint">🖨 Drucken / PDF</button>
        <button class="btn" id="absCsv">⬇ CSV</button>
        <button class="btn" id="absZip" title="Alle Belege des Jahres als ZIP-Datei">📎 Belege als ZIP</button>
        ${edit ? `<button class="btn primary" id="absLock">🔒 Jahr abschließen</button>` : ''}
        ${locked() && isAdmin() ? `<button class="btn" id="absUnlock">🔓 Wieder öffnen</button>` : ''}
      </div>
      ${locked() ? `<div class="infobox">🔒 Abgeschlossen ${S.jahrDoc.gesperrtVon ? 'von ' + esc(userName(S.jahrDoc.gesperrtVon)) : ''}${S.jahrDoc.gesperrtAm?.toDate ? ' am ' + S.jahrDoc.gesperrtAm.toDate().toLocaleDateString('de-AT') : ''}. Die Endbestände werden als Anfangsbestände ins Jahr ${S.jahr + 1} übernommen.</div>` : ''}
      ${warn.length ? warn.map(w => `<div class="warnbox">⚠ ${w}</div>`).join('') : '<div class="okbox">✓ Alles kontiert, Festkassen abgeliefert und Bankstände abgestimmt.</div>'}

      <h3>Kontenentwicklung</h3>
      <div class="tablewrap"><table class="t"><thead><tr><th></th>${K.map(k => `<th class="r">${esc(k.name)}</th>`).join('')}<th class="r">Gesamt</th></tr></thead><tbody>
        <tr><td>Anfangsbestand 1.1.${S.jahr}${vorjahrOffen ? '' : ` <span class="muted small">(aus Abschluss ${S.jahr - 1})</span>`}</td>${K.map(k => `<td class="r">${edit
          ? `<input class="num" style="width:120px" data-anfang="${esc(k.id)}" value="${fmt(anfang[k.id])}">` : fmt(anfang[k.id])}</td>`).join('')}<td class="r">${fmt(r.gesamt.anfang)}</td></tr>
        <tr><td>+ Einnahmen</td>${K.map(k => `<td class="r plus">${fmt(r.proKonto[k.id].einnahmen)}</td>`).join('')}<td class="r plus">${fmt(r.gesamt.einnahmen)}</td></tr>
        <tr><td>− Ausgaben</td>${K.map(k => `<td class="r minus">${fmt(-r.proKonto[k.id].ausgaben)}</td>`).join('')}<td class="r minus">${fmt(-r.gesamt.ausgaben)}</td></tr>
        <tr><td>± Umbuchungen</td>${K.map(k => `<td class="r">${fmt(r.proKonto[k.id].umbuchungen)}</td>`).join('')}<td class="r">${fmt(r.gesamt.umbuchungen)}</td></tr>
        <tr class="sum"><td>Endbestand 31.12.${S.jahr} lt. Buchungen</td>${K.map(k => `<td class="r">${fmt(r.proKonto[k.id].ende)}</td>`).join('')}<td class="r">${fmt(r.gesamt.ende)}</td></tr>
        <tr><td>Saldo lt. Kontoauszug 31.12.</td>${K.map(k => `<td class="r">${edit
          ? `<input class="num" style="width:120px" data-bankende="${esc(k.id)}" value="${Number.isInteger(bankEnde[k.id]) ? fmt(bankEnde[k.id]) : ''}" placeholder="eintragen">`
          : (Number.isInteger(bankEnde[k.id]) ? fmt(bankEnde[k.id]) : '–')}</td>`).join('')}<td></td></tr>
        <tr><td>Differenz</td>${K.map(k => { const d = Number.isInteger(bankEnde[k.id]) ? r.proKonto[k.id].ende - bankEnde[k.id] : null; return `<td class="r">${d === null ? '' : d === 0 ? '<span class="plus">✓ 0,00</span>' : `<b class="minus">${fmt(d)}</b>`}</td>`; }).join('')}<td></td></tr>
        <tr><td class="muted small">Ergebnis des Jahres (Einnahmen − Ausgaben)</td>${K.map(k => `<td class="r small">${money(r.proKonto[k.id].einnahmen + r.proKonto[k.id].ausgaben)}</td>`).join('')}<td class="r small">${money(r.gesamt.einnahmen + r.gesamt.ausgaben)}</td></tr>
      </tbody></table></div>
      ${edit ? `<p class="muted small">Anfangsbestände werden aus dem abgeschlossenen Vorjahr übernommen. Für das erste Jahr hier den Kontostand per 1.1. eintragen. Werte werden beim Verlassen des Feldes gespeichert.</p>` : ''}

      <h3>Einnahmen und Ausgaben nach Kategorien</h3>
      <div class="tablewrap"><table class="t"><thead><tr><th>Nr.</th><th>Kategorie</th>${K.map(k => `<th class="r">${esc(k.name)}</th>`).join('')}<th class="r">Gesamt</th></tr></thead><tbody>
        ${katTable('Einnahmen', r.einnahmen, r.summeEinnahmen)}
        ${katTable('Ausgaben', r.ausgaben, r.summeAusgaben)}
        ${r.umbuchungen.length ? katTable('Umbuchungen', r.umbuchungen, r.summeUmbuchungen) : ''}
      </tbody></table></div>

      ${K.filter(k => hatVp(S.kategorien, k.id)).map(k => gemeindeTabelle(k)).join('')}

      <h3>Veranstaltungen</h3>
      ${veranstaltungsTabelle()}
    </div>`;

  $('#toUnk')?.addEventListener('click', e => { e.preventDefault(); S.filter = { konto: '', kat: '__none', ver: '', q: '', richtung: '' }; goTab('buchungen'); });
  $('#absPrint').addEventListener('click', druckAbschluss);
  $$('#view [data-gde]').forEach(b => b.addEventListener('click', () => druckGemeinde(kontoById(b.dataset.gde))));
  $$('#view [data-gdecsv]').forEach(b => b.addEventListener('click', () => csvGemeinde(kontoById(b.dataset.gdecsv))));
  $('#absCsv').addEventListener('click', () => exportAbschluss(r));
  $('#absZip').addEventListener('click', belegeZip);
  $$('#view [data-anfang], #view [data-bankende]').forEach(inp => inp.addEventListener('change', async () => {
    const field = inp.dataset.anfang ? 'anfang' : 'bankEnde';
    const k = inp.dataset.anfang || inp.dataset.bankende;
    const val = inp.value.trim() === '' ? null : parseAmount(inp.value);
    if (inp.value.trim() !== '' && val === null) { toast('Ungültiger Betrag.', true); return; }
    try {
      await setDoc(doc(db, 'jahre', String(S.jahr)), { [field]: { [k]: val === null ? deleteField() : val } }, { merge: true });
      logTo(null, 'abschluss', `${S.jahr} ${field === 'anfang' ? 'Anfangsbestand' : 'Kontoauszug 31.12.'} ${kontoById(k)?.name}: ${val === null ? 'gelöscht' : fmt(val)}`);
    } catch (e) { fail(e); }
  }));
  $('#absLock')?.addEventListener('click', async () => {
    if (!await confirmDlg(`Jahr ${S.jahr} abschließen`, `${warn.length ? `<span class="minus">Es gibt noch ${warn.length} Hinweis(e).</span><br>` : ''}
      Nach dem Abschluss können Buchungen, Festkassen und Veranstaltungen des Jahres ${S.jahr} nicht mehr geändert werden.
      Die Endbestände werden ins Jahr ${S.jahr + 1} übernommen. Nur ein Admin kann das Jahr wieder öffnen.`, 'Abschließen')) return;
    const endsalden = Object.fromEntries(K.map(k => [k.id, r.proKonto[k.id].ende]));
    const batch = writeBatch(db);
    batch.set(doc(db, 'jahre', String(S.jahr)), {
      gesperrt: true, gesperrtAm: serverTimestamp(), gesperrtVon: S.uid, endsalden,
      anfang: Object.fromEntries(K.map(k => [k.id, anfang[k.id]])),
      zusammenfassung: { einnahmen: r.gesamt.einnahmen, ausgaben: r.gesamt.ausgaben, buchungen: S.buchungen.length },
    }, { merge: true });
    logTo(batch, 'abschluss', `Jahr ${S.jahr} abgeschlossen. Endbestände: ${K.map(k => `${k.name} ${fmt(endsalden[k.id])}`).join(', ')}`);
    await batch.commit().catch(fail);
  });
  $('#absUnlock')?.addEventListener('click', async () => {
    if (!await confirmDlg(`Jahr ${S.jahr} wieder öffnen`, 'Danach können Buchungen wieder geändert werden. Achtung: Ändern sich die Endbestände, muss das Jahr erneut abgeschlossen werden, damit das Folgejahr die richtigen Anfangsbestände bekommt.', 'Öffnen')) return;
    const batch = writeBatch(db);
    batch.set(doc(db, 'jahre', String(S.jahr)), { gesperrt: false }, { merge: true });
    logTo(batch, 'abschluss', `Jahr ${S.jahr} wieder geöffnet`);
    await batch.commit().catch(fail);
  });
}

// ── Feuerwehr-Rechnungsabschluss (Gemeinde) ─────────────────────────────────

function gemeindeDaten(k) {
  return gemeindeAbschluss({ buchungen: S.buchungen.filter(b => b.konto === k.id), kategorien: S.kategorien, anfang: anfangsbestaende()[k.id] || 0 });
}
/** Zwei Spalten nebeneinander wie im Formular: Einnahmen links, Ausgaben rechts */
function gemeindeZeilen(g, cls = '') {
  const n = Math.max(g.einnahmen.length, g.ausgaben.length);
  const cell = x => x ? `<td>${esc(x.vp)}</td><td>${esc(x.name)}</td><td class="r">${fmt(x.betrag)}</td>` : '<td></td><td></td><td></td>';
  let html = '';
  for (let i = 0; i < n; i++) html += `<tr class="${cls}">${cell(g.einnahmen[i])}${cell(g.ausgaben[i])}</tr>`;
  return html;
}
function gemeindeTabelle(k) {
  const g = gemeindeDaten(k);
  return `<h3>Feuerwehr-Rechnungsabschluss für die Gemeinde (${esc(k.name)})</h3>
    <div class="toolbar"><button class="btn" data-gde="${esc(k.id)}">🏛 Rechnungsabschluss drucken</button><button class="btn" data-gdecsv="${esc(k.id)}">⬇ CSV</button></div>
    ${g.ohne.length ? `<div class="warnbox">⚠ ${g.ohne.length} Buchung(steil)e(n) haben keinen Voranschlagsposten und fehlen im Gemeinde-Abschluss
      (${g.ohne.slice(0, 5).map(p => `${deDate(p.buchung.datum)} ${fmt(p.betrag)}`).join(', ')}${g.ohne.length > 5 ? ' …' : ''}). Bitte mit einer V-P-Kategorie kontieren.</div>` : ''}
    <div class="tablewrap"><table class="t"><thead><tr><th>V-P</th><th>Einnahmen</th><th class="r">Euro</th><th>V-P</th><th>Ausgaben</th><th class="r">Euro</th></tr></thead><tbody>
      ${gemeindeZeilen(g)}
      <tr class="sum"><td colspan="2">Summe der Einnahmen</td><td class="r">${fmt(g.summeE)}</td><td colspan="2">Summe der Ausgaben</td><td class="r">${fmt(g.summeA)}</td></tr>
      <tr><td colspan="2">Kassastand 01.01.${S.jahr}</td><td class="r">${fmt(g.anfang)}</td><td colspan="2">Kassastand 01.01.${S.jahr + 1}</td><td class="r"><b>${fmt(g.ende)}</b></td></tr>
    </tbody></table></div>`;
}
function druckGemeinde(k) {
  const g = gemeindeDaten(k);
  const A = S.allgemein;
  // kompakt, damit der Abschluss samt Unterschriften auf eine A4-Seite passt
  printOut(`<div class="gde-seite"><div style="font-size:10.5pt;line-height:1.5">Freiwillige Feuerwehr&nbsp;&nbsp;&nbsp;<b>${esc(A.ffName.toUpperCase())}</b><br>
      Gemeinde&nbsp;&nbsp;&nbsp;<b>${esc(A.gemeinde.toUpperCase())}</b></div>
    <h1 style="text-align:center;margin-top:10pt">FEUERWEHR-RECHNUNGSABSCHLUSS</h1>
    <p style="text-align:center;margin:0 0 8pt">für das Finanzjahr ${S.jahr}</p>
    <table class="gde"><thead><tr><th colspan="3">Einnahmen</th><th colspan="3">Ausgaben</th></tr>
      <tr><th>V-P</th><th>Gegenstand</th><th class="r">Euro</th><th>V-P</th><th>Gegenstand</th><th class="r">Euro</th></tr></thead><tbody>
      ${gemeindeZeilen(g)}
      <tr class="sum"><td colspan="2">Summe der Einnahmen</td><td class="r">${fmt(g.summeE)}</td><td colspan="2">Summe der Ausgaben</td><td class="r">${fmt(g.summeA)}</td></tr>
      <tr><td colspan="2">Kassastand 01.01.${S.jahr}</td><td class="r">${fmt(g.anfang)}</td><td colspan="2">Kassastand 01.01.${S.jahr + 1}</td><td class="r"><b>${fmt(g.ende)}</b></td></tr>
    </tbody></table>
    ${g.ohne.length ? `<p><b>Achtung: ${g.ohne.length} Buchung(en) ohne Voranschlagsposten – Abschluss unvollständig.</b></p>` : ''}
    <p style="margin-top:14pt">${esc(A.ort)}, am ____________________</p>
    ${sig(['Rechnungsprüfer', 'Kassier'])}${sig(['Rechnungsprüfer', 'Feuerwehrkommandant'])}</div>`);
}
function csvGemeinde(k) {
  const g = gemeindeDaten(k);
  const rows = [[`Feuerwehr-Rechnungsabschluss ${S.jahr} – FF ${S.allgemein.ffName}`], [], ['V-P', 'Einnahmen', 'Euro', 'V-P', 'Ausgaben', 'Euro']];
  for (let i = 0; i < Math.max(g.einnahmen.length, g.ausgaben.length); i++) {
    const e = g.einnahmen[i], a = g.ausgaben[i];
    rows.push([e?.vp || '', e?.name || '', e ? fmt(e.betrag) : '', a?.vp || '', a?.name || '', a ? fmt(a.betrag) : '']);
  }
  rows.push(['', 'Summe der Einnahmen', fmt(g.summeE), '', 'Summe der Ausgaben', fmt(g.summeA)]);
  rows.push(['', `Kassastand 01.01.${S.jahr}`, fmt(g.anfang), '', `Kassastand 01.01.${S.jahr + 1}`, fmt(g.ende)]);
  download(`Rechnungsabschluss_${k.name}_${S.jahr}.csv`, toCsv(rows));
}

/** Kassabuch eines Kontos wie in der bisherigen Excel: Nr., Datum, Bezeichnung, Betrag, Kontierung, Saldo */
function druckKassabuch(kontoId) {
  const k = kontoById(kontoId);
  const list = S.buchungen.filter(b => b.konto === kontoId).sort(chronoSort);
  let saldo = anfangsbestaende()[kontoId] || 0;
  let se = 0, sa = 0;
  const rows = list.map(b => {
    saldo += b.betrag;
    if (b.betrag >= 0) se += b.betrag; else sa -= b.betrag;
    const { partner, zweck } = splitBankText(b.text);
    const kont = parts(b).map(p => katById(p.kategorie)?.nr || '?').join(' / ');
    return `<tr><td class="r">${S.belegNr.get(b.id) || ''}</td><td>${deDate(b.datum)}</td><td>${esc([partner, zweck].filter(Boolean).join(' – ') || b.text)}</td>
      <td class="r">${b.betrag >= 0 ? fmt(b.betrag) : ''}</td><td class="r">${b.betrag < 0 ? fmt(-b.betrag) : ''}</td><td>${esc(kont)}</td><td class="r">${fmt(saldo)}</td></tr>`;
  }).join('');
  printOut(`<h1>Kassabuch ${esc(k.name)} ${S.jahr}</h1>
    <p class="meta">Freiwillige Feuerwehr ${esc(S.allgemein.ffName)}${k.iban ? ' · ' + esc(k.iban) : ''} · ${list.length} Buchungen</p>
    <table><thead><tr><th class="r">Nr.</th><th>Datum</th><th>Bezeichnung</th><th class="r">Einnahme</th><th class="r">Ausgabe</th><th>Kontierung</th><th class="r">Saldo</th></tr></thead><tbody>
      <tr><td></td><td>01.01.${S.jahr}</td><td>Anfangsbestand</td><td></td><td></td><td></td><td class="r">${fmt(anfangsbestaende()[kontoId] || 0)}</td></tr>
      ${rows}
      <tr class="sum"><td colspan="3">Summe</td><td class="r">${fmt(se)}</td><td class="r">${fmt(sa)}</td><td></td><td class="r">${fmt(saldo)}</td></tr>
    </tbody></table>${sig(['Kassier', 'Rechnungsprüfer', 'Rechnungsprüfer'])}`);
}

/**
 * Kassabuch wie die bisherige Excel („final_Kassabuch“): Einnahmen und Ausgaben je eine Seite,
 * gerahmte Tabelle Datum | Bezeichnung | Betrag, darunter Kontostand-Rechnung und Kassaprüfer.
 * Die kürzere Liste kommt zuerst, darunter der Abschluss; eine Zeile je Buchung (Text gekürzt).
 * Die Schrift wird so gewählt, dass jede Liste auf eine A4-Seite passt (mindestens 6 pt).
 */
function druckKassabuchGetrennt(kontoId) {
  const k = kontoById(kontoId);
  const J = S.jahr;
  const list = S.buchungen.filter(b => b.konto === kontoId).sort(chronoSort);
  const anfang = anfangsbestaende()[kontoId] || 0;
  const ein = list.filter(b => b.betrag >= 0), aus = list.filter(b => b.betrag < 0);
  const se = ein.reduce((x, b) => x + b.betrag, 0), sa = aus.reduce((x, b) => x + b.betrag, 0);   // sa negativ
  const euro = c => `${c < 0 ? '-' : ''}€ ${fmt(Math.abs(c))}`;
  // Platz für die Zeilen in pt: A4 minus Rand und Kopf; die erste Seite trägt zusätzlich Abschluss + Kassaprüfer
  const groesse = (n, platz) => Math.max(6, Math.min(9, (platz / Math.max(n, 1) - 2.4) / 1.2));
  const tabelle = (titel, summeTitel, l, sum, platz) => `<div class="kb-seite">
    <table class="kb-excel" style="font-size:${groesse(l.length, platz).toFixed(1)}pt">
      <colgroup><col style="width:6.2em"><col><col style="width:7.5em"></colgroup>
      <thead><tr><th colspan="3" class="kb-titel">${titel} ${J}</th></tr>
        <tr><th>Datum</th><th>Bezeichnung</th><th class="r">Betrag</th></tr></thead>
      <tbody>${l.map(b => {
        const { partner, zweck } = splitBankText(b.text);
        const text = [partner, zweck].filter(Boolean).join(' ') || b.text;
        return `<tr><td class="r">${deDate(b.datum)}</td><td class="eng">${esc(text)}</td><td class="r">${euro(b.betrag)}</td></tr>`;
      }).join('')}
        <tr class="sum"><td colspan="2">${summeTitel} ${J}</td><td class="r">${euro(sum)}</td></tr></tbody>
    </table>`;
  const abschluss = `<table class="kb-stand"><tbody>
      <tr><td>Kontostand per 31.12.${J - 1}</td><td class="r">${euro(anfang)}</td></tr>
      <tr><td>Gesamteinnahmen ${J}</td><td class="r">${euro(se)}</td></tr>
      <tr class="strich"><td>Summe</td><td class="r">${euro(anfang + se)}</td></tr>
      <tr><td>Gesamtausgaben ${J}</td><td class="r">${euro(sa)}</td></tr>
      <tr class="strich fett"><td>Kontostand per 31.12.${J}</td><td class="r">${euro(anfang + se + sa)}</td></tr>
    </tbody></table>
    <div class="kb-pruefung">
      <p>Kassa wurde geprüft und für ______________________________________ befunden</p>
      <p>Kassaprüfer: ____________________________ – geprüft am __________________</p>
      <p>Kassaprüfer: ____________________________ – geprüft am __________________</p>
    </div>`;
  const E = l => tabelle('Einnahmen', 'Gesamteinnahmen', ein, se, l), A = l => tabelle('Ausgaben', 'Gesamtausgaben', aus, sa, l);
  const html = aus.length <= ein.length
    ? A(480) + abschluss + '</div>' + E(700) + '</div>'
    : E(480) + abschluss + '</div>' + A(700) + '</div>';
  printOut(`<p class="meta kb-kopf">Kassabuch ${esc(k.name)} ${J} · Freiwillige Feuerwehr ${esc(S.allgemein.ffName)}${k.iban ? ' · ' + esc(k.iban) : ''}</p>` + html);
}

function veranstaltungsTabelle() {
  if (!S.veranstaltungen.length) return '<p class="muted">Keine Veranstaltungen.</p>';
  let se = 0, sa = 0;
  const rows = S.veranstaltungen.map(v => {
    const a = abrechnungVon(v);
    se += a.einnahmen; sa += a.ausgaben;
    return `<tr><td>${esc(v.name)}</td><td class="nowrap">${deDate(v.von)}</td><td class="r">${fmt(a.einnahmen)}</td><td class="r">${fmt(a.ausgaben)}</td><td class="r">${fmt(a.ergebnis)}</td></tr>`;
  }).join('');
  return `<div class="tablewrap"><table class="t"><thead><tr><th>Veranstaltung</th><th>Datum</th><th class="r">Einnahmen</th><th class="r">Ausgaben</th><th class="r">Ergebnis</th></tr></thead>
    <tbody>${rows}<tr class="sum"><td colspan="2">Summe Veranstaltungen</td><td class="r">${fmt(se)}</td><td class="r">${fmt(sa)}</td><td class="r">${fmt(se - sa)}</td></tr></tbody></table></div>
    <p class="muted small">Brutto-Werte aus Festkassabuch und zugeordneten Bankbuchungen. In der Kategorien-Übersicht oben steht die Festkassa nur mit dem Betrag, der tatsächlich auf die Bank gekommen ist.</p>`;
}

function exportAbschluss(r) {
  const K = S.konten;
  const rows = [[`Jahresabschluss ${S.jahr} – FF Pichl`], [], ['', '', ...K.map(k => k.name), 'Gesamt']];
  const line = (a, b, f) => rows.push([a, b, ...K.map(k => fmt(f(k.id))), fmt(K.reduce((s, k) => s + f(k.id), 0))]);
  line('', 'Anfangsbestand', id => r.proKonto[id].anfang);
  line('', 'Einnahmen', id => r.proKonto[id].einnahmen);
  line('', 'Ausgaben', id => r.proKonto[id].ausgaben);
  line('', 'Umbuchungen', id => r.proKonto[id].umbuchungen);
  line('', 'Endbestand', id => r.proKonto[id].ende);
  for (const [t, list, sum] of [['Einnahmen', r.einnahmen, r.summeEinnahmen], ['Ausgaben', r.ausgaben, r.summeAusgaben], ['Umbuchungen', r.umbuchungen, r.summeUmbuchungen]]) {
    if (!list.length) continue;
    rows.push([], [t]);
    list.forEach(x => rows.push([x.nr, x.name, ...K.map(k => fmt(x.werte[k.id] || 0)), fmt(x.summe)]));
    rows.push(['', 'Summe ' + t, ...K.map(k => fmt(sum.werte[k.id])), fmt(sum.summe)]);
  }
  rows.push([], ['Veranstaltungen', '', 'Einnahmen', 'Ausgaben', 'Ergebnis']);
  S.veranstaltungen.forEach(v => { const a = abrechnungVon(v); rows.push([deDate(v.von), v.name, fmt(a.einnahmen), fmt(a.ausgaben), fmt(a.ergebnis)]); });
  download(`Jahresabschluss_${S.jahr}.csv`, toCsv(rows));
}

// ── Sponsoring / Transparente ────────────────────────────────────────────────

const RECHNUNG_TEXT = 'Für die Transparentwerbung bei unserem {fest} am {datum} erlauben wir uns, folgenden Betrag in Rechnung zu stellen:';
const DANK_TEXT = 'Sehr geehrte Damen und Herren,\n\nherzlichen Dank für Ihre Unterstützung beim {fest}! Mit Ihrer Transparentwerbung über {betrag} helfen Sie uns, '
  + 'Ausrüstung und Ausbildung unserer Feuerwehr zu finanzieren – und damit die Sicherheit in unserer Gemeinde.\n\n'
  + 'Wir freuen uns, Sie auch beim nächsten Fest wieder bei uns begrüßen zu dürfen.';

/** alle Bankbuchungs-IDs, die einem Sponsor zugeordnet sind */
function vergebeneZahlungen() {
  return new Set(Object.values(S.sponsoring).flat().map(e => e.buchungId).filter(Boolean));
}
/** zusätzlich: Bankbuchungen, die der Bankabgleich dieses Festes schon einer Position zuordnet (auch unter anderem Namen) */
function belegteZahlungen(v) {
  const ids = vergebeneZahlungen();
  for (const z of bankAbgleich(eigenePosten(v), S.buchungen, v).zeilen) for (const b of z.buchungen) ids.add(b.id);
  return ids;
}
/** Festkassabuch-Positionen, die fest mit dieser Bankbuchung verknüpft sind („+ als Position“) */
function postenZuBuchung(bid) {
  if (!bid) return [];
  const out = [];
  for (const v of S.veranstaltungen) {
    const fest = (S.posten[v.id] || []).filter(p => p.buchungId === bid);
    // ältere Positionen ohne feste Verknüpfung: über den Abgleich mit der Bank gefunden
    const abg = fest.length ? [] : bankAbgleich(eigenePosten(v), S.buchungen, v).zeilen
      .filter(z => !z.posten.sponsor && !z.posten.bank && z.buchungen.some(x => x.id === bid)).map(z => z.posten);
    for (const p of [...fest, ...abg]) out.push({ v, p });
  }
  return out;
}
function sponsorZuBuchung(bid) {
  for (const v of S.veranstaltungen) { const e = (S.sponsoring[v.id] || []).find(x => x.buchungId === bid); if (e) return { v, e }; }
  return null;
}
const festDatum = v => `${deDate(v.von)}${v.bis && v.bis !== v.von ? '–' + deDate(v.bis) : ''}`;
const spRef = (v, id) => doc(db, 'veranstaltungen', v.id, 'sponsoring', id);

function sponsorKurz(v) {
  const l = S.sponsoring[v.id] || [];
  const sum = f => l.filter(f).reduce((a, e) => a + (e.betrag || 0), 0);
  return `<div class="card"><div class="toolbar"><h2 style="margin:0;flex:1">Sponsoren / Transparente</h2><button class="btn" id="zuSponsoren">🤝 Sponsoren verwalten →</button></div>
    <p class="muted small" style="margin:0">${l.length ? `${l.length} Sponsoren · bezahlt ${eur(sum(e => e.status === 'bezahlt'))} (stehen im Festkassabuch)${sum(e => e.status !== 'bezahlt') ? ` · <b class="minus">offen ${eur(sum(e => e.status !== 'bezahlt'))}</b>` : ''}`
      : 'Noch keine Sponsoren – im Reiter „Sponsoren“ erfassen oder aus CSV/Excel importieren.'}</p></div>`;
}

function viewSponsoren() {
  const feste = S.veranstaltungen;
  if (!feste.length) {
    $('#view').innerHTML = `<div class="card"><h2>Sponsoren ${S.jahr}</h2><p class="muted">Sponsoren gehören zu einem Fest. Bitte zuerst unter „Festkassa“ eine Veranstaltung für ${S.jahr} anlegen.</p>
      ${canBook() && !locked() ? '<button class="btn primary" id="spZuFest">Zur Festkassa</button>' : ''}</div>`;
    $('#spZuFest')?.addEventListener('click', () => goTab('festkassa'));
    return;
  }
  if (!feste.some(v => v.id === S.spFest)) {
    // Standard: das letzte Fest mit Sponsoren, sonst das letzte Fest
    S.spFest = ([...feste].reverse().find(v => (S.sponsoring[v.id] || []).length) || feste.at(-1)).id;
  }
  const v = verById(S.spFest);
  const sum = (l, f) => l.filter(f).reduce((a, e) => a + (e.betrag || 0), 0);
  $('#view').innerHTML = `<div class="card"><h2>Sponsoren ${S.jahr}</h2>
      <div class="tablewrap"><table class="t karten"><thead><tr><th>Fest</th><th class="r">Sponsoren</th><th class="r">gesamt</th><th class="r">bezahlt</th><th class="r">offen</th></tr></thead><tbody>
      ${feste.map(f => { const l = S.sponsoring[f.id] || []; return `<tr class="click ${f.id === v.id ? 'sel' : ''}" data-spfest="${esc(f.id)}">
        <td class="k-b">${esc(f.name)} <span class="muted small">${festDatum(f)}</span></td><td class="r k-zeile">${l.length} Sponsoren</td>
        <td class="r k-c">${fmt(sum(l, () => true))}</td><td class="r k-zeile">bezahlt ${fmt(sum(l, e => e.status === 'bezahlt'))}</td>
        <td class="r k-zeile ${sum(l, e => e.status !== 'bezahlt') ? 'minus' : ''}">offen ${fmt(sum(l, e => e.status !== 'bezahlt'))}</td></tr>`; }).join('')}
      </tbody></table></div></div>
    ${sponsorKarte(v)}`;
  $$('#view [data-spfest]').forEach(tr => tr.addEventListener('click', () => { S.spFest = tr.dataset.spfest; render(true); }));
  bindSponsoren(v);
}

function sponsorCsv(v) {
  const rows = [['Name', 'Zusatz', 'Straße', 'PLZ Ort', 'E-Mail', 'Leistung', 'Betrag', 'Zahlweg', 'Status', 'bezahlt am', 'Rechnung']];
  for (const e of S.sponsoring[v.id] || []) rows.push([e.name, e.zusatz || '', e.strasse || '', e.plzOrt || '', e.email || '', e.leistung || '', fmt(e.betrag),
    e.zahlweg === 'bar' ? 'bar' : 'Überweisung', e.status, deDate(e.bezahltAm), e.rechnungsNr || '']);
  download(`Sponsoren_${v.name.replace(/[^\wäöüÄÖÜß-]+/g, '_')}.csv`, toCsv(rows));
}

function sponsorImportDialog(v) {
  let X = null;
  const vorhanden = new Map((S.sponsoring[v.id] || []).map(e => [norm(e.name), e]));
  const zeichne = () => {
    if (!X?.res) { $('#siPrev').innerHTML = X ? '<div class="warnbox">In diesem Blatt wurden keine Sponsoren erkannt (Spalten Name und Betrag).</div>' : ''; return; }
    const z = X.res.zeilen;
    const neu = z.filter(r => !vorhanden.has(norm(r.name)));
    $('#siPrev').innerHTML = `<p>${X.res.kopf ? 'Kopfzeile erkannt.' : 'Ohne Kopfzeile gelesen (Name, Betrag, Zahlweg).'} <b>${z.length}</b> Zeilen ·
        <b>${neu.length}</b> neu · ${z.length - neu.length} schon vorhanden · Summe ${eur(z.reduce((a, r) => a + r.betrag, 0))} · ${z.filter(r => r.zahlweg === 'bar').length} bar</p>
      <div class="tablewrap" style="max-height:320px;overflow:auto"><table class="t"><thead><tr><th>Name</th><th>Anschrift</th><th class="r">Betrag</th><th>Zahlweg</th><th></th></tr></thead><tbody>
      ${z.map(r => `<tr class="${vorhanden.has(norm(r.name)) ? 'muted' : ''}"><td>${esc(r.name)}${r.zusatz ? `<div class="small muted">${esc(r.zusatz)}</div>` : ''}</td>
        <td class="small">${esc([r.strasse, r.plzOrt, r.email].filter(Boolean).join(', '))}</td><td class="r">${fmt(r.betrag)}</td>
        <td class="small">${r.zahlweg === 'bar' ? 'bar' : 'Überweisung'}${r.bezahlt ? ' · bezahlt' : ''}</td>
        <td class="small">${vorhanden.has(norm(r.name)) ? 'schon vorhanden' : r.betrag ? '' : '⚠ Betrag 0'}</td></tr>`).join('')}</tbody></table></div>`;
  };
  const lesen = () => { X.res = sponsorTabelle(X.tables[$('#siSheet').value] || []); if (!X.res.zeilen.length) X.res = null; zeichne(); };
  modal(`Sponsoren für „${v.name}“ importieren`, `
    <p class="muted small">CSV oder Excel mit einer Zeile pro Sponsor. Spalten mit Überschrift (Name/Firma, Betrag, Zahlweg, Ansprechpartner, Straße, PLZ, Ort,
      E-Mail, Leistung, Status) werden erkannt, ebenso eine Liste ohne Überschrift mit Name, Betrag und Zahlweg („Überweisung“ / „bar …“).
      Nach dem Import werden <b>Überweisungen automatisch zugeordnet</b> (Rechnungsnummer bzw. Betrag + Name); unsichere Treffer stehen danach unter „⇄ Zahlungen zuordnen“.</p>
    <div class="row"><label>Datei<input type="file" id="siFile" accept=".csv,.txt,.xlsx,.xls,.ods"></label><label>Blatt<select id="siSheet"></select></label>
      <button type="button" class="btn small" id="siVorlage" style="flex:0 0 auto">⬇ Vorlage</button></div>
    <label class="check" style="margin-top:8px"><input type="checkbox" id="siBar" checked> Barzahler als bezahlt übernehmen (Geld kam beim Fest in die Festkassa)</label>
    <div id="siPrev" style="margin-top:10px"></div>`, {
    wide: true, ok: 'Importieren',
    onOpen: () => {
      $('#siVorlage').addEventListener('click', () => download('Sponsoren_Vorlage.csv', toCsv([
        ['Name', 'Ansprechpartner', 'Straße', 'PLZ', 'Ort', 'E-Mail', 'Betrag', 'Zahlweg'],
        ['Muster Bau GmbH', 'Frau Muster', 'Hauptstraße 5', '4849', 'Puchkirchen', 'office@muster.at', '100,00', 'Überweisung'],
        ['Bäckerei Beispiel', '', '', '', '', '', '50,00', 'bar']])));
      $('#siFile').addEventListener('change', async e => {
        const f = e.target.files[0];
        if (!f) return;
        try {
          let tables;
          if (/\.(csv|txt)$/i.test(f.name)) tables = { [f.name]: parseCsv(decodeText(await f.arrayBuffer())) };
          else {
            if (!window.XLSX) { toast('Excel-Bibliothek nicht geladen – bitte Seite neu laden.', true); return; }
            const wb = window.XLSX.read(await f.arrayBuffer(), { type: 'array' });
            tables = Object.fromEntries(wb.SheetNames.map(n => [n, window.XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: '' })]));
          }
          const namen = Object.keys(tables);
          // Blatt vorschlagen: Name nach Sponsor/Transparent, sonst eines mit Kopfzeile, sonst das erste mit Sponsoren
          const passend = namen.find(n => /sponsor|transparent|werbung/i.test(n) && sponsorTabelle(tables[n]).zeilen.length)
            || namen.find(n => sponsorTabelle(tables[n]).kopf) || namen.find(n => sponsorTabelle(tables[n]).zeilen.length) || namen[0];
          X = { tables, datei: f.name };
          $('#siSheet').innerHTML = namen.map(n => `<option ${n === passend ? 'selected' : ''}>${esc(n)}</option>`).join('');
          lesen();
        } catch (err) { fail(err); }
      });
      $('#siSheet').addEventListener('change', lesen);
    },
    onOk: async () => {
      const neu = (X?.res?.zeilen || []).filter(r => !vorhanden.has(norm(r.name)));
      if (!neu.length) { toast('Keine neuen Sponsoren zum Importieren.', true); return false; }
      const barBezahlt = $('#siBar').checked;
      const eintraege = neu.map(r => ({
        id: doc(collection(db, 'veranstaltungen', v.id, 'sponsoring')).id,
        name: r.name, zusatz: r.zusatz, strasse: r.strasse, plzOrt: r.plzOrt, email: r.email,
        leistung: r.leistung || `Transparentwerbung ${v.name}`, betrag: r.betrag, zahlweg: r.zahlweg,
        status: r.bezahlt || (r.zahlweg === 'bar' && barBezahlt) ? 'bezahlt' : 'offen',
        bezahltAm: r.bezahlt || (r.zahlweg === 'bar' && barBezahlt) ? (v.bis || v.von || today()) : '',
        buchungId: '', rechnungsNr: '',
      }));
      // gleich die Überweisungen zuordnen (nur sichere Treffer)
      const treffer = sponsorZahlungen(eintraege, S.buchungen, belegteZahlungen(v)).filter(m => m.sicher);
      for (const m of treffer) Object.assign(m.eintrag, { status: 'bezahlt', bezahltAm: m.buchung.datum, buchungId: m.buchung.id });
      for (let i = 0; i < eintraege.length; i += 200) {
        const batch = writeBatch(db);
        for (const { id, ...e } of eintraege.slice(i, i + 200)) batch.set(spRef(v, id), { ...e, erfasstAm: serverTimestamp(), erfasstVon: S.uid });
        if (i === 0) logTo(batch, 'sponsoring', `${v.name}: ${eintraege.length} Sponsoren aus ${X.datei} importiert, ${treffer.length} Zahlungen zugeordnet`);
        await batch.commit();
      }
      const offen = eintraege.filter(e => e.status !== 'bezahlt').length;
      toast(`${eintraege.length} Sponsoren importiert · ${treffer.length} Überweisungen zugeordnet${offen ? ` · ${offen} noch offen` : ''}.`);
    },
  });
}

// Sortierung der Sponsorenliste (Auswahl bleibt während der Sitzung erhalten)
const deCmp = (x, y) => String(x || '').localeCompare(String(y || ''), 'de', { numeric: true, sensitivity: 'base' });
const SP_SORT = {
  'name': { name: 'Name A–Z', f: (a, b) => deCmp(a.name, b.name) },
  'name-': { name: 'Name Z–A', f: (a, b) => deCmp(b.name, a.name) },
  'status': { name: 'Status: offen zuerst', f: (a, b) => (a.status === 'bezahlt') - (b.status === 'bezahlt') || deCmp(a.name, b.name) },
  'status-': { name: 'Status: bezahlt zuerst', f: (a, b) => (b.status === 'bezahlt') - (a.status === 'bezahlt') || deCmp(b.bezahltAm, a.bezahltAm) || deCmp(a.name, b.name) },
  'betrag-': { name: 'Betrag: höchster zuerst', f: (a, b) => (b.betrag || 0) - (a.betrag || 0) || deCmp(a.name, b.name) },
  'betrag': { name: 'Betrag: niedrigster zuerst', f: (a, b) => (a.betrag || 0) - (b.betrag || 0) || deCmp(a.name, b.name) },
  'zahlweg': { name: 'Zahlweg: Überweisung zuerst', f: (a, b) => (a.zahlweg === 'bar') - (b.zahlweg === 'bar') || deCmp(a.name, b.name) },
  'zahlweg-': { name: 'Zahlweg: bar zuerst', f: (a, b) => (b.zahlweg === 'bar') - (a.zahlweg === 'bar') || deCmp(a.name, b.name) },
  'rechnung': { name: 'Rechnungsnummer', f: (a, b) => (!a.rechnungsNr) - (!b.rechnungsNr) || deCmp(a.rechnungsNr, b.rechnungsNr) || deCmp(a.name, b.name) },
  'rechnung-': { name: 'Rechnungsnummer absteigend', f: (a, b) => (!a.rechnungsNr) - (!b.rechnungsNr) || deCmp(b.rechnungsNr, a.rechnungsNr) || deCmp(a.name, b.name) },
  'bezahlt-': { name: 'Bezahlt am: neueste zuerst', f: (a, b) => (!a.bezahltAm) - (!b.bezahltAm) || deCmp(b.bezahltAm, a.bezahltAm) || deCmp(a.name, b.name) },
};
const spSortKey = () => (SP_SORT[S.spSort] ? S.spSort : 'name');
const spSortiert = liste => [...liste].sort(SP_SORT[spSortKey()].f);
/** Spaltenkopf zum Anklicken (▲/▼ zeigt die aktuelle Sortierung) */
const spTh = (k, label, cls = '') => {
  const akt = spSortKey(), pfeil = akt === k ? ' ▲' : akt === k + '-' ? ' ▼' : '';
  return `<th class="${cls} sortierbar" data-spsort="${k}" title="Sortieren">${label}${pfeil}</th>`;
};

function sponsorKarte(v) {
  const liste = S.sponsoring[v.id] || [];
  const kassier = canBook() && !locked();
  const edit = kassier || (canFest() && v.status === 'offen' && !locked());
  const summe = f => liste.filter(f).reduce((a, e) => a + (e.betrag || 0), 0);
  const belegt = belegteZahlungen(v);
  const zahlungen = sponsorZahlungen(liste, S.buchungen, belegt);
  const kand = offeneEingaenge(v);
  const transparentPosten = (S.posten[v.id] || []).filter(istTransparentPosten);
  const tpAbgleich = transparentAbgleich(transparentPosten, S.sponsoring[v.id] || []);
  const tpDoppelt = tpAbgleich.filter(x => x.sponsor).length;
  const mitRe = liste.some(e => e.rechnungsNr);
  return `<div class="card"><div class="toolbar"><h2 style="margin:0;flex:1">${esc(v.name)} <span class="muted" style="font-weight:400">${festDatum(v)}</span></h2>
      ${edit ? `<button class="btn primary" id="spNeu">+ Sponsor</button>` : ''}
      ${kassier && zahlungen.length ? `<button class="btn" id="spZahl">⇄ ${zahlungen.length} Zahlung(en) zuordnen</button>` : ''}
      ${kassier && kand.length ? `<button class="btn" id="spKand" title="Zahlungseingänge, die noch keinem Sponsor gehören: bestehendem Sponsor zuordnen oder neu anlegen">🔗 ${kand.length} weitere Überweisungen</button>` : ''}
      ${edit ? `<button class="btn" id="spImport">⬆ CSV/Excel importieren</button><button class="btn" id="spVorjahr">⧉ Aus anderem Fest übernehmen</button>` : ''}
      ${liste.length ? `<button class="btn" id="spCsv">⬇ CSV</button>` : ''}
      ${liste.length && kassier ? `<button class="btn" id="spRe">🖨 Rechnungen</button>` : ''}${liste.length ? `<button class="btn" id="spDank">🖨 Dankesschreiben</button>` : ''}
    </div>
    <p class="muted small">${liste.length} Sponsoren · gesamt ${eur(summe(() => true))} · bezahlt ${eur(summe(e => e.status === 'bezahlt'))}${summe(e => e.status !== 'bezahlt') ? ` · <b class="minus">offen ${eur(summe(e => e.status !== 'bezahlt'))}</b>` : ''}.
      Bezahlte Sponsoren stehen automatisch im Festkassabuch (Bereich „Transparente“). Zahlungen werden über die Rechnungsnummer oder Betrag und Namen erkannt.</p>
    ${transparentPosten.length && edit ? `<div class="warnbox">Im Festkassabuch stehen zusätzlich ${transparentPosten.length} eingetragene Transparent-/Sponsor-Positionen
      (${eur(transparentPosten.reduce((a, p) => a + p.betrag, 0))})${tpDoppelt ? `, davon <b>${tpDoppelt} doppelt</b> – die gibt es auch als Sponsor` : ''}.
      <button class="btn small" id="spAusPosten">${liste.length ? 'Abgleichen' : 'In Sponsoren umwandeln'}</button>
      ${liste.length ? '– doppelte Positionen werden entfernt, die übrigen als Sponsoren angelegt.' : '– sonst zählen sie doppelt, sobald Sponsoren erfasst sind.'}</div>` : ''}
    ${liste.length ? `<div class="toolbar" style="margin:4px 0"><label style="margin:0">Sortieren<select id="spSort">
        ${Object.entries(SP_SORT).map(([k, x]) => `<option value="${k}" ${k === spSortKey() ? 'selected' : ''}>${x.name}</option>`).join('')}</select></label></div>
      <div class="tablewrap"><table class="t karten"><thead><tr>${mitRe ? spTh('rechnung', 'Rechnung') : ''}${spTh('name', 'Sponsor')}${spTh('zahlweg', 'Zahlweg')}${spTh('status', 'Status')}${spTh('betrag', 'Betrag', 'r')}</tr></thead><tbody>
      ${spSortiert(liste).map(e => `<tr class="click" data-sp="${esc(e.id)}">${mitRe ? `<td class="small k-a muted">${esc(e.rechnungsNr || '–')}</td>` : ''}
        <td class="k-b">${esc(e.name)}${e.belege?.length ? ` <span class="chip">📷 ${e.belege.length}</span>` : ''}${e.dankGedruckt ? ' <span class="chip">✉ Dank</span>' : ''}</td>
        <td class="small k-zeile">${e.zahlweg === 'bar' ? 'bar' : 'Überweisung'}</td>
        <td class="small k-zeile">${e.status === 'bezahlt' ? `<span class="chip ok">bezahlt ${deDate(e.bezahltAm)}${e.buchungId ? ' 🏦' : ''}</span>` : '<span class="chip warn">offen</span>'}</td>
        <td class="r k-c">${fmt(e.betrag)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">Noch keine Sponsoren erfasst.</p>'}
  </div>`;
}

function bindSponsoren(v) {
  $('#spSort')?.addEventListener('change', e => { S.spSort = e.target.value; render(true); });
  $$('#view [data-spsort]').forEach(th => th.addEventListener('click', () => {
    // erster Klick: Name/Status/Zahlweg/Rechnung aufsteigend, Betrag höchster zuerst; nochmal klicken → umgekehrt
    const k = th.dataset.spsort, erst = k === 'betrag' ? 'betrag-' : k, zweit = erst === k ? k + '-' : k;
    S.spSort = spSortKey() === erst ? zweit : erst;
    render(true);
  }));
  $('#spNeu')?.addEventListener('click', () => sponsorDialog(v, null));
  $$('#view [data-sp]').forEach(tr => tr.addEventListener('click', () => sponsorDialog(v, (S.sponsoring[v.id] || []).find(e => e.id === tr.dataset.sp))));
  $('#spZahl')?.addEventListener('click', () => zahlungenDialog(v));
  $('#spKand')?.addEventListener('click', () => kandidatenDialog(v));
  $('#spVorjahr')?.addEventListener('click', () => vorjahrDialog(v));
  $('#spImport')?.addEventListener('click', () => sponsorImportDialog(v));
  $('#spCsv')?.addEventListener('click', () => sponsorCsv(v));
  $('#spRe')?.addEventListener('click', () => auswahlDruck(v, 'rechnung'));
  $('#spDank')?.addEventListener('click', () => auswahlDruck(v, 'dank'));
  $('#spAusPosten')?.addEventListener('click', async () => {
    const abg = transparentAbgleich((S.posten[v.id] || []).filter(istTransparentPosten), S.sponsoring[v.id] || []);
    const doppelt = abg.filter(x => x.sponsor), rest = abg.filter(x => !x.sponsor);
    if (!await confirmDlg('Transparent-Positionen abgleichen', `
      ${doppelt.length ? `<p><b>${doppelt.length}</b> Positionen gibt es schon als Sponsor – sie werden aus dem Festkassabuch-Eintrag entfernt
        (der Sponsor bleibt und zählt einmal). Offene Sponsoren werden dabei auf „bezahlt“ gesetzt, Zahlweg wie im Festkassabuch – Überweisungen mit der Bankbuchung verknüpft.</p>
        <div class="tablewrap" style="max-height:220px;overflow:auto"><table class="t"><tbody>${doppelt.map(x => `<tr><td class="small">${esc(x.posten.text)}</td><td class="r small">${fmt(x.posten.betrag)}</td>
          <td class="small">→ ${esc(x.sponsor.name)} (${fmt(x.sponsor.betrag)}, ${x.sponsor.status})</td></tr>`).join('')}</tbody></table></div>` : ''}
      ${rest.length ? `<p><b>${rest.length}</b> Positionen werden als neue (bezahlte) Sponsoren angelegt; Überweisungen werden – wo möglich – gleich der Bankbuchung zugeordnet.</p>` : ''}
      <p class="muted small">Das Ergebnis zählt danach jeden Sponsor genau einmal.</p>`, 'Abgleichen')) return;
    const neu = rest.map(({ posten: p }) => ({ p, id: doc(collection(db, 'x')).id, e: { name: p.text || 'Sponsor', betrag: p.betrag, zahlweg: p.zahlweg === 'ueberweisung' ? 'ueberweisung' : 'bar', status: 'offen', rechnungsNr: '' } }));
    // Positionen mit schon verknüpfter Bankbuchung behalten diese; für die übrigen sichere Treffer suchen
    const links = new Map(sponsorZahlungen(neu.filter(x => !x.p.buchungId).map(x => ({ ...x.e, id: x.id })), S.buchungen,
      new Set([...vergebeneZahlungen(), ...neu.map(x => x.p.buchungId).filter(Boolean)])).filter(m => m.sicher).map(m => [m.eintrag.id, m.buchung]));
    const batch = writeBatch(db);
    for (const { p, id, e } of neu) {
      const b = links.get(id);
      batch.set(spRef(v, id), { ...sponsorAusPosten(p, v, b), erfasstAm: serverTimestamp(), erfasstVon: S.uid });
      batch.delete(doc(db, 'veranstaltungen', v.id, 'posten', p.id));
    }
    // offene Sponsoren, die im Festkassabuch schon als eingenommen stehen: auf „bezahlt“ setzen (sonst fiele der Betrag weg),
    // Überweisungen dabei mit der Bankbuchung verknüpfen
    const vergeben = new Set([...vergebeneZahlungen(), ...links.values()].map(x => x.id || x));
    // anpassen: offene Sponsoren und solche, deren Zahlweg nicht zum Festkassabuch passt (z. B. Liste „bar“, Excel „Überweisung“)
    const anders = (p, e) => !e.buchungId && (e.zahlweg === 'bar') !== (p.zahlweg !== 'ueberweisung');
    const offenDoppelt = doppelt.filter(x => x.sponsor.status !== 'bezahlt' || anders(x.posten, x.sponsor));
    // Bankbuchung je Position aus dem Abgleich mit der Bank (Name und Betrag der Festkassabuch-Zeile) – nur sichere Treffer
    const zahl = new Map();
    const sicherZu = new Map(bankAbgleich(eigenePosten(v), S.buchungen, v).zeilen
      .filter(z => z.sicher && z.buchungen.length === 1).map(z => [z.posten.id, z.buchungen[0]]));
    for (const { posten: p, sponsor: e } of offenDoppelt) {
      const bu = p.zahlweg === 'ueberweisung' && ((p.buchungId && S.buchungen.find(x => x.id === p.buchungId)) || sicherZu.get(p.id));
      if (bu && !vergeben.has(bu.id)) { zahl.set(e.id, bu); vergeben.add(bu.id); }
    }
    for (const { posten: p, sponsor: e } of doppelt) {
      if (e.status !== 'bezahlt' || anders(p, e)) {
        const bu = zahl.get(e.id);
        batch.update(spRef(v, e.id), { status: 'bezahlt', zahlweg: p.zahlweg === 'ueberweisung' ? 'ueberweisung' : 'bar',
          bezahltAm: bu?.datum || p.datum || v.bis || v.von, betrag: p.betrag || e.betrag, buchungId: bu?.id || e.buchungId || '' });
      }
      // war die Position schon mit der Bankbuchung verknüpft, übernimmt der Sponsor die Verknüpfung (sonst zählte die Zahlung doppelt)
      if (p.buchungId && !e.buchungId && !zahl.has(e.id) && !(e.status !== 'bezahlt' || anders(p, e))) batch.update(spRef(v, e.id), { buchungId: p.buchungId });
      // Belege der Position zum Sponsor mitnehmen
      if (p.belege?.length) batch.update(spRef(v, e.id), { belege: [...(e.belege || []), ...p.belege.filter(x => !(e.belege || []).some(y => y.pfad === x.pfad))].slice(0, 30) });
      batch.delete(doc(db, 'veranstaltungen', v.id, 'posten', p.id));
    }
    logTo(batch, 'sponsoring', `${v.name}: Transparent-Positionen abgeglichen – ${doppelt.length} doppelte entfernt, ${neu.length} als Sponsoren angelegt (${links.size} Zahlungen zugeordnet)`);
    // Festkassabuch-Zeilen dürfen nur bei offener Veranstaltung entfernt werden:
    // eine abgeschlossene Veranstaltung dafür kurz öffnen und danach wieder abschließen
    const vRef = doc(db, 'veranstaltungen', v.id), warZu = v.status === 'abgeschlossen';
    try {
      if (warZu) await updateDoc(vRef, { status: 'offen' });
      await batch.commit();
      toast(`${doppelt.length} doppelte entfernt (${offenDoppelt.length} Sponsoren angepasst, ${zahl.size} mit Bankbuchung), ${neu.length} Sponsoren angelegt.`);
    } catch (err) { fail(err); }
    finally { if (warZu) await updateDoc(vRef, { status: 'abgeschlossen' }).catch(fail); }
  });
}

function sponsorDialog(v, e) {
  const neu = !e;
  const kassier = canBook() && !locked();
  const edit = kassier || (canFest() && v.status === 'offen' && !locked());
  const ro = edit ? '' : 'disabled';
  e = e || { name: '', zusatz: '', strasse: '', plzOrt: '', email: '', leistung: `Transparentwerbung ${v.name}`, betrag: 0, zahlweg: 'ueberweisung', status: 'offen' };
  const b = e.buchungId && S.buchungen.find(x => x.id === e.buchungId);
  const namen = [...new Set(Object.values(S.sponsoring).flat().map(x => x.name))];
  modal(neu ? 'Sponsor erfassen' : e.name, `
    <label>Name / Firma<input id="sName" value="${esc(e.name)}" maxlength="120" list="spNamen" required ${ro}></label>
    <datalist id="spNamen">${namen.map(n => `<option value="${esc(n)}">`).join('')}</datalist>
    <div class="row">
      <label>z. H. / Zusatz<input id="sZusatz" value="${esc(e.zusatz || '')}" maxlength="120" ${ro}></label>
      <label>E-Mail<input id="sMail" type="email" value="${esc(e.email || '')}" maxlength="120" ${ro}></label>
    </div>
    <div class="row">
      <label>Straße<input id="sStr" value="${esc(e.strasse || '')}" maxlength="120" ${ro}></label>
      <label>PLZ Ort<input id="sPlz" value="${esc(e.plzOrt || '')}" maxlength="120" ${ro}></label>
    </div>
    <label>Leistung<input id="sLeist" value="${esc(e.leistung || '')}" maxlength="200" ${ro}></label>
    <div class="row">
      <label>Betrag €<input id="sBetrag" class="num" inputmode="decimal" value="${e.betrag ? fmt(e.betrag) : ''}" ${ro}></label>
      <label>Zahlweg<select id="sZw" ${ro}><option value="ueberweisung" ${e.zahlweg !== 'bar' ? 'selected' : ''}>Überweisung (Rechnung)</option><option value="bar" ${e.zahlweg === 'bar' ? 'selected' : ''}>bar in Geldtasche</option></select></label>
      <label>Status<select id="sStatus" ${ro}><option value="offen" ${e.status !== 'bezahlt' ? 'selected' : ''}>offen</option><option value="bezahlt" ${e.status === 'bezahlt' ? 'selected' : ''}>bezahlt</option></select></label>
      <label style="flex:0 1 150px">bezahlt am<input id="sBez" type="date" value="${esc(e.bezahltAm || '')}" ${ro}></label>
    </div>
    ${e.rechnungsNr ? `<p class="small">Rechnung <b>${esc(e.rechnungsNr)}</b> vom ${deDate(e.rechnungsDatum)}</p>` : ''}
    ${b ? `<div class="okbox small">🏦 Bezahlt mit Bankbuchung ${deDate(b.datum)} ${fmt(b.betrag)} € (${esc(kontoById(b.konto)?.name || '')}): ${esc(splitBankText(b.text).partner || '')} – ${esc(splitBankText(b.text).zweck)}
      ${kassier ? ' <a href="#" id="sLoesen">Zuordnung lösen</a>' : ''}</div>` : ''}
    <label>Notiz<input id="sNotiz" value="${esc(e.notiz || '')}" maxlength="500" ${ro}></label>
    <div id="sFotos"></div>`, {
    wide: true, ok: 'Speichern', cancel: edit ? 'Abbrechen' : 'Schließen',
    extra: [
      ...(!neu && kassier ? [{ label: '🖨 Rechnung', onClick: async () => { await druckSponsoren(v, [e], 'rechnung'); return false; } }] : []),
      ...(!neu ? [
        { label: '🖨 Dankesschreiben', onClick: async () => { await druckSponsoren(v, [e], 'dank'); return false; } }] : []),
      ...(!neu && kassier ? [{ label: 'Löschen', cls: 'danger', onClick: async () => {
        if (!confirm(`Sponsor „${e.name}“ löschen?`)) return false;
        await deleteDoc(spRef(v, e.id)); await belegeLoeschen(e.belege);
        logTo(null, 'sponsoring', `${v.name}: Sponsor ${e.name} gelöscht`);
      } }] : []),
    ],
    onOk: edit ? async () => {
      const data = {
        name: $('#sName').value.trim(), zusatz: $('#sZusatz').value.trim(), email: $('#sMail').value.trim(),
        strasse: $('#sStr').value.trim(), plzOrt: $('#sPlz').value.trim(), leistung: $('#sLeist').value.trim(),
        betrag: Math.abs(parseAmount($('#sBetrag').value) || 0), zahlweg: $('#sZw').value, status: $('#sStatus').value,
        bezahltAm: $('#sBez').value || '', notiz: $('#sNotiz').value.trim(), belege: fotos.liste(),
      };
      if (!data.name) { toast('Bitte den Namen angeben.', true); return false; }
      if (data.status === 'bezahlt' && !data.bezahltAm) data.bezahltAm = data.zahlweg === 'bar' ? (v.bis || v.von || today()) : today();
      if (data.status !== 'bezahlt') { data.bezahltAm = ''; data.buchungId = ''; }
      if (neu) await setDoc(neuRef, { ...data, rechnungsNr: '', buchungId: '', erfasstAm: serverTimestamp(), erfasstVon: S.uid });
      else await updateDoc(spRef(v, e.id), { ...data, geaendertVon: S.uid });
      fotos.gespeichert();
      logTo(null, 'sponsoring', `${v.name}: ${data.name} ${fmt(data.betrag)} (${data.status})`);
    } : null,
    onOpen: () => {
      // bekannte Sponsoren: Anschrift aus früheren Einträgen übernehmen
      $('#sName').addEventListener('change', () => {
        const alt = Object.values(S.sponsoring).flat().find(x => x.name === $('#sName').value && x.id !== e.id);
        if (!alt) return;
        for (const [sel, f] of [['#sZusatz', 'zusatz'], ['#sMail', 'email'], ['#sStr', 'strasse'], ['#sPlz', 'plzOrt']]) if (!$(sel).value) $(sel).value = alt[f] || '';
        if (!$('#sBetrag').value && alt.betrag) $('#sBetrag').value = fmt(alt.betrag);
      });
      $('#sZw').addEventListener('change', () => { if ($('#sZw').value === 'bar' && neu) { $('#sStatus').value = 'bezahlt'; $('#sBez').value = v.bis || v.von || today(); } });
      $('#sLoesen')?.addEventListener('click', async ev => {
        ev.preventDefault();
        await updateDoc(spRef(v, e.id), { buchungId: '', status: 'offen', bezahltAm: '' }).catch(fail);
        $('#dlg').close();
      });
    },
  });
  const neuRef = neu ? doc(collection(db, 'veranstaltungen', v.id, 'sponsoring')) : null;
  const fotos = belegeBox('#sFotos', {
    basis: `belege/${v.jahr}/posten/${v.id}/sp_${neu ? neuRef.id : e.id}`, liste: e.belege, edit, titel: 'Fotos vom Transparent (für das Dankesschreiben)',
    speichern: neu ? null : liste => updateDoc(spRef(v, e.id), { belege: liste }),
  });
}

function zahlungenDialog(v) {
  const z = sponsorZahlungen(S.sponsoring[v.id] || [], S.buchungen, belegteZahlungen(v));
  modal('Zahlungen den Sponsoren zuordnen', `
    <p class="muted small">Gefundene Zahlungseingänge (Feuerwehr- und Mannschaftskassa). Sichere Treffer sind angehakt. Bei „nur Betrag“ bitte den Namen prüfen,
      bei „Name passt, anderer Betrag“ den Betrag – beim Zuordnen wird der Betrag laut Bank übernommen.</p>
    <div class="tablewrap"><table class="t"><thead><tr><th></th><th>Sponsor</th><th class="r">Betrag</th><th>Bankbuchung</th><th>erkannt über</th></tr></thead><tbody>
    ${z.map((m, i) => `<tr><td><input type="checkbox" data-zi="${i}" ${m.sicher ? 'checked' : ''}></td><td>${esc(m.eintrag.name)}<div class="muted small">${esc(m.eintrag.rechnungsNr || '')}</div></td>
      <td class="r">${fmt(m.eintrag.betrag)}${m.buchung.betrag !== m.eintrag.betrag ? `<div class="small minus">Bank: ${fmt(m.buchung.betrag)}</div>` : ''}</td><td class="small">${deDate(m.buchung.datum)} ${fmt(m.buchung.betrag)} · ${bankText(m.buchung.text)}</td>
      <td class="small">${m.sicher ? '✓ ' : '≈ '}${esc(m.grund)}</td></tr>`).join('')}</tbody></table></div>`, {
    wide: true, ok: 'Zuordnen',
    onOk: async () => {
      const sel = $$('#dlg [data-zi]:checked').map(c => z[+c.dataset.zi]);
      if (!sel.length) return;
      const batch = writeBatch(db);
      // bei abweichendem Betrag gilt, was tatsächlich überwiesen wurde
      sel.forEach(m => batch.update(spRef(v, m.eintrag.id), { status: 'bezahlt', bezahltAm: m.buchung.datum, buchungId: m.buchung.id, betrag: m.buchung.betrag }));
      logTo(batch, 'sponsoring', logListe(`${v.name}: ${sel.length} Zahlung(en) zugeordnet („⇄ Zahlungen zuordnen“):`,
        sel.map(m => `${m.eintrag.name} ← ${logB(m.buchung)} (${m.grund})`)));
      await batch.commit();
      toast(`${sel.length} Sponsor(en) als bezahlt markiert.`);
    },
  });
}

/** Zahlungseingänge ohne Sponsor (Transparent/Sponsoring/Werbung im Text oder Name eines offenen Sponsors), um das Fest */
function offeneEingaenge(v) {
  const belegt = belegteZahlungen(v);
  const offen = (S.sponsoring[v.id] || []).filter(e => e.status !== 'bezahlt');
  const nahe = b => veranstaltungImText(b.text, [v]) || Math.abs((new Date(b.datum) - new Date(v.von || b.datum)) / 864e5) <= 90;
  const kand = sponsorKandidaten(S.buchungen, belegt, v).filter(k => nahe(k.buchung));
  const ids = new Set(kand.map(k => k.buchung.id));
  // auch Eingänge ohne Stichwort, deren Auftraggeber wie ein offener Sponsor heißt
  for (const b of S.buchungen) {
    if (b.betrag <= 0 || ids.has(b.id) || belegt.has(b.id) || b.splits?.length || (b.veranstaltung && b.festArt !== 'bank') || !nahe(b)) continue;
    const partner = splitBankText(b.text).partner;
    if (partner && offen.some(e => aehnlich(e.name, partner) > 0)) {
      kand.push({ buchung: b, name: partner.slice(0, 120), betrag: b.betrag });
      ids.add(b.id);
    }
  }
  return kand.sort((a, b) => a.buchung.datum.localeCompare(b.buchung.datum));
}

function kandidatenDialog(v) {
  const kand = offeneEingaenge(v);
  const offen = (S.sponsoring[v.id] || []).filter(e => e.status !== 'bezahlt').sort((a, b) => a.name.localeCompare(b.name, 'de'));
  const vor = ueberweisungVorschlaege(kand, offen);
  const andere = S.veranstaltungen.filter(x => x.id !== v.id);
  const optionen = (k, i) => {
    const gleich = offen.filter(e => e.betrag === k.betrag);
    const rest = offen.filter(e => e.betrag !== k.betrag);
    const opt = e => `<option value="${esc(e.id)}" ${vor[i].aktion === e.id ? 'selected' : ''}>→ ${esc(e.name)} (${e.betrag ? fmt(e.betrag) : 'ohne Betrag'})</option>`;
    return `<option value="skip" ${vor[i].aktion === 'skip' ? 'selected' : ''}>— nicht zuordnen —</option>
      <option value="neu" ${vor[i].aktion === 'neu' && !veranstaltungImText(k.buchung.text, andere) ? 'selected' : ''}>+ als neuen Sponsor anlegen</option>
      ${gleich.length ? `<optgroup label="Offene Sponsoren mit gleichem Betrag">${gleich.map(opt).join('')}</optgroup>` : ''}
      ${rest.length ? `<optgroup label="Weitere offene Sponsoren">${rest.map(opt).join('')}</optgroup>` : ''}`;
  };
  modal('Weitere Überweisungen zuordnen', `
    <p class="muted small">Zahlungseingänge beider Konten rund um das Fest, die noch keinem Sponsor gehören. Je Zeile wählen:
      einem <b>bestehenden offenen Sponsor</b> zuordnen (der Betrag laut Bank wird übernommen), <b>neu anlegen</b> oder nicht zuordnen.
      Vorausgewählt ist ein bestehender Sponsor nur, wenn der Name passt; „neu anlegen“ nur, wenn kein offener Sponsor in Frage kommt.</p>
    ${kand.length ? `<div class="tablewrap"><table class="t"><thead><tr><th>Zahlungseingang</th><th class="r">Betrag</th><th>Zuordnung</th></tr></thead><tbody>
    ${kand.map((k, i) => `<tr><td class="small">${deDate(k.buchung.datum)} · ${esc(kontoById(k.buchung.konto)?.name || '')}<br>${bankText(k.buchung.text)}</td>
      <td class="r">${fmt(k.betrag)}</td>
      <td><select data-ka="${i}" style="width:100%">${optionen(k, i)}</select>
        <input data-kn="${i}" value="${esc(k.name)}" maxlength="120" placeholder="Name des neuen Sponsors" style="width:100%;margin-top:4px">
        <div class="small muted">${esc(vor[i].grund)}</div></td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">Keine offenen Zahlungseingänge.</p>'}`, {
    wide: true, ok: 'Übernehmen',
    onOpen: () => {
      const sicht = () => $$('#dlg [data-ka]').forEach(s => { $(`#dlg [data-kn="${s.dataset.ka}"]`).classList.toggle('hidden', s.value !== 'neu'); });
      $$('#dlg [data-ka]').forEach(s => s.addEventListener('change', sicht));
      sicht();
    },
    onOk: async () => {
      const wahl = $$('#dlg [data-ka]').map(s => ({ k: kand[+s.dataset.ka], i: +s.dataset.ka, a: s.value })).filter(x => x.a !== 'skip');
      if (!wahl.length) return;
      const doppelt = wahl.filter(x => x.a !== 'neu').map(x => x.a).filter((id, j, arr) => arr.indexOf(id) !== j);
      if (doppelt.length) { toast(`„${offen.find(e => e.id === doppelt[0])?.name}“ ist mehreren Zahlungen zugeordnet – bitte korrigieren.`, true); return false; }
      const batch = writeBatch(db);
      let neu = 0, zu = 0;
      for (const { k, i, a } of wahl) {
        if (a === 'neu') {
          neu++;
          batch.set(doc(collection(db, 'veranstaltungen', v.id, 'sponsoring')), {
            name: $(`#dlg [data-kn="${i}"]`).value.trim() || k.name, zusatz: '', strasse: '', plzOrt: '', email: '',
            leistung: `Transparentwerbung ${v.name}`, betrag: k.betrag, zahlweg: 'ueberweisung', status: 'bezahlt',
            bezahltAm: k.buchung.datum, buchungId: k.buchung.id, rechnungsNr: '', erfasstAm: serverTimestamp(), erfasstVon: S.uid,
          });
        } else {
          zu++;
          batch.update(spRef(v, a), { status: 'bezahlt', bezahltAm: k.buchung.datum, buchungId: k.buchung.id, betrag: k.betrag });
        }
      }
      logTo(batch, 'sponsoring', logListe(`${v.name}: ${zu} Überweisungen bestehenden Sponsoren zugeordnet, ${neu} neue Sponsoren angelegt („🔗 weitere Überweisungen“):`,
        wahl.map(({ k, i, a: w }) => `${logB(k.buchung)} → ${w === 'neu' ? 'neu: ' + ($(`#dlg [data-kn="${i}"]`).value.trim() || k.name) : (offen.find(e => e.id === w)?.name || '')}`)));
      await batch.commit();
      toast(`${zu} zugeordnet, ${neu} neu angelegt.`);
    },
  });
}

async function vorjahrDialog(v) {
  // Sponsoren früherer Feste (auch aus Vorjahren) laden
  const feste = (await getDocs(collection(db, 'veranstaltungen'))).docs.map(d => ({ id: d.id, ...d.data() }))
    .filter(x => x.id !== v.id).sort((a, b) => (b.von || '').localeCompare(a.von || ''));
  modal('Sponsoren aus anderem Fest übernehmen', `
    <label>Fest<select id="vjFest">${feste.map(f => `<option value="${esc(f.id)}">${esc(f.name)}</option>`).join('')}</select></label>
    <div id="vjListe" style="margin-top:10px"></div>`, {
    wide: true, ok: 'Übernehmen',
    onOpen: () => {
      const laden = async () => {
        const id = $('#vjFest').value;
        if (!id) { $('#vjListe').innerHTML = '<p class="muted">Keine anderen Feste.</p>'; return; }
        const docs = (await getDocs(collection(db, 'veranstaltungen', id, 'sponsoring'))).docs.map(d => d.data());
        const schon = new Set((S.sponsoring[v.id] || []).map(e => norm(e.name)));
        $('#vjListe').innerHTML = docs.length ? `<p class="muted small">Name, Anschrift, Zahlweg und Betrag werden übernommen, Status „offen“, ohne Rechnungsnummer.</p>
          <table class="t">${docs.sort((a, b) => a.name.localeCompare(b.name, 'de')).map((d, i) => `<tr><td><input type="checkbox" data-vj="${i}" ${schon.has(norm(d.name)) ? 'disabled' : 'checked'}></td>
            <td>${esc(d.name)}${schon.has(norm(d.name)) ? ' <span class="muted small">(schon da)</span>' : ''}</td><td class="r">${fmt(d.betrag)}</td><td class="small">${d.zahlweg === 'bar' ? 'bar' : 'Überweisung'}</td></tr>`).join('')}</table>`
          : '<p class="muted">Dieses Fest hat keine Sponsoren.</p>';
        $('#vjListe').dataset.docs = JSON.stringify(docs.sort((a, b) => a.name.localeCompare(b.name, 'de')));
      };
      $('#vjFest').addEventListener('change', laden);
      laden();
    },
    onOk: async () => {
      const docs = JSON.parse($('#vjListe').dataset.docs || '[]');
      const sel = $$('#dlg [data-vj]:checked').map(c => docs[+c.dataset.vj]);
      if (!sel.length) return;
      const batch = writeBatch(db);
      for (const d of sel) {
        batch.set(doc(collection(db, 'veranstaltungen', v.id, 'sponsoring')), {
          name: d.name, zusatz: d.zusatz || '', strasse: d.strasse || '', plzOrt: d.plzOrt || '', email: d.email || '',
          leistung: `Transparentwerbung ${v.name}`, betrag: d.betrag || 0, zahlweg: d.zahlweg === 'bar' ? 'bar' : 'ueberweisung',
          status: 'offen', bezahltAm: '', buchungId: '', rechnungsNr: '', erfasstAm: serverTimestamp(), erfasstVon: S.uid,
        });
      }
      logTo(batch, 'sponsoring', `${v.name}: ${sel.length} Sponsoren aus anderem Fest übernommen`);
      await batch.commit();
      toast(`${sel.length} Sponsoren übernommen.`);
    },
  });
}

function auswahlDruck(v, art) {
  const liste = S.sponsoring[v.id] || [];
  const vor = e => art === 'rechnung' ? !e.rechnungsNr && e.zahlweg !== 'bar' : e.status === 'bezahlt' && !e.dankGedruckt;
  modal(art === 'rechnung' ? 'Rechnungen drucken' : 'Dankesschreiben drucken', `
    <p class="muted small">${art === 'rechnung' ? 'Vorausgewählt: Sponsoren mit Überweisung, die noch keine Rechnung haben. Rechnungsnummern werden beim Drucken fortlaufend vergeben. Für Barzahler wird eine Quittung gedruckt.'
      : 'Vorausgewählt: bezahlte Sponsoren ohne bisher gedrucktes Dankesschreiben. Das erste Foto des Transparents wird eingefügt.'}</p>
    <label class="check"><input type="checkbox" id="adAlle"> alle auswählen</label>
    <table class="t">${liste.map((e, i) => `<tr><td><input type="checkbox" data-ad="${i}" ${vor(e) ? 'checked' : ''}></td><td>${esc(e.name)}</td>
      <td class="small">${esc(e.rechnungsNr || '')}</td><td class="r">${fmt(e.betrag)}</td><td class="small">${e.status === 'bezahlt' ? 'bezahlt' : 'offen'}${e.belege?.some(x => /^image\//.test(x.typ)) ? ' · 📷' : ''}</td></tr>`).join('')}</table>
    <p class="muted small">Tipp: Im Druckdialog „Als PDF speichern“ wählen, um die Rechnungen per E-Mail zu verschicken.</p>`, {
    wide: true, ok: 'Drucken',
    onOpen: () => $('#adAlle').addEventListener('change', ev => $$('#dlg [data-ad]').forEach(c => { c.checked = ev.target.checked; })),
    onOk: async () => {
      const sel = $$('#dlg [data-ad]:checked').map(c => liste[+c.dataset.ad]);
      if (!sel.length) { toast('Bitte mindestens einen Sponsor auswählen.', true); return false; }
      await druckSponsoren(v, sel, art);
    },
  });
}

/** Rechnungsnummern fortlaufend je Jahr vergeben (Zähler in jahre/{jahr}.rechnungNr) */
async function nummernVergeben(v, liste) {
  const ohne = liste.filter(e => !e.rechnungsNr);
  if (!ohne.length) return liste;
  const jahr = v.jahr || S.jahr;
  const heute = today();
  const vergeben = await runTransaction(db, async tx => {
    const ref = doc(db, 'jahre', String(jahr));
    const snap = await tx.get(ref);
    let n = snap.exists() ? (snap.data().rechnungNr || 0) : 0;
    const out = ohne.map(e => ({ id: e.id, nr: rechnungsNummer(jahr, ++n) }));
    tx.set(ref, { rechnungNr: n }, { merge: true });
    for (const x of out) tx.update(spRef(v, x.id), { rechnungsNr: x.nr, rechnungsDatum: heute });
    return out;
  });
  const map = new Map(vergeben.map(x => [x.id, x.nr]));
  logTo(null, 'sponsoring', `${v.name}: Rechnungen ${vergeben.map(x => x.nr).join(', ')} vergeben`);
  return liste.map(e => map.has(e.id) ? { ...e, rechnungsNr: map.get(e.id), rechnungsDatum: heute } : e);
}

async function druckSponsoren(v, liste, art) {
  try {
    if (art === 'rechnung') liste = await nummernVergeben(v, liste);
  } catch (e) { fail(e); return; }
  const A = S.allgemein;
  const konto = kontoById(A.rechnungKonto || 'feuerwehr') || S.konten[0];
  const fotoUrl = async e => {
    const f = (e.belege || []).find(x => /^image\//.test(x.typ));
    return f ? getDownloadURL(sRef(storage, f.pfad)).catch(() => '') : '';
  };
  const kopf = `<div class="kopf"><img src="icon.svg" alt=""><div><b style="font-size:14pt">Freiwillige Feuerwehr ${esc(A.ffName)}</b><br>
    <span class="meta">${esc([A.strasse, A.plzOrt].filter(Boolean).join(', '))}${A.email ? ' · ' + esc(A.email) : ''}</span></div></div>`;
  const anschrift = e => `<div class="empf">${esc(e.name)}${e.zusatz ? '<br>' + esc(e.zusatz) : ''}${e.strasse ? '<br>' + esc(e.strasse) : ''}${e.plzOrt ? '<br>' + esc(e.plzOrt) : ''}</div>`;
  const werte = e => ({ name: e.name, fest: v.name, datum: festDatum(v), betrag: eur(e.betrag), nr: e.rechnungsNr || '', ff: `Freiwillige Feuerwehr ${A.ffName}`, leistung: e.leistung || '' });
  const absatz = t => esc(t).split(/\n{2,}/).map(p => `<p>${p.replace(/\n/g, '<br>')}</p>`).join('');
  const seiten = [];
  for (const e of liste) {
    if (art === 'rechnung') {
      const bar = e.zahlweg === 'bar';
      const ziel = new Date(); ziel.setDate(ziel.getDate() + (A.zahlungsziel ?? 14));
      seiten.push(`<section class="seite">${kopf}${anschrift(e)}
        <p class="rechts">${esc(A.ort || A.ffName)}, am ${deDate(e.rechnungsDatum || today())}</p>
        <h1>${bar ? 'Quittung' : 'Rechnung'} Nr. ${esc(e.rechnungsNr)}</h1>
        ${absatz(fuelleVorlage(A.rechnungText || RECHNUNG_TEXT, werte(e)))}
        <table><thead><tr><th>Pos.</th><th>Leistung</th><th class="r">Betrag</th></tr></thead><tbody>
          <tr><td>1</td><td>${esc(e.leistung || `Transparentwerbung ${v.name}`)}<br><span class="meta">${esc(v.name)}, ${festDatum(v)}</span></td><td class="r">${eur(e.betrag)}</td></tr>
          <tr class="sum"><td></td><td>Gesamtbetrag</td><td class="r">${eur(e.betrag)}</td></tr></tbody></table>
        ${A.steuerhinweis ? `<p class="meta">${esc(A.steuerhinweis)}</p>` : ''}
        ${bar ? `<p>Betrag dankend in bar erhalten${e.bezahltAm ? ' am ' + deDate(e.bezahltAm) : ''}.</p>`
          : `<p>Bitte überweisen Sie den Betrag bis <b>${ziel.toLocaleDateString('de-AT')}</b> auf unser Konto:<br>
            <b>${esc(konto?.name || '')}</b>${konto?.iban ? `, IBAN <b>${esc(konto.iban.replace(/(.{4})/g, '$1 ').trim())}</b>` : ''}<br>
            Verwendungszweck: <b>Rechnung ${esc(e.rechnungsNr)}</b></p>`}
        <p>Vielen Dank für Ihre Unterstützung!</p><p>Mit kameradschaftlichen Grüßen</p>
        ${sig([`Kassier${A.kassier ? ' ' + A.kassier : ''}`, `Kommandant${A.kommandant ? ' ' + A.kommandant : ''}`])}</section>`);
    } else {
      const url = await fotoUrl(e);
      seiten.push(`<section class="seite">${kopf}${anschrift(e)}
        <p class="rechts">${esc(A.ort || A.ffName)}, am ${new Date().toLocaleDateString('de-AT')}</p>
        <h1>Herzlichen Dank!</h1>
        ${absatz(fuelleVorlage(A.dankText || DANK_TEXT, werte(e)))}
        ${url ? `<img class="foto" src="${esc(url)}" alt="Transparent">` : ''}
        <p>Mit kameradschaftlichen Grüßen</p>
        ${sig([`Kommandant${A.kommandant ? ' ' + A.kommandant : ''}`, `Kassier${A.kassier ? ' ' + A.kassier : ''}`])}</section>`);
    }
  }
  if (art === 'dank') {
    const batch = writeBatch(db);
    liste.forEach(e => batch.update(spRef(v, e.id), { dankGedruckt: today() }));
    batch.commit().catch(() => {});
  }
  await printOut(seiten.join(''), { fuss: false });
}

/** Alle Belege des gewählten Jahres als ZIP (Konto/Nr_Datum_Text.pdf, Festkassa/Fest/…) mit Belegliste.csv */
async function belegeZip() {
  if (!window.JSZip) { toast('ZIP-Bibliothek nicht geladen – bitte Seite neu laden.', true); return; }
  const dateien = [];
  for (const b of [...S.buchungen].sort(chronoSort)) {
    const nr = String(S.belegNr.get(b.id) || 0).padStart(3, '0');
    const t = lesbar(splitBankText(b.text).partner || splitBankText(b.text).zweck || b.text).slice(0, 40);
    (b.belege || []).forEach((x, i) => dateien.push({ x, ordner: lesbar(kontoById(b.konto)?.name || b.konto),
      name: `${nr}_${b.datum}_${t}${b.belege.length > 1 ? '_' + (i + 1) : ''}`, zeile: [kontoById(b.konto)?.name, nr, deDate(b.datum), fmt(b.betrag), b.text] }));
  }
  for (const v of S.veranstaltungen) {
    for (const p of abrechnungVon(v).buch.filter(p => !p.bank)) {
      (p.belege || []).forEach((x, i) => dateien.push({ x, ordner: 'Festkassa/' + lesbar(v.name),
        name: `${String(p.lfd).padStart(3, '0')}_${p.datum}_${lesbar(p.text || p.bereich || p.art).slice(0, 40)}${p.belege.length > 1 ? '_' + (i + 1) : ''}`,
        zeile: [v.name, p.lfd, deDate(p.datum), fmt(p.betragErg), p.text || p.bereich] }));
    }
  }
  if (!dateien.length) { toast(`Im Jahr ${S.jahr} sind noch keine Belege hochgeladen.`); return; }
  const zip = new window.JSZip();
  const liste = [['Datei', 'Konto / Fest', 'Nr.', 'Datum', 'Betrag', 'Text']];
  let fehler = 0;
  for (const [i, d] of dateien.entries()) {
    toast(`Belege werden gesammelt … ${i + 1}/${dateien.length}`);
    const ext = (d.x.name.match(/\.(\w{2,4})$/) || [, d.x.typ === 'application/pdf' ? 'pdf' : 'jpg'])[1].toLowerCase();
    const pfad = `${d.ordner}/${d.name}.${ext}`;
    try {
      zip.file(pfad, await getBlob(sRef(storage, d.x.pfad)));
      liste.push([pfad, ...d.zeile]);
    } catch (e) { fehler++; console.error(e); }
  }
  if (fehler === dateien.length) {
    toast('Belege konnten nicht geladen werden. Beim ersten Mal muss für den Speicher CORS eingerichtet werden (siehe README, „Belege“).', true);
    return;
  }
  zip.file('Belegliste.csv', toCsv(liste));
  const blob = await zip.generateAsync({ type: 'blob' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `Belege_${S.jahr}.zip`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  toast(`${dateien.length - fehler} Belege als ZIP gespeichert${fehler ? ` (${fehler} fehlgeschlagen)` : ''}.`, !!fehler);
}

// ── Druckansichten ───────────────────────────────────────────────────────────

// Handy/Tablet: window.print() funktioniert dort oft nicht (z. B. iPhone-App vom Home-Bildschirm) → Druckansicht
const istMobil = () => matchMedia('(pointer: coarse)').matches || navigator.standalone === true;

/** Eigenständiges HTML-Dokument mit den Druck-Stilen (für Vorschau und „in neuem Tab öffnen“) */
function druckDokument(html) {
  const css = [...document.querySelectorAll('style')].map(s => s.textContent).join('\n').replace(/@media print\s*\{/g, '@media all {');
  const titel = (new DOMParser().parseFromString(html, 'text/html').querySelector('h1')?.textContent || 'Kassenbuch FF Pichl').trim();
  return `<!doctype html><html lang="de" data-theme="hell"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
    <base href="${esc(location.href)}"><title>${esc(titel)}</title>
    <style>${css}
      html, body { background: #fff; } body { margin: 0; padding: 10mm; }
      @media screen { body { width: 210mm; box-sizing: border-box; margin: 0 auto; } }
      @media print { body { padding: 0; } }
    </style></head><body><div id="print">${html}</div></body></html>`;
}

function druckVorschau(html) {
  $('#druckVorschau')?.remove();
  const doc = druckDokument(html);
  const box = document.createElement('div');
  box.id = 'druckVorschau';
  box.innerHTML = `<div class="dv-leiste">
      <button class="btn primary" data-dv="drucken">🖨 Drucken</button>
      <button class="btn" data-dv="tab" title="Öffnet die Seite im Browser – dort über Teilen drucken oder als PDF sichern">↗ Teilen / PDF</button>
      <span style="flex:1"></span><button class="btn" data-dv="zu">Schließen</button></div>
    <iframe title="Druckvorschau"></iframe>`;
  document.body.appendChild(box);
  const frame = box.querySelector('iframe');
  // wie eine Seitenvorschau: A4-Breite, auf die Bildschirmbreite verkleinert (nur Bildschirm, nicht beim Drucken)
  frame.addEventListener('load', () => {
    const d = frame.contentDocument, z = Math.min(1, frame.clientWidth / d.body.offsetWidth);
    const st = d.createElement('style');
    st.textContent = `@media screen { html { zoom: ${z.toFixed(3)}; } }`;
    d.head.appendChild(st);
  });
  frame.srcdoc = doc;
  box.querySelector('[data-dv=zu]').addEventListener('click', () => box.remove());
  box.querySelector('[data-dv=drucken]').addEventListener('click', () => {
    try { frame.contentWindow.focus(); frame.contentWindow.print(); }
    catch { toast('Drucken ist hier nicht möglich – bitte „Teilen / PDF“ verwenden.', true); }
  });
  box.querySelector('[data-dv=tab]').addEventListener('click', () => {
    const url = URL.createObjectURL(new Blob([doc], { type: 'text/html' }));
    if (!window.open(url, '_blank')) location.href = url;
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  });
}

async function printOut(html, { fuss = true } = {}) {
  html += fuss ? `<p class="meta">Erstellt am ${new Date().toLocaleString('de-AT')} von ${esc(S.me.name)} · Kassenbuch FF Pichl</p>` : '';
  if (istMobil()) { druckVorschau(html); return; }
  // Chrome/Edge drucken Datum, Titel, Adresse (Link) und Seitenzahl in den Seitenrand. Ohne Seitenrand (@page margin 0)
  // entfallen sie – den Abstand gibt dann ein Rahmen, dessen Kopf/Fuß sich auf jeder Seite wiederholt.
  const chromium = !!window.chrome && !/iPhone|iPad|iPod/.test(navigator.userAgent);
  document.body.classList.toggle('druck-ohne-kopf', chromium);
  let rand = $('#druckRand');
  if (!rand) { rand = document.createElement('style'); rand.id = 'druckRand'; document.head.appendChild(rand); }
  rand.textContent = chromium ? '@media print { @page { margin: 0; } }' : '';
  $('#print').innerHTML = chromium
    ? `<table class="rahmen"><thead><tr><td></td></tr></thead><tfoot><tr><td></td></tr></tfoot><tbody><tr><td>${html}</td></tr></tbody></table>`
    : html;
  // Fotos erst fertig laden, sonst fehlen sie im Ausdruck
  await Promise.all([...$('#print').querySelectorAll('img')].map(img => img.complete ? null
    : new Promise(r => { img.onload = img.onerror = r; setTimeout(r, 8000); })));
  window.print();
}
const sig = names => `<div class="sig">${names.map(n => `<div>${esc(n)}</div>`).join('')}</div>`;

function druckAbschluss() {
  const r = abschlussDaten();
  const K = S.konten;
  const cols = K.length + 3;
  const kat = (title, rows, sum) => `<tr class="sub"><td colspan="${cols}">${title}</td></tr>`
    + rows.map(x => `<tr><td>${esc(x.nr)}</td><td>${esc(x.name)}</td>${K.map(k => `<td class="r">${x.werte[k.id] ? fmt(x.werte[k.id]) : ''}</td>`).join('')}<td class="r">${fmt(x.summe)}</td></tr>`).join('')
    + `<tr class="sum"><td></td><td>Summe ${title}</td>${K.map(k => `<td class="r">${fmt(sum.werte[k.id])}</td>`).join('')}<td class="r">${fmt(sum.summe)}</td></tr>`;
  const bankEnde = S.jahrDoc?.bankEnde || {};
  printOut(`<h1>Freiwillige Feuerwehr ${esc(S.allgemein.ffName)} – Jahresabschluss ${S.jahr}</h1>
    <p class="meta">Zeitraum 1.1.–31.12.${S.jahr} · ${S.buchungen.length} Bankbuchungen${locked() ? ' · abgeschlossen' : ' · <b>vorläufig (nicht abgeschlossen)</b>'}</p>
    <section><h2>Kontenentwicklung</h2><table><thead><tr><th></th>${K.map(k => `<th class="r">${esc(k.name)}</th>`).join('')}<th class="r">Gesamt</th></tr></thead><tbody>
      <tr><td>Anfangsbestand 1.1.</td>${K.map(k => `<td class="r">${fmt(r.proKonto[k.id].anfang)}</td>`).join('')}<td class="r">${fmt(r.gesamt.anfang)}</td></tr>
      <tr><td>+ Einnahmen</td>${K.map(k => `<td class="r">${fmt(r.proKonto[k.id].einnahmen)}</td>`).join('')}<td class="r">${fmt(r.gesamt.einnahmen)}</td></tr>
      <tr><td>− Ausgaben</td>${K.map(k => `<td class="r">${fmt(-r.proKonto[k.id].ausgaben)}</td>`).join('')}<td class="r">${fmt(-r.gesamt.ausgaben)}</td></tr>
      <tr><td>± Umbuchungen</td>${K.map(k => `<td class="r">${fmt(r.proKonto[k.id].umbuchungen)}</td>`).join('')}<td class="r">${fmt(r.gesamt.umbuchungen)}</td></tr>
      <tr class="sum"><td>Endbestand 31.12.</td>${K.map(k => `<td class="r">${fmt(r.proKonto[k.id].ende)}</td>`).join('')}<td class="r">${fmt(r.gesamt.ende)}</td></tr>
      <tr><td>lt. Kontoauszug</td>${K.map(k => `<td class="r">${Number.isInteger(bankEnde[k.id]) ? fmt(bankEnde[k.id]) : '–'}</td>`).join('')}<td></td></tr>
    </tbody></table></section>
    <section><h2>Einnahmen und Ausgaben</h2><table><thead><tr><th>Nr.</th><th>Kategorie</th>${K.map(k => `<th class="r">${esc(k.name)}</th>`).join('')}<th class="r">Gesamt</th></tr></thead><tbody>
      ${kat('Einnahmen', r.einnahmen, r.summeEinnahmen)}${kat('Ausgaben', r.ausgaben, r.summeAusgaben)}${r.umbuchungen.length ? kat('Umbuchungen', r.umbuchungen, r.summeUmbuchungen) : ''}
      <tr class="sum"><td></td><td>Jahresergebnis</td>${K.map(k => `<td class="r">${fmt(r.proKonto[k.id].einnahmen + r.proKonto[k.id].ausgaben)}</td>`).join('')}<td class="r">${fmt(r.gesamt.einnahmen + r.gesamt.ausgaben)}</td></tr>
    </tbody></table></section>
    <section><h2>Veranstaltungen</h2>${veranstaltungsTabelle().replace(/class="t"/g, '')}</section>
    <p style="margin-top:20pt">Die Kassa wurde geprüft und für in Ordnung befunden.</p>
    ${sig(['Kassier', 'Kommandant', 'Kassaprüfer', 'Kassaprüfer'])}`);
}

// Abkürzungen für den Ausdruck des Festkassabuchs (damit der Text Platz hat)
const kontoKurz = name => {
  const unsicher = /\s\?$/.test(name), n = name.replace(/\s\?$/, '');
  const k = /^feuerwehr/i.test(n) ? 'FW' : /^mannschaft/i.test(n) ? 'MS' : n === 'manuell' ? 'man.' : n === 'Excel' ? 'XL' : n.slice(0, 4);
  return k + (unsicher ? '?' : '');
};
const artKurz = p => p.fluss
  ? (p.zahlweg === 'bar' ? 'bar' : 'Überw.')
  : (p.art === 'wechselgeld' ? 'Bank WG' : 'Bank Einz.');

function druckVeranstaltung(v) {
  const a = abrechnungVon(v);
  const buch = a.buch;
  const herkunft = herkunftVon(v);
  const mitBeleg = buch.some(p => p.beleg);
  printOut(`<h1>Festkassabuch – ${esc(v.name)}</h1>
    <p class="meta">${deDate(v.von)}${v.bis && v.bis !== v.von ? ' – ' + deDate(v.bis) : ''}${v.ort ? ' · ' + esc(v.ort) : ''}${v.verantwortlich ? ' · Verantwortlich: ' + esc(v.verantwortlich) : ''}</p>
    <section><h2>Festkassabuch</h2><table class="fkb"><thead><tr><th>Nr.</th><th>Datum</th><th class="text">Text</th>${mitBeleg ? '<th>Beleg</th>' : ''}<th>Kto.</th><th>Art</th><th>✓</th><th class="r">Einnahmen</th><th class="r">Ausgaben</th><th class="r">Saldo</th></tr></thead><tbody>
      ${buch.map(p => `<tr class="${p.ergebnis ? '' : 'grau'}"><td>${p.lfd}</td><td class="nowrap">${deDate(p.datum)}${p.zeit ? ' ' + esc(p.zeit) : ''}</td>
        <td class="text">${esc(p.text || '')}${p.bereich ? ` <small>· ${esc(p.bereich)}</small>` : ''}</td>${mitBeleg ? `<td>${esc(p.beleg || '')}</td>` : ''}
        <td class="nowrap">${kontoKurz(herkunft(p).text)}</td><td class="nowrap">${artKurz(p)}</td><td>${p.ergebnis ? '✓' : '–'}</td>
        <td class="r">${p.betragErg > 0 ? fmt(p.betragErg) : ''}</td><td class="r">${p.betragErg < 0 ? fmt(-p.betragErg) : ''}</td><td class="r">${fmt(p.bestand)}</td></tr>`).join('')}
      <tr class="sum"><td colspan="${mitBeleg ? 9 : 8}">Ergebnis</td><td class="r">${fmt(a.bestand)}</td></tr></tbody></table>
      <p class="meta">Kto.: FW = Feuerwehrkassa, MS = Mannschaftskassa, man. = selbst eingetragen${buch.some(p => p.quelle === 'excel') ? ', XL = aus dem Excel übernommen' : ''} ·
        Art: Überw. = Überweisung, bar = bar in/aus Geldtasche, Bank WG = Wechselgeld, Bank Einz. = Bankeinzahlung ·
        ✓ = zählt zum Ergebnis (graue Zeilen zählen nicht) · Saldo = laufende Summe der zählenden Zeilen</p></section>
    <section><h2>Abrechnung</h2><table><thead><tr><th>Bereich</th><th class="r">Einnahmen</th><th class="r">Ausgaben</th><th class="r">Ergebnis</th></tr></thead><tbody>
      ${a.ablieferung || a.wechselgeld ? `<tr><td>Bank: Einzahlung / Wechselgeld</td><td class="r">${fmt(a.ablieferung)}</td><td class="r">${fmt(a.wechselgeld)}</td><td class="r">${fmt(a.ablieferung - a.wechselgeld)}</td></tr>` : ''}
      ${a.bereiche.map(x => `<tr><td>Überweisung: ${esc(x.bereich)}</td><td class="r">${fmt(x.einnahmen)}</td><td class="r">${fmt(x.ausgaben)}</td><td class="r">${fmt(x.einnahmen - x.ausgaben)}</td></tr>`).join('')}
      ${a.bankRestEin || a.bankRestAus ? `<tr><td>Überweisung: Bankbuchungen</td><td class="r">${fmt(a.bankRestEin)}</td><td class="r">${fmt(a.bankRestAus)}</td><td class="r">${fmt(a.bankRestEin - a.bankRestAus)}</td></tr>` : ''}
      <tr class="sum"><td>Ergebnis</td><td class="r">${fmt(a.einnahmen)}</td><td class="r">${fmt(a.ausgaben)}</td><td class="r">${fmt(a.ergebnis)}</td></tr>
      ${a.neutralEin || a.neutralAus ? `<tr><td>Überweisung, zählt nicht (Durchlaufposten)</td><td class="r">${fmt(a.neutralEin)}</td><td class="r">${fmt(a.neutralAus)}</td><td></td></tr>` : ''}
      ${a.barBereiche.map(x => `<tr><td>bar: ${esc(x.bereich)} (zählt nicht)</td><td class="r">${fmt(x.einnahmen)}</td><td class="r">${fmt(x.ausgaben)}</td><td class="r">${fmt(x.einnahmen - x.ausgaben)}</td></tr>`).join('')}</tbody></table>
      <p class="meta">Wie im bisherigen Excel zählen nur „Bank“ (Einzahlung − Wechselgeld) und „Überweisung“. „bar in/aus Geldtasche“ zählt nicht – das Bargeld ist in der Bankeinzahlung enthalten.</p></section>
    ${sig(['Festkassier', 'Kassier', 'Kommandant'])}`);
}

// ── Verwaltung ───────────────────────────────────────────────────────────────

function viewVerwaltung() {
  const admin = isAdmin();
  $('#view').innerHTML = `
    ${admin ? `<div class="card"><div class="toolbar"><h2 style="margin:0;flex:1">Benutzer</h2><button class="btn primary" id="newUser">+ Benutzer anlegen</button></div>
      <p class="muted small">Rollen: <b>Admin</b> – alles · <b>Kassier</b> – importieren, kontieren, Festkassa, Jahr abschließen · <b>Festkassa</b> – nur Festkassa-Einträge bei offenen Veranstaltungen · <b>Kassaprüfer</b> – nur lesen, mit Protokoll · <b>Kommando</b> – nur lesen, ohne Protokoll.</p>
      <div class="tablewrap"><table class="t"><thead><tr><th>Name</th><th>E-Mail</th><th>Rolle</th><th>Status</th><th></th></tr></thead><tbody>
      ${S.users.map(u => `<tr class="${u.active === false ? 'muted' : ''}"><td>${esc(u.name)}</td><td class="small">${esc(u.email || '')}</td><td>${esc(ROLE_NAMES[u.role] || u.role)}</td>
        <td>${u.active === false ? 'deaktiviert' : 'aktiv'}</td><td class="r"><button class="btn small" data-user="${esc(u.id)}">Bearbeiten</button> <button class="btn small" data-reset="${esc(u.id)}" title="Link zum Passwort-Setzen senden">🔑</button></td></tr>`).join('')}
      </tbody></table></div></div>

    <div class="card"><div class="toolbar"><h2 style="margin:0;flex:1">Bankkonten</h2><button class="btn" id="newKonto">+ Konto</button>${!S.konten.length ? '<button class="btn primary" id="initKonten2">Standard-Konten anlegen</button>' : ''}</div>
      <div class="tablewrap"><table class="t"><thead><tr><th>Name</th><th>IBAN</th><th>Kennung</th><th></th></tr></thead><tbody>
      ${S.konten.map(k => `<tr><td>${esc(k.name)}${k.ohneKontierung ? ' <span class="chip">ohne Kontierung</span>' : ''}</td><td class="small">${esc(k.iban || '–')}</td><td class="small muted">${esc(k.id)}</td><td class="r"><button class="btn small" data-konto="${esc(k.id)}">Bearbeiten</button></td></tr>`).join('')}
      </tbody></table></div>
      <p class="muted small">Die IBAN dient zur automatischen Zuordnung beim Import, wenn sie im Dateinamen des ELBA-Exports steht.</p></div>

    <div class="card"><h2>Allgemein</h2>
      <div class="row">
        <label>Feuerwehr<input id="aFf" value="${esc(S.allgemein.ffName)}" maxlength="60"></label>
        <label>Gemeinde<input id="aGde" value="${esc(S.allgemein.gemeinde)}" maxlength="80"></label>
        <label>Ort (für „…, am“)<input id="aOrt" value="${esc(S.allgemein.ort)}" maxlength="60"></label>
        <button class="btn" id="aSave">Speichern</button>
      </div><p class="muted small">Erscheint im Kopf des Feuerwehr-Rechnungsabschlusses und der Ausdrucke.</p></div>

    <div class="card"><h2>Briefkopf, Rechnungen und Dankesschreiben</h2>
      <div class="row">
        <label>Straße<input id="aStr" value="${esc(S.allgemein.strasse || '')}" maxlength="80"></label>
        <label>PLZ Ort<input id="aPlz" value="${esc(S.allgemein.plzOrt || '')}" maxlength="80"></label>
        <label>E-Mail<input id="aMail" value="${esc(S.allgemein.email || '')}" maxlength="80"></label>
      </div>
      <div class="row">
        <label>Kommandant<input id="aKdt" value="${esc(S.allgemein.kommandant || '')}" maxlength="80"></label>
        <label>Kassier<input id="aKas" value="${esc(S.allgemein.kassier || '')}" maxlength="80"></label>
        <label>Zahlungen auf Konto<select id="aKonto">${kontoOptions(S.allgemein.rechnungKonto || 'feuerwehr')}</select></label>
        <label style="flex:0 1 120px">Zahlungsziel (Tage)<input id="aZiel" type="number" min="0" value="${S.allgemein.zahlungsziel ?? 14}"></label>
      </div>
      <label>Steuerhinweis auf der Rechnung (bitte mit Gemeinde/Steuerberatung klären)<input id="aSteuer" value="${esc(S.allgemein.steuerhinweis || '')}" maxlength="300" placeholder="z. B. Umsatzsteuerfrei gemäß …"></label>
      <label>Rechnungstext<textarea id="aReText" rows="2" maxlength="1000">${esc(S.allgemein.rechnungText ?? RECHNUNG_TEXT)}</textarea></label>
      <label>Dankesschreiben<textarea id="aDank" rows="6" maxlength="3000">${esc(S.allgemein.dankText ?? DANK_TEXT)}</textarea></label>
      <p class="muted small">Platzhalter: {name} Sponsor, {fest} Veranstaltung, {datum} Festdatum, {betrag}, {nr} Rechnungsnummer, {ff} Feuerwehr, {leistung}.</p>
      <button class="btn primary" id="aBriefSave">Speichern</button></div>

    <div class="card"><div class="toolbar"><h2 style="margin:0;flex:1">Kategorien (Kontenplan)</h2><button class="btn" id="newKat">+ Kategorie</button>
      ${S.kategorienGeladen ? '<button class="btn" id="addKatDefaults">Fehlende Standard-Kategorien ergänzen</button>' : '<button class="btn primary" id="saveKatDefaults">Standard-Kategorien speichern</button>'}</div>
      <p class="muted small">Die Feuerwehrkassa wird nach den <b>Voranschlagsposten (V-P)</b> des Feuerwehr-Rechnungsabschlusses für die Gemeinde kontiert; die Mannschaftskassa hat eigene Kategorien.
        Art: <b>E</b> Einnahme, <b>A</b> Ausgabe, <b>F</b> Festkassa-Geldbewegung (Ablieferung/Wechselgeld, zählt bei der Veranstaltung nicht doppelt), <b>U</b> Umbuchung zwischen eigenen Konten.</p>
      <div class="tablewrap"><table class="t"><thead><tr><th>Nr.</th><th>Name</th><th>Art</th><th>Konto</th><th>V-P Gemeinde</th><th class="r">Buchungen ${S.jahr}</th><th></th></tr></thead><tbody>
      ${[...S.kategorien].sort((a, b) => String(a.konto || 'zz').localeCompare(String(b.konto || 'zz')) || a.art.localeCompare(b.art) || String(a.nr).localeCompare(String(b.nr), 'de', { numeric: true })).map(k => {
        const n = S.buchungen.filter(b => parts(b).some(p => p.kategorie === k.id)).length;
        const vp = k.vp || [k.vpE && `+ ${k.vpE}`, k.vpA && `− ${k.vpA}`].filter(Boolean).join(' / ');
        return `<tr class="${k.inaktiv ? 'muted' : ''}"><td>${esc(k.nr)}</td><td>${esc(k.name)}${k.inaktiv ? ' (inaktiv)' : ''}</td><td>${esc(k.art)}</td>
          <td class="small">${esc(k.konto ? (kontoById(k.konto)?.name || k.konto) : 'alle')}</td><td class="small">${esc(vp || '')}</td>
          <td class="r">${n || ''}</td><td class="r"><button class="btn small" data-kat="${esc(k.id)}">Bearbeiten</button></td></tr>`;
      }).join('')}</tbody></table></div></div>` : ''}

    <div class="card"><div class="toolbar"><h2 style="margin:0;flex:1">Kontierungsregeln</h2>
      <button class="btn" id="addDefaultRegeln" title="Vorschläge für Kontoführung, Zinsen, KESt, Sponsoring, SumUp, Wechselgeld usw.">Standard-Regeln ergänzen</button>
      <button class="btn" id="newRegel">+ Regel</button></div>
      <p class="muted small">Beim Import werden neue Umsätze automatisch kontiert, wenn der Bank-Text einen Suchbegriff enthält (Groß-/Kleinschreibung egal, mehrere Begriffe mit <code>|</code> trennen). Die erste passende Regel gilt.
        Regeln lassen sich auch direkt beim Kontieren einer Buchung anlegen („Für künftige Importe merken“).</p>
      <div class="tablewrap"><table class="t"><thead><tr><th>#</th><th>Text enthält</th><th>Richtung</th><th>Konto</th><th>Kategorie</th><th></th></tr></thead><tbody>
      ${S.regeln.map((r, i) => `<tr><td>${i + 1}</td><td>${esc(r.muster)}</td><td>${r.richtung === '+' ? 'nur Eingänge' : r.richtung === '-' ? 'nur Ausgänge' : 'beide'}</td>
        <td class="small">${esc(kontoById(r.konto)?.name || 'alle')}</td><td class="small">${esc(katById(r.kategorie)?.name || '?')}</td>
        <td class="r nowrap">${i ? `<button class="btn small" data-up="${i}" title="nach oben">↑</button> ` : ''}<button class="btn small" data-regel="${i}">Bearbeiten</button></td></tr>`).join('')
        || '<tr><td colspan="6" class="muted">Noch keine Regeln.</td></tr>'}</tbody></table></div></div>`;

  $('#newUser')?.addEventListener('click', () => userDialog(null));
  $$('#view [data-user]').forEach(b => b.addEventListener('click', () => userDialog(S.users.find(u => u.id === b.dataset.user))));
  $$('#view [data-reset]').forEach(b => b.addEventListener('click', async () => {
    const u = S.users.find(x => x.id === b.dataset.reset);
    if (!u?.email) return;
    try { await sendPasswordResetEmail(auth, u.email); toast(`Link an ${u.email} gesendet.`); } catch (e) { fail(e); }
  }));
  $('#initKonten2')?.addEventListener('click', initKonten);
  $('#newKonto')?.addEventListener('click', () => kontoDialog(null));
  $$('#view [data-konto]').forEach(b => b.addEventListener('click', () => kontoDialog(kontoById(b.dataset.konto))));
  $('#newKat')?.addEventListener('click', () => katDialog(null));
  $('#saveKatDefaults')?.addEventListener('click', () => saveKategorien(DEFAULT_KATEGORIEN));
  $('#addKatDefaults')?.addEventListener('click', async () => {
    const ids = new Set(S.kategorien.map(k => k.id));
    const neu = DEFAULT_KATEGORIEN.filter(k => !ids.has(k.id));
    if (!neu.length) { toast('Alle Standard-Kategorien sind schon vorhanden.'); return; }
    await saveKategorien([...S.kategorien, ...neu]).catch(fail);
    toast(`${neu.length} Kategorien ergänzt.`);
  });
  $('#aSave')?.addEventListener('click', async () => {
    const data = { ffName: $('#aFf').value.trim(), gemeinde: $('#aGde').value.trim(), ort: $('#aOrt').value.trim() };
    await setDoc(doc(db, 'config', 'allgemein'), data, { merge: true }).catch(fail);
    toast('Gespeichert.');
  });
  $('#aBriefSave')?.addEventListener('click', async () => {
    const data = {
      strasse: $('#aStr').value.trim(), plzOrt: $('#aPlz').value.trim(), email: $('#aMail').value.trim(),
      kommandant: $('#aKdt').value.trim(), kassier: $('#aKas').value.trim(), rechnungKonto: $('#aKonto').value,
      zahlungsziel: Math.max(0, parseInt($('#aZiel').value, 10) || 0), steuerhinweis: $('#aSteuer').value.trim(),
      rechnungText: $('#aReText').value.trim(), dankText: $('#aDank').value.trim(),
    };
    await setDoc(doc(db, 'config', 'allgemein'), data, { merge: true }).catch(fail);
    toast('Gespeichert.');
  });
  $$('#view [data-kat]').forEach(b => b.addEventListener('click', () => katDialog(katById(b.dataset.kat))));
  $('#newRegel')?.addEventListener('click', () => regelDialog(null));
  $('#addDefaultRegeln')?.addEventListener('click', async () => {
    const vorhanden = new Set(S.regeln.map(r => norm(r.muster)));
    const neu = DEFAULT_REGELN.filter(r => !vorhanden.has(norm(r.muster)) && katById(r.kategorie));
    if (!neu.length) { toast('Alle Standard-Regeln sind schon vorhanden.'); return; }
    await setDoc(doc(db, 'config', 'regeln'), { list: [...S.regeln, ...neu] }).catch(fail);
    toast(`${neu.length} Regeln ergänzt.`);
  });
  $$('#view [data-regel]').forEach(b => b.addEventListener('click', () => regelDialog(+b.dataset.regel)));
  $$('#view [data-up]').forEach(b => b.addEventListener('click', () => {
    const i = +b.dataset.up, list = [...S.regeln];
    [list[i - 1], list[i]] = [list[i], list[i - 1]];
    setDoc(doc(db, 'config', 'regeln'), { list }).catch(fail);
  }));
}

function userDialog(u) {
  const neu = !u;
  const self = u?.id === S.uid;
  modal(neu ? 'Benutzer anlegen' : 'Benutzer bearbeiten', `
    <label>Name<input id="uName" value="${esc(u?.name || '')}" maxlength="60" required></label>
    <label>E-Mail<input type="email" id="uEmail" value="${esc(u?.email || '')}" ${neu ? 'required' : 'disabled'}></label>
    <label>Rolle<select id="uRole" ${self ? 'disabled' : ''}>${Object.entries(ROLE_NAMES).map(([k, n]) => `<option value="${k}" ${u?.role === k ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
    <label class="check" style="margin-top:10px"><input type="checkbox" id="uActive" ${u?.active === false ? '' : 'checked'} ${self ? 'disabled' : ''}> aktiv</label>
    ${neu ? '<p class="muted small">Die Person bekommt eine E-Mail mit einem Link, um ihr Passwort selbst zu setzen.</p>' : ''}`, {
    onOk: async () => {
      const data = { name: $('#uName').value.trim(), role: self ? 'admin' : $('#uRole').value, active: self ? true : $('#uActive').checked };
      if (!data.name) { toast('Name fehlt.', true); return false; }
      if (!neu) {
        await updateDoc(doc(db, 'users', u.id), data);
        logTo(null, 'benutzer', `${data.name}: ${ROLE_NAMES[data.role]}, ${data.active ? 'aktiv' : 'deaktiviert'}`);
        toast('Gespeichert.');
        return;
      }
      const email = $('#uEmail').value.trim().toLowerCase();
      if (!email) { toast('E-Mail fehlt.', true); return false; }
      const uid = await createAuthUser(email);
      await setDoc(doc(db, 'users', uid), { ...data, email, createdAt: serverTimestamp() });
      await sendPasswordResetEmail(auth, email);
      logTo(null, 'benutzer', `Angelegt: ${data.name} (${ROLE_NAMES[data.role]})`);
      toast(`${data.name} angelegt – Einladung an ${email} gesendet.`);
    },
  });
}

// Legt einen Login über eine zweite Firebase-Instanz an, damit der Admin angemeldet bleibt.
async function createAuthUser(email) {
  const secondary = initializeApp(app.options, `create-${Date.now()}`);
  try {
    const tmpPw = crypto.getRandomValues(new Uint32Array(4)).join('-') + 'Aa!';
    const secAuth = getAuth(secondary);
    if (USE_EMULATOR) connectAuthEmulator(secAuth, 'http://127.0.0.1:9099', { disableWarnings: true });
    const cred = await createUserWithEmailAndPassword(secAuth, email, tmpPw);
    await signOut(secAuth);
    return cred.user.uid;
  } catch (e) {
    if (e.code === 'auth/email-already-in-use') throw new Error('Für diese E-Mail gibt es schon einen Login. Die Benutzer-ID steht in der Firebase-Konsole unter Authentication – Profil dort manuell anlegen (siehe README).');
    throw e;
  } finally {
    await deleteApp(secondary);
  }
}

function kontoDialog(k) {
  const neu = !k;
  modal(neu ? 'Konto anlegen' : 'Konto bearbeiten', `
    <label>Name<input id="kName" value="${esc(k?.name || '')}" maxlength="60" required></label>
    <label>IBAN<input id="kIban" value="${esc(k?.iban || '')}" maxlength="40" placeholder="AT.."></label>
    <label>Reihenfolge<input type="number" id="kOrder" value="${k?.order ?? S.konten.length + 1}"></label>
    <label class="check" style="margin-top:10px"><input type="checkbox" id="kOhne" ${k?.ohneKontierung ? 'checked' : ''}> muss nicht kontiert werden (z. B. Mannschaftskassa)</label>
    ${neu ? '<label>Kennung (kurz, ohne Leerzeichen, nicht mehr änderbar)<input id="kId" maxlength="30" pattern="[a-z0-9_]+" placeholder="z. B. sparbuch"></label>' : ''}`, {
    onOk: async () => {
      const data = { name: $('#kName').value.trim(), iban: cleanIban($('#kIban').value), order: Number($('#kOrder').value) || 99, ohneKontierung: $('#kOhne').checked };
      if (!data.name) { toast('Name fehlt.', true); return false; }
      const id = neu ? norm($('#kId').value).replace(/[^a-z0-9_]/g, '') : k.id;
      if (!id) { toast('Bitte eine Kennung angeben (a–z, 0–9).', true); return false; }
      if (neu && kontoById(id)) { toast('Diese Kennung gibt es schon.', true); return false; }
      await setDoc(doc(db, 'konten', id), data, { merge: true });
      logTo(null, 'konten', `${neu ? 'Angelegt' : 'Geändert'}: ${data.name} ${data.iban}`);
    },
  });
}

async function saveKategorien(list) {
  await setDoc(doc(db, 'config', 'kategorien'), { list });
}

function katDialog(k) {
  const neu = !k;
  const used = k && S.buchungen.some(b => parts(b).some(p => p.kategorie === k.id));
  modal(neu ? 'Kategorie anlegen' : 'Kategorie bearbeiten', `
    <div class="row">
      <label style="flex:0 1 100px">Nr.<input id="cNr" value="${esc(k?.nr || '')}" maxlength="10"></label>
      <label>Name<input id="cName" value="${esc(k?.name || '')}" maxlength="80" required></label>
    </div>
    <div class="row">
      <label>Art<select id="cArt">${[['E', 'Einnahme'], ['A', 'Ausgabe'], ['F', 'Festkassa (Ablieferung/Wechselgeld)'], ['U', 'Umbuchung (neutral)']].map(([a, n]) => `<option value="${a}" ${k?.art === a ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
      <label>Nur bei Konto<select id="cKonto">${kontoOptions(k?.konto || '', 'alle Konten')}</select></label>
    </div>
    <div class="row">
      <label>V-P im Gemeinde-Abschluss<input id="cVp" value="${esc(k?.vp || '')}" maxlength="10" placeholder="z. B. 729"></label>
      <label>oder: Eingänge als V-P<input id="cVpE" value="${esc(k?.vpE || '')}" maxlength="10" placeholder="z. B. 829"></label>
      <label>Ausgänge als V-P<input id="cVpA" value="${esc(k?.vpA || '')}" maxlength="10" placeholder="z. B. 729"></label>
    </div>
    <p class="muted small">„V-P“ für Einnahme-/Ausgabe-Kategorien der Feuerwehrkassa (meist gleich der Nr.). Für Festkassa/Umbuchung getrennt nach Eingang und Ausgang. Leer = nicht im Gemeinde-Abschluss.</p>
    <label class="check" style="margin-top:10px"><input type="checkbox" id="cOhneBeleg" ${k?.ohneBeleg ? 'checked' : ''}> braucht keinen Beleg (z. B. Bankspesen, Zinsen) – zählt nicht bei „Ausgaben ohne Beleg“</label>
    ${!neu ? `<label class="check" style="margin-top:10px"><input type="checkbox" id="cInaktiv" ${k.inaktiv ? 'checked' : ''}> inaktiv (wird bei neuen Buchungen nicht mehr angeboten)</label>` : ''}`, {
    extra: !neu ? [{
      label: 'Löschen', cls: 'danger', onClick: async () => {
        if (used) { toast('Die Kategorie wird verwendet. Bitte stattdessen auf „inaktiv“ setzen.', true); return false; }
        if (!confirm(`Kategorie „${k.name}“ löschen? (Buchungen anderer Jahre, die sie noch verwenden, erscheinen dann als unkontiert.)`)) return false;
        await saveKategorien(S.kategorien.filter(x => x.id !== k.id));
      },
    }] : [],
    onOk: async () => {
      const data = { nr: $('#cNr').value.trim(), name: $('#cName').value.trim(), art: $('#cArt').value, konto: $('#cKonto').value,
        vp: $('#cVp').value.trim(), vpE: $('#cVpE').value.trim(), vpA: $('#cVpA').value.trim(), ohneBeleg: $('#cOhneBeleg').checked };
      if (!data.name) { toast('Name fehlt.', true); return false; }
      let list;
      if (neu) list = [...S.kategorien, { id: 'k_' + Date.now().toString(36), ...data }];
      else list = S.kategorien.map(x => x.id === k.id ? { ...x, ...data, inaktiv: $('#cInaktiv').checked } : x);
      await saveKategorien(list);
      logTo(null, 'kategorien', `${neu ? 'Neu' : 'Geändert'}: ${data.nr} ${data.name}`);
    },
  });
}

function regelDialog(idx) {
  const neu = idx === null;
  const r = neu ? { muster: '', richtung: '', konto: '', kategorie: '' } : S.regeln[idx];
  modal(neu ? 'Kontierungsregel anlegen' : 'Kontierungsregel bearbeiten', `
    <label>Bank-Text enthält (mehrere Begriffe mit | trennen)<input id="rMuster" value="${esc(r.muster)}" maxlength="200" required placeholder="z. B. Kontoführung|Entgelt"></label>
    <div class="row">
      <label>Richtung<select id="rRicht"><option value="">Ein- und Ausgänge</option><option value="+" ${r.richtung === '+' ? 'selected' : ''}>nur Eingänge</option><option value="-" ${r.richtung === '-' ? 'selected' : ''}>nur Ausgänge</option></select></label>
      <label>Konto<select id="rKonto">${kontoOptions(r.konto, 'alle Konten')}</select></label>
    </div>
    <label>Kategorie<select id="rKat">${katOptions(r.kategorie, r.richtung === '-' ? -1 : 1, r.konto)}</select></label>
    <p class="muted small" id="rTreffer"></p>`, {
    extra: !neu ? [{ label: 'Löschen', cls: 'danger', onClick: () => setDoc(doc(db, 'config', 'regeln'), { list: S.regeln.filter((_, i) => i !== idx) }) }] : [],
    onOk: async () => {
      const data = { muster: $('#rMuster').value.trim(), richtung: $('#rRicht').value, konto: $('#rKonto').value, kategorie: $('#rKat').value };
      if (!data.muster || !data.kategorie) { toast('Bitte Suchbegriff und Kategorie angeben.', true); return false; }
      const list = [...S.regeln];
      if (neu) list.push(data); else list[idx] = data;
      await setDoc(doc(db, 'config', 'regeln'), { list });
    },
    onOpen: () => {
      const upd = () => {
        const test = { muster: $('#rMuster').value, richtung: $('#rRicht').value, konto: $('#rKonto').value, kategorie: 'x' };
        const n = S.buchungen.filter(b => matchRule([test], b)).length;
        $('#rTreffer').textContent = test.muster.trim() ? `Passt auf ${n} Buchung(en) im Jahr ${S.jahr}.` : '';
      };
      ['#rMuster', '#rRicht', '#rKonto'].forEach(s => $(s).addEventListener('input', upd));
      ['#rRicht', '#rKonto'].forEach(s => $(s).addEventListener('change', () => {
        $('#rKat').innerHTML = katOptions($('#rKat').value, $('#rRicht').value === '-' ? -1 : 1, $('#rKonto').value);
      }));
      upd();
    },
  });
}

// ── Protokoll ────────────────────────────────────────────────────────────────

// ── Belege-Eingang und fehlende Belege ───────────────────────────────────────

/** Speicherort, Dateiname und Beleg-Formular für Belege einer Bankbuchung (wie im Buchungsdialog) */
function belegZiel(b) {
  const fest = verById(b.veranstaltung), kat = katById(b.kategorie);
  return {
    basis: `belege/${b.jahr || S.jahr}/buchung/${b.id}`, alsPdf: true,
    dateiname: () => {
      const { partner, zweck } = splitBankText(b.text || '');
      return belegDateiname({ datum: b.datum, partner: partner || zweck, zusatz: fest ? fest.name.replace(/\s*\d{4}$/, '') : '', betrag: b.betrag, rechnungsNr: rechnungsNrAus(b.text) });
    },
    formular: () => ({ kassa: kontoById(b.konto)?.name || '', datum: b.datum, betrag: b.betrag,
      beschreibung: [kurzBank(b.text), kat ? `Kontierung: ${kat.nr ? kat.nr + ' ' : ''}${kat.name}` : '', fest ? `Fest: ${fest.name}` : ''].filter(Boolean).join('\n') }),
  };
}

/** Text der ersten Seiten eines PDFs (für Datum/Betrag), leer bei Scans ohne Text */
async function pdfText(file, seiten = 2) {
  await ladeSkript(PDFJS);
  window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;
  const pdf = await window.pdfjsLib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  try {
    let t = '';
    for (let i = 1; i <= Math.min(pdf.numPages, seiten); i++) t += ' ' + (await (await pdf.getPage(i)).getTextContent()).items.map(x => x.str).join(' ');
    return t;
  } finally { pdf.destroy(); }
}

/**
 * Viele Belege auf einmal: Datum/Betrag/Rechnungsnummer aus Dateiname (Beleg-Schema) oder PDF-Text erkennen,
 * passende Bankbuchung vorschlagen (sichere Treffer vorausgewählt), dann alle gewählten hochladen und anhängen.
 */
function belegEingang() {
  const E = [];   // { file, info, vorschlaege, wahl, status, url }
  const kandidatenText = b => `${deDate(b.datum)} · ${fmt(b.betrag)} · ${kontoKz(b.konto)} · ${kurzBank(b.text).slice(0, 45)}${b.belege?.length ? ' · 📎' + b.belege.length : ''}`;
  const zeichne = () => {
    const fehlend = S.buchungen.filter(b => fehltBeleg(b, S.kategorien));
    const offen = E.filter(x => x.wahl && x.status !== 'fertig').length;
    $('#eListe').innerHTML = !E.length ? '' : `
      <div class="toolbar" style="margin:10px 0 4px"><span class="muted small">${E.length} Dateien · ${E.filter(x => x.sicher).length} sicher erkannt · ${offen} zum Hochladen gewählt · ${E.filter(x => x.status === 'fertig').length} erledigt</span></div>
      <div class="tablewrap"><table class="t karten eingang"><thead><tr><th>Beleg</th><th>erkannt</th><th>Buchung</th><th></th></tr></thead><tbody>
      ${E.map((x, i) => {
        const vs = x.vorschlaege || [], ids = new Set(vs.map(v => v.buchung.id));
        const rest = fehlend.filter(b => !ids.has(b.id))
          .sort((a, b) => (x.info?.datum ? Math.abs(Date.parse(a.datum) - Date.parse(x.info.datum)) - Math.abs(Date.parse(b.datum) - Date.parse(x.info.datum)) : 0)).slice(0, 60);
        const status = x.status === 'fertig' ? '<span class="chip ok">✅ angehängt</span>'
          : x.status === 'laeuft' ? '<span class="chip">⏳ lädt …</span>'
          : x.status === 'fehler' ? '<span class="chip warn">✕ Fehler</span>'
          : x.status === 'lesen' ? '<span class="chip">🔎 liest …</span>'
          : x.schonDa ? '<span class="chip">schon angehängt</span>'
          : x.wahl ? (x.sicher && x.wahl === vs[0]?.buchung.id ? '<span class="chip ok">✓ sicher</span>' : '<span class="chip warn">gewählt – bitte prüfen</span>')
          : '<span class="chip warn">⚠ zuordnen</span>';
        return `<tr><td class="k-b small"><a href="${x.url}" target="_blank" rel="noopener">📎 ${esc(x.file.name)}</a></td>
          <td class="k-zeile small">${x.info ? `${!x.info.datum ? 'kein Datum' : x.info.datum.length === 7 ? `${x.info.datum.slice(5)}/${x.info.datum.slice(0, 4)}` : deDate(x.info.datum)} · ${x.info.betraege?.length ? x.info.betraege.slice(0, 3).map(fmt).join(' / ') + ' €' : 'kein Betrag'}${x.info.rechnungsNr ? ' · RE ' + esc(x.info.rechnungsNr) : ''}` : ''}</td>
          <td class="k-voll"><select data-ew="${i}" ${x.status === 'fertig' || x.status === 'laeuft' || x.status === 'lesen' ? 'disabled' : ''} style="width:100%">
            <option value="">– nicht zuordnen –</option>
            ${vs.length ? `<optgroup label="Vorschläge (gleicher Betrag)">${vs.slice(0, 6).map(v => `<option value="${esc(v.buchung.id)}" ${x.wahl === v.buchung.id ? 'selected' : ''}>${esc(kandidatenText(v.buchung))}</option>`).join('')}</optgroup>` : ''}
            ${rest.length ? `<optgroup label="Andere Ausgaben ohne Beleg">${rest.map(b => `<option value="${esc(b.id)}" ${x.wahl === b.id ? 'selected' : ''}>${esc(kandidatenText(b))}</option>`).join('')}</optgroup>` : ''}
          </select></td>
          <td class="k-zeile">${status}</td></tr>`;
      }).join('')}</tbody></table></div>`;
    $$('#eListe [data-ew]').forEach(sel => sel.addEventListener('change', () => { E[+sel.dataset.ew].wahl = sel.value; zeichne(); }));
    const ok = $('#dlgForm button[type=submit]');
    if (ok) ok.textContent = offen ? `${offen} Beleg${offen > 1 ? 'e' : ''} zuordnen und hochladen` : 'Zuordnen und hochladen';
  };

  modal('📥 Belege-Eingang', `
    <p class="muted small">Viele Belege (PDF oder Fotos) auf einmal auswählen – am iPad direkt aus dem Drive-Ordner über „Dateien“.
      Die App liest Datum, Betrag und Rechnungsnummer aus dem Dateinamen (Beleg-Schema) bzw. aus dem PDF und schlägt die passende
      Bankbuchung ${S.jahr} vor. <b>Sichere Treffer sind schon ausgewählt</b> – alles andere bitte prüfen oder selbst wählen.</p>
    <label class="btn upl">📄 Belege auswählen<input type="file" id="eDateien" accept="application/pdf,image/*" multiple style="display:none"></label>
    <span class="small muted" id="eStatus"></span>
    <div id="eListe"></div>`, {
    wide: true, cancel: 'Schließen', ok: 'Zuordnen und hochladen',
    onOk: async () => {
      const todo = E.filter(x => x.wahl && x.status !== 'fertig');
      if (!todo.length) { toast('Keine Belege zum Zuordnen gewählt.', true); return false; }
      const listen = new Map();   // Buchung → aktuelle Belegliste (mehrere Belege zur selben Buchung)
      let ok = 0;
      for (const x of todo) {
        const b = S.buchungen.find(y => y.id === x.wahl);
        if (!b) { x.status = 'fehler'; continue; }
        x.status = 'laeuft'; zeichne();
        try {
          const liste = listen.get(b.id) || [...(b.belege || [])];
          const neu = await belegHochladen(x.file, { ...belegZiel(b), nr: liste.length + 1, status: t => { $('#eStatus').textContent = `${x.file.name}: ${t}`; } });
          if (!neu) { x.status = 'fehler'; continue; }
          liste.push(neu); listen.set(b.id, liste);
          await updateDoc(doc(db, 'buchungen', b.id), { belege: liste });
          x.status = 'fertig'; ok++;
        } catch (e) { x.status = 'fehler'; fail(e); }
        zeichne();
      }
      $('#eStatus').textContent = '';
      logTo(null, 'beleg', `Belege-Eingang: ${ok} von ${todo.length} Belegen zugeordnet`);
      toast(`${ok} Beleg${ok === 1 ? '' : 'e'} angehängt.`);
      zeichne();
      return false;   // offen lassen: Rest kann noch zugeordnet werden
    },
  });
  $('#dlg').addEventListener('close', () => E.forEach(x => URL.revokeObjectURL(x.url)), { once: true });
  $('#eDateien').addEventListener('change', async ev => {
    const neu = [...ev.target.files].map(file => ({ file, url: URL.createObjectURL(file), status: 'lesen' }));
    ev.target.value = '';
    E.push(...neu); zeichne();
    const vergeben = new Set(E.filter(x => x.wahl).map(x => x.wahl));
    for (const [n, x] of neu.entries()) {
      $('#eStatus').textContent = `Lese ${n + 1}/${neu.length} …`;
      let info = belegAusDateiname(x.file.name);
      if ((!info.schema || !info.betraege.length) && x.file.type === 'application/pdf') {
        try {
          const t = belegAusText(await pdfText(x.file));
          info = { ...info, datum: info.datum || t.datum, betraege: info.betraege.length ? info.betraege : t.betraege, rechnungsNr: info.rechnungsNr || t.rechnungsNr };
        } catch (e) { console.warn('PDF nicht lesbar', x.file.name, e); }
      }
      x.info = info;
      x.vorschlaege = belegVorschlaege({ ...info, name: x.file.name }, S.buchungen);
      const top = x.vorschlaege[0];
      x.schonDa = !!top?.schonDa;
      if (x.schonDa) x.vorschlaege = [];
      // sicherer Treffer – aber nicht zweimal dieselbe Buchung automatisch wählen
      x.sicher = !!top?.sicher && !vergeben.has(top.buchung.id);
      if (x.sicher) { x.wahl = top.buchung.id; vergeben.add(x.wahl); }
      x.status = '';
      zeichne();
    }
    $('#eStatus').textContent = '';
  });
}

/** Druckliste der Ausgaben, für die noch ein Beleg fehlt (zum Nachfordern / für die Kassaprüfung) */
function druckFehlendeBelege(list) {
  const fehlt = [...list].filter(b => fehltBeleg(b, S.kategorien)).sort(chronoSort);
  const summe = fehlt.reduce((a, b) => a + b.betrag, 0);
  printOut(`<h1>Fehlende Belege ${S.jahr}</h1>
    <p class="meta">Freiwillige Feuerwehr ${esc(S.allgemein.ffName)} · Stand ${deDate(today())} · ${fehlt.length} Ausgaben, zusammen ${fmt(summe)} €</p>
    <table><thead><tr><th>Nr.</th><th>Datum</th><th>Konto</th><th>Empfänger / Zweck</th><th>Kategorie</th><th style="text-align:right">Betrag</th><th>erledigt</th></tr></thead><tbody>
    ${fehlt.map(b => `<tr><td>${S.belegNr.get(b.id) || ''}</td><td>${deDate(b.datum)}</td><td>${esc(kontoById(b.konto)?.name || '')}</td>
      <td>${esc(kurzBank(b.text))}</td><td>${esc(parts(b).length > 1 ? 'aufgeteilt' : katById(b.kategorie) ? `${katById(b.kategorie).nr || ''} ${katById(b.kategorie).name}`.trim() : kontoById(b.konto)?.ohneKontierung ? '' : 'unkontiert')}</td><td style="text-align:right;white-space:nowrap">${fmt(b.betrag)}</td><td>☐</td></tr>`).join('')}
    <tr class="sum"><td colspan="5">Summe</td><td style="text-align:right">${fmt(summe)}</td><td></td></tr></tbody></table>`);
}

// ── Statistik (Kassier und Admin) ────────────────────────────────────────────

const MONATE = ['Jän', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
const euroRund = c => `${(c / 100).toLocaleString('de-DE', { maximumFractionDigits: 0 })} €`;
/** Farbe je Konto: feste Reihenfolge der Konten, nie nach Rang */
const kontoFarbe = id => `var(--serie-${(S.konten.findIndex(k => k.id === id) % 4) + 1})`;

/** „schöne“ Achsenwerte für den Bereich lo..hi (Cent) */
function achse(lo, hi, n = 5) {
  if (lo === hi) { hi = lo + 10000; }
  const roh = (hi - lo) / n, p = 10 ** Math.floor(Math.log10(roh));
  const schritt = [1, 2, 2.5, 5, 10].map(f => f * p).find(s => s >= roh);
  const a = Math.floor(lo / schritt) * schritt, b = Math.ceil(hi / schritt) * schritt;
  const ticks = [];
  for (let v = a; v <= b + schritt / 2; v += schritt) ticks.push(Math.round(v));
  return { lo: a, hi: b, ticks };
}

/** Alle Buchungen und Jahre für den Jahresvergleich – einmal je Sitzung laden */
function statAlleLaden() {
  if (S.statAlle !== undefined) return;
  S.statAlle = null;
  Promise.all([getDocs(collection(db, 'buchungen')), getDocs(collection(db, 'jahre'))]).then(([b, j]) => {
    S.statAlle = b.docs.map(d => ({ id: d.id, ...d.data() }));
    S.statJahre = Object.fromEntries(j.docs.map(d => [d.id, d.data()]));
    render();
  }).catch(e => { S.statAlle = []; S.statJahre = {}; fail(e); });
}

function viewStatistik() {
  statAlleLaden();
  const filter = S.konten.some(k => k.id === S.statKonto) ? S.statKonto : '';
  const ids = filter ? [filter] : S.konten.map(k => k.id);
  const alleIds = S.konten.map(k => k.id);
  // Jahresvergleich (alle Konten einzeln): andere Jahre aus dem einmaligen Laden, das aktuelle Jahr live.
  // Anfangsbestand: eingetragen (bzw. Endsaldo des abgeschlossenen Vorjahres), sonst Endstand des Vorjahres laut Buchungen
  const eingetragen = j => {
    const d = j === S.jahr ? S.jahrDoc : S.statJahre?.[j], vor = j === S.jahr ? S.vorjahrDoc : S.statJahre?.[j - 1];
    const out = {};
    for (const id of alleIds) {
      const x = Number.isInteger(d?.anfang?.[id]) ? d.anfang[id] : vor?.endsalden?.[id];
      if (Number.isInteger(x)) out[id] = x;
    }
    return out;
  };
  const alleJahre = S.statAlle ? jahresVergleich([...S.statAlle.filter(b => b.jahr !== S.jahr), ...S.buchungen], S.kategorien, alleIds, eingetragen) : null;
  const vorjahrEnde = alleJahre?.filter(j => j.jahr < S.jahr).at(-1)?.endeJeKonto || {};
  const anfang = Object.fromEntries(alleIds.map(id => [id, eingetragen(S.jahr)[id] ?? vorjahrEnde[id] ?? 0]));
  const verlauf = kontoVerlauf(S.buchungen, S.konten.map(k => k.id), anfang, S.jahr);
  const wert = p => (filter ? p.stand[filter] : p.gesamt);
  const hoch = verlauf.reduce((a, p) => (wert(p) > wert(a) ? p : a), verlauf[0]);
  const tief = verlauf.reduce((a, p) => (wert(p) < wert(a) ? p : a), verlauf[0]);
  const monate = monatsSummen(S.buchungen, S.kategorien, ids);
  const ein = monate.reduce((a, m) => a + m.einnahmen, 0), aus = monate.reduce((a, m) => a + m.ausgaben, 0);
  const kat = kategorieSummen(S.buchungen, S.kategorien, ids, Object.fromEntries(S.konten.filter(k => k.ohneKontierung).map(k => [k.id, `${k.name} (ohne Kontierung)`])));
  const feste = S.veranstaltungen.map(v => ({ name: v.name, betrag: abrechnungVon(v).ergebnis })).filter(x => x.betrag);
  const kontoName = id => kontoById(id)?.name || id;
  const titelKonto = filter ? kontoName(filter) : 'Gesamt alle Konten';

  const vergleich = S.statAlle ? jahresVergleich([...S.statAlle.filter(b => b.jahr !== S.jahr), ...S.buchungen], S.kategorien, ids, eingetragen) : null;

  const tile = (lbl, val, sub = '') => `<div class="stat"><div class="lbl">${lbl}</div><div class="val">${val}</div>${sub ? `<div class="sub">${sub}</div>` : ''}</div>`;
  const legende = serien => serien.length < 2 ? '' : `<div class="legende">${serien.map(s => `<span><i style="background:${s.farbe}"></i>${esc(s.name)}</span>`).join('')}</div>`;
  const linienSerien = filter
    ? [{ name: kontoName(filter), farbe: kontoFarbe(filter), wert: p => p.stand[filter] }]
    : [...S.konten.map(k => ({ name: k.name, farbe: kontoFarbe(k.id), wert: p => p.stand[k.id] })),
      ...(S.konten.length > 1 ? [{ name: 'Gesamt', farbe: 'var(--text)', wert: p => p.gesamt, gesamt: true }] : [])];
  const balkenSerien = [{ name: 'Einnahmen', farbe: 'var(--serie-1)' }, { name: 'Ausgaben', farbe: 'var(--serie-2)' }];
  const tabelle = (kopf, zeilen) => `<details class="abgleich als-tabelle"><summary class="small">Als Tabelle</summary><div class="tablewrap"><table class="t">
    <thead><tr>${kopf.map((k, i) => `<th class="${i ? 'r' : ''}">${esc(k)}</th>`).join('')}</tr></thead>
    <tbody>${zeilen.map(z => `<tr>${z.map((x, i) => `<td class="${i ? 'r' : ''}">${x}</td>`).join('')}</tr>`).join('')}</tbody></table></div></details>`;
  // Monatsendstände für die Tabelle
  const monatsEnde = MONATE.map((m, i) => {
    const grenze = `${S.jahr}-${String(i + 1).padStart(2, '0')}-31`;
    return verlauf.filter(p => p.datum <= grenze).at(-1);
  });

  $('#view').innerHTML = `
    <div class="card">
      <div class="segment" id="statTabs" role="tablist">
        ${[{ id: '', name: 'Gesamt' }, ...S.konten].map(k => `<button type="button" class="${filter === k.id ? 'aktiv' : ''}" data-stat-konto="${esc(k.id)}">${kurzName(k.name)}</button>`).join('')}
      </div>
      <div class="grid">
        ${tile(`Stand ${titelKonto}`, eur(wert(verlauf.at(-1))), `Anfang ${fmt(wert(verlauf[0]))}${ids.some(id => eingetragen(S.jahr)[id] === undefined && vorjahrEnde[id] !== undefined) ? ' (aus dem Vorjahr berechnet)' : ''} · ${verlauf.length > 1 ? `letzte Buchung ${deDate(verlauf.at(-1).datum)}` : 'noch keine Buchungen'}`)}
        ${tile('Einnahmen / Ausgaben', `<span class="plus">${fmt(ein)}</span> / <span class="minus">${fmt(-aus)}</span>`, `Überschuss ${fmt(ein - aus)} € · ohne Umbuchungen zwischen eigenen Konten`)}
        ${tile('Höchst- und Tiefststand', `${euroRund(wert(hoch))} / ${euroRund(wert(tief))}`, `höchster am ${deDate(hoch.datum)} · tiefster am ${deDate(tief.datum)}`)}
      </div>
    </div>
    <div class="card"><h2>Kontostandsverlauf ${S.jahr} – ${esc(titelKonto)}</h2>
      ${legende(linienSerien)}
      <div class="chart" id="chVerlauf"></div>
      ${tabelle(['Monatsende', ...linienSerien.map(s => s.name)], monatsEnde.map((p, i) => [MONATE[i], ...linienSerien.map(s => p ? fmt(s.wert(p)) : '–')]))}
    </div>
    <div class="card"><h2>Einnahmen und Ausgaben je Monat ${S.jahr}</h2>
      ${legende(balkenSerien)}
      <div class="chart" id="chMonate"></div>
      ${tabelle(['Monat', 'Einnahmen', 'Ausgaben', 'Überschuss'], monate.map((m, i) => [MONATE[i], fmt(m.einnahmen), fmt(m.ausgaben), money(m.einnahmen - m.ausgaben)]))}
    </div>
    <div class="grid stat-zwei">
      <div class="card"><h2>Größte Einnahmen nach Kategorie</h2>${hBalken(topMitRest(kat.einnahmen), 'var(--serie-1)')}</div>
      <div class="card"><h2>Größte Ausgaben nach Kategorie</h2>${hBalken(topMitRest(kat.ausgaben), 'var(--serie-2)')}</div>
    </div>
    ${feste.length ? `<div class="card"><h2>Ergebnis der Veranstaltungen ${S.jahr}</h2>${hBalken(feste, 'var(--serie-1)')}
      <p class="muted small">Ergebnis laut Festkassa-Abrechnung (unabhängig vom gewählten Konto).</p></div>` : ''}
    <div class="card"><h2>Jahresvergleich – ${esc(titelKonto)}</h2>
      ${!vergleich ? '<p class="muted">Lade alle Jahre …</p>' : vergleich.length < 2 ? '<p class="muted">Für einen Vergleich braucht es Buchungen aus mindestens zwei Jahren.</p>' : `
        ${legende(balkenSerien)}<div class="chart" id="chJahre"></div>
        <h3>Stand am Jahresende</h3><div class="chart" id="chJahrEnde"></div>
        ${tabelle(['Jahr', 'Anfang', 'Einnahmen', 'Ausgaben', 'Ende'], vergleich.map(j => [j.jahr, fmt(j.anfang), fmt(j.einnahmen), fmt(j.ausgaben), fmt(j.ende)]))}`}
    </div>`;

  $$('#statTabs [data-stat-konto]').forEach(b => b.addEventListener('click', () => { S.statKonto = b.dataset.statKonto; render(true); }));

  // Diagramme erst zeichnen, wenn die Breite bekannt ist
  const ende = S.jahr === Number(today().slice(0, 4)) ? today() : `${S.jahr}-12-31`;
  linienChart($('#chVerlauf'), {
    x0: Date.parse(`${S.jahr}-01-01`), x1: Date.parse(`${S.jahr}-12-31`), xEnde: Date.parse(ende),
    punkte: verlauf.map(p => ({ x: Date.parse(p.datum), datum: p.datum, p })),
    serien: linienSerien,
  });
  balkenChart($('#chMonate'), monate.map((m, i) => ({ label: MONATE[i], titel: `${MONATE[i]} ${S.jahr}`, werte: [m.einnahmen, m.ausgaben] })), balkenSerien);
  if (vergleich?.length > 1) {
    balkenChart($('#chJahre'), vergleich.map(j => ({ label: String(j.jahr), titel: String(j.jahr), werte: [j.einnahmen, j.ausgaben] })), balkenSerien);
    balkenChart($('#chJahrEnde'), vergleich.map(j => ({ label: String(j.jahr), titel: `Stand 31.12.${j.jahr}`, werte: [j.ende] })), [{ name: 'Stand', farbe: 'var(--serie-1)' }]);
  }
}

/** Waagrechte Balken (eine Reihe) als HTML – mit Betrag am Balken; negative Werte nach links */
function hBalken(liste, farbe) {
  if (!liste.length) return '<p class="muted">Keine Daten.</p>';
  const max = Math.max(...liste.map(x => x.betrag), 0), min = Math.min(...liste.map(x => x.betrag), 0);
  const spanne = max - min || 1, null0 = (-min / spanne) * 100;
  return `<div class="hbalken">${liste.map(x => {
    const w = (Math.abs(x.betrag) / spanne) * 100, links = x.betrag < 0 ? null0 - w : null0;
    return `<div class="hb-zeile" title="${esc(x.name)}: ${fmt(x.betrag)} €"><div class="hb-name">${esc(x.name)}</div>
      <div class="hb-spur"><div class="hb-balken${x.betrag < 0 ? ' neg' : ''}" style="left:${links.toFixed(2)}%;width:${Math.max(w, 0.4).toFixed(2)}%;background:${x.rest ? 'var(--muted)' : farbe}"></div></div>
      <div class="hb-wert">${fmt(x.betrag)}</div></div>`;
  }).join('')}</div>`;
}

/** Tooltip in einem Diagramm-Container anzeigen */
function chartTip(box, html, x, y) {
  let tip = box.querySelector('.chart-tip');
  if (!tip) { tip = document.createElement('div'); tip.className = 'chart-tip'; box.appendChild(tip); }
  if (!html) { tip.hidden = true; return; }
  tip.hidden = false;
  tip.innerHTML = html;
  const w = tip.offsetWidth, bw = box.clientWidth;
  tip.style.left = `${Math.min(Math.max(x - w / 2, 0), bw - w)}px`;
  tip.style.top = `${Math.max(y - tip.offsetHeight - 10, 0)}px`;
}

/** Treppen-Liniendiagramm Kontostand (Stand ändert sich an Buchungstagen) mit Fadenkreuz und Tooltip */
function linienChart(box, { x0, x1, xEnde, punkte, serien }) {
  if (!box) return;
  const W = Math.max(box.clientWidth, 280), H = W < 500 ? 220 : 280;
  const m = { l: W < 500 ? 46 : 64, r: 12, t: 12, b: 26 };
  const werte = punkte.flatMap(pt => serien.map(s => s.wert(pt.p)));
  const ax = achse(Math.min(0, ...werte), Math.max(0, ...werte), W < 500 ? 4 : 5);
  const X = t => m.l + ((t - x0) / (x1 - x0)) * (W - m.l - m.r);
  const Y = c => m.t + (1 - (c - ax.lo) / (ax.hi - ax.lo)) * (H - m.t - m.b);
  const kurz = c => (Math.abs(c) >= 100000000 ? `${(c / 100000000).toLocaleString('de-DE')} Mio` : Math.abs(c) >= 100000 ? `${(c / 100000).toLocaleString('de-DE')}k` : (c / 100).toLocaleString('de-DE'));
  const pfad = s => {
    let d = '';
    punkte.forEach((pt, i) => {
      const x = X(pt.x), y = Y(s.wert(pt.p));
      d += i ? ` H${x.toFixed(1)} V${y.toFixed(1)}` : `M${x.toFixed(1)} ${y.toFixed(1)}`;
    });
    return d + ` H${X(Math.max(xEnde, punkte.at(-1).x)).toFixed(1)}`;
  };
  const monatsTicks = MONATE.map((n, i) => ({ n, x: X(Date.parse(`${new Date(x0).getUTCFullYear()}-${String(i + 1).padStart(2, '0')}-01`)) }));
  box.innerHTML = `<svg width="${W}" height="${H}" role="img" aria-label="Kontostandsverlauf">
    ${ax.ticks.map(t => `<line class="gitter${t === 0 ? ' null' : ''}" x1="${m.l}" x2="${W - m.r}" y1="${Y(t)}" y2="${Y(t)}"/><text class="achse" x="${m.l - 6}" y="${Y(t) + 4}" text-anchor="end">${kurz(t)}</text>`).join('')}
    ${monatsTicks.map((t, i) => (W < 500 && i % 2) ? '' : `<text class="achse" x="${t.x + 2}" y="${H - 8}">${t.n}</text>`).join('')}
    ${serien.map(s => `<path d="${pfad(s)}" fill="none" stroke="${s.farbe}" stroke-width="2" ${s.gesamt ? 'stroke-dasharray="5 4"' : ''} stroke-linejoin="round"/>`).join('')}
    <line class="kreuz" y1="${m.t}" y2="${H - m.b}" visibility="hidden"/>
    <g class="marker"></g>
    <rect x="${m.l}" y="0" width="${W - m.l - m.r}" height="${H}" fill="transparent" class="fang"/>
  </svg>`;
  const svg = box.querySelector('svg'), kreuz = svg.querySelector('.kreuz'), marker = svg.querySelector('.marker');
  const zeige = ev => {
    const r = svg.getBoundingClientRect(), px = ev.clientX - r.left;
    const t = x0 + ((px - m.l) / (W - m.l - m.r)) * (x1 - x0);
    if (t < x0 || t > Math.max(xEnde, punkte.at(-1).x) + 86400000) return weg();
    const pt = [...punkte].reverse().find(p => p.x <= t) || punkte[0];
    kreuz.setAttribute('x1', px); kreuz.setAttribute('x2', px); kreuz.setAttribute('visibility', 'visible');
    marker.innerHTML = serien.map(s => `<circle cx="${px}" cy="${Y(s.wert(pt.p))}" r="4.5" fill="${s.farbe}" stroke="var(--card)" stroke-width="2"/>`).join('');
    chartTip(box, `<b>${deDate(new Date(t).toISOString().slice(0, 10))}</b>${pt.datum !== new Date(t).toISOString().slice(0, 10) ? `<span class="muted"> · Stand seit ${deDate(pt.datum)}</span>` : ''}
      ${serien.map(s => `<div><i style="background:${s.farbe}"></i>${esc(s.name)} <b>${fmt(s.wert(pt.p))}</b></div>`).join('')}`, px, m.t + 20);
  };
  const weg = () => { kreuz.setAttribute('visibility', 'hidden'); marker.innerHTML = ''; chartTip(box, ''); };
  svg.addEventListener('pointermove', zeige);
  svg.addEventListener('pointerdown', zeige);
  svg.addEventListener('pointerleave', weg);
}

/** Gruppierte senkrechte Balken (z. B. Einnahmen/Ausgaben je Monat) mit Tooltip je Gruppe */
function balkenChart(box, gruppen, serien) {
  if (!box) return;
  const W = Math.max(box.clientWidth, 280), H = W < 500 ? 200 : 240;
  const m = { l: W < 500 ? 46 : 64, r: 8, t: 10, b: 24 };
  const werte = gruppen.flatMap(g => g.werte);
  const ax = achse(Math.min(0, ...werte), Math.max(0, ...werte), 4);
  const bw = (W - m.l - m.r) / gruppen.length;
  const Y = c => m.t + (1 - (c - ax.lo) / (ax.hi - ax.lo)) * (H - m.t - m.b);
  const innen = Math.min(bw * 0.8, serien.length * 28), sb = (innen - (serien.length - 1) * 2) / serien.length;
  const kurz = c => (Math.abs(c) >= 100000 ? `${(c / 100000).toLocaleString('de-DE')}k` : (c / 100).toLocaleString('de-DE'));
  // Balken mit 4px runder Oberkante, unten am Nullpunkt bündig
  const balken = (x, w, v, farbe) => {
    const y0 = Y(0), y1 = Y(v), h = Math.abs(y1 - y0);
    if (h < 0.5) return '';
    const r = Math.min(4, w / 2, h), oben = v >= 0;
    const ys = oben ? y1 : y1, yb = y0;
    return oben
      ? `<path d="M${x} ${yb} V${ys + r} Q${x} ${ys} ${x + r} ${ys} H${x + w - r} Q${x + w} ${ys} ${x + w} ${ys + r} V${yb} Z" fill="${farbe}"/>`
      : `<path d="M${x} ${yb} V${ys - r} Q${x} ${ys} ${x + r} ${ys} H${x + w - r} Q${x + w} ${ys} ${x + w} ${ys - r} V${yb} Z" fill="${farbe}"/>`;
  };
  box.innerHTML = `<svg width="${W}" height="${H}" role="img" aria-label="${esc(serien.map(s => s.name).join(' und '))}">
    ${ax.ticks.map(t => `<line class="gitter${t === 0 ? ' null' : ''}" x1="${m.l}" x2="${W - m.r}" y1="${Y(t)}" y2="${Y(t)}"/><text class="achse" x="${m.l - 6}" y="${Y(t) + 4}" text-anchor="end">${kurz(t)}</text>`).join('')}
    ${gruppen.map((g, i) => {
      const gx = m.l + i * bw + (bw - innen) / 2;
      return `<g class="gruppe" data-i="${i}"><rect class="hl" x="${m.l + i * bw}" y="${m.t}" width="${bw}" height="${H - m.t - m.b}"/>
        ${g.werte.map((v, j) => balken(gx + j * (sb + 2), sb, v, serien[j].farbe)).join('')}
        ${(W < 500 && gruppen.length > 8 && i % 2) ? '' : `<text class="achse" x="${m.l + i * bw + bw / 2}" y="${H - 7}" text-anchor="middle">${esc(g.label)}</text>`}</g>`;
    }).join('')}
  </svg>`;
  const svg = box.querySelector('svg');
  const zeige = ev => {
    const r = svg.getBoundingClientRect(), i = Math.floor((ev.clientX - r.left - m.l) / bw);
    svg.querySelectorAll('.gruppe').forEach(el => el.classList.toggle('an', Number(el.dataset.i) === i));
    const g = gruppen[i];
    if (!g) return chartTip(box, '');
    chartTip(box, `<b>${esc(g.titel)}</b>${serien.map((s, j) => `<div><i style="background:${s.farbe}"></i>${esc(s.name)} <b>${fmt(g.werte[j])}</b></div>`).join('')}
      ${g.werte.length === 2 ? `<div class="muted">Überschuss ${fmt(g.werte[0] - g.werte[1])}</div>` : ''}`, m.l + i * bw + bw / 2, Y(Math.max(...g.werte, 0)));
  };
  svg.addEventListener('pointermove', zeige);
  svg.addEventListener('pointerdown', zeige);
  svg.addEventListener('pointerleave', () => { svg.querySelectorAll('.gruppe').forEach(el => el.classList.remove('an')); chartTip(box, ''); });
}
// Bei geänderter Breite (Drehen am iPad, Fenster) neu zeichnen
window.addEventListener('resize', () => {
  if (S.tab !== 'statistik') return;
  clearTimeout(viewStatistik.t);
  viewStatistik.t = setTimeout(() => render(), 200);
});

function viewProtokoll() {
  if (!S.log) {
    S.log = [];
    S.unsub.push(onSnapshot(query(collection(db, 'log'), orderBy('wann', 'desc'), limit(1000)), snap => {
      S.log = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      render();
    }, fail));
  }
  const q = norm(S.logQ || '');
  const liste = S.log.filter(l => !q || norm(`${l.aktion} ${l.name} ${l.text}`).includes(q));
  $('#view').innerHTML = `<div class="card"><h2>Änderungsprotokoll</h2>
    <p class="muted small">Jede Änderung wird hier festgehalten und kann nicht gelöscht werden – für die Kassaprüfung. Angezeigt werden die letzten 1000 Einträge.</p>
    <div class="toolbar"><label class="grow">Suche<input id="logQ" value="${esc(S.logQ || '')}" placeholder="z. B. Sonnwendfeuer, Wechselgeld, 3.055,00, Name …"></label>
      <span class="muted small" style="align-self:end">${liste.length} von ${S.log.length} Einträgen</span></div>
    <div class="tablewrap"><table class="t protokoll"><thead><tr><th>Zeitpunkt</th><th>Wer</th><th>Aktion</th><th>Details</th></tr></thead><tbody>
    ${liste.map(l => `<tr><td class="nowrap small">${l.wann?.toDate ? l.wann.toDate().toLocaleString('de-AT') : '…'}</td><td class="small">${esc(l.name || userName(l.uid))}</td><td class="small">${esc(l.aktion)}</td><td class="small">${esc(l.text)}</td></tr>`).join('')
    || '<tr><td colspan="4" class="muted">Keine Einträge.</td></tr>'}</tbody></table></div></div>`;
  $('#logQ').addEventListener('input', e => {
    S.logQ = e.target.value;
    clearTimeout(viewProtokoll.t);
    viewProtokoll.t = setTimeout(() => { S.dirty = false; render(true); }, 250);
  });
}
