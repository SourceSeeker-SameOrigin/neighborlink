// Actual P37 page; synthetic coupon responses only, no real cloud calls or coupons.
const assert = require('node:assert/strict');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');

const first = { _id: 'resident-a', communityId: 'community-a', buildingId: 'building-a', roles: ['resident'] };
const secondScope = { ...first, communityId: 'community-b', buildingId: 'building-b' };

async function run(phase) {
  let release;
  const env = runtime((name, action) => {
    if (name === 'coupon' && action === 'mine') return { list: [], hasMore: false, nextOffset: 0 };
    assert.equal(name, 'user');
    assert.equal(action, 'retryWelcomeCoupons');
    if (phase === 'during-request' || phase === 'hidden-during-request')
      return new Promise(resolve => { release = () => resolve({}); });
    return {};
  });
  env.app.globalData.user = first;
  env.app.ensureSession = async () => env.app.globalData.user;
  const page = env.instance('miniprogram/coupons/mine/mine.js');
  await page.onShow();
  assert.equal(page.data.ownerId, first._id);
  assert.equal(page.data.canRetry, true);

  if (phase === 'after-success-switch') {
    await page.retryWelcome();
    env.app.globalData.user = secondScope;
  }
  if (phase === 'before-click') env.app.globalData.user = secondScope;
  const pending = page.retryWelcome();
  if (phase === 'during-request' || phase === 'hidden-during-request') {
    for (let i = 0; i < 30 && !release; i += 1) await Promise.resolve();
    assert.equal(typeof release, 'function', 'retry request must start');
    if (phase === 'during-request') env.app.globalData.user = secondScope;
    else page.onHide();
    release();
  }
  await pending;
  const writes = env.requests.filter(request => request[0] === 'user' && request[1] === 'retryWelcomeCoupons');
  const reads = env.requests.filter(request => request[0] === 'coupon' && request[1] === 'mine');
  const observed = { phase, writes: writes.length, reads: reads.length, retrying: page.data.retrying,
    ownerId: page.data.ownerId, ownerCommunityId: page.data.ownerCommunityId,
    canRetry: page.data.canRetry, error: page.data.error || '', retryMessage: page.data.retryMessage || '' };
  const desired = phase === 'normal'
    ? observed.writes === 1 && observed.reads === 2 && !observed.retrying &&
      Boolean(observed.retryMessage)
    : phase === 'after-success-switch'
      ? observed.writes === 1 && observed.reads === 3 && !observed.retrying &&
        observed.ownerCommunityId === secondScope.communityId && !observed.retryMessage
      : phase === 'before-click'
      ? observed.writes === 0 && observed.reads === 2 && !observed.retrying &&
        observed.ownerCommunityId === secondScope.communityId
      : phase === 'during-request'
        ? observed.writes === 1 && observed.reads === 2 && !observed.retrying &&
          observed.ownerCommunityId === secondScope.communityId
        : observed.writes === 1 && observed.reads === 1 && !observed.retrying &&
          observed.ownerId === '';
  page.onHide();
  return { ...observed, desired };
}

async function main() {
  const results = [];
  for (const phase of ['normal', 'before-click', 'during-request', 'hidden-during-request', 'after-success-switch'])
    results.push(await run(phase));
  const failed = results.filter(result => !result.desired);
  console.log(JSON.stringify({ scope: 'P37 actual page; synthetic account/communities; zero cloud calls',
    controlsPassed: results.length - failed.length, boundariesFailed: failed.length, results }, null, 2));
  assert.equal(failed.length, 0, 'coupon retry scope protection regressed');
}

main().catch(error => { console.error(error.stack); process.exitCode = 1; });
