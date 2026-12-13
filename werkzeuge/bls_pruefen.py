"""Prüft bls_kern.json unabhängig gegen die Original-Excel (anderer Leser: openpyxl statt pandas)."""
import json, random, pathlib, openpyxl
BASIS = pathlib.Path(__file__).resolve().parent.parent
kern = json.loads((BASIS / "daten/aufbereitet/bls_kern.json").read_text(encoding="utf-8"))
wb = openpyxl.load_workbook(BASIS / "daten/roh/BLS_4_0_Daten_2025_DE.xlsx", read_only=True)
zeilen = wb.active.iter_rows(values_only=True)
kopf = [str(k) for k in next(zeilen)]
roh = {str(z[0]).strip(): z for z in zeilen if z[0]}
idx = {c: next(i for i, k in enumerate(kopf) if k.startswith(c + " ") and "/100g]" in k) for c in kern["naehrstoffe"]}

fehler, geprueft, korrekturen = [], 0, 0
for lm in kern["lebensmittel"]:            # ALLE Lebensmittel, alle 20 Nährstoffe
    z = roh[lm["code"]]
    if str(z[1]).strip() != lm["name"]: fehler.append((lm["code"], "Name"))
    for c, i in idx.items():
        o, w = z[i], lm["n"][c]
        geprueft += 1
        if w["h"] == "Bestandteile unbekannt":   # bewusste Korrektur: Formel-Null -> fehlt
            korrekturen += 1
            continue
        if isinstance(o, (int, float)):
            if w["v"] is None or abs(float(o) - w["v"]) > 1e-9: fehler.append((lm["code"], c, o, w))
        else:
            if w["v"] is not None: fehler.append((lm["code"], c, o, w))
        if str(z[i + 1]).strip() != w["h"]: fehler.append((lm["code"], c, "Herkunft"))
print(f"Wertevergleich: {geprueft} Werte geprüft, {len(fehler)} Abweichungen, {korrekturen} bewusste Korrekturen", fehler[:5])

# Plausibilität: Salz = Natrium x 2,5 (BLS-Formel). Kleine Abweichungen = Rundung im BLS.
abw = [lm["code"] for lm in kern["lebensmittel"]
       if lm["n"]["NA"]["v"] is not None and lm["n"]["NACL"]["v"] is not None
       and abs(lm["n"]["NA"]["v"] * 2.5 / 1000 - lm["n"]["NACL"]["v"]) > 0.011]
grob = [lm["code"] for lm in kern["lebensmittel"] if lm["n"]["NA"]["v"] and lm["n"]["NACL"]["v"] is not None
        and abs(lm["n"]["NA"]["v"] * 2.5 / 1000 - lm["n"]["NACL"]["v"]) > 0.06]
print(f"Salz-Formel: {len(abw)} Rundungsabweichungen (>0,01 g), davon über 0,06 g/100 g: {len(grob)}", grob[:5])

fehlt = {c: sum(1 for lm in kern["lebensmittel"] if lm["n"][c]["v"] is None) for c in kern["naehrstoffe"]}
print("Ohne Zahlenwert (fehlt/Spuren/<Grenze):", fehlt)

for suche in ["Hafer Flocken", "Vollmilch", "Hühnerei", "Banane"]:
    for lm in [l for l in kern["lebensmittel"] if l["name"].startswith(suche)][:1]:
        n = lm["n"]
        print(f'{lm["code"]} {lm["name"]}: {n["ENERCC"]["v"]} kcal, Eiweiß {n["PROT625"]["v"]} g, '
              f'Fett {n["FAT"]["v"]} g, KH {n["CHO"]["v"]} g, Salz {n["NACL"]["v"]} g')
