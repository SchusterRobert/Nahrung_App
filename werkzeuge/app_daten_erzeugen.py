"""Erzeugt aus bls_kern.json die kompakte Datei app/daten/bls.json (verlustfrei) und prüft sie zurück."""
import json, pathlib
BASIS = pathlib.Path(__file__).resolve().parent.parent
kern = json.loads((BASIS / "daten/aufbereitet/bls_kern.json").read_text(encoding="utf-8"))
codes = list(kern["naehrstoffe"])
herkuenfte, status = [], []
def idx(liste, x):
    if x not in liste: liste.append(x)
    return liste.index(x)
zeilen = []
for lm in kern["lebensmittel"]:
    n = lm["n"]
    zeilen.append([lm["code"], lm["name"],
                   [n[c]["v"] for c in codes],
                   [idx(herkuenfte, n[c]["h"]) for c in codes],
                   [idx(status, n[c]["s"]) for c in codes],
                   lm["hinweis"]])
app = {"quelle": kern["quelle"], "bezug": kern["bezug"], "codes": codes,
       "naehrstoffe": kern["naehrstoffe"], "herkunft": herkuenfte, "status": status, "lm": zeilen}
ziel = BASIS / "app/daten/bls.json"
ziel.write_text(json.dumps(app, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

# Rückprüfung: kompakte Datei muss exakt dieselben Werte liefern
neu = json.loads(ziel.read_text(encoding="utf-8"))
for lm, z in zip(kern["lebensmittel"], neu["lm"]):
    assert lm["code"] == z[0] and lm["name"] == z[1]
    for i, c in enumerate(neu["codes"]):
        assert lm["n"][c] == {"v": z[2][i], "h": neu["herkunft"][z[3][i]], "s": neu["status"][z[4][i]]}, (lm["code"], c)
print(f"{ziel.relative_to(BASIS)}: {ziel.stat().st_size/1e6:.1f} MB, Rückprüfung aller Werte ok; Status: {neu['status']}")
