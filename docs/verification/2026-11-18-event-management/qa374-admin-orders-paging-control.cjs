// P19 actual page with synthetic orders and intercepted list reads. No cloud writes.
const assert = require('node:assert/strict');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');

const admin = { _id: 'qa374-admin', communityId: 'qa374-community', roles: ['admin'] };
const order = id => ({ _id: id, status: 'paid', pricing: { payAmount: 100, goodsCap: 0 },
  createdAt: '2026-12-05T00:00:00Z' });
const response = (ids, hasMore) => ({ list: ids.map(order), hasMore, readOnly: false });
const fixture = handler => {
  const env = runtime(handler);
  env.app.globalData.user = admin;
  return { env, page: env.instance('miniprogram/admin/orders/orders.js') };
};
const flush = async () => { for (let i = 0; i < 16; i += 1) await Promise.resolve(); };

async function main() {
  const results = [];
  {
    let failContinuation = true;
    const { env, page } = fixture((_, action, data) => {
      assert.equal(action, 'listOrders');
      if (data.offset === 0) return response(['one', 'two'], true);
      assert.equal(data.offset, 2);
      if (failContinuation) { failContinuation = false; throw new Error('合成续页失败'); }
      return response(['three'], false);
    });
    await page.onShow();
    await page.load();
    assert.deepEqual(Array.from(page.data.rows, item => item._id), ['one', 'two']);
    assert.match(page.data.error, /合成续页失败/);
    await page.retry();
    assert.deepEqual(env.requests.map(request => request[2].offset), [0, 2, 2]);
    assert.deepEqual(Array.from(page.data.rows, item => item._id), ['one', 'two', 'three']);
    assert.equal(page.data.hasMore, false);
    assert.equal(page.data.error, '');
    results.push({ case: 'continuation-failure-retries-same-offset', offsets: [0, 2, 2], pass: true });
  }
  {
    let finishOld;
    const { env, page } = fixture((_, action, data) => {
      assert.equal(action, 'listOrders');
      if (data.status === 'paid') return response(['new-paid'], false);
      if (data.offset === 0) return response(['old-first'], true);
      return new Promise(resolve => { finishOld = resolve; });
    });
    await page.onShow();
    const oldContinuation = page.load();
    await flush();
    assert.equal(typeof finishOld, 'function');
    await page.filter({ detail: { value: '3' } });
    finishOld(response(['old-continuation'], false));
    await oldContinuation;
    assert.deepEqual(env.requests.map(request => [request[2].status, request[2].offset]),
      [['', 0], ['', 1], ['paid', 0]]);
    assert.deepEqual(Array.from(page.data.rows, item => item._id), ['new-paid']);
    assert.equal(page.data.statusIndex, 3);
    results.push({ case: 'old-continuation-ignored-after-filter', visibleIds: ['new-paid'], pass: true });
  }
  console.log(JSON.stringify({ scope: 'P19 actual page; synthetic admin and orders; all cloud calls intercepted', results }, null, 2));
}

main().catch(error => { console.error(error.stack); process.exitCode = 1; });
