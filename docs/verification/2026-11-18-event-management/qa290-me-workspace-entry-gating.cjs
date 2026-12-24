// Actual P10 workspace menu handlers with synthetic identity and intercepted cloud calls.
const assert = require('node:assert/strict');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');

const routes = {
  provider: '/provider/workbench/workbench',
  merchant: '/merchant/workbench/workbench',
  station: '/station/workbench/workbench',
  admin: '/admin/dashboard/dashboard',
  property: '/admin/dashboard/dashboard'
};
const codes = Object.keys(routes);

async function pageFor(user, provider, features) {
  const env = runtime(async (name, action) => {
    if (name === 'chat' && action === 'list') return { unreadTotal: 0 };
    if (name === 'merchant' && action === 'myApplication') return { merchant: null };
    if (name === 'station' && action === 'myApplication') return { application: null };
    throw Error('unexpected request ' + name + '.' + action);
  });
  const modals = [];
  env.wx.showModal = options => modals.push(options.title);
  env.app.globalData.user = user;
  env.app.globalData.provider = provider;
  env.app.globalData.community = { _id: 'community', enabledFeatures: features, features };
  const page = env.instance('miniprogram/pages/me/me.js');
  await page.onShow();
  assert.equal(page.data.loading, false);
  assert.equal(page.data.error, '');
  return { env, page, modals };
}

async function run() {
  const results = [];
  const resident = { _id: 'resident-a', communityId: 'community', buildingId: 'building',
    roles: ['resident'], prefs: {} };
  const approved = { _id: 'resident-a', status: 'approved', communityId: 'community' };
  const fullRoles = { ...resident, roles: ['resident', 'merchant', 'station', 'admin', 'property'] };
  for (const code of codes) {
    const { env, page } = await pageFor(fullRoles, approved,
      { merchants: true, stationDelivery: true });
    page.openWorkspace({ currentTarget: { dataset: { code } } });
    assert.deepEqual(env.navigation, [['navigateTo', routes[code]]], code);
    results.push({ code, state: 'authorized', destination: routes[code] });
  }
  for (const code of ['merchant', 'station', 'admin', 'property']) {
    const { env, page, modals } = await pageFor(resident, null,
      { merchants: false, stationDelivery: false });
    page.openWorkspace({ currentTarget: { dataset: { code } } });
    assert.equal(env.navigation.length, 0, code);
    assert.equal(modals.length, 1, code);
    results.push({ code, state: 'unavailable', modal: modals[0] });
  }
  {
    const { env, page } = await pageFor(resident, null,
      { merchants: false, stationDelivery: false });
    page.openWorkspace({ currentTarget: { dataset: { code: 'provider' } } });
    assert.deepEqual(env.navigation, [['navigateTo', '/provider/apply/apply']]);
    results.push({ code: 'provider', state: 'unqualified', destination: '/provider/apply/apply' });
  }
  for (const code of codes) {
    const { env, page } = await pageFor(fullRoles, approved,
      { merchants: true, stationDelivery: true });
    env.app.globalData.user = { ...resident, _id: 'resident-b' };
    page.openWorkspace({ currentTarget: { dataset: { code } } });
    assert.equal(env.navigation.length, 0, code);
    assert.equal(page.data.user, null, code);
    results.push({ code, state: 'identity-changed', navigation: 0 });
  }
  console.log(JSON.stringify({ scope: 'P10 actual page; synthetic roles and community',
    checks: results.length, results, realCloudWrites: 0 }, null, 2));
}
run().catch(error => { console.error(error.stack); process.exitCode = 1; });
