// Actual P65 page and station entry; successful local start write with one lost response.
const assert = require('node:assert/strict');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');
const { setup } = require('./station-delivery-cloud.cjs');

async function run() {
  const backend = setup();
  assert.equal((await backend.callStation('acceptBatch')).ok, true);
  const calls = [];
  let dropFirstStartResponse = true;
  const env = runtime(async (name, action, data) => {
    assert.equal(name, 'station');
    calls.push(action);
    const response = await backend.call(name, action, data);
    if (!response.ok) throw Object.assign(Error(response.message), { code: response.code });
    if (action === 'startBatch' && dropFirstStartResponse) {
      dropFirstStartResponse = false;
      throw Error('合成开始配送回包丢失');
    }
    return response.data;
  });
  env.app.globalData.user = { _id: 'u', roles: ['provider'], communityId: 'c' };
  const page = env.instance('miniprogram/station/batch/batch.js');
  page.onLoad({ id: 'batch-A' });
  page.options = { id: 'batch-A' };
  page.visible = true;
  await page.load();
  assert.equal(!!page.data.batch.startedAt, false);
  const writesBefore = backend.writes.length;

  await page.start();
  assert.ok(backend.batch().startedAt);
  assert.equal(backend.writes.length, writesBefore + 1);
  assert.equal(!!page.data.batch.startedAt, false);
  assert.match(page.data.error, /合成开始配送回包丢失/);
  assert.equal(page.data.busy, false);
  assert.equal(calls.filter(action => action === 'startBatch').length, 1);

  await page.start();
  assert.equal(calls.filter(action => action === 'startBatch').length, 2);
  assert.equal(backend.writes.length, writesBefore + 1);
  assert.equal(!!page.data.batch.startedAt, true);
  assert.equal(page.data.error, '');

  const beforeOldAction = calls.length;
  await page.start();
  assert.equal(calls.length, beforeOldAction);
  assert.equal((backend.data.ledger || []).length, 0);
  return {
    result: 'pass', scope: 'actual P65 page and station entry, local transaction only',
    actions: calls, startCalls: 2, startWrites: backend.writes.length - writesBefore,
    serverStartedAfterLostResponse: true, pageStartedAfterLostResponse: false,
    pageStartedAfterIdempotentRetry: !!page.data.batch.startedAt,
    ledgerCount: (backend.data.ledger || []).length, cloudCalls: 0
  };
}

if (require.main === module) run().then(result => console.log(JSON.stringify(result, null, 2)), error => {
  console.error(error);
  process.exitCode = 1;
});
module.exports = { run };
