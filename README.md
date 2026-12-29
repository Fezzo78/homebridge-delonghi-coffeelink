# homebridge-delonghi-coffeelink

[![certified-by-homebridge](https://img.shields.io/endpoint?url=https://raw.githubusercontent.com/homebridge/plugins/latest/assets/badges/homebridge-delonghi-coffeelink.json&style=flat&logo=homebridge&logoColor=white&label=)](https://github.com/homebridge/homebridge/wiki/Certified-Plugins)

Inoffizielles Homebridge-Plugin, das eine De'Longhi PrimaDonna Soul (WLAN) über die Coffee-Link-Cloud in Apple Home einbindet.

*English: unofficial Homebridge plugin for the De'Longhi PrimaDonna Soul (Wi-Fi). Power, drinks, user profiles and status sensors in Apple Home.*



## Voraussetzungen

- PrimaDonna Soul (Modellkennung `DL-millcore`), in der Coffee-Link-App eingerichtet und im WLAN
- Homebridge 1.8 oder neuer, Node.js 22, 24 oder 26
- Internetverbindung (die Steuerung läuft über die De'Longhi-Cloud)

Andere Modelle (z. B. Eletta Explore) und reine Bluetooth-Geräte werden nicht unterstützt.

## Installation

In der Homebridge-Oberfläche unter **Plugins** nach `delonghi coffeelink` suchen und installieren. Oder im Homebridge-Terminal:

    hb-service add homebridge-delonghi-coffeelink

## Konfiguration

In der Plugin-Konfiguration eintragen und Homebridge neu starten:

| Einstellung | Schlüssel | Standard |
|---|---|---|
| E-Mail des Coffee-Link-Kontos | `email` | |
| Passwort | `password` | |
| Region (`eu` oder `us`) | `region` | `eu` |
| Getränke | `drinks` | `espresso`, `coffee`, `cappuccino` |
| Profilnamen (bis zu 5) | `profiles` | `Profil 1` bis `Profil 3` |

Mögliche Getränke: `espresso`, `coffee`, `long`, `doubleEspresso`, `doppio`, `americano`, `cappuccino`, `latteMacchiato`.

Beispiel für die `config.json`:

```json
{
  "platform": "DelonghiCoffeeLink",
  "name": "Coffee Link",
  "email": "name@example.com",
  "password": "geheim",
  "region": "eu",
  "drinks": ["espresso", "coffee"],
  "profiles": ["Anna", "Ben"]
}
```

Das Passwort steht im Klartext in der `config.json`.

## Geräte in Apple Home

- **Maschine**: ein- und ausschalten.
- **Getränke**: einschalten startet die Zubereitung, ausschalten sendet Stopp. Der Schalter springt nach 60 Sekunden zurück.
- **Profile**: Taster zum Wechseln des Benutzerprofils. Die Maschine meldet das aktive Profil nicht, deshalb wird keines als gewählt angezeigt. Getränke aus Home nutzen das zuletzt in Home angetippte Profil.
- **Bewegungssensoren**: *Bereit*, *Wasser fehlt*, *Trester leeren*, *Entkalken*. "Bewegung" bedeutet, dass der Zustand zutrifft.

Bei ausgeschalteter Maschine lösen *Wasser fehlt*, *Trester leeren* und *Entkalken* nicht aus.

Der Status wird etwa alle 35 Sekunden abgefragt.

## Einschränkungen

- Die Sensoren für Wasser, Trester und Entkalken sowie die Übernahme des Profils bei Getränken sind experimentell.
- Die Coffee-Link-App kann die Verbindung stören und sollte geschlossen sein.
- Vor dem Start eines Getränks (besonders per Automation) eine Tasse unterstellen und Wasser und Bohnen prüfen.

## Fehlersuche

| Meldung oder Problem | Lösung |
|---|---|
| `Login fehlgeschlagen` | E-Mail und Passwort in der Coffee-Link-App prüfen |
| `Keine Maschine im Konto gefunden` | Region prüfen, Maschine in der App einrichten |
| `Kein aktueller Status von der Maschine` | WLAN der Maschine prüfen |
| Befehle ohne Wirkung | Coffee-Link-App schließen, Modell im Log prüfen |

## Unterstützen

Wenn dir das Plugin gefällt, freue ich mich über einen Kaffee: [PayPal](https://paypal.me/FrancescoFerme). Die Unterstützung ist freiwillig.

## English

Install **homebridge-delonghi-coffeelink** from the Homebridge UI, open the plugin settings, choose **English**, enter your Coffee Link email, password and region, then restart. You get a power switch, drink switches, profile buttons and motion sensors (ready, water missing, empty grounds, descale). Tested only with the Wi-Fi PrimaDonna Soul. If the login is refused, the plugin pauses; fix the password and restart Homebridge.

## Herkunft und Haftung

Protokoll nach [actabi/delonghi_coffeelink](https://github.com/actabi/delonghi_coffeelink) (MIT).
Privates Projekt ohne Verbindung zu De'Longhi. Die Schnittstelle kann sich jederzeit ändern. Nutzung auf eigene Gefahr.
