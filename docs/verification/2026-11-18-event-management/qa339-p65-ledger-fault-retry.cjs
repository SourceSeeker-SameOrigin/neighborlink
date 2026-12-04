// Actual P65 page and station entry; final consent skip retries after a local ledger fault.
const assert = require('node:assert/strict');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');
const { setup } = require('./station-delivery-cloud.cjs');
const { failNextLedgerWrite } = require('./qa338-station-ledger-rollback.cjs');

async function run() {
  const backend = setup();
  assert.equal((await backend.callStation('acceptBatch')).ok, true);
  const calls = [];
  let mediaCalls = 0;
  const env = runtime(async (name, action, data) => {
    assert.equal(name, 'station');
    calls.push(action);
    const response = await backend.call(name, action, data);
    if (!response.ok) throw Object.assign(Error(response.message), { code: response.code });
    return response.data;
  }, { media: { uploadPhotos: async () => {
    mediaCalls++;
    return ['cloud://synthetic/station/batch-A/photo-' + mediaCalls + '.jpg'];
  } } });
  env.app.globalData.user = { _id: 'u', roles: ['provider'], communityId: 'c' };
  const page = env.instance('miniprogram/station/batch/batch.js');
  page.onLoad({ id: 'batch-A' });
  page.options = { id: 'batch-A' };
  page.visible = true;
  await page.load();
  await page.start();
  assert.equal((await backend.record(0)).ok, true);
  await page.load();
  backend.data.users.find(user => user._id === 'resident-1').prefs.doorDelivery = false;
  const writesBefore = backend.writes.length;
  const faultUsed = failNextLedgerWrite(backend);
  const event = { currentTarget: { dataset: { id: 'item-1' } } };

  await page.delivered(event);
  assert.equal(faultUsed(), true);
  assert.equal(backend.writes.length, writesBefore);
  assert.equal(backend.batch().status, 'assigned');
  assert.equal(backend.batch().items[1].status, 'pending');
  assert.equal((backend.data.ledger || []).length, 0);
  assert.equal(page.data.batch.items[1].status, 'pending');
  assert.equal(page.data.busy, false);
  assert.ok(page.data.error);
  assert.equal(mediaCalls, 0);
  assert.equal(calls.filter(action => action === 'checkDoorDeliveryConsent').length, 1);
  assert.equal(calls.filter(action => action === 'recordDelivery').length, 0);

  await page.delivered(event);
  assert.equal(backend.batch().status, 'done');
  assert.equal(backend.batch().items[1].status, 'skipped');
  assert.equal(page.data.batch.items[1].status, 'skipped');
  assert.equal(page.data.error, '');
  assert.equal(page.data.busy, false);
  assert.equal(mediaCalls, 0);
  assert.equal(calls.filter(action => action === 'checkDoorDeliveryConsent').length, 2);
  assert.equal(calls.filter(action => action === 'recordDelivery').length, 0);
  assert.equal(backend.data.ledger.length, 1);
  assert.equal(backend.data.ledger[0].amounts.gross, 50);
  assert.equal(backend.data.ledger[0].amounts.provider, 40);
  const beforeOldAction = calls.length;
  await page.delivered(event);
  assert.equal(calls.length, beforeOldAction);
  return { scope: 'actual P65 page and station entry, local transactional fixture only',
    result: 'pass', actions: calls, consentChecks: 2, mediaCalls, recordCalls: 0,
    statusAfterFirstFailure: 'assigned/pending', statusAfterExplicitRetry: 'done/skipped',
    ledgerCount: 1, grossFen: 50, providerFen: 40, cloudCalls: 0 };
}

if (require.main === module) run().then(result => console.log(JSON.stringify(result, null, 2)), error => {
  console.error(error);
  process.exitCode = 1;
});
module.exports = { run };
