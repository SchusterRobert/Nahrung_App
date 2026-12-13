# Nahrung-App (privat, nicht kommerziell)

Mahlzeiten per Foto erfassen. Grundprinzip:
- Die KI erkennt nur **welches Lebensmittel** und schätzt **wie viele Gramm**.
- Nährwerte stammen **ausschließlich** aus dem Bundeslebensmittelschlüssel (BLS 4.0).
- Ohne passenden BLS-Eintrag wird kein Wert angezeigt.

## Ordner
- `daten/roh/` – Original-Downloads (BLS-Excel), werden nie verändert
- `daten/aufbereitet/` – daraus erzeugte Dateien für die App
- `werkzeuge/` – Python-Skripte zur Aufbereitung und Prüfung
- `app/` – die Web-App (wird später auf GitHub Pages veröffentlicht)

## Datenquelle
Max Rubner-Institut (2025): Bundeslebensmittelschlüssel (BLS), Version 4.0 – Deutsche Nährstoffdatenbank.
DOI 10.25826/Data20251217-134202-0

## Daten neu aufbereiten
    python3 werkzeuge/bls_aufbereiten.py     # Excel -> daten/aufbereitet/bls_kern.json
    python3 werkzeuge/bls_pruefen.py         # Vergleich aller Werte mit dem Original
    python3 werkzeuge/app_daten_erzeugen.py  # -> app/daten/bls.json (kompakt, mit Rückprüfung)

## App lokal am Mac starten
    cd ~/Documents/Eigene_Anwendungen/Nahrung_App/app
    python3 -m http.server 8000
Dann im Browser http://localhost:8000 öffnen. Beenden im Terminal mit ctrl+C.
