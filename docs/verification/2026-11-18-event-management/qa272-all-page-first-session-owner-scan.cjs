// Scan actual page lifecycles for an obsolete first-session result after A -> B.
// Synthetic users, IDs, and intercepted APIs only. This is a diagnostic scan.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');

const app = JSON.parse(fs.readFileSync('miniprogram/app.json', 'utf8'));
const routes = [...app.pages, ...app.subPackages.flatMap(pkg =>
  pkg.pages.map(route => pkg.root + '/' + route))];
const options = { id: 'synthetic-id', merchantId: 'synthetic-merchant', serviceId: 'synthetic-service' };
const nativeStubs = { setNavigationBarTitle() {}, stopPullDownRefresh() {},
  removeTabBarBadge() {}, setTabBarBadge() {} };

async function run(route) {
  let resolveSession, sessions = 0;
  const pending = new Promise(resolve => { resolveSession = resolve; });
  const env = runtime(async () => ({ list: [], hasMore: false }));
  env.app.globalData.user = null;
  env.app.ensureSession = () => { sessions++; return pending; };
  Object.assign(env.wx, nativeStubs);
  const page = env.instance('miniprogram/' + route + '.js');
  const jobs = [];
  if (page.onLoad) jobs.push(Promise.resolve(page.onLoad(options)));
  if (page.onShow) jobs.push(Promise.resolve(page.onShow()));
  await new Promise(setImmediate);
  if (!sessions) {
    await Promise.allSettled(jobs);
    return null;
  }
  const first = { _id: 'user-a', communityId: 'community-a', roles: ['resident'] };
  env.app.globalData.user = { _id: 'user-b', communityId: 'community-b', roles: ['resident'] };
  resolveSession(first);
  const outcomes = await Promise.allSettled(jobs);
  await new Promise(setImmediate);
  const observed = { route, sessions, requests: env.requests.map(args => args[0] + '.' + args[1]),
    loading: page.data.loading, ready: page.data.ready, error: page.data.error,
    rejected: outcomes.filter(result => result.status === 'rejected').map(result => String(result.reason)) };
  if (page.onHide) page.onHide();
  return observed;
}

(async () => {
  const results = (await Promise.all(routes.map(run))).filter(Boolean);
  assert.equal(routes.length, 69);
  assert.equal(results.length, 67);
  const requestsAfterChange = results.filter(result => result.requests.length);
  const stuckLoading = results.filter(result => result.loading === true);
  const rejected = results.filter(result => result.rejected.length);
  console.log(JSON.stringify({ pages: routes.length, sessionPages: results.length,
    requestsAfterChange, stuckLoading: stuckLoading.map(result => result.route),
    rejected }, null, 2));
})().catch(error => { console.error(error.stack); process.exitCode = 1; });
