'use strict';
const { Cloud, commands } = require('./cloud');
const { parse } = require('./status');

const PLUGIN = 'homebridge-delonghi-coffeelink';
const PLATFORM = 'DelonghiCoffeeLink';
const DRINKS = { espresso: [0x01, 'Espresso'], coffee: [0x02, 'Kaffee'], long: [0x03, 'Langer Kaffee'],
  doubleEspresso: [0x04, 'Doppelter Espresso'], doppio: [0x05, 'Doppio'], americano: [0x06, 'Americano'],
  cappuccino: [0x07, 'Cappuccino'], latteMacchiato: [0x08, 'Latte Macchiato'] };

class CoffeePlatform {
  constructor(log, config, api) {
    this.log = log;
    this.config = config || {};
    this.api = api;
    this.cached = new Map();
    if (!this.config.email || !this.config.password) {
      log.warn('E-Mail und Passwort fehlen, Plugin ist inaktiv.');
      return;
    }
    this.cloud = new Cloud(this.config.email, this.config.password, this.config.region);
    api.on('didFinishLaunching', () => this.discover());
  }

  configureAccessory(accessory) {
    this.cached.set(accessory.UUID, accessory);
  }

  async discover() {
    let devices;
    try {
      devices = await this.cloud.devices();
    } catch (err) {
      this.log.error(`${err.message} (neuer Versuch in 60 s)`);
      setTimeout(() => this.discover(), 60000);
      return;
    }
    if (!devices.length) this.log.warn('Keine Maschine im Konto gefunden. Region prüfen.');
    for (const device of devices) {
      try {
        this.setup(device);
      } catch (err) {
        this.log.error(`Einrichten fehlgeschlagen: ${err.message}`);
      }
    }
  }

