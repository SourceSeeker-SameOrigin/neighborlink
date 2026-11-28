// Actual P36 recovery UI with synthetic failures; no real coupon issue or cloud call.
const assert = require('node:assert/strict');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');

const first = { _id: 'resident-a', communityId: 'community-a', buildingId: 'building-a', roles: ['resident'] };
const secondScope = { ...first, communityId: 'community-b', buildingId: 'building-b' };

async function run(switched) {
  let claimCount = 0;
  const env = runtime((name, action) => {
    assert.equal(name, 'coupon');
    if (action === 'center') {
      const id = env.app.globalData.user.communityId === 'community-a' ? 'template-a' : 'template-b';
      return { list: [{ _id: id, name: id, kind: 'fixed', value: 100,
        remaining: 1, validDays: 7, threshold: 0 }] };
    }
    assert.equal(action, 'claim');
    claimCount += 1;
    if (claimCount === 1) {
      const error = Error('合成网络中断，服务端未发券'); error.code = 'E_NETWORK'; throw error;
    }
    if (env.app.globalData.user.communityId === 'community-b') {
      const error = Error('该优惠券不适用于所选小区'); error.code = 'E_INVALID_PARAM'; throw error;
    }
    return { couponId: 'synthetic-coupon' };
  });
  env.app.globalData.user = first;
  env.app.ensureSession = async () => env.app.globalData.user;
  const page = env.instance('miniprogram/coupons/center/center.js');
  await page.onShow();
  const click = () => page.claim({ currentTarget: { dataset: { id: 'template-a' } } });
  await click();
  const key = 'couponClaim:' + first._id;
  assert.equal(page.data.pending.length, 1);
  assert.ok(env.store[key]?.['template-a']?.id);
  if (switched) {
    env.app.globalData.user = secondScope;
    await page.load();
  }
  const shownInOtherCommunity = switched && page.data.pending.some(item => item.templateId === 'template-a');
  await click();
  const preservedAfterOtherCommunity = Boolean(env.store[key]?.['template-a']?.id);
  if (switched) {
    env.app.globalData.user = first;
    await page.load();
  }
  const observed = { phase: switched ? 'other-community' : 'same-community', claimCalls: claimCount,
    shownInOtherCommunity, preservedAfterOtherCommunity,
    pendingAfterReturn: page.data.pending.map(item => item.templateId),
    storedReceipt: Boolean(env.store[key]?.['template-a']?.id), error: page.data.error };
  const desired = switched
    ? !shownInOtherCommunity && claimCount === 1 && preservedAfterOtherCommunity &&
      observed.pendingAfterReturn.join(',') === 'template-a'
    : claimCount === 2 && !observed.storedReceipt && !observed.pendingAfterReturn.length;
  page.onHide();
  return { ...observed, desired };
}

async function main() {
  const results = [await run(false), await run(true)];
  const failed = results.filter(result => !result.desired);
  console.log(JSON.stringify({ scope: 'P36 actual page, synthetic declined retry; no real cloud writes',
    controlsPassed: results.length - failed.length, boundariesFailed: failed.length, results }, null, 2));
  assert.equal(failed.length, 1, 'reproduction baseline changed; inspect before decision');
}

main().catch(error => { console.error(error.stack); process.exitCode = 1; });
