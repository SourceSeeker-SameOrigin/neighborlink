// Historical pre-fix reproduction; expected to fail after QA358 recommended A.
// Actual P07 page; synthetic resident and intercepted list reads. No cloud or order writes.
const assert = require('node:assert/strict');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');

const deferred = () => {
  let resolve, reject;
  const promise = new Promise((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
};
const row = id => ({ _id: id, pricing: { payAmount: 100, goodsCap: 0 },
  createdAt: '2026-12-04T00:00:00Z' });
const tap = group => ({ currentTarget: { dataset: { group } } });
const flush = async () => { for (let i = 0; i < 12; i += 1) await Promise.resolve(); };

async function main() {
  const pending = [deferred(), deferred(), deferred(), deferred()];
  let next = 0;
  const env = runtime((name, action) => {
    assert.equal(`${name}.${action}`, 'order.listMine');
    return pending[next++].promise;
  });
  env.app.globalData.user = { _id: 'resident-a', communityId: 'community-a', roles: ['resident'] };
  const page = env.instance('miniprogram/pages/orders/list.js');

  // First read is in flight. The visible tab can be tapped, but no handler request follows.
  const first = page.load(true);
  await flush();
  assert.equal(next, 1);
  await page.groupChange(tap('done'));
  const initialTap = { displayedGroup: page.data.group, requests: next };
  pending[0].resolve({ list: [row('ongoing-1')], hasMore: false });
  await first;

  // A settled owner can switch once; another tap during the new read is ignored.
  const second = page.groupChange(tap('done'));
  await flush();
  assert.equal(next, 2);
  await page.groupChange(tap('aftersale'));
  const refreshTap = { displayedGroup: page.data.group, requests: next };
  pending[1].resolve({ list: [row('done-1')], hasMore: true });
  await second;

  // Independent control: continuation failure retains the first row and retry resumes at offset 1.
  const failing = page.load(false);
  await flush();
  assert.equal(next, 3);
  pending[2].reject(Error('synthetic continuation failure'));
  await failing;
  const retained = { requestedOffset: env.requests[2][2].offset,
    displayedRows: Array.from(page.data.orders, item => item._id), error: page.data.error };
  const retry = page.retry();
  await flush();
  assert.equal(next, 4);
  pending[3].resolve({ list: [row('done-2')], hasMore: false });
  await retry;
  const continuation = { requestedOffset: env.requests[3][2].offset,
    displayedRows: Array.from(page.data.orders, item => item._id), hasMore: page.data.hasMore };

  assert.deepEqual(initialTap, { displayedGroup: 'ongoing', requests: 1 });
  assert.deepEqual(refreshTap, { displayedGroup: 'done', requests: 2 });
  assert.equal(retained.requestedOffset, 1);
  assert.deepEqual(retained.displayedRows, ['done-1']);
  assert.equal(retained.error, 'synthetic continuation failure');
  assert.equal(continuation.requestedOffset, 1);
  assert.deepEqual(continuation.displayedRows, ['done-1', 'done-2']);
  assert.equal(continuation.hasMore, false);
  console.log(JSON.stringify({ scope: 'P07 actual page with synthetic resident and delayed listMine responses',
    initialTap, refreshTap, retained, continuation, calls: env.requests.map(request => request[2]),
    realCloudCalls: 0, orderWrites: 0 }, null, 2));
}

main().catch(error => { console.error(error.stack); process.exitCode = 1; });
