'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { Platform } = require('../index');

test('retries discovery when the account temporarily returns no devices', async () => {
  const api = new EventEmitter();
  api.hap = {};
  const platform = new Platform({ warn() {}, error() {}, info() {} }, { email: 'test@example.com', password: 'test' }, api);
  platform.cloud = { devices: async () => [] };
  await platform.discover();
  assert.equal(platform.timers.size, 1);
  api.emit('shutdown');
  assert.equal(platform.timers.size, 0);
});
