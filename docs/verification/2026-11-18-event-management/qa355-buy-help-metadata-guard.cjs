// P05/P06 actual page code with synthetic metadata quotes. No cloud calls or orders.
const assert = require('node:assert/strict');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');

const scenarios = [
  { code: 'buy', valid: { items: '矿泉水', goodsYuan: '20' }, invalid: { items: '' }, amount: '25.00',
    validDetail: detail => detail.items === '矿泉水' && detail.goodsCap === 2000 },
  { code: 'help', valid: { desc: '搬运一箱书', blocks: '2' }, invalid: { desc: '' }, amount: '7.00',
    validDetail: detail => detail.desc === '搬运一箱书' && detail.blocks === 2 }
];

async function run(item) {
  let createCalls = 0;
  const env = runtime(async (name, action, payload) => {
    if (action === 'create') { createCalls++; throw Error('Unexpected create'); }
    assert.equal(name + '.' + action, 'order.quote');
    assert.equal(payload.serviceCode, item.code);
    assert.equal(payload.metadata, true);
    const valid = item.validDetail(payload.detail);
    return { pricing: valid ? { payAmount: item.code === 'buy' ? 500 : 700,
      goodsCap: item.code === 'buy' ? 2000 : 0 } : null,
      validationMessage: valid ? '' : '合成必填项错误', slots: [], onDutyCount: 0,
      couponOptions: [], pointsBalance: 0 };
  });
  env.app.globalData.user = { _id: 'synthetic-resident', roles: ['resident'],
    communityId: 'synthetic-community', buildingId: 'synthetic-building' };
  const page = env.instance('miniprogram/pages/service/' + item.code + '.js');
  page.ownerId = 'synthetic-resident';
  page.ownerCommunityId = 'synthetic-community';
  page.data.community = { _id: 'synthetic-community', prices: { help: { billingMode: 'per_15_minute' } } };
  page.data.addresses = [{ id: 'synthetic-address', communityId: 'synthetic-community' }];
  page.data.addressIndex = 0;

  await page.refreshQuote();
  assert.equal(page.data.quote, null);
  assert.equal(page.data.amount, '--');
  assert.equal(page.data.quoteError, '合成必填项错误');
  await page.submit();
  assert.equal(createCalls, 0);

  page.data.form = { ...page.data.form, ...item.valid };
  await page.refreshQuote();
  assert.equal(page.data.amount, item.amount);
  assert(page.data.quote);
  assert.equal(page.data.quoteError, '');

  page.data.form = { ...page.data.form, ...item.invalid };
  await page.refreshQuote();
  assert.equal(page.data.quote, null);
  assert.equal(page.data.amount, '--');
  assert.equal(page.data.quoteError, '合成必填项错误');
  await page.submit();
  assert.equal(createCalls, 0);
  return { service: item.code, invalidInitial: true, validAmount: item.amount,
    invalidAfterValidCleared: true, createCalls };
}

Promise.all(scenarios.map(run)).then(results => console.log(JSON.stringify({
  scope: 'P05/P06 actual pages, synthetic metadata quote responses', results,
  realCloudCalls: 0, realOrders: 0
}, null, 2))).catch(error => { console.error(error.stack); process.exitCode = 1; });
