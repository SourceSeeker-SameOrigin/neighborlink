// Actual home page and catalog metadata with synthetic catalog responses.
// Checks route gating only; no native tap, cloud configuration, or business write.
const assert = require('node:assert/strict');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');
const catalog = require('../../../miniprogram/utils/service-catalog');
const { DEPENDENCIES } = require('../../../cloudfunctions/_shared/features');

function setup(features, bound = true) {
  const calls = [];
  const env = runtime(async (name, action) => {
    calls.push(name + '.' + action);
    if (name === 'catalog' && action === 'getCommunity')
      return { _id: 'synthetic-community', name: '合成小区', enabledFeatures: features };
    if (name === 'content' && action === 'homeContent') return { notice: null, ads: [] };
    throw Error('unexpected request ' + name + '.' + action);
  });
  env.app.globalData.user = { _id: 'synthetic-resident', communityId: 'synthetic-community',
    buildingId: bound ? 'synthetic-building' : '', roles: ['resident'] };
  const modals = [];
  env.wx.showModal = options => modals.push(options);
  return { ...env, calls, modals, page: env.instance('miniprogram/pages/index/index.js') };
}

async function check(item) {
  const off = setup({});
  await off.page.onShow();
  assert.equal(off.page.data.serviceCatalog.find(row => row.code === item.code).statusText, '未开通');
  off.page.introduce({ currentTarget: { dataset: { code: item.code } } });
  assert.equal(off.navigation.length, 0, item.code + ' closed route');
  assert.equal(off.modals.length, 1, item.code + ' closed notice');

  const features = { [item.feature]: true };
  for (const dep of DEPENDENCIES[item.feature] || []) features[dep] = true;
  if (item.code === 'federation') features.board = true;
  const on = setup(features);
  await on.page.onShow();
  assert.equal(on.page.data.serviceCatalog.find(row => row.code === item.code).statusText, '可使用');
  on.page.introduce({ currentTarget: { dataset: { code: item.code } } });
  const expected = item.code === 'federation' ? '/board/list/list' : item.url;
  assert.deepEqual(on.navigation, [[item.tab ? 'switchTab' : 'navigateTo', expected]], item.code + ' open route');
  assert.equal(on.modals.length, 0);
  assert.deepEqual(on.calls, ['catalog.getCommunity', 'content.homeContent']);

  on.app.globalData.user = { ...on.app.globalData.user, _id: 'other-resident' };
  on.page.introduce({ currentTarget: { dataset: { code: item.code } } });
  assert.equal(on.navigation.length, 1, item.code + ' stale page must not open');
}

(async () => {
  for (const item of catalog) await check(item);
  const unbound = setup({}, false);
  await unbound.page.onShow();
  unbound.page.introduce({ currentTarget: { dataset: { code: catalog[0].code } } });
  assert.deepEqual(unbound.navigation, [['navigateTo', '/pages/bind/bind']]);
  assert.equal(unbound.calls.length, 0);
  console.log(JSON.stringify({ catalogEntries: catalog.length, closedChecks: catalog.length,
    openChecks: catalog.length, changedOwnerChecks: catalog.length,
    unboundChecks: 1, cloudWrites: 0, invalid: [] }, null, 2));
})().catch(error => { console.error(error.stack); process.exitCode = 1; });
