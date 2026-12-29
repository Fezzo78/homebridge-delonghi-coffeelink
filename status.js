'use strict';
// Statuspaket nach actabi/delonghi_coffeelink (MIT), monitor.py
const { crc16 } = require('./cloud');

const NAMES = { 0: 'Standby', 1: 'heizt auf', 2: 'schaltet ab', 4: 'entkalkt', 5: 'bereitet Dampf', 6: 'Wiederherstellung',
  7: 'bereit', 8: 'spült', 10: 'bereitet Milch', 11: 'Heißwasser', 12: 'reinigt Milchsystem', 16: 'Schokolade', 17: 'bereitet Milch' };

function parse(value) {
  if (typeof value !== 'string' || value.length === 0 ||
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) return null;
  const raw = Buffer.from(value, 'base64');
  if (raw.length < 6) return null;
  const len = raw[1];
  if (!Number.isInteger(len) || len < 4 || raw.length < len + 1 || crc16(raw.subarray(0, len - 1)) !== raw.readUInt16BE(len - 1)) return null;
  const data = raw.subarray(2, len - 1);
  const c = data.subarray(2);
  if (data[0] !== 0x75 || c.length < 8) return null;
  const s = { status: c[5], name: NAMES[c[5]] || `Code ${c[5]}`, on: c[5] !== 0 && c[5] !== 2, ready: c[5] === 7 };
  if (c.length >= 13) {
    const switches = c[1] | (c[2] << 8);
    const alarms = (c[3] | (c[4] << 8) | (c[8] << 16) | (c[9] << 24)) >>> 0;
    s.water = !!((alarms & 1) || (switches & 0x10));     // Tank leer oder fehlt
    s.waste = !!((alarms & 2) || (switches & 0x08));     // Trester voll oder fehlt
    s.descale = !!(alarms & 4);
    // Im Standby meldet die Soul unzutreffend "Wasser leer"
    if (!s.on) s.water = s.waste = s.descale = false;
    s.raw = `switches=0x${switches.toString(16)} alarms=0x${alarms.toString(16)}`;
  }
  return s;
}

module.exports = { parse };