  setup(device) {
    const { Service, Characteristic } = this.api.hap;
    this.log.info(`Gefunden: ${device.product_name} (${device.oem_model}, DSN ${device.dsn})`);
    if (device.oem_model !== 'DL-millcore') this.log.warn('Dieses Modell ist nicht die PrimaDonna Soul, Befehle werden eventuell ignoriert.');

    const uuid = this.api.hap.uuid.generate(device.dsn);
    let acc = this.cached.get(uuid);
    if (!acc) {
      acc = new this.api.platformAccessory(device.product_name || 'Kaffeemaschine', uuid);
      this.api.registerPlatformAccessories(PLUGIN, PLATFORM, [acc]);
    }
    acc.getService(Service.AccessoryInformation)
      .setCharacteristic(Characteristic.Manufacturer, "De'Longhi")
      .setCharacteristic(Characteristic.Model, device.oem_model || 'Coffee Link')
      .setCharacteristic(Characteristic.SerialNumber, device.dsn);

    const send = async (value) => {
      try {
        await this.cloud.send(device.dsn, value);
      } catch (err) {
        this.log.error(err.message);
        throw new this.api.hap.HapStatusError(this.api.hap.HAPStatus.SERVICE_COMMUNICATION_FAILURE);
      }
    };
    const addSwitch = (key, name) => {
      const service = acc.getServiceById(Service.Switch, key) || acc.addService(Service.Switch, name, key);
      service.addOptionalCharacteristic(Characteristic.ConfiguredName);
      service.setCharacteristic(Characteristic.ConfiguredName, name);
      return service.getCharacteristic(Characteristic.On);
    };

    let lastPower = 0;
    let isOn = false;
    let showProfile = () => {};
    const power = addSwitch('power', 'Maschine');
    power.onSet(async (on) => {
      await send(on ? commands.wake() : commands.standby());
      lastPower = Date.now();
      isOn = on;
      showProfile();
    });

    // Sensor meldet "Bewegung", wenn der Zustand zutrifft
    const addSensor = (key, name) => {
      const service = acc.getServiceById(Service.MotionSensor, key) || acc.addService(Service.MotionSensor, name, key);
      service.addOptionalCharacteristic(Characteristic.ConfiguredName);
      service.setCharacteristic(Characteristic.ConfiguredName, name);
      return service;
    };
    // Anwesenheitssensoren früherer Versionen entfernen
    for (const s of [...acc.services]) {
      if (s.UUID === Service.OccupancySensor.UUID) acc.removeService(s);
    }
    const sensors = { ready: addSensor('ready', 'Bereit'), water: addSensor('water', 'Wasser fehlt'),
      waste: addSensor('waste', 'Trester leeren'), descale: addSensor('descale', 'Entkalken') };

    let last = '';
    const report = (text) => {
      if (text !== last) this.log.info(text);
      last = text;
    };
    const setActive = (active) => Object.values(sensors).forEach((s) => s.updateCharacteristic(Characteristic.StatusActive, active));

    const poll = async () => {
      try {
        // Die Maschine meldet ihren Status nur, solange sich eine "App" anmeldet
        await this.cloud.set(device.dsn, 'device_connected', Math.floor(Date.now() / 1000));
        await new Promise((r) => setTimeout(r, 5000));
        const props = await this.cloud.properties(device.dsn);
        const prop = props.d302_monitor || props.d302_monitor_machine;
        const state = prop && parse(prop.value);
        const fresh = state && Date.now() - Date.parse(prop.data_updated_at) < 180000;
        setActive(!!fresh);
        if (!fresh) {
          report('Kein aktueller Status von der Maschine.');
        } else {
          report(`Status: ${state.name} ${state.raw || ''}`);
          if (Date.now() - lastPower > 45000) {
            isOn = state.on;
            power.updateValue(isOn);
            showProfile();
          }
          for (const [key, service] of Object.entries(sensors)) {
            if (state[key] !== undefined) service.updateCharacteristic(Characteristic.MotionDetected, state[key]);
          }
        }
      } catch (err) {
        setActive(false);
        report(`Statusabfrage fehlgeschlagen: ${err.message}`);
      }
      setTimeout(poll, 30000);
    };
    poll();

    // Profile: genau ein Schalter ist an (zuletzt hier gewähltes Profil)
    const names = (this.config.profiles || ['Profil 1', 'Profil 2', 'Profil 3']).slice(0, 5);
    if (acc.context.profile > names.length) acc.context.profile = 1;
    const profiles = names.map((name, i) => addSwitch(`profile${i + 1}`, name || `Profil ${i + 1}`));
    showProfile = () => profiles.forEach((c, i) => c.updateValue(isOn && acc.context.profile === i + 1));
    profiles.forEach((c, i) => c.onSet(async (on) => {
      if (on) {
        await send(commands.profile(i + 1));
        acc.context.profile = i + 1;
        this.api.updatePlatformAccessories([acc]);
      }
      setTimeout(showProfile, 500);
    }));
    showProfile();
    for (const s of [...acc.services]) {
      const n = /^profile(\d)$/.exec(s.subtype || '');
      if (n && Number(n[1]) > names.length) acc.removeService(s);
    }

    const selected = this.config.drinks || ['espresso', 'coffee', 'cappuccino'];
    for (const key of selected.filter((k) => DRINKS[k])) {
      const [id, name] = DRINKS[key];
      const on = addSwitch(key, name);
      let timer;
      on.onSet(async (value) => {
        clearTimeout(timer);
        await send(commands.drink(id, value, acc.context.profile || 1));
        // Taster-Verhalten: springt nach 60 s zurück
        if (value) timer = setTimeout(() => on.updateValue(false), 60000);
      });
      on.updateValue(false);
    }
    for (const s of [...acc.services]) {
      if (s.UUID === Service.Switch.UUID && s.subtype !== 'power' && !String(s.subtype).startsWith('profile') && !selected.includes(s.subtype)) acc.removeService(s);
    }
  }
}

module.exports = (api) => api.registerPlatform(PLATFORM, CoffeePlatform);
