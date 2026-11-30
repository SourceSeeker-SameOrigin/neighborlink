// Actual P22 page; synthetic communities, role change, and rejected read. No cloud writes.
const assert = require('node:assert/strict');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');

const admin = { _id: 'synthetic-admin', roles: ['admin'], communityId: 'community-a' };
const communities = ['community-a', 'community-b'].map((_id, index) =>
  ({ _id, name: `合成小区${index + 1}`, prices: {}, rates: {}, buildings: [] }));
const reply = community => ({ community, communities, global: { hotline: 'synthetic' } });

async function run() {
  let rejectSecond;
  const env = runtime((name, action, data) => {
    assert.equal(name, 'admin');
    assert.equal(action, 'managementConfig');
    if (data.communityId === 'community-b') {
      return new Promise((resolve, reject) => { rejectSecond = reject; });
    }
    return reply(communities[0]);
  });
  env.app.globalData.user = admin;
  env.app.ensureSession = async () => admin;
  const page = env.instance('miniprogram/admin/community/community.js');
  await page.onLoad();
  assert.equal(page.data.authorized, true);
  const pending = page.chooseCommunity({ detail: { value: '1' } });
  for (let i = 0; i < 30 && !rejectSecond; i += 1) await Promise.resolve();
  assert.equal(typeof rejectSecond, 'function');
  env.app.globalData.user = { ...admin, roles: ['resident'] };
  rejectSecond(new Error('合成权限拒绝'));
  await pending;
  const observed = { loading: page.data.loading, authorized: page.data.authorized,
    communityId: page.data.community?._id || '', error: page.data.error,
    canReload: page.data.canReload, reads: env.requests.map(request => request[1]) };
  page.onHide();
  return observed;
}

run().then(observed => {
  const desired = !observed.loading && !observed.authorized && !observed.communityId &&
    observed.canReload && /身份|权限|无权/.test(observed.error);
  console.log(JSON.stringify({ scope: 'P22 actual page; synthetic role revocation and rejection; no cloud writes',
    desired, observed }, null, 2));
  assert.equal(desired, false, 'reproduce the rejection boundary before a decision');
}).catch(error => { console.error(error.stack); process.exitCode = 1; });
