'use strict';
const TEXTS = {
  de: {
    power: 'Maschine', ready: 'Bereit', water: 'Wasser fehlt', waste: 'Trester leeren', descale: 'Entkalken', profile: 'Profil',
    drinks: ['Espresso', 'Kaffee', 'Langer Kaffee', 'Doppelter Espresso', 'Doppio', 'Americano', 'Cappuccino', 'Latte Macchiato'],
    missing: 'E-Mail und Passwort fehlen, Plugin ist inaktiv.', retry: 'neuer Versuch in 60 s',
    none: 'Keine Maschine im Konto gefunden. Region prüfen.', setupFailed: 'Einrichten fehlgeschlagen', found: 'Gefunden',
    model: 'Dieses Modell ist nicht die PrimaDonna Soul, Befehle werden eventuell ignoriert.',
    stale: 'Kein aktueller Status von der Maschine.', statusFailed: 'Statusabfrage fehlgeschlagen',
    states: {},
  },
  en: {
    power: 'Machine', ready: 'Ready', water: 'Water missing', waste: 'Empty grounds', descale: 'Descale', profile: 'Profile',
    drinks: ['Espresso', 'Coffee', 'Long Coffee', 'Double Espresso', 'Doppio', 'Americano', 'Cappuccino', 'Latte Macchiato'],
    missing: 'Email and password missing, plugin is inactive.', retry: 'retrying in 60 s',
    none: 'No machine found in this account. Check the region.', setupFailed: 'Setup failed', found: 'Found',
    model: 'This model is not the PrimaDonna Soul, commands may be ignored.',
    stale: 'No current status from the machine.', statusFailed: 'Status request failed',
    states: { 0: 'standby', 1: 'heating up', 2: 'turning off', 4: 'descaling', 5: 'preparing steam', 6: 'recovery',
      7: 'ready', 8: 'rinsing', 10: 'preparing milk', 11: 'hot water', 12: 'cleaning milk system', 16: 'chocolate', 17: 'preparing milk' },
  },
};
module.exports = { texts: (language) => TEXTS[language] || TEXTS.de };
