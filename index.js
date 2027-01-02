'use strict';
const { Cloud, commands } = require('./cloud');
const { parse } = require('./status');

const { texts } = require('./i18n');

const PLUGIN = 'homebridge-delonghi-coffeelink';
const PLATFORM = 'DelonghiCoffeeLink';
const DRINKS = ['espresso', 'coffee', 'long', 'doubleEspresso', 'doppio', 'americano', 'cappuccino', 'latteMacchiato'];

class CoffeePlatform {
  constructor(log, config, api) {
    this.log = log;
    this.config = config || {};
    this.api = api;
    this.cached = new Map();
    this.timers = new Map();
    this.configured = new Set();
    this.stopping = false;
    this.t = texts(this.config.language);
    api.on('shutdown', () => {
      this.stopping = true;
      for (const [timer, resolve] of this.timers) {
        clearTimeout(timer);
        if (resolve) resolve();
      }
      this.timers.clear();
    });
    if (!this.config.email || !this.config.password) {
      this.log.warn(this.t.missing);
      return;
    }
    if (this.config.drinks !== undefined && (!Array.isArray(this.config.drinks) || this.config.drinks.some((v) => typeof v !== 'string'))) {
      this.log.error('Invalid plugin configuration: drinks must be an array of strings.');
      return;
    }
    if (this.config.profiles !== undefined && (!Array.isArray(this.config.profiles) || this.config.profiles.length > 5 || this.config.profiles.some((v) => typeof v !== 'string'))) {
      this.log.error('Invalid plugin configuration: profiles must be an array of up to five strings.');
      return;
    }
    try {
      this.cloud = new Cloud(this.config.email, this.config.password, this.config.region);
    } catch (err) {
      this.log.error(`Invalid plugin configuration: ${err.message}`);
      return;
    }
    api.on('didFinishLaunching', () => this.discover());
  }

