// Reine Rechen- und Suchlogik (ohne Oberfläche) – auch mit Node testbar.
(function (root) {
  function normal(s) {
    return (s || "").toLowerCase()
      .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
      .replace(/[^a-z0-9]+/g, " ").trim();
  }

  // BLS-Datei in handliche Objekte umwandeln
  function ladeBLS(roh) {
    const lm = roh.lm.map(z => ({
      code: z[0], name: z[1], hinweis: z[5],
      werte: Object.fromEntries(roh.codes.map((c, i) => [c, {
        v: z[2][i], h: roh.herkunft[z[3][i]], s: roh.status[z[4][i]] }])),
      _n: normal(z[1]), _t: normal(z[1]).split(" ")
    }));
    return { lm, codes: roh.codes, naehrstoffe: roh.naehrstoffe, quelle: roh.quelle,
             nachCode: Object.fromEntries(lm.map(l => [l.code, l])) };
  }

  const FUELLWORTE = new Set(["mit", "ohne", "und", "in", "aus", "auf", "nach", "art", "von", "der", "die", "das"]);

  // Volltextsuche mit Punktwert: Treffer auf Suchwörter zählen positiv,
  // zusätzliche Wörter im BLS-Namen (z. B. "Bananenmus", "Rosinen") zählen negativ.
  function sucheMitPunkten(bls, text, max = 20) {
    const q = normal(text).split(" ").filter(w => w.length > 1 && !FUELLWORTE.has(w));
    if (!q.length) return [];
    const erg = [];
    for (const l of bls.lm) {
      let p = 0, ok = 0;
      const benutzt = new Set();
      q.forEach((w, i) => {
        let j = l._t.indexOf(w);
        if (j >= 0) { p += 3; ok++; benutzt.add(j); }
        else if ((j = l._t.findIndex(t => t.startsWith(w))) >= 0) { p += 2; ok++; benutzt.add(j); }
        else if (l._n.includes(w)) { p += 1; ok++; }
        if (i === 0 && l._t[0] === w) p += 2;
        else if (i === 0 && l._t[0] && l._t[0].startsWith(w)) p += 1;
      });
      if (!ok) continue;
      const rest = l._t.filter((t, j) => !benutzt.has(j) && !FUELLWORTE.has(t) && t.length > 1).length;
      p += (ok === q.length ? 3 : 0) - rest * 0.8;
      erg.push([p, l]);
    }
    return erg.sort((a, b) => b[0] - a[0]).slice(0, max);
  }
  const suche = (bls, text, max = 20) => sucheMitPunkten(bls, text, max).map(e => e[1]);

  // Kandidaten aus mehreren Suchbegriffen: jeder Eintrag behält seinen besten Punktwert, dann gemeinsam sortiert
  function kandidaten(bls, begriffe, max = 25) {
    const best = new Map();
    for (const b of begriffe) for (const [p, l] of sucheMitPunkten(bls, b, 15)) {
      if (!best.has(l.code) || best.get(l.code)[0] < p) best.set(l.code, [p, l]);
    }
    return [...best.values()].sort((a, b) => b[0] - a[0]).slice(0, max).map(e => e[1]);
  }

  // Nährwerte für eine Portion: Gramm × Wert/100. Fehlende Werte bleiben fehlend.
  function portion(l, gramm) {
    const r = {};
    for (const [c, w] of Object.entries(l.werte)) {
      r[c] = w.v === null ? { v: null, s: w.s, h: w.h } : { v: w.v * gramm / 100, s: w.s, h: w.h };
    }
    return r;
  }

  // Summe über alle Positionen; merkt sich, wo Werte fehlen
  function summe(positionen, codes) {
    const r = {};
    for (const c of codes) {
      let v = 0, fehlt = [], spuren = [], unvoll = [];
      for (const p of positionen) {
        if (!p.lm || !(p.gramm > 0)) continue;
        const w = p.lm.werte[c];
        if (w.v === null) (w.s === "fehlt" ? fehlt : spuren).push(p.lm.name);
        else { v += w.v * p.gramm / 100; if (w.s === "unvollstaendig") unvoll.push(p.lm.name); }
      }
      r[c] = { v, fehlt, spuren, unvoll };
    }
    return r;
  }

  root.Logik = { normal, ladeBLS, suche, kandidaten, portion, summe };
  if (typeof module !== "undefined") module.exports = root.Logik;
})(typeof window !== "undefined" ? window : globalThis);
