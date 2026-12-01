// Actual merchant services and orders pages with synthetic pagination; no cloud or business writes.
const assert = require('node:assert/strict');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');

async function check(route, action, row) {
  const offsets = [];
  let failNextPage = true;
  const env = runtime(async (name, calledAction, data) => {
    assert.equal(name + '.' + calledAction, 'merchant.' + action);
    offsets.push(data.offset);
    if (data.offset === 20 && failNextPage) {
      failNextPage = false;
      throw Error('合成商家续页网络失败');
    }
    const start = data.offset;
    const count = start === 0 ? 20 : 1;
    return { list: Array.from({ length: count }, (_, i) => row(start + i)),
      hasMore: start === 0, nextOffset: start + count };
  });
  env.app.globalData.user = { _id: 'merchant-user', merchantId: 'merchant-a',
    roles: ['resident', 'merchant'], communityId: 'community-a' };
  const page = env.instance('miniprogram/' + route + '.js');
  await page.onShow();
  assert.equal(page.data.list.length, 20);
  await page.more();
  assert.equal(page.data.list.length, 20, 'failed page retains first 20 rows');
  assert.match(page.data.error, /合成商家续页网络失败/);
  assert.equal(page.data.pageError, true);
  const failedOffset = offsets.at(-1);
  await page.retry();
  const retryOffset = offsets.at(-1);
  const result = { offsets, failedOffset, retryOffset,
    visibleRows: page.data.list.length, error: page.data.error };
  assert.equal(failedOffset, 20);
  assert.equal(retryOffset, 20, route + ' retries the failed page');
  assert.equal(page.data.list.length, 21);
  page.onHide();
  return result;
}

Promise.all([
  check('merchant/services/services', 'myServices', i => ({ _id: 'service-' + i, price: 300 })),
  check('merchant/orders/orders', 'merchantOrders', i =>
    ({ _id: 'order-' + i, pricing: { payAmount: 300 }, status: 'pending_quote' }))
]).then(([services, orders]) => {
  console.log(JSON.stringify({ scope: 'actual P56/P57 pages, synthetic service/order rows',
    services, orders, realCloudCalls: 0, realServicesCreated: 0, realOrdersCreated: 0 }, null, 2));
}).catch(error => { console.error(error.stack); process.exitCode = 1; });
