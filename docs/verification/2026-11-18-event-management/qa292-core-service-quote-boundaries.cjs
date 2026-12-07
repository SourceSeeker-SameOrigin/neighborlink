// Four actual core service forms with synthetic order.quote responses; no order creation.
const assert = require('node:assert/strict');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');

const services = [
  { code: 'express', route: 'pages/service/express.js', amount: '5.00',
    form: { pickupText: 'A,B', largeCount: '1', stationIndex: 0 },
    detail: detail => detail.stationCode === 'station-one' && detail.pickupCodes.length === 2 && detail.largeCount === 1 },
  { code: 'trash', route: 'pages/service/trash.js', amount: '5.00',
    form: { bags: '2', sorted: true },
    detail: detail => detail.bags === 2 && detail.sorted === true },
  { code: 'buy', route: 'pages/service/buy.js', amount: '25.00',
    form: { shop: '便利店', items: '矿泉水', goodsYuan: '20' },
    detail: detail => detail.goodsCap === 2000 && detail.items === '矿泉水' },
  { code: 'help', route: 'pages/service/help.js', amount: '5.00',
    form: { categoryIndex: 0, desc: '搬运', blocks: '2' },
    detail: detail => detail.category === 'carry' && detail.blocks === 2 }
];
const response = (payAmount, goodsCap = 0) => ({ pricing: { payAmount, goodsCap },
  slots: [], onDutyCount: 1, couponOptions: [], pointsBalance: 0 });
function setup(item, handler) {
  const env = runtime(handler);
  env.app.globalData.user = { _id: 'synthetic-resident', roles: ['resident'],
    communityId: 'synthetic-community', buildingId: 'synthetic-building' };
  const page = env.instance('miniprogram/' + item.route);
  page.ownerId = 'synthetic-resident';
  page.ownerCommunityId = 'synthetic-community';
  page.data.community = { _id: 'synthetic-community', name: '合成小区',
    stations: [{ code: 'station-one', name: '一号驿站' }],
    prices: { help: { billingMode: 'per_15_minute' } } };
  page.data.addresses = [{ id: 'synthetic-address', communityId: 'synthetic-community' }];
  page.data.addressIndex = 0;
  page.data.form = { ...page.data.form, ...item.form };
  return { env, page };
}
function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}
async function run(item) {
  let rejected = false;
  const { env, page } = setup(item, async (name, action, payload) => {
    assert.equal(name + '.' + action, 'order.quote');
    assert.equal(payload.serviceCode, item.code);
    assert.equal(payload.metadata, true);
    assert(item.detail(payload.detail), item.code + ' detail');
    if (rejected) throw Error('合成网络失败');
    return response(500, item.code === 'buy' ? 2000 : 0);
  });
  await page.refreshQuote();
  assert.equal(page.data.amount, item.amount);
  assert.equal(page.data.quoteLoading, false);
  rejected = true;
  await page.refreshQuote();
  assert.equal(page.data.amount, '--');
  assert.equal(page.data.quote, null);
  assert.equal(page.data.quoteError, '合成网络失败');
  const quoteCalls = env.requests.filter(request => request[0] === 'order' && request[1] === 'quote').length;
  assert.equal(quoteCalls, 2);

  const first = deferred(), second = deferred();
  let calls = 0;
  const inverse = setup(item, async () => ++calls === 1 ? first.promise : second.promise);
  const oldRead = inverse.page.refreshQuote();
  const newRead = inverse.page.refreshQuote();
  second.resolve(response(700, item.code === 'buy' ? 2000 : 0));
  await newRead;
  first.resolve(response(100, item.code === 'buy' ? 2000 : 0));
  await oldRead;
  assert.equal(inverse.page.data.amount, item.code === 'buy' ? '27.00' : '7.00');
  assert.equal(inverse.page.data.quoteLoading, false);
  return { service: item.code, validAmount: item.amount, failureCleared: true, oldResponseIgnored: true };
}
Promise.all(services.map(run)).then(results => console.log(JSON.stringify({
  scope: 'actual P03-P06 page code; synthetic quote only', results, realOrders: 0, realPayments: 0
}, null, 2))).catch(error => { console.error(error.stack); process.exitCode = 1; });
