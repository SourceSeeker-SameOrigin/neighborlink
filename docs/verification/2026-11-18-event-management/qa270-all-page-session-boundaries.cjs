// Run from repository root. Actual page lifecycle code with a synthetic login failure.
// No developer-cloud requests, business writes, native UI, or visual acceptance.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');

const app = JSON.parse(fs.readFileSync('miniprogram/app.json', 'utf8'));
const routes = [...app.pages, ...app.subPackages.flatMap(pkg =>
  pkg.pages.map(route => pkg.root + '/' + route))];
const flush = async () => { await new Promise(setImmediate); await new Promise(setImmediate); };
const nativeStubs = { setNavigationBarTitle() {}, stopPullDownRefresh() {},
  removeTabBarBadge() {}, setTabBarBadge() {} };

function setup(route, ensureSession) {
  const env = runtime(async () => { throw Error('unexpected cloud call'); });
  env.app.globalData.user = null;
  let sessions = 0;
  env.app.ensureSession = () => { sessions++; return ensureSession(); };
  Object.assign(env.wx, nativeStubs);
  const page = env.instance('miniprogram/' + route + '.js');
  let writes = 0;
  const setData = page.setData.bind(page);
  page.setData = patch => { writes++; setData(patch); };
  return { env, page, sessions: () => sessions, writes: () => writes };
}

function start(page, options = {}) {
  const jobs = [];
  if (page.onLoad) jobs.push(Promise.resolve(page.onLoad(options)));
  if (page.onShow) jobs.push(Promise.resolve(page.onShow()));
  return Promise.allSettled(jobs);
}

async function immediateFailure(route, options = {}) {
  const test = setup(route, async () => { throw Error('合成会话失败'); });
  const outcomes = await start(test.page, options);
  await flush();
  assert(outcomes.every(result => result.status === 'fulfilled'), `${route}: uncaught session failure`);
  if (!test.sessions()) return false;
  const data = test.page.data;
  const errors = Object.entries(data).filter(([key, value]) =>
    /error/i.test(key) && typeof value === 'string' && value).map(([, value]) => value);
  assert.notEqual(data.loading, true, `${route}: loading did not finish`);
  assert(errors.length || test.env.navigation.length, `${route}: no error or navigation`);
  assert.equal(test.env.requests.length, 0, `${route}: cloud call after failed session`);
  if (test.page.onHide) test.page.onHide();
  return true;
}

async function lateFailureAfterHide(route, options = {}) {
  let rejectSession;
  const pending = new Promise((_, reject) => { rejectSession = reject; });
  const test = setup(route, () => pending);
  const settled = start(test.page, options);
  await flush();
  if (!test.sessions()) { await settled; return false; }
  if (test.page.onHide) test.page.onHide();
  const before = test.writes();
  rejectSession(Error('合成迟到会话失败'));
  const outcomes = await settled;
  await flush();
  assert(outcomes.every(result => result.status === 'fulfilled'), `${route}: uncaught late failure`);
  assert.equal(test.writes(), before, `${route}: late failure changed hidden page`);
  assert.equal(test.env.requests.length, 0, `${route}: cloud call after late failed session`);
  return true;
}

async function lateSuccessAfterHide(route, options = {}) {
  let resolveSession;
  const pending = new Promise(resolve => { resolveSession = resolve; });
  const test = setup(route, () => pending);
  const settled = start(test.page, options);
  await flush();
  if (!test.sessions()) { await settled; return false; }
  if (test.page.onHide) test.page.onHide();
  const before = test.writes();
  const user = { _id: 'synthetic-user', roles: ['resident'], communityId: 'synthetic-community' };
  test.env.app.globalData.user = user;
  resolveSession(user);
  const outcomes = await settled;
  await flush();
  assert(outcomes.every(result => result.status === 'fulfilled'), `${route}: uncaught late success`);
  assert.equal(test.writes(), before, `${route}: late successful session changed hidden page`);
  assert.equal(test.env.requests.length, 0, `${route}: cloud call after hidden late success`);
  return true;
}

(async () => {
  let sessionPages = 0, hiddenPages = 0, hiddenSuccessPages = 0;
  const skippedRoutes = [];
  for (const route of routes) {
    if (await immediateFailure(route)) sessionPages++;
    else skippedRoutes.push(route);
    if (await lateFailureAfterHide(route)) hiddenPages++;
    if (await lateSuccessAfterHide(route)) hiddenSuccessPages++;
  }
  assert.equal(routes.length, 69);
  assert.equal(sessionPages, 55);
  assert.equal(hiddenPages, 55);
  assert.equal(hiddenSuccessPages, 55);
  assert.equal(skippedRoutes.length, 14);
  const detailRoutes = skippedRoutes.filter(route => !route.startsWith('pages/legal/'));
  let detailSessionPages = 0, detailHiddenPages = 0, detailHiddenSuccessPages = 0;
  const detailSkippedRoutes = [];
  const detailOptions = { id: 'synthetic-id', merchantId: 'synthetic-merchant', serviceId: 'synthetic-service' };
  for (const route of detailRoutes) {
    if (await immediateFailure(route, detailOptions)) detailSessionPages++;
    else detailSkippedRoutes.push(route);
    if (await lateFailureAfterHide(route, detailOptions)) detailHiddenPages++;
    if (await lateSuccessAfterHide(route, detailOptions)) detailHiddenSuccessPages++;
  }
  assert.equal(detailRoutes.length, 12);
  assert.equal(detailSessionPages, 12);
  assert.equal(detailHiddenPages, 12);
  assert.equal(detailHiddenSuccessPages, 12);
  assert.deepEqual(detailSkippedRoutes, []);
  console.log(JSON.stringify({ pages: routes.length, sessionPages, hiddenPages, hiddenSuccessPages,
    detailSessionPages, detailHiddenPages, detailHiddenSuccessPages,
    publicLegalRoutes: skippedRoutes.length - detailRoutes.length,
    failedBoundaries: 0, cloudCalls: 0,
    scope: 'isolated login rejection and hidden late failure or success; no visible success or visual acceptance' }, null, 2));
})().catch(error => { console.error(error.stack); process.exitCode = 1; });
