'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { parse } = require('../status');
const { Cloud, commands, crc16 } = require('../cloud');

test('status parser safely rejects empty and malformed payloads', () => {
  assert.equal(parse(''), null);
  assert.equal(parse('not-base64'), null);
  assert.equal(parse('!!!!'), null);
  assert.equal(parse('AQID*'), null);
  assert.equal(parse(Buffer.from([0, 1, 2]).toString('base64')), null);
});

test('cloud client rejects unknown regions with a clear message', () => {
  assert.throws(() => new Cloud('user@example.com', 'password', 'xx'), /Unsupported Coffee Link region/);
});

test('status parser accepts a valid frame and rejects a bad checksum', () => {
  const frame = Buffer.alloc(17);
  frame[0] = 0x0d;
  frame[1] = 15;
  frame[2] = 0x75;
  frame[9] = 7; // status code: ready
  frame.writeUInt16BE(crc16(frame.subarray(0, 14)), 14);
  const encoded = frame.toString('base64');
  const parsed = parse(encoded);
  assert.equal(parsed.status, 7);
  assert.equal(parsed.ready, true);
  assert.equal(parsed.on, true);
  frame[9] = 1;
  assert.equal(parse(frame.toString('base64')), null);
});

test('cloud client validates device and property response shapes', async () => {
  const client = new Cloud('user@example.com', 'password');
  client.api = async () => [{ device: { dsn: 'machine-1', product_name: 'Soul' } }];
  assert.equal((await client.devices())[0].dsn, 'machine-1');
  client.api = async () => ({ devices: [] });
  await assert.rejects(client.devices(), /invalid device list/);
  client.api = async () => [{ property: { name: 'd302_monitor', value: 'abc' } }];
  assert.equal((await client.properties('machine-1')).d302_monitor.value, 'abc');
  client.api = async () => [{ property: {} }];
  await assert.rejects(client.properties('machine-1'), /without a valid name/);
});

test('command builders return base64 encoded frames', () => {
  for (const command of [commands.wake(), commands.standby(), commands.profile(1), commands.drink(1, true, 1)]) {
    assert.equal(typeof command, 'string');
    const raw = Buffer.from(command, 'base64');
    assert.ok(raw.length >= 11);
    assert.equal(raw.readUInt16BE(raw.length - 6), crc16(raw.subarray(0, raw.length - 6)));
  }
});
