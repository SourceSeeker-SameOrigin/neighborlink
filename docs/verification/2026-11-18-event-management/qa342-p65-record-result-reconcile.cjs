// Actual P65 page + station entry with local transactions; no cloud or real media.
const assert = require('node:assert/strict');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');
const { setup } = require('./station-delivery-cloud.cjs');

async function scenario(kind, writeBeforeLostResponse) {
  const backend = setup();
  assert.equal((await backend.callStation('acceptBatch')).ok, true);
  const calls = [], modals = [];
  let recordCalls = 0, mediaCalls = 0;
  const env = runtime(async (name, action, data) => {
    assert.equal(name, 'station');
    calls.push(action);
    if (action === 'recordDelivery') {
      recordCalls++;
      if (!writeBeforeLostResponse) throw Error('合成网络中断');
    }
    const result = await backend.call(name, action, data);
    if (!result.ok) throw Object.assign(Error(result.message), { code: result.code });
    if (action === 'recordDelivery' && recordCalls === 1) throw Error('合成成功回包丢失');
    return result.data;
  }, { media: { uploadPhotos: async () => {
    mediaCalls++;
    return ['cloud://synthetic/station/batch-A/photo.jpg'];
  } } });
  env.app.globalData.user = { _id: 'u', roles: ['provider'], communityId: 'c' };
  env.wx.showModal = options => { modals.push(options); options.success({ confirm: true, content: '合成未送达' }); };
  const page = env.instance('miniprogram/station/batch/batch.js');
  page.onLoad({ id: 'batch-A' });
  page.options = { id: 'batch-A' };
  page.visible = true;
  await page.load();
  await page.start();
  const event = { currentTarget: { dataset: { id: 'item-0' } } };
  if (kind === 'delivered') await page.delivered(event);
  else await page.failed(event);
  const expectedStatus = writeBeforeLostResponse ? kind : 'pending';
  assert.equal(page.data.batch.items[0].status, expectedStatus);
  assert.equal(backend.batch().items[0].status, expectedStatus);
  assert.equal(page.data.busy, false);
  assert.equal(recordCalls, 1);
  assert.ok(calls.filter(action => action === 'providerBatch').length >= 2);
  if (writeBeforeLostResponse) {
    assert.equal(page.data.error, '');
    const before = calls.length;
    if (kind === 'delivered') await page.delivered(event);
    else await page.failed(event);
    assert.equal(calls.length, before);
    assert.equal(recordCalls, 1);
  } else {
    assert.match(page.data.error, /未查到本次登记结果/);
    assert.equal(mediaCalls, kind === 'delivered' ? 1 : 0);
  }
  assert.equal(backend.deleted.length, kind === 'delivered' && !writeBeforeLostResponse ? 1 : 0);
  assert.equal(page.data.localCleanupCount, 0, JSON.stringify({ kind, writeBeforeLostResponse,
    store: env.store, pageError: page.data.error }));
  page.onUnload();
  return { kind, writeBeforeLostResponse, status: expectedStatus, recordCalls,
    readCalls: calls.filter(action => action === 'providerBatch').length, mediaCalls, deleted: backend.deleted.length,
    modalCount: modals.length };
}

async function run() {
  const cases = [];
  for (const kind of ['failed', 'delivered']) {
    for (const writeBeforeLostResponse of [true, false]) {
      cases.push(await scenario(kind, writeBeforeLostResponse));
    }
  }
  {
    const backend = setup();
    assert.equal((await backend.callStation('acceptBatch')).ok, true);
    let lostResponse = true, failRead = false, recordCalls = 0;
    const env = runtime(async (name, action, data) => {
      if (action === 'providerBatch' && failRead) throw Error('合成只读核对失败');
      const result = await backend.call(name, action, data);
      if (!result.ok) throw Object.assign(Error(result.message), { code: result.code });
      if (action === 'recordDelivery') {
        recordCalls++;
        if (lostResponse) { lostResponse = false; failRead = true; throw Error('合成登记回包丢失'); }
      }
      return result.data;
    });
    env.app.globalData.user = { _id: 'u', roles: ['provider'], communityId: 'c' };
    env.wx.showModal = options => options.success({ confirm: true, content: '合成未送达' });
    const page = env.instance('miniprogram/station/batch/batch.js');
    page.onLoad({ id: 'batch-A' }); page.options = { id: 'batch-A' }; page.visible = true;
    await page.load(); await page.start();
    const event = { currentTarget: { dataset: { id: 'item-0' } } };
    await page.failed(event);
    assert.equal(page.data.ready, false);
    assert.equal(page.data.batch, null);
    assert.match(page.data.error, /只读核对失败/);
    await page.failed(event);
    assert.equal(recordCalls, 1);
    failRead = false;
    await page.load();
    assert.equal(page.data.batch.items[0].status, 'failed');
    cases.push({ kind: 'failed', readFailedThenRecovered: true, recordCalls });
    page.onUnload();
  }
  return { scope: 'actual P65 + local station transactions', cases, cloudCalls: 0 };
}

if (require.main === module) run().then(result => console.log(JSON.stringify(result, null, 2)), error => {
  console.error(error);
  process.exitCode = 1;
});
module.exports = { run };
