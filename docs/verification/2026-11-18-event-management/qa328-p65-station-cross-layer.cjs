// Actual P65 page and station entry, connected through synthetic local fixtures only.
const assert = require('node:assert/strict');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');
const { setup } = require('./station-delivery-cloud.cjs');

const tick = async () => { for (let i = 0; i < 16; i++) await Promise.resolve(); };
const event = itemId => ({ currentTarget: { dataset: { id: itemId } } });

async function run() {
  const backend = setup();
  const accepted = await backend.callStation('acceptBatch');
  assert.equal(accepted.ok, true);

  const calls = [], modals = [];
  const env = runtime(async (name, action, data) => {
    assert.equal(name, 'station');
    calls.push({ action, data: structuredClone(data) });
    const result = await backend.call(name, action, data);
    if (!result.ok) throw Object.assign(Error(result.message), { code: result.code });
    return result.data;
  });
  env.app.globalData.user = { _id: 'u', roles: ['provider'], communityId: 'c' };
  env.wx.showModal = options => modals.push(options);
  const page = env.instance('miniprogram/station/batch/batch.js');
  page.onLoad({ id: 'batch-A' });
  page.options = { id: 'batch-A' };
  page.visible = true;
  await page.load();
  assert.equal(page.data.ready, true);
  assert.equal(page.data.batch.items.length, 2);
  assert.equal(page.data.batch.startedAt, null);

  await page.start();
  assert.ok(backend.batch().startedAt);
  assert.ok(page.data.batch.startedAt);
  assert.equal(calls.filter(call => call.action === 'startBatch').length, 1);

  async function fail(itemId, content, confirm = true) {
    const job = page.failed(event(itemId));
    await tick();
    assert.equal(modals.length, 1);
    modals.pop().success({ confirm, content });
    await job;
  }
  await fail('item-0', '门口无人');
  assert.equal(backend.batch().items[0].status, 'failed');
  assert.equal(backend.batch().items[0].failReason, '门口无人');
  assert.equal(page.data.batch.pendingCount, 1);
  assert.equal((backend.data.ledger || []).length, 0);

  const beforeCancel = calls.length;
  await fail('item-1', '取消不提交', false);
  assert.equal(calls.length, beforeCancel);
  assert.equal(page.data.busy, false);
  assert.equal(backend.batch().items[1].status, 'pending');

  await fail('item-1', '暂时无法投递');
  assert.equal(backend.batch().status, 'done');
  assert.equal(backend.batch().items[1].failReason, '暂时无法投递');
  assert.equal(backend.batch().amounts.gross, 0);
  assert.equal((backend.data.ledger || []).length, 0);
  assert.equal(page.data.batch.status, 'done');
  assert.equal(page.data.batch.pendingCount, 0);
  assert.equal(page.data.busy, false);
  const recordCalls = calls.filter(call => call.action === 'recordDelivery');
  assert.deepEqual(recordCalls.map(call => call.data.reason), ['门口无人', '暂时无法投递']);

  const beforeDuplicate = calls.length;
  await page.failed(event('item-1'));
  assert.equal(calls.length, beforeDuplicate);
  assert.equal(modals.length, 0);

  return { scope: 'actual P65 page + actual station entry; synthetic local transaction data only',
    result: 'pass', actions: calls.map(call => call.action),
    reasons: recordCalls.map(call => call.data.reason), batchStatus: backend.batch().status,
    itemStatuses: backend.batch().items.map(item => item.status),
    grossFen: backend.batch().amounts.gross, ledgerCount: (backend.data.ledger || []).length,
    cloudCalls: 0 };
}

if (require.main === module) run().then(result => console.log(JSON.stringify(result, null, 2)), error => {
  console.error(error);
  process.exitCode = 1;
});
module.exports = { run };
