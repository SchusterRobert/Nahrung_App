"use strict";
const API = "https://generativelanguage.googleapis.com/v1beta";
const $ = s => document.querySelector(s);
const HAUPT = ["ENERCC", "PROT625", "FAT", "FASAT", "CHO", "SUGAR", "FIBT", "NACL"];
const UNTER = new Set(["FASAT", "SUGAR"]);
const STATUS_TEXT = { fehlt: "kein Wert im BLS", spuren: "Spuren", "<LOD": "unter Nachweisgrenze",
  "<LOQ": "unter Bestimmungsgrenze", "<LOD/<LOQ": "unter Nachweis-/Bestimmungsgrenze" };

let BLS = null, bild = null, positionen = [], kiModell = "";

// ---------- Hilfen ----------
const speicher = {
  get: (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }
};
function zahl(v, einheit) {
  if (einheit === "kcal" || einheit === "kJ") return v === null || v === undefined ? "–" : Math.round(v).toLocaleString("de-DE");
  if (v === null || v === undefined) return "–";
  if (v > 0 && v < 0.01) return "< 0,01";
  const a = Math.abs(v), d = a >= 100 ? 0 : a >= 10 ? 1 : a >= 1 ? 1 : 2;
  return v.toLocaleString("de-DE", { minimumFractionDigits: 0, maximumFractionDigits: d });
}
function status(text, fehler) { const s = $("#status"); s.textContent = text; s.classList.toggle("fehler", !!fehler); }
function el(tag, attrs = {}, ...kinder) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) k === "class" ? e.className = v : e.setAttribute(k, v);
  for (const k of kinder) e.append(k);
  return e;
}

// ---------- Daten laden ----------
async function ladeDaten() {
  status("Lade Nährwertdatenbank (BLS 4.0) …");
  const r = await fetch("daten/bls.json");
  BLS = Logik.ladeBLS(await r.json());
  $("#quelle").textContent = `Quelle: ${BLS.quelle}. Werte je 100 g essbarer Anteil, hochgerechnet auf die Gramm. ` +
    `Anzeige gerundet; gerechnet wird mit den ungerundeten BLS-Werten.`;
  status(`${BLS.lm.length.toLocaleString("de-DE")} Lebensmittel geladen. Foto aufnehmen oder wählen.`);
}

// ---------- Einstellungen / Modelle ----------
function einstellungenLaden() {
  $("#schluessel").value = speicher.get("schluessel", "");
  $("#zweiterSchritt").checked = speicher.get("zweiterSchritt", true);
  const m = speicher.get("modell", "");
  if (m) $("#modell").innerHTML = `<option value="${m}">${m}</option>`;
  if (!speicher.get("schluessel", "")) $("#einstellungen").hidden = false;
}
async function modelleLaden() {
  const key = $("#schluessel").value.trim();
  if (!key) return status("Bitte zuerst den API-Schlüssel eintragen.", true);
  status("Lade verfügbare Modelle …");
  try {
    const r = await fetch(`${API}/models?pageSize=200`, { headers: { "x-goog-api-key": key } });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error?.message || r.status);
    const liste = j.models
      .filter(m => (m.supportedGenerationMethods || []).includes("generateContent"))
      .map(m => m.name.replace("models/", ""))
      .filter(n => n.startsWith("gemini") && !/image|tts|live|audio|embed|robotics|computer|thinking-exp/.test(n));
    const version = n => parseFloat((n.match(/gemini-(\d+(\.\d+)?)/) || [0, 0])[1]);
    liste.sort((a, b) => version(b) - version(a) || a.localeCompare(b));
    const empfohlen = liste.find(n => /flash/.test(n) && !/lite|preview|exp/.test(n)) || liste[0];
    speicher.set("modelle", liste);
    const aktuell = speicher.get("modell", "") || empfohlen;
    $("#modell").innerHTML = liste.map(n => `<option value="${n}" ${n === aktuell ? "selected" : ""}>${n}${n === empfohlen ? "  (empfohlen)" : ""}</option>`).join("");
    status(`${liste.length} Modelle gefunden. Mit „Speichern“ übernehmen.`);
  } catch (e) { status("Modelle konnten nicht geladen werden: " + e.message, true); }
}
function einstellungenSpeichern() {
  speicher.set("schluessel", $("#schluessel").value.trim());
  speicher.set("modell", $("#modell").value);
  speicher.set("zweiterSchritt", $("#zweiterSchritt").checked);
  $("#einstellungen").hidden = true;
  status("Einstellungen gespeichert.");
  $("#btnAnalyse").disabled = !bild;
}

