"""Erzeugt aus der Original-BLS-Datei eine schlanke Nährwerttabelle für die App.

Regeln (laut BLS-4.0-Dokumentation, Kap. 4.3/4.4):
- Zahlen werden unverändert übernommen (keine Rundung, keine Umrechnung).
- "-"  = fehlender Wert  -> bleibt fehlend, wird NIE als 0 behandelt.
- "TR" = Spuren          -> als Spuren markiert, ohne Zahl.
- "<LOD"/"<LOQ"          -> unter Nachweis-/Bestimmungsgrenze, ohne Zahl.
Zu jedem Wert wird die Datenherkunft des BLS mitgeführt.
"""
import json, sys, pathlib
import pandas as pd

BASIS = pathlib.Path(__file__).resolve().parent.parent
QUELLE = BASIS / "daten/roh/BLS_4_0_Daten_2025_DE.xlsx"
ZIEL = BASIS / "daten/aufbereitet/bls_kern.json"

# Nährstoffe, die die App anzeigt: Code -> (Anzeigename, Einheit)
NAEHRSTOFFE = {
    "ENERCC": ("Energie", "kcal"), "ENERCJ": ("Energie", "kJ"),
    "PROT625": ("Eiweiß", "g"), "FAT": ("Fett", "g"),
    "FASAT": ("davon gesättigte Fettsäuren", "g"),
    "CHO": ("Kohlenhydrate", "g"), "SUGAR": ("davon Zucker", "g"),
    "FIBT": ("Ballaststoffe", "g"), "NACL": ("Salz", "g"),
    "NA": ("Natrium", "mg"), "WATER": ("Wasser", "g"), "ALC": ("Alkohol", "g"),
    "K": ("Kalium", "mg"), "CA": ("Calcium", "mg"), "MG": ("Magnesium", "mg"),
    "FE": ("Eisen", "mg"), "ZN": ("Zink", "mg"),
    "VITC": ("Vitamin C", "mg"), "VITD": ("Vitamin D", "µg"), "VITB12": ("Vitamin B12", "µg"),
}
# Summenwerte, die der BLS per Formel berechnet. Fehlen ALLE Bestandteile, steht im BLS
# trotzdem 0 – das ist aber "unbekannt", nicht "null" (Doku Kap. 4.3). Wird hier korrigiert.
FORMEL_BESTANDTEILE = {
    "NACL": ["NA"],
    "SUGAR": ["GLUS", "FRUS", "GALS", "SUCS", "MALS", "LACS"],
}
# Energie wird als "unvollständig" markiert, wenn Eiweiß, Fett oder Kohlenhydrate fehlen.
ENERGIE_BASIS = ["PROT625", "FAT", "CHO"]

SONDERWERTE = {"-": "fehlt", "TR": "spuren", "<LOD": "<LOD", "<LOQ": "<LOQ", "<LOD or <LOQ": "<LOD/<LOQ"}

def main():
    df = pd.read_excel(QUELLE, dtype=str, keep_default_na=False)  # "NA" = Natrium, nicht "leer"!
    spalten = {}
    for code in NAEHRSTOFFE:
        treffer = [c for c in df.columns if c.startswith(code + " ") and "/100g]" in c]
        if len(treffer) != 1:
            sys.exit(f"Spalte für {code} nicht eindeutig gefunden: {treffer}")
        spalten[code] = (treffer[0], f"{code} Datenherkunft")

    def wertspalte(code):
        t = [c for c in df.columns if c.startswith(code + " ") and "/100g]" in c]
        assert len(t) == 1, code
        return t[0]
    teil_spalte = {t: wertspalte(t) for teile in FORMEL_BESTANDTEILE.values() for t in teile}
    lebensmittel, probleme, korrigiert = [], [], []
    for _, z in df.iterrows():
        werte = {}
        for code, (wsp, hsp) in spalten.items():
            roh = z[wsp].strip()
            herkunft = z[hsp].strip()
            if roh in SONDERWERTE or roh == "":
                werte[code] = {"v": None, "s": SONDERWERTE.get(roh, "fehlt"), "h": herkunft}
            else:
                try:
                    werte[code] = {"v": float(roh), "s": "wert", "h": herkunft}
                except ValueError:
                    probleme.append((z["BLS Code"], code, roh))
                    werte[code] = {"v": None, "s": "unklar", "h": herkunft}
        for summe, teile in FORMEL_BESTANDTEILE.items():
            if all(z[teil_spalte[t]].strip() == "-" for t in teile):
                werte[summe] = {"v": None, "s": "fehlt", "h": "Bestandteile unbekannt"}
                korrigiert.append((z["BLS Code"], summe))
        if any(werte[b]["v"] is None for b in ENERGIE_BASIS):
            for e in ("ENERCC", "ENERCJ"):
                werte[e]["s"] = "unvollstaendig"
        lebensmittel.append({"code": z["BLS Code"].strip(),
                             "name": z["Lebensmittelbezeichnung"].strip(),
                             "name_en": z["Food name"].strip(),
                             "hinweis": z["Hinweis"].strip() or None,
                             "n": werte})

    ausgabe = {
        "quelle": "Max Rubner-Institut (2025): Bundeslebensmittelschlüssel (BLS), Version 4.0. DOI 10.25826/Data20251217-134202-0",
        "bezug": "je 100 g essbarer Anteil",
        "naehrstoffe": {k: {"name": n, "einheit": e} for k, (n, e) in NAEHRSTOFFE.items()},
        "lebensmittel": lebensmittel,
    }
    ZIEL.write_text(json.dumps(ausgabe, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"{len(lebensmittel)} Lebensmittel, {len(NAEHRSTOFFE)} Nährstoffe -> {ZIEL.name} "
          f"({ZIEL.stat().st_size/1e6:.1f} MB); unklare Werte: {len(probleme)}")
    for p in probleme[:20]: print("  unklar:", p)
    print(f"Formel-Nullen auf 'fehlt' gesetzt: {len(korrigiert)}", korrigiert[:5])
    print("Energie als unvollständig markiert:", sum(1 for l in lebensmittel if l["n"]["ENERCC"]["s"] == "unvollstaendig"))

if __name__ == "__main__":
    main()
