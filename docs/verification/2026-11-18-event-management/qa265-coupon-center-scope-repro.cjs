// Actual P36 page; synthetic templates and responses, no real cloud calls or coupons.
const assert = require('node:assert/strict');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');

const first = { _id: 'resident-a', communityId: 'community-a', buildingId: 'building-a', roles: ['resident'] };
const secondScope = { ...first, communityId: 'community-b', buildingId: 'building-b' };

async function run(phase) {
  let release;
  const toasts = [];
  const env = runtime((name, action) => {
    assert.equal(name, 'coupon');
    if (action === 'center') {
      const id = env.app.globalData.user.communityId === 'community-a' ? 'template-a' : 'template-b';
      return { list: [{ _id: id, name: id, remaining: 1, validDays: 7, threshold: 0, type: 'fixed', amount: 100 }] };
    }
    assert.equal(action, 'claim');
    if (phase === 'during-request' || phase === 'hidden-during-request')
      return new Promise(resolve => { release = () => resolve({ couponId: 'synthetic-coupon' }); });
    return { couponId: 'synthetic-coupon' };
  });
  env.wx.showToast = options => toasts.push(options.title);
  env.app.globalData.user = first;
  env.app.ensureSession = async () => env.app.globalData.user;
  const page = env.instance('miniprogram/coupons/center/center.js');
  await page.onShow();
  assert.equal(page.data.list[0]._id, 'template-a');
  if (phase === 'before-click') env.app.globalData.user = secondScope;
  const pending = page.claim({ currentTarget: { dataset: { id: 'template-a' } } });
  if (phase === 'during-request' || phase === 'hidden-during-request') {
    for (let i = 0; i < 30 && !release; i += 1) await Promise.resolve();
    assert.equal(typeof release, 'function', 'claim request must start');
    if (phase === 'during-request') env.app.globalData.user = secondScope;
    else page.onHide();
    release();
  }
  await pending;
  const writes = env.requests.filter(request => request[1] === 'claim');
  const reads = env.requests.filter(request => request[1] === 'center');
  const observed = { phase, writes: writes.length, reads: reads.length,
    ids: page.data.list.map(item => item._id), busy: page.data.busy, error: page.data.error,
    ownerId: page._listOwnerId, communityId: page._listCommunityId, toasts };
  const desired = phase === 'normal'
    ? observed.writes === 1 && observed.reads === 2 && !observed.busy && observed.toasts.length === 1
    : phase === 'before-click'
      ? observed.writes === 0 && observed.reads === 2 && !observed.busy &&
        observed.ids.join(',') === 'template-b' && observed.communityId === 'community-b'
      : phase === 'during-request'
        ? observed.writes === 1 && observed.reads === 2 && !observed.busy &&
          observed.ids.join(',') === 'template-b' && observed.communityId === 'community-b' && !observed.toasts.length
        : observed.writes === 1 && observed.reads === 1 && !observed.busy && !observed.ids.length && !observed.toasts.length;
  page.onHide();
  return { ...observed, desired };
}

async function main() {
  const results = [];
  for (const phase of ['normal', 'before-click', 'during-request', 'hidden-during-request'])
    results.push(await run(phase));
  const failed = results.filter(result => !result.desired);
  console.log(JSON.stringify({ scope: 'P36 actual page; synthetic resident/communities; zero cloud calls',
    controlsPassed: results.length - failed.length, boundariesFailed: failed.length, results }, null, 2));
  assert.equal(failed.length, 0, 'coupon center scope protection regressed');
}

main().catch(error => { console.error(error.stack); process.exitCode = 1; });
