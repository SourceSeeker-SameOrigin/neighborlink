// Actual P65 page and station entry; two residents withdraw before consent checks.
const assert = require('node:assert/strict');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');
const { setup } = require('./station-delivery-cloud.cjs');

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
  for (const resident of backend.data.users.filter(user => user._id.startsWith('resident-')))
    resident.prefs.doorDelivery = false;

  const event = index => ({ currentTarget: { dataset: { id: 'item-' + index } } });
  await page.delivered(event(0));
  assert.equal(backend.batch().status, 'assigned');
  assert.equal(backend.batch().items[0].status, 'skipped');
  assert.equal(backend.batch().items[1].status, 'pending');
  assert.equal(page.data.batch.items[0].status, 'skipped');
  assert.equal(page.data.busy, false);
  assert.equal(mediaCalls, 0);
  assert.equal((backend.data.ledger || []).length, 0);

  await page.delivered(event(1));
  assert.equal(backend.batch().status, 'done');
  assert.deepEqual(backend.batch().items.map(item => item.status), ['skipped', 'skipped']);
  assert.equal(page.data.batch.status, 'done');
  assert.deepEqual(page.data.batch.items.map(item => item.status), ['skipped', 'skipped']);
  assert.equal(backend.batch().amounts.gross, 0);
  assert.equal(backend.batch().amounts.provider, 0);
  assert.equal(backend.batch().ledgerId, null);
  assert.equal((backend.data.ledger || []).length, 0);
  assert.equal(mediaCalls, 0);
  assert.equal(calls.filter(action => action === 'checkDoorDeliveryConsent').length, 2);
  assert.equal(calls.filter(action => action === 'recordDelivery').length, 0);
  assert.equal(page.data.error, '');
  assert.equal(page.data.busy, false);
  const beforeOldAction = calls.length;
  await page.delivered(event(0));
  await page.delivered(event(1));
  assert.equal(calls.length, beforeOldAction);
  return { scope: 'actual P65 page and station entry, local transaction only', result: 'pass',
    actions: calls, consentChecks: 2, mediaCalls, recordCalls: 0,
    finalStatus: 'done', itemStatuses: ['skipped', 'skipped'], ledgerCount: 0,
    grossFen: 0, providerFen: 0, cloudCalls: 0 };
}

if (require.main === module) run().then(result => console.log(JSON.stringify(result, null, 2)), error => {
  console.error(error);
  process.exitCode = 1;
});
module.exports = { run };
