'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { parse } = require('../status');
const { Cloud, commands } = require('../cloud');

test('status parser safely rejects empty and malformed payloads', () => {
  assert.equal(parse(''), null);
  assert.equal(parse('not-base64'), null);
  assert.equal(parse(Buffer.from([0, 1, 2]).toString('base64')), null);
});

test('cloud client rejects unknown regions with a clear message', () => {
  assert.throws(() => new Cloud('user@example.com', 'password', 'xx'), /Unsupported Coffee Link region/);
});

test('command builders return base64 encoded frames', () => {
  for (const command of [commands.wake(), commands.standby(), commands.profile(1), commands.drink(1, true, 1)]) {
    assert.equal(typeof command, 'string');
    assert.ok(Buffer.from(command, 'base64').length >= 11);
  }
});
