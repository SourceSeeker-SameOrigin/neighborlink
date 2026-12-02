// Scan actual page lifecycles with a synthetic successful session and denied business reads.
// No real cloud, native UI, or business writes. Diagnostic output needs page-level review.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');

const app = JSON.parse(fs.readFileSync('miniprogram/app.json', 'utf8'));
const routes = [...app.pages, ...app.subPackages.flatMap(pkg =>
  pkg.pages.map(route => pkg.root + '/' + route))];
const options = { id: 'synthetic-id', merchantId: 'synthetic-merchant',
  serviceId: 'synthetic-service', conversationId: 'synthetic-conversation' };
const nativeStubs = { setNavigationBarTitle() {}, stopPullDownRefresh() {},
  removeTabBarBadge() {}, setTabBarBadge() {} };

async function run(route) {
  const env = runtime(async () => {
    const error = Error('合成业务读取被拒');
    error.code = 'E_FORBIDDEN';
    throw error;
  });
  env.app.globalData.user = { _id: 'synthetic-user', communityId: 'synthetic-community',
    buildingId: 'synthetic-building', buildingName: '合成楼栋', unit: '1', room: '101',
    roles: ['resident', 'admin', 'property', 'merchant', 'provider', 'station'] };
  env.app.globalData.provider = { _id: 'synthetic-provider', status: 'approved', communityId: 'synthetic-community' };
  Object.assign(env.wx, nativeStubs);
  const page = env.instance('miniprogram/' + route + '.js');
  const jobs = [];
  if (page.onLoad) jobs.push(Promise.resolve(page.onLoad(options)));
  if (page.onShow) jobs.push(Promise.resolve(page.onShow()));
  const outcomes = await Promise.allSettled(jobs);
  await new Promise(setImmediate);
  const errors = Object.entries(page.data).filter(([key, value]) =>
    /error/i.test(key) && typeof value === 'string' && value).map(([, value]) => value);
  const observed = { route, calls: env.requests.length, loading: page.data.loading,
    errors, navigation: env.navigation.length, hasUser: Boolean(page.data.user?._id),
    rejected: outcomes.filter(result => result.status === 'rejected').map(result => String(result.reason)) };
  if (page.onHide) page.onHide();
  return observed;
}

(async () => {
  const results = await Promise.all(routes.map(run));
  assert.equal(results.length, 69);
  const reachedBusinessRead = results.filter(result => result.calls);
  const noBusinessRead = results.filter(result => !result.calls).map(result => result.route);
  const stuckLoading = reachedBusinessRead.filter(result => result.loading === true);
  const noFeedback = reachedBusinessRead.filter(result => !result.errors.length && !result.navigation);
  const uncaught = results.filter(result => result.rejected.length);
  assert.equal(reachedBusinessRead.length, 64, `business-read gap: ${noBusinessRead.join(', ')}`);
  assert.deepEqual(stuckLoading, []);
  assert.deepEqual(uncaught, []);
  assert.deepEqual(noFeedback.map(result => result.route), ['pages/me/me']);
  assert.equal(noFeedback[0].hasUser, true, 'P10 keeps the authorized profile when optional unread fails');
  console.log(JSON.stringify({ pages: routes.length, reachedBusinessRead: reachedBusinessRead.length,
    noBusinessRead,
    stuckLoading: 0, optionalUnreadFallback: noFeedback[0].route, uncaught: 0 }, null, 2));
})().catch(error => { console.error(error.stack); process.exitCode = 1; });
