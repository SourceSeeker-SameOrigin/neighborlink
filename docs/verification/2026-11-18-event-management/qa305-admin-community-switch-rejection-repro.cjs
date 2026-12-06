// Actual P22 page; synthetic communities, role change, and rejected read. No cloud writes.
const assert = require('node:assert/strict');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');

const admin = { _id: 'synthetic-admin', roles: ['admin'], communityId: 'community-a' };
const communities = ['community-a', 'community-b'].map((_id, index) =>
  ({ _id, name: `合成小区${index + 1}`, prices: {}, rates: {}, buildings: [] }));
const reply = community => ({ community, communities, global: { hotline: 'synthetic' } });

async function run(revoked) {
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
  if (revoked) env.app.globalData.user = { ...admin, roles: ['resident'] };
  rejectSecond(new Error(revoked ? '合成权限拒绝' : '合成网络失败'));
  await pending;
  const observed = { phase: revoked ? 'revoked' : 'network-failure',
    loading: page.data.loading, authorized: page.data.authorized,
    communityId: page.data.community?._id || '', error: page.data.error,
    canReload: page.data.canReload, reads: env.requests.map(request => request[1]) };
  page.onHide();
  return observed;
}

Promise.all([run(false), run(true)]).then(results => {
  const [control, revoked] = results;
  const controlDesired = !control.loading && !control.authorized && !control.communityId &&
    control.canReload && /网络失败/.test(control.error);
  const revokedDesired = !revoked.loading && !revoked.authorized && !revoked.communityId &&
    revoked.canReload && /身份|权限|无权/.test(revoked.error);
  console.log(JSON.stringify({ scope: 'P22 actual page; synthetic role revocation and rejection; no cloud writes',
    controlDesired, revokedDesired, results }, null, 2));
  assert.equal(controlDesired, true, 'ordinary network failure should remain retryable');
  assert.equal(revokedDesired, true, 'revocation must end loading and allow a read-only retry');
}).catch(error => { console.error(error.stack); process.exitCode = 1; });
