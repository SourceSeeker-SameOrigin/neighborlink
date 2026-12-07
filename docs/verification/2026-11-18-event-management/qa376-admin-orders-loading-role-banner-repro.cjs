// P19 actual page; synthetic administrator and intercepted read-only list calls.
const assert = require('node:assert/strict');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');

const empty = { list: [], hasMore: false, readOnly: false };
let calls = 0;
let finish;
const env = runtime((_, action) => {
  assert.equal(action, 'listOrders');
  calls += 1;
  if (calls === 1) return empty;
  return new Promise(resolve => { finish = resolve; });
});
env.app.globalData.user = { _id: 'qa376-admin', communityId: 'qa376-community', roles: ['admin'] };
const page = env.instance('miniprogram/admin/orders/orders.js');

(async () => {
  await page.onShow();
  const before = { isAdmin: page.data.isAdmin, readOnly: page.data.readOnly, loading: page.data.loading };
  assert.equal(before.isAdmin, true);
  assert.equal(before.readOnly, false);
  const pending = page.filter({ detail: { value: '1' } });
  for (let i = 0; i < 12 && !finish; i += 1) await Promise.resolve();
  assert.equal(typeof finish, 'function');
  const during = { isAdmin: page.data.isAdmin, readOnly: page.data.readOnly, loading: page.data.loading,
    identityRole: env.app.globalData.user.roles[0] };
  assert.equal(during.loading, true);
  assert.equal(during.identityRole, 'admin');
  assert.equal(during.isAdmin, false);
  assert.equal(during.readOnly, true);
  finish(empty);
  await pending;
  const after = { isAdmin: page.data.isAdmin, readOnly: page.data.readOnly, loading: page.data.loading };
  assert.equal(after.isAdmin, true);
  assert.equal(after.readOnly, false);
  assert.equal(after.loading, false);
  console.log(JSON.stringify({ scope: 'P19 actual page; synthetic administrator; cloud calls intercepted',
    before, during, after, propertyBannerVisibleDuringLoad: during.readOnly }, null, 2));
})().catch(error => { console.error(error.stack); process.exitCode = 1; });