  schedule(fn, delay) {
    if (this.stopping) return null;
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      if (!this.stopping) fn();
    }, delay);
    this.timers.set(timer, null);
    return timer;
  }

  wait(delay) {
    if (this.stopping) return Promise.resolve();
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.timers.delete(timer);
        resolve();
      }, delay);
      this.timers.set(timer, resolve);
    });
  }

  configureAccessory(accessory) {
    this.cached.set(accessory.UUID, accessory);
  }

  async discover() {
    let devices;
    try {
      devices = await this.cloud.devices();
    } catch (err) {
      this.log.error(`${err.message} (${this.t.retry})`);
      this.schedule(() => this.discover(), 60000);
      return;
    }
    if (!Array.isArray(devices) || devices.length === 0) {
      this.log.warn(this.t.none);
      // A temporarily unavailable machine must not disappear until Homebridge restarts.
      this.schedule(() => this.discover(), 60000);
      return;
    }
    for (const device of devices) {
      try {
        this.setup(device);
      } catch (err) {
        this.log.error(`${this.t.setupFailed}: ${err.message}`);
      }
    }
  }

  setup(device) {
    if (this.stopping || !device || !device.dsn || this.configured.has(device.dsn)) return;
    this.configured.add(device.dsn);
    const { Service, Characteristic } = this.api.hap;
    this.log.info(`${this.t.found}: ${device.product_name} (${device.oem_model}, DSN ${device.dsn})`);
    if (device.oem_model !== 'DL-millcore') this.log.warn(this.t.model);

    const uuid = this.api.hap.uuid.generate(device.dsn);
    let acc = this.cached.get(uuid);
    if (!acc) {
      acc = new this.api.platformAccessory(device.product_name || 'Coffee', uuid);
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
    // Namen nur beim Anlegen setzen (oder wenn die Konfiguration ihn ändert),
    // damit Umbenennungen in der Home-App erhalten bleiben
    acc.context.names = acc.context.names || {};
    const setName = (service, key, name, created) => {
      service.addOptionalCharacteristic(Characteristic.ConfiguredName);
      const before = acc.context.names[key];
      if (created || (before !== undefined && before !== name)) service.setCharacteristic(Characteristic.ConfiguredName, name);
      acc.context.names[key] = name;
    };
    const addSwitch = (key, name) => {
      const existing = acc.getServiceById(Service.Switch, key);
      const service = existing || acc.addService(Service.Switch, name, key);
      setName(service, key, name, !existing);
      return service.getCharacteristic(Characteristic.On);
    };

    let lastPower = 0;
    const power = addSwitch('power', this.t.power);
    power.onSet(async (on) => {
      await send(on ? commands.wake() : commands.standby());
      lastPower = Date.now();
    });

    // Sensor meldet "Bewegung", wenn der Zustand zutrifft
    const addSensor = (key, name) => {
      const existing = acc.getServiceById(Service.MotionSensor, key);
      const service = existing || acc.addService(Service.MotionSensor, name, key);
      setName(service, key, name, !existing);
      return service;
    };
    // Anwesenheitssensoren früherer Versionen entfernen
    for (const s of [...acc.services]) {
      if (s.UUID === Service.OccupancySensor.UUID) acc.removeService(s);
    }
    const sensors = { ready: addSensor('ready', this.t.ready), water: addSensor('water', this.t.water),
      waste: addSensor('waste', this.t.waste), descale: addSensor('descale', this.t.descale) };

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
        if (this.stopping) return;
        await this.wait(5000);
        if (this.stopping) return;
        const props = await this.cloud.properties(device.dsn);
        if (this.stopping) return;
        const prop = props.d302_monitor || props.d302_monitor_machine;
        const state = prop && parse(prop.value);
        const fresh = state && Date.now() - Date.parse(prop.data_updated_at) < 180000;
        setActive(!!fresh);
        if (!fresh) {
          report(this.t.stale);
        } else {
          report(`Status: ${this.t.states[state.status] || state.name} ${state.raw || ''}`);
          if (Date.now() - lastPower > 45000) {
            power.updateValue(state.on);
          }
          for (const [key, service] of Object.entries(sensors)) {
            if (state[key] !== undefined) service.updateCharacteristic(Characteristic.MotionDetected, state[key]);
          }
        }
      } catch (err) {
        if (this.stopping) return;
        setActive(false);
        report(`${this.t.statusFailed}: ${err.message}`);
      }
      if (!this.stopping) this.schedule(poll, 30000);
    };
    poll();

    // Profile sind Taster: die Soul meldet das am Gerät gewählte Profil nicht
    const names = (this.config.profiles || [1, 2, 3].map((n) => `${this.t.profile} ${n}`)).slice(0, 5);
    if (acc.context.profile > names.length) acc.context.profile = 1;
    names.forEach((name, i) => {
      const c = addSwitch(`profile${i + 1}`, name || `${this.t.profile} ${i + 1}`);
      c.updateValue(false);
      c.onSet(async (on) => {
        if (!on) return;
        try {
          await send(commands.profile(i + 1));
          acc.context.profile = i + 1;
          this.api.updatePlatformAccessories([acc]);
        } finally {
          this.schedule(() => c.updateValue(false), 2000);
        }
      });
    });
    for (const s of [...acc.services]) {
      const n = /^profile(\d)$/.exec(s.subtype || '');
      if (n && Number(n[1]) > names.length) acc.removeService(s);
    }

    const selected = this.config.drinks || ['espresso', 'coffee', 'cappuccino'];
    for (const key of selected.filter((k) => DRINKS.includes(k))) {
      const id = DRINKS.indexOf(key) + 1;
      const name = this.t.drinks[id - 1];
      const on = addSwitch(key, name);
      let timer;
      on.onSet(async (value) => {
        if (timer) {
          clearTimeout(timer);
          this.timers.delete(timer);
          timer = null;
        }
        await send(commands.drink(id, value, acc.context.profile || 1));
        // Taster-Verhalten: springt nach 60 s zurück
        if (value) timer = this.schedule(() => on.updateValue(false), 60000);
      });
      on.updateValue(false);
    }
    for (const s of [...acc.services]) {
      if (s.UUID === Service.Switch.UUID && s.subtype !== 'power' && !String(s.subtype).startsWith('profile') && !selected.includes(s.subtype)) acc.removeService(s);
    }
    this.api.updatePlatformAccessories([acc]);
  }
}

module.exports = (api) => api.registerPlatform(PLATFORM, CoffeePlatform);
module.exports.Platform = CoffeePlatform;
