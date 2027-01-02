'use strict';
// Protokoll nach github.com/actabi/delonghi_coffeelink (MIT)
const crypto = require('crypto');

const GIGYA = 'https://accounts.eu1.gigya.com';
const API_KEY = '3_e5qn7USZK-QtsIso1wCelqUKAK_IVEsYshRIssQ-X-k55haiZXmKWDHDRul2e5Y2';
const REGIONS = {
  eu: { id: 'DLonghiCoffeeIdKit-sQ-id', secret: 'DLonghiCoffeeIdKit-HT6b0VNd4y6CSha9ivM5k8navLw',
    user: 'https://user-field-eu.aylanetworks.com', ads: 'https://ads-eu.aylanetworks.com' },
  us: { id: 'DeLonghiCoffeeIdKit-yA-id', secret: 'DeLonghiCoffeeIdKit-2oUcfCkA0pUIACH8jSCwWsf1RcU',
    user: 'https://user-field.aylanetworks.com', ads: 'https://ads-field.aylanetworks.com' },
};

const enc = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());

async function request(url, options = {}) {
  const res = await fetch(url, { ...options, signal: AbortSignal.timeout(30000) });
  const text = await res.text();
  if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`), { status: res.status });
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`Invalid JSON response from ${new URL(url).hostname}`);
  }
}

function crc16(buf) {
  let crc = 0x1d0f;
  for (const byte of buf) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) crc = ((crc & 0x8000) ? (crc << 1) ^ 0x1021 : crc << 1) & 0xffff;
  }
  return crc;
}

// Rahmen: Nutzdaten + CRC16 + Unix-Zeit, Base64
function frame(bytes) {
  const head = Buffer.from(bytes);
  const tail = Buffer.alloc(6);
  tail.writeUInt16BE(crc16(head), 0);
  tail.writeUInt32BE(Math.floor(Date.now() / 1000), 2);
  return Buffer.concat([head, tail]).toString('base64');
}

const commands = {
  wake: () => frame([0x0d, 0x07, 0x84, 0x0f, 0x02, 0x01]),
  standby: () => frame([0x0d, 0x07, 0x84, 0x0f, 0x01, 0x01]),
  // letztes Byte: Profil * 4 + 2
  drink: (id, start, profile = 1) => frame([0x0d, 0x0d, 0x83, 0xf0, id, start ? 1 : 2, 0x0f, 0x00, 0xfa, 0x1b, 0x01, profile * 4 + 2]),
  profile: (n) => frame([0x0d, 0x06, 0xa9, 0xf0, n]),
};

class Cloud {
  constructor(email, password, region = 'eu') {
    this.email = email;
    this.password = password;
    if (!REGIONS[region]) throw new Error(`Unsupported Coffee Link region: ${region}. Use 'eu' or 'us'.`);
    this.region = REGIONS[region];
    this.expires = 0;
    this.blockedUntil = 0;
    this.blockedReason = '';
  }

  // Nach abgelehnter Anmeldung nicht weiter probieren, sonst droht eine Kontosperre
  refuse(reason, code) {
    this.blockedUntil = code === 403042 ? Infinity : Date.now() + 3600000;
    this.blockedReason = reason;
    return new Error(reason);
  }

  async login() {
    if (Date.now() < this.blockedUntil) throw new Error(this.blockedReason);
    const form = (o) => ({ method: 'POST', body: new URLSearchParams(o) });
    const login = await request(`${GIGYA}/accounts.login`, form({
      apiKey: API_KEY, loginID: this.email, password: this.password, format: 'json', targetEnv: 'mobile' }));
    if (login.errorCode !== 0) {
      const wait = login.errorCode === 403042 ? 'until restart / bis zum Neustart' : '1 h';
      throw this.refuse(`Login refused / abgelehnt: ${login.errorMessage} (pause: ${wait})`, login.errorCode);
    }
    if (!login.sessionInfo || typeof login.sessionInfo.sessionToken !== 'string' || !login.sessionInfo.sessionToken ||
      typeof login.sessionInfo.sessionSecret !== 'string' || !login.sessionInfo.sessionSecret) {
      throw new Error('Login response is missing session credentials.');
    }
    const { sessionToken, sessionSecret } = login.sessionInfo;

    const url = `${GIGYA}/accounts.getJWT`;
    const timestamp = String(Math.floor(Date.now() / 1000));
    const params = { apiKey: API_KEY, oauth_token: sessionToken, format: 'json', timestamp, nonce: `${timestamp}_1` };
    const sorted = Object.keys(params).sort().map((k) => `${k}=${enc(params[k])}`).join('&');
    params.sig = crypto.createHmac('sha1', Buffer.from(sessionSecret, 'base64'))
      .update(`POST&${enc(url)}&${enc(sorted)}`).digest('base64');
    const jwt = await request(url, form(params));
    if (jwt.errorCode !== 0) throw new Error(`Token fehlgeschlagen: ${jwt.errorMessage}`);
    if (typeof jwt.id_token !== 'string' || !jwt.id_token) throw new Error('Token response is missing id_token.');

    const auth = await request(`${this.region.user}/api/v1/token_sign_in`,
      form({ token: jwt.id_token, app_id: this.region.id, app_secret: this.region.secret }));
    if (typeof auth.access_token !== 'string' || !auth.access_token) {
      throw new Error('Coffee Link authentication response is missing access_token.');
    }
    const lifetime = Number(auth.expires_in || 3600);
    if (!Number.isFinite(lifetime) || lifetime <= 0) throw new Error('Coffee Link authentication returned an invalid token lifetime.');
    this.token = auth.access_token;
    this.expires = Date.now() + lifetime * 1000 - 30000;
  }

  // Gleichzeitige Abfragen teilen sich eine Anmeldung
  auth() {
    this.pending ||= this.login().finally(() => { this.pending = null; });
    return this.pending;
  }

  async api(path, body, retry = true) {
    if (Date.now() >= this.expires) await this.auth();
    const token = this.token;
    try {
      return await request(`${this.region.ads}/apiv1/${path}`, {
        method: body ? 'POST' : 'GET',
        headers: { Authorization: `auth_token ${this.token}`, 'Content-Type': 'application/json' },
        body: body && JSON.stringify(body),
      });
    } catch (err) {
      if (err.status !== 401 || !retry) throw err;
      // Token vorzeitig ungültig: einmal neu anmelden
      if (this.token === token) this.expires = 0;
      return this.api(path, body, false);
    }
  }

  async devices() {
    const result = await this.api('devices.json');
    if (!Array.isArray(result)) throw new Error('Coffee Link returned an invalid device list.');
    return result.map((entry) => entry && entry.device ? entry.device : entry).filter((device) => {
      if (!device || typeof device !== 'object' || typeof device.dsn !== 'string' || !device.dsn) {
        throw new Error('Coffee Link returned a device without a valid DSN.');
      }
      return true;
    });
  }

  set(dsn, name, value) {
    return this.api(`dsns/${dsn}/properties/${name}/datapoints.json`, { datapoint: { value } });
  }

  send(dsn, value) {
    return this.set(dsn, 'data_request', value);
  }

  async properties(dsn) {
    const list = await this.api(`dsns/${dsn}/properties.json`);
    if (!Array.isArray(list)) throw new Error('Coffee Link returned an invalid property list.');
    const entries = list.map((entry) => {
      const property = entry && entry.property;
      if (!property || typeof property.name !== 'string' || !property.name) {
        throw new Error('Coffee Link returned a property without a valid name.');
      }
      return [property.name, property];
    });
    return Object.fromEntries(entries);
  }
}

module.exports = { Cloud, commands, crc16 };
