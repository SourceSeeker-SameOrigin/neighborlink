// Actual P20 operation and readback; synthetic order, no admin write or refund.
const assert = require('node:assert/strict');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');

const admin = { _id: 'synthetic-admin', communityId: 'synthetic-community', roles: ['admin'] };
const order = status => ({ _id: 'synthetic-order', status, kind: 'service', serviceCode: 'trash',
  communityId: 'synthetic-community', pricing: { payAmount: 500, goodsCap: 0 }, detail: { bags: 1 },
  slot: null, timeline: [], refunds: [], photos: [] });

async function run(outcome) {
  const actions = [];
  const env = runtime((name, action) => {
    actions.push(`${name}.${action}`);
    if (name === 'order' && action === 'detail') return order(outcome === 'success' && actions.length > 2 ? 'cancelled' : 'pending_pay');
    if (name === 'admin' && action === 'forceCancel') {
      if (outcome === 'failure') throw Error('合成网络失败');
      return { orderId: 'synthetic-order', status: 'cancelled' };
    }
    throw Error(`unexpected ${name}.${action}`);
  });
  env.app.globalData.user = admin;
  const page = env.instance('miniprogram/admin/order/order.js');
  page.onLoad({ id: 'synthetic-order' });
  await page.load();
  assert.equal(page.data.order?.status, 'pending_pay');
  await page.perform('forceCancel');
  return { outcome, actions, status: page.data.order?.status, error: page.data.error,
    loading: page.data.loading, busy: page.data.busy, canCancel: page.data.canCancel };
}

(async () => {
  const normal = await run('success');
  const failed = await run('failure');
  assert.equal(normal.status, 'cancelled');
  assert.equal(failed.status, 'pending_pay');
  assert.match(failed.error, /操作结果未确认.*合成网络失败/);
  assert.deepEqual(failed.actions, ['order.detail', 'admin.forceCancel', 'order.detail']);
  console.log(JSON.stringify({ scope: 'P20 actual page; synthetic action error and successful readback; no cloud writes or refunds',
    normal, failed }, null, 2));
})().catch(error => { console.error(error.stack); process.exitCode = 1; });
