// Exercise the three form pages that have no business request on initial load.
// All requests are intercepted and rejected locally; no cloud writes occur.
const assert = require('node:assert/strict');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');

const user = { _id: 'synthetic-user', roles: ['resident', 'station'],
  communityId: 'synthetic-community', stationCommunityId: 'synthetic-community',
  stationCode: 'synthetic-station', buildingId: 'synthetic-building',
  buildingName: '合成楼栋', unit: '1', room: '101' };

function setup() {
  const env = runtime(async () => {
    const error = Error('合成业务请求被拒');
    error.code = 'E_FORBIDDEN';
    throw error;
  });
  env.app.globalData.user = user;
  return env;
}

async function merchantBooking() {
  const env = setup();
  const page = env.instance('miniprogram/shops/booking/booking.js');
  page.onLoad({ serviceId: 'synthetic-service' });
  await page.onShow();
  assert.equal(page.data.ready, true);
  await page.submit();
  const actions = env.requests.map(args => args[0] + '.' + args[1]);
  assert.deepEqual(actions, ['merchant.createBooking']);
  assert.equal(page.data.busy, false);
  assert.equal(page.data.recovery, 'lookup');
  assert.match(page.data.error, /合成业务请求被拒/);
  page.onHide();
  return { route: 'shops/booking/booking', actions, recovery: page.data.recovery };
}

async function stationCreation() {
  const env = setup();
  const page = env.instance('miniprogram/station/create/create.js');
  await page.onShow();
  assert.equal(page.data.ready, true);
  page.setData({ lines: '合成楼栋 1 单元 101' });
  await page.create();
  const actions = env.requests.map(args => args[0] + '.' + args[1]);
  assert.deepEqual(actions, ['station.createBatch', 'station.lookupBatchCreation']);
  assert.equal(page.data.busy, false);
  assert.match(page.data.error, /合成业务请求被拒/);
  page.onHide();
  return { route: 'station/create/create', actions, recovery: page.data.recovery };
}

async function recycleQuote() {
  const env = setup();
  const page = env.instance('miniprogram/recycle/order/order.js');
  await page.onLoad();
  assert.equal(page.data.loading, false);
  await page.category({ currentTarget: { dataset: { code: 'paper' } } });
  const actions = env.requests.map(args => args[0] + '.' + args[1]);
  assert.deepEqual(actions, ['order.quote']);
  assert.equal(page.data.quoting, false);
  assert.equal(page.data.pricing, null);
  assert.match(page.data.error, /合成业务请求被拒/);
  page.onHide();
  return { route: 'recycle/order/order', actions, pricing: page.data.pricing };
}

(async () => {
  const results = [await merchantBooking(), await stationCreation(), await recycleQuote()];
  console.log(JSON.stringify({ scope: 'three actual form pages; synthetic user and intercepted requests',
    controlsPassed: results.length, cloudCalls: 0, results }, null, 2));
})().catch(error => { console.error(error.stack); process.exitCode = 1; });
