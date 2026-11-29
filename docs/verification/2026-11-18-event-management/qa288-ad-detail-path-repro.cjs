// Actual admin picker, home ad click and detail routes; synthetic ad only.
// No cloud write or real advertisement is created.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');

const source = fs.readFileSync('cloudfunctions/content/index.js', 'utf8');
const allowedPaths = (source.match(/const AD_PATHS = new Set\(\[([^\]]+)\]\)/) || [])[1] || '';
const admin = runtime().instance('miniprogram/admin/content/content.js');
const cases = [
  { path: '/shops/detail/detail', route: 'miniprogram/shops/detail/detail.js', key: 'merchantId' },
  { path: '/events/detail/detail', route: 'miniprogram/events/detail/detail.js', key: 'id' }
];

async function check(item) {
  assert(admin.data.adPaths.includes(item.path), item.path + ' is selectable in P29');
  assert(allowedPaths.includes("'" + item.path + "'"), item.path + ' is allowed by content.saveAd');
  const env = runtime(async (name, action) => {
    if (name === 'catalog' && action === 'getCommunity') return {
      _id: 'synthetic-community', enabledFeatures: { ads: true, merchants: true, events: true } };
    if (name === 'content' && action === 'homeContent') return { notice: null,
      ads: [{ _id: 'synthetic-ad', target: { type: 'page', path: item.path } }] };
    if (name === 'content' && action === 'adEvent') return {};
    throw Error('unexpected request ' + name + '.' + action);
  });
  env.app.globalData.user = { _id: 'synthetic-resident', communityId: 'synthetic-community',
    buildingId: 'synthetic-building', roles: ['resident'] };
  const home = env.instance('miniprogram/pages/index/index.js');
  await home.onShow();
  home.openAd({ type: 'tap', currentTarget: { dataset: { id: 'synthetic-ad' } } });
  assert.deepEqual(env.navigation, [['navigateTo', item.path]]);
  const detail = env.instance(item.route);
  detail.onLoad({});
  assert.equal(detail.data.missingRecord, true);
  assert.equal(env.requests.some(request => request[1] === 'servicesForMerchant' || request[1] === 'detail'), false);
  return { path: item.path, requiredParameter: item.key,
    observedDestination: '缺少记录编号', businessDetailReads: 0 };
}

async function typedControl(item, type) {
  const env = runtime(async (name, action) => {
    if (name === 'catalog' && action === 'getCommunity') return {
      _id: 'synthetic-community', enabledFeatures: { ads: true, merchants: true, events: true } };
    if (name === 'content' && action === 'homeContent') return { notice: null,
      ads: [{ _id: 'synthetic-ad', target: { type, id: 'synthetic-target' } }] };
    if (name === 'content' && action === 'adEvent') return {};
    throw Error('unexpected request ' + name + '.' + action);
  });
  env.app.globalData.user = { _id: 'synthetic-resident', communityId: 'synthetic-community',
    buildingId: 'synthetic-building', roles: ['resident'] };
  const home = env.instance('miniprogram/pages/index/index.js');
  await home.onShow();
  home.openAd({ type: 'tap', currentTarget: { dataset: { id: 'synthetic-ad' } } });
  assert.deepEqual(env.navigation, [['navigateTo', item.path + '?' + item.key + '=synthetic-target']]);
  const detail = env.instance(item.route);
  detail.onLoad({ [item.key]: 'synthetic-target' });
  assert.equal(detail.data.missingRecord, false);
  return { type, path: item.path, requiredParameter: item.key, missingRecord: false };
}

Promise.all([...cases.map(check), typedControl(cases[0], 'merchant'), typedControl(cases[1], 'event')]).then(all => {
  const results = all.slice(0, cases.length), typedControls = all.slice(cases.length);
  console.log(JSON.stringify({ scope: 'actual page code and backend allowlist; synthetic ad',
    results, typedControls, realAds: 0, realCloudWrites: 0 }, null, 2));
}).catch(error => { console.error(error.stack); process.exitCode = 1; });
