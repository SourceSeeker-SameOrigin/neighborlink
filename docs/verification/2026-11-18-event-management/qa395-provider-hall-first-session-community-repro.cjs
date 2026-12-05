// Actual P15 page with a synthetic first-session result and intercepted reads.
const assert = require('node:assert/strict');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');

async function run() {
  const first = { _id: 'same-user', communityId: 'community-a', roles: ['resident'] };
  const moved = { ...first, communityId: 'community-b' };
  const provider = { _id: 'approved-provider', communityId: 'service-community', status: 'approved' };
  const reads = [];
  let finishSession;
  const env = runtime((name, action) => {
    reads.push(`${name}.${action}`);
    if (action === 'myStatus') return { provider, stationDeliveryEnabled: false };
    return { list: [], hasMore: false };
  });
  env.app.globalData.user = null;
  env.app.globalData.provider = provider;
  env.app.ensureSession = () => new Promise(resolve => { finishSession = resolve; });
  const page = env.instance('miniprogram/provider/hall/hall.js');
  const pending = page.onShow();
  env.app.globalData.user = moved;
  finishSession(first);
  await pending;
  const observed = { ready: page.data.ready, error: page.data.error };
  page.onHide();
  assert.deepEqual(reads, ['provider.myStatus']);
  assert.equal(observed.ready, false);
  assert.match(observed.error, /身份.*变化/);
  console.log(JSON.stringify({
    scope: 'P15 actual page; same user changed residence during first session; synthetic API only',
    reads, ...observed, cloudWrites: 0
  }));
}

run().catch(error => { console.error(error.stack); process.exitCode = 1; });
