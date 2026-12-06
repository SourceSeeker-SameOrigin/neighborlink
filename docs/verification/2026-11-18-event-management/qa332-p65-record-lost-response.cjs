// Actual P65 page and station entry; successful local write with one lost response.
const assert = require('node:assert/strict');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');
const { setup } = require('./station-delivery-cloud.cjs');

const tick = async () => { for (let i = 0; i < 16; i++) await Promise.resolve(); };

async function run() {
  const backend = setup();
  assert.equal((await backend.callStation('acceptBatch')).ok, true);
  const calls = [], modals = [];
  let dropFirstRecordResponse = true;
  const env = runtime(async (name, action, data) => {
    assert.equal(name, 'station');
    calls.push(action);
    const response = await backend.call(name, action, data);
    if (!response.ok) throw Object.assign(Error(response.message), { code: response.code });
    if (action === 'recordDelivery' && dropFirstRecordResponse) {
      dropFirstRecordResponse = false;
      throw Error('合成登记回包丢失');
    }
    return response.data;
  });
  env.app.globalData.user = { _id: 'u', roles: ['provider'], communityId: 'c' };
  env.wx.showModal = options => modals.push(options);
  const page = env.instance('miniprogram/station/batch/batch.js');
  page.onLoad({ id: 'batch-A' });
  page.options = { id: 'batch-A' };
  page.visible = true;
  await page.load();
  await page.start();
  const writesBefore = backend.writes.length;
  const event = { currentTarget: { dataset: { id: 'item-0' } } };
  async function confirmFailed() {
    const job = page.failed(event);
    await tick();
    assert.equal(modals.length, 1);
    modals.pop().success({ confirm: true, content: '门口无人' });
    await job;
  }

  await confirmFailed();
  assert.equal(backend.batch().items[0].status, 'failed');
  assert.equal(backend.batch().items[0].failReason, '门口无人');
  assert.equal(backend.writes.length, writesBefore + 1);
  assert.equal(page.data.batch.items[0].status, 'pending');
  assert.match(page.data.error, /合成登记回包丢失/);
  assert.equal(page.data.busy, false);
  const firstRecordCalls = calls.filter(action => action === 'recordDelivery').length;
  assert.equal(firstRecordCalls, 1);

  await confirmFailed();
  assert.equal(calls.filter(action => action === 'recordDelivery').length, 2);
  assert.equal(backend.writes.length, writesBefore + 1);
  assert.equal(backend.batch().items[0].status, 'failed');
  assert.equal(page.data.batch.items[0].status, 'pending');
  assert.match(page.data.error, /已处理|刷新/);
  assert.equal(page.data.busy, false);

  await page.load();
  assert.equal(page.data.batch.items[0].status, 'failed');
  assert.equal(page.data.error, '');
  const beforeOldAction = calls.length;
  await page.failed(event);
  assert.equal(calls.length, beforeOldAction);
  assert.equal((backend.data.ledger || []).length, 0);
  return { scope: 'actual P65 page and station entry, local transaction data only', result: 'pass',
    actions: calls, recordCalls: 2, recordWrites: backend.writes.length - writesBefore,
    serverStatusAfterLostResponse: 'failed', pageStatusBeforeManualRead: 'pending',
    pageStatusAfterManualRead: page.data.batch.items[0].status, ledgerCount: (backend.data.ledger || []).length,
    cloudCalls: 0 };
}

if (require.main === module) run().then(result => console.log(JSON.stringify(result, null, 2)), error => {
  console.error(error);
  process.exitCode = 1;
});
module.exports = { run };
