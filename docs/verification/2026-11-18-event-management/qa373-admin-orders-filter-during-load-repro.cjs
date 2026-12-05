// P19 actual page with synthetic admin and intercepted reads. No cloud writes.
const assert = require('node:assert/strict');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');

const empty = { list: [], hasMore: false, readOnly: false };
const admin = { _id: 'qa373-admin', communityId: 'qa373-community', roles: ['admin'] };
const fixture = call => {
  const env = runtime(call);
  env.app.globalData.user = admin;
  return { env, page: env.instance('miniprogram/admin/orders/orders.js') };
};

async function main() {
  const statuses = ['', 'pending_quote', 'pending_pay', 'paid', 'accepted', 'in_service',
    'delivered', 'completed', 'disputed', 'refunded', 'cancelled', 'closed'];
  const controls = fixture(async () => empty);
  await controls.page.onShow();
  for (let index = 1; index < statuses.length; index += 1) {
    await controls.page.filter({ detail: { value: String(index) } });
  }
  const controlRequests = controls.env.requests.map(request => request[2].status);
  assert.deepEqual(controlRequests, statuses, 'idle filter changes should map to all statuses');

  let finishSlow;
  let callCount = 0;
  const race = fixture((_, action) => {
    assert.equal(action, 'listOrders');
    callCount += 1;
    if (callCount === 1) return empty;
    return new Promise(resolve => { finishSlow = resolve; });
  });
  // Initial read must finish and establish the current administrator owner.
  await race.page.onShow();
  const requestsBefore = race.env.requests.length;
  const slow = race.page.filter({ detail: { value: '3' } });
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
  assert.equal(typeof finishSlow, 'function', 'slow filtered read must be in flight');
  const requestsDuring = race.env.requests.length;
  race.page.filter({ detail: { value: '7' } });
  const indexAfterLatestChoice = race.page.data.statusIndex;
  const requestsAfterLatestChoice = race.env.requests.length;
  finishSlow(empty);
  await slow;
  const observed = {
    controlRequests,
    requestsBefore,
    requestsDuring,
    requestsAfterLatestChoice,
    indexAfterLatestChoice,
    finalIndex: race.page.data.statusIndex,
    issuedStatuses: race.env.requests.map(request => request[2].status),
    loading: race.page.data.loading,
    error: race.page.data.error
  };
  assert.equal(observed.requestsDuring, 2);
  assert.equal(observed.requestsAfterLatestChoice, 2);
  assert.equal(observed.finalIndex, 3);
  assert.deepEqual(observed.issuedStatuses, ['', 'paid']);
  assert.equal(observed.loading, false);
  assert.equal(observed.error, '');
  console.log(JSON.stringify({ scope: 'P19 actual page; synthetic admin and intercepted listOrders', observed,
    latestChoiceApplied: observed.finalIndex === 7 && observed.issuedStatuses.at(-1) === 'completed' }, null, 2));
}

main().catch(error => { console.error(error.stack); process.exitCode = 1; });
