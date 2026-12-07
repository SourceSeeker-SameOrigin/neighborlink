// Actual P65 and station entry; local transaction records and synthetic photos only.
const assert = require('node:assert/strict');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');
const { setup } = require('./station-delivery-cloud.cjs');

async function run() {
  const backend = setup();
  assert.equal((await backend.callStation('acceptBatch')).ok, true);
  const calls = [], responses = [];
  let mediaCalls = 0;
  const env = runtime(async (name, action, data) => {
    assert.equal(name, 'station');
    calls.push(action);
    const response = await backend.call(name, action, data);
    responses.push({ action, status: response.data?.status, allowed: response.data?.allowed });
    if (!response.ok) throw Object.assign(Error(response.message), { code: response.code });
    return response.data;
  }, { media: { uploadPhotos: async () => {
    mediaCalls++;
    if (mediaCalls === 2) backend.data.users.find(user => user._id === 'resident-1').prefs.doorDelivery = false;
    return ['cloud://synthetic/station/batch-A/photo-' + (mediaCalls - 1) + '.jpg'];
  } } });
  env.app.globalData.user = { _id: 'u', roles: ['provider'], communityId: 'c' };
  const page = env.instance('miniprogram/station/batch/batch.js');
  page.onLoad({ id: 'batch-A' });
  page.options = { id: 'batch-A' };
  page.visible = true;
  await page.load();
  await page.start();
  const event = id => ({ currentTarget: { dataset: { id } } });
  await page.delivered(event('item-0'));
  assert.equal(backend.batch().items[0].status, 'delivered');
  assert.equal((backend.data.ledger || []).length, 0);
  await page.delivered(event('item-1'));
  assert.equal(mediaCalls, 2);
  assert.equal(backend.batch().items[1].status, 'skipped');
  assert.equal(backend.batch().items[1].photoFileId, undefined);
  assert.equal(backend.batch().status, 'done');
  assert.equal(backend.data.ledger.length, 1);
  assert.equal(backend.data.ledger[0].amounts.gross, 50);
  assert.equal(backend.data.ledger[0].amounts.provider, 40);
  assert.equal(page.data.batch.status, 'done');
  assert.equal(page.data.batch.items[1].status, 'skipped');
  assert.equal(page.data.busy, false);
  const consent = responses.filter(row => row.action === 'checkDoorDeliveryConsent');
  assert.equal(consent.length, 2);
  assert.equal(consent[1].allowed, true);
  const record = responses.filter(row => row.action === 'recordDelivery');
  assert.equal(record.length, 2);
  assert.equal(record[1].status, 'skipped');
  const beforeDuplicate = calls.length;
  await page.delivered(event('item-1'));
  assert.equal(calls.length, beforeDuplicate);
  assert.equal(backend.data.ledger.length, 1);
  return { result: 'pass', scope: 'actual P65 + station entry with synthetic local data/media', actions: calls,
    mediaCalls, itemStatuses: backend.batch().items.map(item => item.status), batchStatus: backend.batch().status,
    secondConsentInitiallyAllowed: consent[1].allowed, secondRecordStatus: record[1].status,
    secondPhotoReferenced: !!backend.batch().items[1].photoFileId,
    grossFen: backend.data.ledger[0].amounts.gross, providerFen: backend.data.ledger[0].amounts.provider,
    ledgerCount: backend.data.ledger.length, cloudCalls: 0 };
}

if (require.main === module) run().then(result => console.log(JSON.stringify(result, null, 2)), error => {
  console.error(error);
  process.exitCode = 1;
});
module.exports = { run };
