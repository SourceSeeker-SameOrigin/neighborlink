// Actual P05 page params + shared server pricing with the recorded D13 configuration.
// Cloud calls and order creation are intercepted; this is not a live cloud quote.
const assert = require('node:assert/strict');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');
const { quote } = require('../../../cloudfunctions/_shared/pricing');
const d13 = require('../2026-11-09-remediation/d13-live-config-quotes.json');

const prices = d13.configuration.after.prices;
const pricingUser = { firstPaidAt: new Date('2026-11-01T00:00:00Z') };
let createCalls = 0;
const requests = [];
const env = runtime(async (name, action, payload) => {
  if (action === 'create') { createCalls++; throw Error('Unexpected create'); }
  assert.equal(name + '.' + action, 'order.quote');
  assert.equal(payload.serviceCode, 'buy');
  assert.equal(payload.metadata, true);
  requests.push(payload);
  try {
    const pricing = quote({ serviceCode: payload.serviceCode, detail: payload.detail,
      prices, user: pricingUser, membershipState: null, todayUsedParcels: 0 });
    return { pricing, validationMessage: '', slots: [], onDutyCount: 1,
      couponOptions: [], pointsBalance: 0 };
  } catch (error) {
    assert.equal(error.code, 'E_INVALID_PARAM');
    return { pricing: null, validationMessage: error.message, slots: [],
      onDutyCount: 1, couponOptions: [], pointsBalance: 0 };
  }
});
env.app.globalData.user = { _id: 'qa401-resident', roles: ['resident'],
  communityId: 'qa401-community', buildingId: 'qa401-building' };
const page = env.instance('miniprogram/pages/service/buy.js');
page.ownerId = 'qa401-resident';
page.ownerCommunityId = 'qa401-community';
page.data.community = { _id: 'qa401-community', prices };
page.data.addresses = [{ id: 'qa401-address', communityId: 'qa401-community' }];
page.data.form = { ...page.data.form, items: 'QA401 synthetic item' };

async function check(goodsYuan, expectedAmount, expectedGoodsCap) {
  page.change({ currentTarget: { dataset: { field: 'goodsYuan' } }, detail: { value: goodsYuan } });
  assert.equal(page.data.amount, '--', 'changing prepay must clear the old quote');
  assert.equal(page.data.quote, null);
  await page.refreshQuote();
  assert.equal(requests.at(-1).detail.goodsCap, Math.round(Number(goodsYuan) * 100));
  assert.equal(page.data.amount, expectedAmount);
  if (expectedGoodsCap === null) {
    assert.equal(page.data.quote, null);
    assert(page.data.quoteError);
    await page.submit();
    assert.equal(createCalls, 0);
  } else {
    assert.equal(page.data.quote.goodsCap, expectedGoodsCap);
    assert.equal(page.data.quote.listPrice, 5000);
    assert.equal(page.data.quote.payAmount + expectedGoodsCap,
      Math.round(Number(expectedAmount) * 100));
  }
  return { goodsYuan, amount: expectedAmount, goodsCap: expectedGoodsCap };
}

(async () => {
  const normal = [];
  for (const [goodsYuan, amount, cap] of [
    ['50', '100.00', 5000], ['20', '70.00', 2000],
    ['10', '60.00', 1000], ['200', '250.00', 20000],
    ['9.99', '--', null], ['200.01', '--', null]
  ]) normal.push(await check(goodsYuan, amount, cap));
  pricingUser.firstPaidAt = null;
  page.change({ currentTarget: { dataset: { field: 'goodsYuan' } }, detail: { value: '20' } });
  await page.refreshQuote();
  assert.equal(page.data.amount, '21.00');
  assert.equal(page.data.quote.payAmount, 100);
  assert.equal(page.data.quote.goodsCap, 2000);
  assert.equal(page.data.quote.reason, '首单优惠');
  assert.equal(createCalls, 0);
  console.log(JSON.stringify({ scope: 'actual P05 page + shared pricing + recorded D13 config; synthetic user',
    normal, firstOrder: { goodsYuan: '20', amount: page.data.amount,
      servicePayFen: page.data.quote.payAmount, goodsCapFen: page.data.quote.goodsCap },
    quoteCalls: requests.length, createCalls, realCloudCalls: 0 }, null, 2));
})().catch(error => { console.error(error.stack); process.exitCode = 1; });
