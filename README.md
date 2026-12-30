# CRASH CITY — Material-Lab (Studie)

Prozedurale PBR-Textur-Bibliothek + 3-stufiges Schadens-Modell für das geplante
City-Driving-Zerstörungs-Browsergame. **100 % eigene Laufzeit-Generierung** —
keine externen Texturen/Modelle, keine Assets von run.epsimc.eu.

made by epsimc

## Dateien
- `js/textures.js` — Textur-Fabriken (Asphalt-Tag/Nacht, Lack+Clearcoat+Flake,
  Glas, Reifen, Felgen, Smoke/Fire/Spark-Sprites, Dent-Decals, Rost, Beton,
  Fassade emissive, Gras, Himmel). Cache-Map, sRGB für Farbkarten / linear für Masken.
- `js/cars.js` — prozeduraler Fahrzeug-Bauer (Karosserie, Glashaus, Türen,
  Haube, Stoßfänger, Lichter, Räder) + `applyDamageStage(car, 0..3)`.
- `js/lab.js` — Studie-Szene: 4 Autos (Stage 0-3), Tag/Nacht, Textur-Grid,
  Rauch-/Feuer-Partikel, PMREM-Environment für echte Reflexionen.
- `js/vendor/` — three.min.js (r149, MIT) + peerjs.min.js (technische Libs).

## Start
Einfach `index.html` doppelklicken (offline) oder `python3 -m http.server` im Ordner.

## Schadens-Stufen
0 = heil · 1 = stumpfer Lack (Performance-Verlust sichtbar) ·
2 = Dellen-Decals + Teile hängen/liegen · 3 = Wrack (Rost, Glas weg, Feuer+Rauch)