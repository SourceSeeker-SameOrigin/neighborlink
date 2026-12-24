// Actual P46 seller delivery page; synthetic order and intercepted writes.
const assert = require('node:assert/strict');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');

const first = { _id: 'synthetic-seller', communityId: 'community-a', roles: ['resident'] };
const secondScope = { ...first, communityId: 'community-b' };

async function run(action, switched) {
  let release;
  const env = runtime((name, called) => {
    if (name === 'order' && called === 'detail') return {
      _id: 'synthetic-order', status: 'accepted',
      idleSale: { seller: true, price: 500, sellerAmount: 450 }
    };
    assert.equal(name, 'idle');
    assert.equal(called, action === 'accept' ? 'acceptSale' : 'deliverSale');
    if (switched) return new Promise(resolve => { release = () => resolve({ ok: true }); });
    return { ok: true };
  });
  env.app.globalData.user = first;
  env.app.ensureSession = async () => first;
  const page = env.instance('miniprogram/idle/sale/sale.js');
  page.onLoad({ id: 'synthetic-order' });
  await page.onShow();
  assert.equal(page.data.order?._id, 'synthetic-order');
  if (action === 'deliver') page.setData({ photos: ['synthetic-photo'] });
  const pending = page[action]();
  if (switched) {
    for (let i = 0; i < 30 && !release; i += 1) await Promise.resolve();
    assert.equal(typeof release, 'function', `${action} write must start`);
    env.app.globalData.user = secondScope;
    release();
  }
  await pending;
  const observed = { action, phase: switched ? 'community-switch' : 'normal',
    busy: page.data.busy, orderVisible: Boolean(page.data.order), error: page.data.error,
    calls: env.requests.map(request => request[1]) };
  const desired = switched
    ? !observed.busy && !observed.orderVisible && /资料.*变化|身份.*变化|小区.*变化/.test(observed.error || '')
    : !observed.busy && observed.orderVisible && !observed.error && observed.calls.length === 3;
  page.onHide();
  return { ...observed, desired };
}

async function main() {
  const results = [];
  for (const action of ['accept', 'deliver']) {
    results.push(await run(action, false));
    results.push(await run(action, true));
  }
  const failed = results.filter(result => !result.desired);
  console.log(JSON.stringify({ scope: 'P46 actual page; synthetic seller and order; zero cloud writes',
    controlsPassed: results.length - failed.length, boundariesFailed: failed.length, results }, null, 2));
  assert.equal(failed.length, 0, 'seller actions must clear stale order data after a community switch');
}

main().catch(error => { console.error(error.stack); process.exitCode = 1; });
