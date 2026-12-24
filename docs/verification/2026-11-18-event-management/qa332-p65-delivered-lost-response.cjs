// Actual P65 page and station entry; first successful delivery response is lost locally.
const assert = require('node:assert/strict');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');
const { setup } = require('./station-delivery-cloud.cjs');

async function run() {
  const backend = setup();
  assert.equal((await backend.callStation('acceptBatch')).ok, true);
  const calls = [];
  let mediaCalls = 0, dropFirstRecordResponse = true;
  const env = runtime(async (name, action, data) => {
    assert.equal(name, 'station');
    calls.push(action);
    const response = await backend.call(name, action, data);
    if (!response.ok) throw Object.assign(Error(response.message), { code: response.code });
    if (action === 'recordDelivery' && dropFirstRecordResponse) {
      dropFirstRecordResponse = false;
      throw Error('合成送达回包丢失');
    }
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
  assert.equal((await backend.callStation('recordDelivery', { itemId: 'item-1', status: 'failed', reason: '前户未送达' })).ok, true);
  await page.load();
  const writesBefore = backend.writes.length;
  const event = { currentTarget: { dataset: { id: 'item-0' } } };

  await page.delivered(event);
  assert.equal(backend.batch().items[0].status, 'delivered');
  assert.equal(backend.batch().status, 'done');
  assert.equal(backend.writes.length, writesBefore + 2); // final item update plus one ledger row
  assert.equal(mediaCalls, 1);
  assert.equal(page.data.batch.items[0].status, 'pending');
  assert.match(page.data.error, /合成送达回包丢失/);
  assert.equal(page.data.busy, false);
  await page.delivered(event);
  assert.equal(calls.filter(action => action === 'checkDoorDeliveryConsent').length, 2);
  assert.equal(calls.filter(action => action === 'recordDelivery').length, 1);
  assert.equal(mediaCalls, 1);
  assert.equal(backend.writes.length, writesBefore + 2);
  assert.equal(page.data.batch.items[0].status, 'pending');
  assert.match(page.data.error, /不能继续配送|已处理|请先开始配送|批次状态/);
  assert.equal(page.data.busy, false);

  await page.load();
  assert.equal(page.data.batch.items[0].status, 'delivered');
  assert.equal(page.data.error, '');
  assert.equal(backend.data.ledger.length, 1);
  assert.equal(backend.data.ledger[0].amounts.gross, 50);
  assert.equal(backend.data.ledger[0].amounts.provider, 40);
  return { result: 'pass', scope: 'actual P65 page and station entry, local transaction and media only',
    actions: calls, mediaCalls, recordCalls: 1, transactionWrites: backend.writes.length - writesBefore,
    serverStatusAfterLostResponse: 'delivered', pageStatusBeforeManualRead: 'pending',
    pageStatusAfterManualRead: page.data.batch.items[0].status, grossFen: backend.data.ledger[0].amounts.gross,
    providerFen: backend.data.ledger[0].amounts.provider, ledgerCount: backend.data.ledger.length,
    cloudCalls: 0 };
}

if (require.main === module) run().then(result => console.log(JSON.stringify(result, null, 2)), error => {
  console.error(error);
  process.exitCode = 1;
});
module.exports = { run };