// ---------- Foto ----------
async function fotoGewaehlt(datei) {
  const url = URL.createObjectURL(datei);
  const img = new Image();
  await new Promise((ok, f) => { img.onload = ok; img.onerror = f; img.src = url; });
  const max = 1280, f = Math.min(1, max / Math.max(img.width, img.height));
  const c = document.createElement("canvas");
  c.width = Math.round(img.width * f); c.height = Math.round(img.height * f);
  c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
  const dataUrl = c.toDataURL("image/jpeg", 0.85);
  bild = dataUrl.split(",")[1];
  $("#vorschau").src = dataUrl; $("#vorschau").hidden = false;
  $("#fotoText").textContent = "📷 Anderes Foto";
  URL.revokeObjectURL(url);
  $("#btnAnalyse").disabled = false;
  status("Bereit zur Analyse.");
}

// ---------- KI ----------
// Anfrage an Gemini mit automatischer Wiederholung bei Überlastung (503/500/429)
// und – falls das gewählte Modell weiter überlastet ist – Ausweichen auf ein zweites Modell.
const pause = ms => new Promise(r => setTimeout(r, ms));
async function geminiEinmal(modell, teile, schema) {
  const key = speicher.get("schluessel", "");
  const r = await fetch(`${API}/models/${modell}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({ contents: [{ parts: teile }],
      generationConfig: { responseMimeType: "application/json", responseSchema: schema } })
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j.error?.message || ("HTTP " + r.status)); e.code = r.status; throw e; }
  const text = j.candidates?.[0]?.content?.parts?.map(p => p.text || "").join("") || "";
  return JSON.parse(text);
}
async function gemini(teile, schema) {
  const key = speicher.get("schluessel", ""), modell = speicher.get("modell", "");
  if (!key || !modell) throw new Error("Bitte in den Einstellungen Schlüssel und Modell festlegen.");
  const ausweich = speicher.get("modelle", []).find(m => m !== modell && /flash/.test(m) && !/preview|exp/.test(m));
  const versuche = [[modell, 0], [modell, 2000], [modell, 5000], ...(ausweich ? [[ausweich, 1000]] : [])];
  let letzter;
  for (const [m, warten] of versuche) {
    if (warten) { status(`Modell ausgelastet – neuer Versuch${m !== modell ? " mit " + m : ""} …`); await pause(warten); }
    try { const erg = await geminiEinmal(m, teile, schema); kiModell = m; return erg; }
    catch (e) {
      letzter = e;
      if (![429, 500, 503].includes(e.code)) throw e;      // nur bei Überlastung wiederholen
    }
  }
  if (letzter.code === 429) throw new Error("Kostenloses Kontingent für den Moment erschöpft (429). Später erneut versuchen.");
  throw new Error("Google-Server gerade überlastet, auch nach mehreren Versuchen: " + letzter.message);
}

const PROMPT_FOTO = `Du analysierst ein Foto einer Mahlzeit für ein persönliches Ernährungstagebuch.
Aufgabe:
1. Liste jede sichtbare essbare Komponente einzeln auf (z. B. Reis, Soße und Fleisch getrennt; Brot und Belag getrennt).
2. Schätze die Menge jeder Komponente in Gramm im verzehrfertigen Zustand, dazu eine realistische Spanne (min/max).
   Orientiere dich an Tellergröße, Besteck und typischen Portionsgrößen.
3. Nenne zu jeder Komponente 2 bis 4 deutsche Suchbegriffe im Stil des Bundeslebensmittelschlüssels:
   Lebensmittel zuerst, dann Zubereitung, z. B. "Reis poliert gekocht", "Hähnchen Brustfilet gebraten", "Broccoli gedünstet", "Kartoffel geschält gekocht".
4. Gib KEINE Nährwerte, Kalorien oder Makros an – die werden aus einer amtlichen Datenbank ermittelt.
5. Wenn du etwas nicht sicher erkennst, sag das ehrlich (sicherheit "niedrig") und begründe kurz.
Ist keine Mahlzeit zu sehen, gib eine leere Liste zurück und erkläre es in "hinweise".`;

const SCHEMA_FOTO = { type: "OBJECT", properties: {
  komponenten: { type: "ARRAY", items: { type: "OBJECT", properties: {
    bezeichnung: { type: "STRING" }, zubereitung: { type: "STRING" },
    gramm: { type: "NUMBER" }, gramm_min: { type: "NUMBER" }, gramm_max: { type: "NUMBER" },
    sicherheit: { type: "STRING", enum: ["hoch", "mittel", "niedrig"] },
    suchbegriffe: { type: "ARRAY", items: { type: "STRING" } },
    begruendung: { type: "STRING" } },
    required: ["bezeichnung", "gramm", "gramm_min", "gramm_max", "sicherheit", "suchbegriffe"] } },
  hinweise: { type: "STRING" } }, required: ["komponenten"] };

const SCHEMA_ZUORDNUNG = { type: "OBJECT", properties: {
  zuordnungen: { type: "ARRAY", items: { type: "OBJECT", properties: {
    nr: { type: "INTEGER" }, code: { type: "STRING" }, begruendung: { type: "STRING" } },
    required: ["nr", "code"] } } }, required: ["zuordnungen"] };

async function analysieren() {
  $("#btnAnalyse").disabled = true;
  let warnung = "";
  try {
    status("Schritt 1: KI erkennt die Komponenten …");
    const erk = await gemini([{ inline_data: { mime_type: "image/jpeg", data: bild } }, { text: PROMPT_FOTO }], SCHEMA_FOTO);
    if (!erk.komponenten?.length) { status("Keine Lebensmittel erkannt. " + (erk.hinweise || ""), true); return; }

    positionen = erk.komponenten.map((k, i) => {
      const kand = Logik.kandidaten(BLS, [...(k.suchbegriffe || []), `${k.bezeichnung} ${k.zubereitung || ""}`, k.bezeichnung]);
      return { nr: i, ki: k, kandidaten: kand, lm: kand[0] || null, kiCode: kand[0]?.code || "",
               gramm: Math.round(k.gramm), gewogen: false, zuordnung: "Suchtreffer" };
    });

    if (speicher.get("zweiterSchritt", true)) {
      status("Schritt 2: KI wählt passende BLS-Einträge aus der Liste …");
      const anfrage = positionen.map(p => ({ nr: p.nr, bezeichnung: p.ki.bezeichnung, zubereitung: p.ki.zubereitung || "",
        kandidaten: p.kandidaten.map(l => ({ code: l.code, name: l.name })) }));
      const text = `Ordne jede Komponente einer Mahlzeit dem am besten passenden Eintrag des Bundeslebensmittelschlüssels zu.
Wähle AUSSCHLIESSLICH einen Code aus der jeweiligen Kandidatenliste. Achte auf die Zubereitung (roh/gekocht/gebraten).
Passt kein Kandidat, gib als code einen leeren String zurück.
${JSON.stringify(anfrage)}`;
      try {
        const z = await gemini([{ text }], SCHEMA_ZUORDNUNG);
        positionen.forEach(p => p.zuordnung = "Suchtreffer (KI hat keinen Code zurückgegeben)");
        for (const a of z.zuordnungen || []) {
          const p = positionen.find(p => p.nr === a.nr);
          if (!p) continue;
          const l = p.kandidaten.find(l => l.code === a.code);   // nur Codes aus der Liste akzeptieren
          if (l) { p.lm = l; p.kiCode = l.code; p.zuordnung = "KI-Auswahl"; p.begruendung = a.begruendung; }
          else if (a.code === "") { p.lm = null; p.kiCode = ""; p.zuordnung = "KI: kein passender Eintrag"; }
          else p.zuordnung = `Suchtreffer (KI-Code ${a.code} nicht in der Liste, verworfen)`;
        }
      } catch (e) {
        warnung = "Schritt 2 (Zuordnung) fehlgeschlagen: " + e.message;
        positionen.forEach(p => p.zuordnung = "Suchtreffer (KI-Zuordnung fehlgeschlagen)");
      }
    }
    zeichnen();
    if (warnung) status(warnung, true);
    else status(erk.hinweise ? "Hinweis der KI: " + erk.hinweise : "Fertig. Bitte Lebensmittel und Gramm prüfen.");
  } catch (e) { status(e.message, true); }
  finally { $("#btnAnalyse").disabled = false; }
}

// ---------- Darstellung ----------
function miniZeile(p) {
  if (!p.lm) return `<span class="warn">Kein BLS-Eintrag gewählt – fließt nicht in die Summe ein.</span>`;
  const w = Logik.portion(p.lm, p.gramm || 0);
  const t = (c, e) => w[c].v === null ? `<span class="warn">${STATUS_TEXT[w[c].s] || "–"}</span>` : `${zahl(w[c].v, e)} ${e}`;
  return `<b>${t("ENERCC", "kcal")}</b> · Eiweiß ${t("PROT625", "g")} · Fett ${t("FAT", "g")} · KH ${t("CHO", "g")} · Salz ${t("NACL", "g")}`;
}
function je100Tabelle(p) {
  if (!p.lm) return "";
  return BLS.codes.map(c => {
    const w = p.lm.werte[c], n = BLS.naehrstoffe[c];
    const wert = w.v === null ? `<span class="warn">${STATUS_TEXT[w.s] || w.s}</span>` : `${zahl(w.v)} ${n.einheit}`;
    return `<tr><td>${n.name}</td><td class="zahl">${wert}</td><td class="klein">${w.h}${w.s === "unvollstaendig" ? " · unvollständig" : ""}</td></tr>`;
  }).join("") + `<tr><td colspan="3" class="klein">BLS-Code ${p.lm.code}${p.lm.hinweis ? " · " + p.lm.hinweis : ""}</td></tr>`;
}

function zeichnen() {
  const box = $("#positionen"); box.innerHTML = "";
  positionen.forEach(p => {
    const k = $("#tplPosition").content.firstElementChild.cloneNode(true);
    const ki = p.ki;
    k.querySelector(".ki").textContent = ki ? `${ki.bezeichnung}${ki.zubereitung ? ", " + ki.zubereitung : ""}` : "Manuell hinzugefügt";
    k.querySelector(".kiinfo").textContent = ki
      ? `KI-Schätzung: ${Math.round(ki.gramm)} g (${Math.round(ki.gramm_min)}–${Math.round(ki.gramm_max)} g) · Sicherheit ${ki.sicherheit}` +
        ` · Zuordnung: ${p.zuordnung}${p.begruendung ? " – " + p.begruendung : ""}` +
        ` · Suchbegriffe: ${(ki.suchbegriffe || []).join(", ")}`
      : "";
    const g = k.querySelector(".gramm input"); g.value = p.gramm || "";
    g.oninput = () => { p.gramm = parseFloat(g.value) || 0; aktualisieren(); };
    const gw = k.querySelector(".gewogen"); gw.checked = p.gewogen; gw.onchange = () => p.gewogen = gw.checked;

    const sel = k.querySelector(".auswahl");
    const optionen = () => {
      const liste = p.lm && !p.kandidaten.includes(p.lm) ? [p.lm, ...p.kandidaten] : p.kandidaten;
      sel.innerHTML = `<option value="">– kein passender Eintrag –</option>` +
        liste.map(l => `<option value="${l.code}" ${p.lm === l ? "selected" : ""}>${l.name}</option>`).join("");
    };
    optionen();
    sel.onchange = () => { p.lm = BLS.nachCode[sel.value] || null; p.zuordnung = "von dir geändert"; zeichnen(); };

    const such = k.querySelector(".suche"), tr = k.querySelector(".treffer");
    such.oninput = () => {
      tr.innerHTML = "";
      if (such.value.trim().length < 2) return;
      for (const l of Logik.suche(BLS, such.value, 10)) {
        const b = el("button", {}, l.name);
        b.onclick = () => { p.lm = l; p.zuordnung = "von dir geändert"; if (!p.kandidaten.includes(l)) p.kandidaten.unshift(l); zeichnen(); };
        tr.append(b);
      }
    };
    k.querySelector(".entfernen").onclick = () => { positionen = positionen.filter(x => x !== p); zeichnen(); };
    p.karte = k;
    box.append(k);
  });
  $("#ergebnis").hidden = false;
  aktualisieren();
}

function aktualisieren() {
  for (const p of positionen) {
    if (!p.karte) continue;
    p.karte.querySelector(".mini").innerHTML = miniZeile(p);
    p.karte.querySelector(".je100").innerHTML = je100Tabelle(p);
  }
  const s = Logik.summe(positionen, BLS.codes);
  const zeile = c => {
    const n = BLS.naehrstoffe[c], r = s[c];
    let hinweis = "";
    if (r.fehlt.length) hinweis = `<div class="klein warn">mindestens – kein Wert für: ${r.fehlt.join(", ")}</div>`;
    else if (r.unvoll.length) hinweis = `<div class="klein warn">unvollständig berechnet bei: ${r.unvoll.join(", ")}</div>`;
    else if (r.spuren.length) hinweis = `<div class="klein">zzgl. Spuren aus: ${r.spuren.join(", ")}</div>`;
    const kl = HAUPT.includes(c) ? (UNTER.has(c) ? "unter" : "haupt") : "";
    return `<tr class="${kl}"><td>${n.name}${hinweis}</td><td class="zahl">${r.fehlt.length ? "≥ " : ""}${zahl(r.v, n.einheit)} ${n.einheit}</td></tr>`;
  };
  const rest = BLS.codes.filter(c => !HAUPT.includes(c) && c !== "ENERCJ");
  $("#summe").innerHTML = HAUPT.map(zeile).join("") + `<tr><td colspan="2" class="klein"><br>Weitere Nährstoffe</td></tr>` + rest.map(zeile).join("");
}

function hinzufuegen() {
  positionen.push({ nr: positionen.length, ki: null, kandidaten: [], lm: null, kiCode: "", gramm: 100, gewogen: false, zuordnung: "manuell" });
  zeichnen();
  positionen[positionen.length - 1].karte.querySelector(".suche").focus();
}

// ---------- Prüfprotokoll ----------
function protokollSpeichern() {
  const s = Logik.summe(positionen, BLS.codes);
  const eintrag = { zeit: new Date().toISOString(), modell: kiModell,
    positionen: positionen.map(p => ({
      ki_bezeichnung: p.ki ? `${p.ki.bezeichnung} ${p.ki.zubereitung || ""}`.trim() : null,
      ki_gramm: p.ki ? p.ki.gramm : null, ki_min: p.ki?.gramm_min ?? null, ki_max: p.ki?.gramm_max ?? null,
      ki_sicherheit: p.ki?.sicherheit ?? null, ki_code: p.kiCode || null,
      code: p.lm?.code || null, name: p.lm?.name || null, gramm: p.gramm, gewogen: p.gewogen })),
    summe: Object.fromEntries(HAUPT.map(c => [c, s[c].v])) };
  const prot = speicher.get("protokoll", []); prot.push(eintrag); speicher.set("protokoll", prot);
  auswerten();
  status("Im Prüfprotokoll gespeichert.");
}
function auswerten() {
  const prot = speicher.get("protokoll", []);
  if (!prot.length) { $("#auswertung").textContent = "Noch keine Einträge."; return; }
  const alle = prot.flatMap(e => e.positionen).filter(p => p.ki_bezeichnung);
  const gew = alle.filter(p => p.gewogen && p.gramm > 0);
  const zuord = alle.filter(p => p.code);
  const richtig = zuord.filter(p => p.ki_code === p.code).length;
  let html = `${prot.length} Mahlzeiten · ${alle.length} KI-Komponenten<br>`;
  html += `BLS-Zuordnung der KI übernommen: <b>${zuord.length ? Math.round(100 * richtig / zuord.length) : 0} %</b> (${richtig} von ${zuord.length})<br>`;
  if (gew.length) {
    const abw = gew.map(p => (p.ki_gramm - p.gramm) / p.gramm * 100);
    const mittel = abw.reduce((a, b) => a + Math.abs(b), 0) / abw.length;
    const tendenz = abw.reduce((a, b) => a + b, 0) / abw.length;
    const inSpanne = gew.filter(p => p.gramm >= p.ki_min && p.gramm <= p.ki_max).length;
    html += `Gewogene Komponenten: ${gew.length}<br>Mengenschätzung im Mittel <b>±${zahl(mittel)} %</b> daneben` +
      ` (Tendenz: ${tendenz >= 0 ? "überschätzt" : "unterschätzt"} um ${zahl(Math.abs(tendenz))} %)<br>` +
      `Tatsächliches Gewicht lag in der KI-Spanne: ${Math.round(100 * inSpanne / gew.length)} %`;
  } else html += "Noch keine gewogenen Komponenten – dafür beim Speichern „gewogen“ anhaken.";
  $("#auswertung").innerHTML = html;
}
function exportieren() {
  const blob = new Blob([JSON.stringify(speicher.get("protokoll", []), null, 2)], { type: "application/json" });
  const a = el("a", { href: URL.createObjectURL(blob), download: `pruefprotokoll-${new Date().toISOString().slice(0, 10)}.json` });
  document.body.append(a); a.click(); a.remove();
}
function leeren() {
  if (!speicher.get("protokoll", []).length) return;
  if (confirm("Prüfprotokoll wirklich löschen?")) { speicher.set("protokoll", []); auswerten(); }
}

// ---------- Start ----------
$("#btnEinstellungen").onclick = () => $("#einstellungen").hidden = !$("#einstellungen").hidden;
$("#btnModelle").onclick = modelleLaden;
$("#btnSpeichern").onclick = einstellungenSpeichern;
$("#foto").onchange = e => e.target.files[0] && fotoGewaehlt(e.target.files[0]).catch(err => status("Foto konnte nicht gelesen werden: " + err.message, true));
$("#btnAnalyse").onclick = analysieren;
$("#btnHinzu").onclick = hinzufuegen;
$("#btnProtokoll").onclick = protokollSpeichern;
$("#btnExport").onclick = exportieren;
$("#btnLeeren").onclick = leeren;
einstellungenLaden();
auswerten();
ladeDaten().catch(e => status("Datenbank konnte nicht geladen werden: " + e.message, true));
