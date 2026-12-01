# plan3d

Eine gemütliche 3D-Hauskarte für Home Assistant. Räume zeichnest du im Builder oder schreibst sie als YAML – kein gekaufter Modell-Pack, keine Neon-Optik. Warmes Holz, weiches Licht, niedrige Wände wie ein Puppenhaus, und ein Tipp auf einen Raum schaltet dessen Licht.

- **Karte live:** <https://theminemat.github.io/ha-plan3d/>
- **Builder:** <https://theminemat.github.io/ha-plan3d/builder/>

## Builder

Der Builder ist ein eigenes, kleines Programm im Browser – kein Konto, keine Cloud, nichts wird hochgeladen.

1. <https://theminemat.github.io/ha-plan3d/builder/> öffnen.
2. Im Plan mit der Maus eine Fläche aufziehen: das ist ein Raum. Ziehen am Raum verschiebt ihn, die vier Eckpunkte ändern die Größe, das Mausrad zoomt, rechte Maustaste schiebt die Ansicht.
3. Im linken Feld Name, Boden, Farbe, HA-Bereich und Entitäten eintragen. Rechts baut sich die echte 3D-Karte live mit.
4. Oben auf **YAML** → kopieren → in Home Assistant als Karte einfügen.

Der Stand liegt lokal im Browser (localStorage), du kannst also jederzeit weiterbasteln. „Beispiel“ lädt einen fertigen Grundriss, „Leer“ fängt neu an, Strg+Z nimmt zurück.

## Was sie kann

- Grundriss aus Rechtecken: für jeden Raum `x`, `z`, `w`, `d` in Metern – fertig.
- Wände entstehen automatisch aus den Raumkanten, doppelte Wände werden zusammengelegt, gemeinsame Wände bekommen automatisch eine Türöffnung.
- Böden in Holz, Fliesen, Teppich oder Stein, pro Raum einfärbbar.
- Raumnamen als kleine Schilder.
- Tippen auf einen Raum schaltet das Licht (pro Raum oder ganzer HA-Bereich). Ist das Licht an, glüht der Raum warm.
- Doppeltippen zoomt weich auf den Raum, „‹ Ganzes Haus“ oder ein Tipp neben das Haus führt zurück. Ziehen dreht mit Schwung, Rad und zwei Finger zoomen gedämpft.
- Eigene Möbel als `.glb`-Modell aus `/config/www/models/`.

## Installation

1. `plan3d-card.js` herunterladen und nach `/config/www/plan3d/plan3d-card.js` legen (File-Editor oder Samba).
2. Einstellungen → Dashboards → oben rechts ⋮ → **Ressourcen** → Ressource hinzufügen:
   - URL: `/local/plan3d/plan3d-card.js?v=0.2.0`
   - Typ: **JavaScript-Modul**
3. Dashboard bearbeiten → Karte hinzufügen → „Manuell“ und die YAML aus dem Builder einsetzen. Der Kartentyp heißt `custom:plan3d-card` (das Element selbst ist `<plan3d-card>`).

HACS: Das Repo lässt sich als „Custom Repository“ (Kategorie Dashboard) hinzufügen, ein HACS-Release gibt es noch nicht.

## Koordinaten

Alles in Metern, Blick von oben:

- `x` läuft nach rechts, `z` läuft nach unten (im Bild), `y` nach oben.
- `x`/`z` sind die linke obere Ecke des Raums, `w`/`d` Breite und Tiefe.
- Räume dürfen direkt aneinander stoßen (`x + w` vom einen = `x` vom nächsten), dann entsteht eine gemeinsame Wand.

## Beispiel

```yaml
type: custom:plan3d-card
title: Zuhause
wall_height: 1.35
auto_doors: true
rooms:
  - name: Wohnzimmer
    x: 0
    z: 0
    w: 5.2
    d: 4.2
    area: wohnzimmer
    floor: wood
  - name: Küche
    x: 5.2
    z: 0
    w: 3.0
    d: 2.6
    area: kueche
    floor: tiles
  - name: Bad
    x: 5.2
    z: 2.6
    w: 3.0
    d: 1.6
    area: bad
    floor: tiles
  - name: Flur
    x: 5.2
    z: 4.2
    w: 3.0
    d: 1.6
    area: flur
    floor: stone
  - name: Büro
    x: 0
    z: 4.2
    w: 3.0
    d: 1.6
    area: buero
    floor: wood
    entities:
      - light.buero_deckenlicht
      - light.buero_schreibtisch
```

