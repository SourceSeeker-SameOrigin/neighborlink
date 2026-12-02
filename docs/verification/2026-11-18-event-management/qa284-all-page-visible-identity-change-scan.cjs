// Triage only: a synthetic business read resolves after the current account changes.
// No cloud request is executed. Findings require page-specific reproduction.
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');

const app = JSON.parse(fs.readFileSync('miniprogram/app.json', 'utf8'));
const routes = [...app.pages, ...app.subPackages.flatMap(pkg =>
  pkg.pages.map(route => pkg.root + '/' + route))];
const options = { id: 'synthetic-id', merchantId: 'synthetic-merchant',
  serviceId: 'synthetic-service', conversationId: 'synthetic-conversation' };
const tick = () => new Promise(setImmediate);
const marker = 'SYNTHETIC_OLD_OWNER_RESULT';
const identity = id => ({ _id: id, communityId: 'synthetic-community', buildingId: 'synthetic-building',
  roles: ['resident', 'admin', 'property', 'merchant', 'provider', 'station'] });

async function check(route, switchUser, outcome) {
  const pending = [];
  const env = runtime((name, action) => new Promise((resolve, reject) =>
    pending.push({ name, action, resolve, reject })), { realApi: true });
  env.app.globalData.user = identity('resident-a');
  env.app.globalData.provider = { _id: 'provider-a', status: 'approved', communityId: 'synthetic-community' };
  Object.assign(env.wx, { setNavigationBarTitle() {}, stopPullDownRefresh() {},
    removeTabBarBadge() {}, setTabBarBadge() {} });
  const page = env.instance('miniprogram/' + route + '.js');
  if (page.onLoad) Promise.resolve(page.onLoad(options)).catch(() => {});
  if (page.onShow) Promise.resolve(page.onShow()).catch(() => {});
  for (let i = 0; i < 6; i++) await tick();
  const before = env.requests.length;
  const navigationBefore = env.navigation.length;
  const first = pending.splice(0);
  if (!before || !first.length) return { route, eligible: false };
  if (switchUser) env.app.globalData.user = identity('resident-b');
  let writes = 0;
  const setData = page.setData;
  page.setData = function(patch) { writes++; return setData.call(this, patch); };
  for (const read of first) {
    if (outcome === 'denial' || outcome === 'forbidden') {
      const error = Error(marker);
      if (outcome === 'forbidden') error.code = 'E_FORBIDDEN';
      read.reject(error);
    }
    else read.resolve({ list: [{ _id: marker, id: marker, title: marker,
      name: marker, message: marker }], hasMore: false });
  }
  for (let i = 0; i < 6; i++) await tick();
  return { route, eligible: true, first: first.map(read => read.name + '.' + read.action),
    extraRequests: env.requests.length - before, writes, ready: page.data.ready,
    loading: page.data.loading, error: page.data.error || '',
    navigation: env.navigation.length - navigationBefore,
    markerAccepted: JSON.stringify(page.data).includes(marker) };
}

Promise.all(routes.flatMap(route => ['success', 'denial', 'forbidden'].flatMap(outcome => [false, true].map(switched =>
  check(route, switched, outcome).then(result => ({ ...result, switched, outcome })))))).then(rows => {
  const pairs = routes.flatMap(route => ['success', 'denial', 'forbidden'].map(outcome => ({ route, outcome,
    control: rows.find(row => row.route === route && row.outcome === outcome && !row.switched),
    switched: rows.find(row => row.route === route && row.outcome === outcome && row.switched) })))
    .filter(row => row.control.eligible && row.switched.eligible);
  assert.equal(pairs.length, 192);
  assert.deepEqual(pairs.filter(row => row.switched.extraRequests > 0), []);
  assert.deepEqual(pairs.filter(row => row.switched.ready === true), []);
  assert.deepEqual(pairs.filter(row => row.switched.loading === true), [],
    'visible pages must stop loading after an old owner response');
  const oldOwnerMarkerAccepted = pairs.filter(row => row.control.markerAccepted && row.switched.markerAccepted)
    .map(row => ({ route: row.route, outcome: row.outcome, first: row.switched.first,
      error: row.switched.error, ready: row.switched.ready }));
  assert.deepEqual(oldOwnerMarkerAccepted.filter(row => row.outcome === 'denial'), []);
  assert.deepEqual(oldOwnerMarkerAccepted, [], 'old owner responses must never appear after switching accounts');
  assert.deepEqual(pairs.filter(row => row.outcome === 'forbidden' && row.switched.navigation > 0), [],
    'old owner permission errors must not navigate the new account');
  console.log(JSON.stringify({ pages: routes.length, compared: pairs.length, outcomes: 3,
    switchedExtraRequests: pairs.filter(row => row.switched.extraRequests > 0),
    switchedReady: pairs.filter(row => row.switched.ready === true),
    controlMarkerAccepted: pairs.filter(row => row.control.markerAccepted).length,
    oldOwnerMarkerAccepted: oldOwnerMarkerAccepted.map(row => ({ route: row.route, outcome: row.outcome })),
    switchedForbiddenNavigation: pairs.filter(row => row.outcome === 'forbidden' && row.switched.navigation > 0)
      .map(row => ({ route: row.route, controlNavigation: row.control.navigation,
        switchedNavigation: row.switched.navigation, first: row.switched.first })),
    switchedLoading: pairs.filter(row => row.switched.loading === true)
      .map(row => ({ route: row.route, outcome: row.outcome, first: row.switched.first })),
    switchedWrites: pairs.filter(row => row.switched.writes > 0).length }, null, 2));
}).catch(error => { console.error(error.stack); process.exitCode = 1; });
