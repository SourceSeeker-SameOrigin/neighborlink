// Actual P65 and station entry, local transactions and synthetic media only.
const assert = require('node:assert/strict');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');
const { setup } = require('./station-delivery-cloud.cjs');

async function run(revokeDuringMedia) {
  const backend = setup();
  assert.equal((await backend.callStation('acceptBatch')).ok, true);
  const calls = [], responses = [];
  let mediaCalls = 0, clientDeleteCalls = 0;
  const media = { uploadPhotos: async () => {
    mediaCalls++;
    if (revokeDuringMedia) backend.data.users.find(user => user._id === 'resident-0').prefs.doorDelivery = false;
    return ['cloud://synthetic/station/batch-A/photo-0.jpg'];
  } };
  const env = runtime(async (name, action, data) => {
    assert.equal(name, 'station');
    calls.push(action);
    const response = await backend.call(name, action, data);
    responses.push({ action, ok: response.ok, status: response.data?.status, allowed: response.data?.allowed });
    if (!response.ok) throw Object.assign(Error(response.message), { code: response.code });
    return response.data;
  }, { media });
  env.app.globalData.user = { _id: 'u', roles: ['provider'], communityId: 'c' };
  env.wx.cloud = { deleteFile: async () => { clientDeleteCalls++; return { fileList: [] }; } };
  const page = env.instance('miniprogram/station/batch/batch.js');
  page.onLoad({ id: 'batch-A' });
  page.options = { id: 'batch-A' };
  page.visible = true;
  await page.load();
  await page.start();
  if (!revokeDuringMedia) backend.data.users.find(user => user._id === 'resident-0').prefs.doorDelivery = false;
  await page.delivered({ currentTarget: { dataset: { id: 'item-0' } } });

  assert.equal(backend.batch().items[0].status, 'skipped');
  assert.equal(backend.batch().items[0].photoFileId, undefined);
  assert.equal(page.data.batch.items[0].status, 'skipped');
  assert.equal(page.data.busy, false);
  assert.equal((backend.data.ledger || []).length, 0);
  assert.equal(backend.batch().items[1].status, 'pending');
  assert.equal(clientDeleteCalls, 0);
  if (revokeDuringMedia) {
    assert.equal(responses.find(row => row.action === 'checkDoorDeliveryConsent').allowed, true);
    assert.equal(responses.find(row => row.action === 'recordDelivery').status, 'skipped');
    assert.equal(mediaCalls, 1);
  } else {
    assert.equal(responses.find(row => row.action === 'checkDoorDeliveryConsent').allowed, false);
    assert.equal(calls.includes('recordDelivery'), false);
    assert.equal(mediaCalls, 0);
  }
  return { result: 'pass', revokeDuringMedia, mediaCalls, clientDeleteCalls, actions: calls,
    consent: responses.find(row => row.action === 'checkDoorDeliveryConsent'),
    record: responses.find(row => row.action === 'recordDelivery') || null,
    itemStatus: backend.batch().items[0].status, hasStoredPhotoReference: !!backend.batch().items[0].photoFileId,
    ledgerCount: (backend.data.ledger || []).length };
}

if (require.main === module) Promise.all([run(false), run(true)]).then(results =>
  console.log(JSON.stringify({ scope: 'actual page + station entry, synthetic local data and media only', results }, null, 2)),
  error => { console.error(error); process.exitCode = 1; });
module.exports = { run };