## Optionen

| Option | Standard | Bedeutung |
| --- | --- | --- |
| `title` | – | Überschrift oben links |
| `rooms` | **Pflicht** | Liste der Räume |
| `rooms[].name` | `Raum 1` | Beschriftung |
| `rooms[].x` / `.z` | `0` | linke obere Ecke in m |
| `rooms[].w` / `.d` | `3` | Breite / Tiefe in m |
| `rooms[].area` | – | HA-Bereichs-ID, z. B. `wohnzimmer` |
| `rooms[].entity` / `.entities` | – | eine oder mehrere Entitäten |
| `rooms[].floor` | `wood` | `wood`, `tiles`, `carpet`, `stone` |
| `rooms[].color` | Palette | Bodenfarbe als Tint, z. B. `#e6cda9` |
| `wall_height` | `1.35` | Wandhöhe in m |
| `wall_thickness` | `0.16` | Wandstärke in m |
| `wall_color` | `#f6f0e6` | Wandfarbe |
| `auto_doors` | `true` | automatische Türöffnungen in gemeinsamen Wänden |
| `door_width` | `0.9` | Breite dieser Öffnungen |
| `doors` | – | eigene Öffnungen, siehe unten |
| `objects` | – | 3D-Modelle, siehe unten |
| `focus_zoom` | `true` | Doppeltipp zoomt auf den Raum |
| `damping` | `0.16` | wie weich die Kamera nachzieht (`1` = sofort) |
| `camera.azimuth` | `0.72` | Drehung (Radiant) |
| `camera.polar` | `0.75` | Neigung, `0.25` flach bis `1.2` von oben |
| `camera.zoom` | `1` | `1` = eingepasst, `2` = doppelt so nah |
| `show_labels` | `true` | Raumschilder |
| `show_hint` | `true` | Hinweistext unten links |
| `aspect_ratio` | `16 / 10` | Seitenverhältnis der Karte |
| `background` | Verlauf | CSS-Hintergrund hinter dem Grundriss |

### Licht

Ist `entities` gesetzt, werden genau diese Entitäten geschaltet (`homeassistant.turn_on/off`). Ist nur `area` gesetzt, werden alle Lichter im HA-Bereich geschaltet (`light.turn_on/off` mit `area_id`). Beides gleichzeitig geht: `entities` gewinnt.

Im Builder ist „Licht an“ nur eine Vorschau – dort hängt keine echte Anlage dran.

### Eigene Türen

`auto_doors` schneidet Öffnungen in die Mitte jeder gemeinsamen Wand. Für genauere Lage:

```yaml
auto_doors: false
doors:
  # Öffnung in einer Wand, die entlang x läuft (also bei festem z)
  - axis: x
    x: 3.1
    z: 4.2
    width: 1.1
  # Öffnung in einer Wand, die entlang z läuft (also bei festem x)
  - axis: z
    x: 5.2
    z: 1.3
    width: 0.9
```

`x`/`z` ist der Mittelpunkt der Öffnung, `width` die Breite. `axis` sagt, in welche Richtung die Wand läuft.

### Eigene 3D-Modelle

Modelle als `.glb` nach `/config/www/models/` legen und platzieren. Kostenlose Modelle gibt es z. B. bei [Poly Haven](https://polyhaven.com/models) (CC0) oder [Kenney](https://kenney.nl/assets) (CC0).

```yaml
objects:
  - model: /local/models/sofa.glb
    x: 1.4
    z: 1.2
    scale: 1
    rotate: 90     # Grad um die Hochachse
```

`y` (Höhe) ist optional. Die Modelle werden über three.js von jsDelivr geladen – die Karte braucht dafür Internetzugang.

## Grenzen

- Nur rechteckige Räume. Schräge Wände oder Erker gehen nicht.
- Ein Klick schaltet alle Lichter des Raums gemeinsam, keine einzelnen Lampen.
- three.js kommt vom CDN. Ohne Internet bleibt die Karte leer; wer es offline braucht, legt `three.module.js` neben die Karte und ändert `CDN` oben in der Datei.
- Der Builder zeichnet nur Rechtecke und speichert lokal im Browser, nicht in Home Assistant.

## Lizenz

MIT.
