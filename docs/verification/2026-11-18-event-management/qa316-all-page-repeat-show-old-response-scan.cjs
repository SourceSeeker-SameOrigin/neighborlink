// Triage actual pages when a second visible onShow starts a newer read before the old one fails.
// Synthetic responses only; each finding needs a page-specific reproduction.
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');

const app = JSON.parse(fs.readFileSync('miniprogram/app.json', 'utf8'));
const routes = [...app.pages, ...app.subPackages.flatMap(pkg =>
  pkg.pages.map(route => pkg.root + '/' + route))];
const options = { id: 'synthetic-id', merchantId: 'synthetic-merchant',
  serviceId: 'synthetic-service', conversationId: 'synthetic-conversation' };
const tick = () => new Promise(setImmediate);

async function check(route, oldOutcome) {
  const pending = [];
  const env = runtime((name, action) => new Promise((resolve, reject) =>
    pending.push({ name, action, resolve, reject })), { realApi: true });
  env.app.globalData.user = { _id: 'synthetic-user', communityId: 'synthetic-community',
    buildingId: 'synthetic-building', roles: ['resident', 'admin', 'property', 'merchant', 'provider', 'station'] };
  env.app.globalData.provider = { _id: 'synthetic-provider', status: 'approved', communityId: 'synthetic-community' };
  Object.assign(env.wx, { setNavigationBarTitle() {}, stopPullDownRefresh() {},
    removeTabBarBadge() {}, setTabBarBadge() {} });
  const page = env.instance('miniprogram/' + route + '.js');
  if (page.onLoad) Promise.resolve(page.onLoad(options)).catch(() => {});
  if (!page.onShow) return { route, eligible: false };
  Promise.resolve(page.onShow()).catch(() => {});
  for (let i = 0; i < 6; i++) await tick();
  const old = pending.splice(0);
  if (!old.length) return { route, eligible: false };
  Promise.resolve(page.onShow()).catch(() => {});
  for (let i = 0; i < 6; i++) await tick();
  const recent = pending.splice(0);
  if (!recent.length) {
    old.forEach(job => job.reject(Error('OLD_READ_ERROR')));
    for (let i = 0; i < 6; i++) await tick();
    if (page.onHide) page.onHide();
    return { route, eligible: false, reason: 'second onShow did not start a read' };
  }
  for (const job of recent) job.reject(Error('NEW_READ_ERROR'));
  for (let i = 0; i < 6; i++) await tick();
  const before = JSON.stringify(page.data);
  const navigationBefore = env.navigation.length;
  let writes = 0;
  const setData = page.setData;
  page.setData = function(patch) { writes++; return setData.call(this, patch); };
  for (const job of old) {
    if (oldOutcome === 'success') job.resolve({ list: [], hasMore: false });
    else job.reject(Error('OLD_READ_ERROR'));
  }
  for (let i = 0; i < 6; i++) await tick();
  const after = JSON.stringify(page.data);
  const row = { route, oldOutcome, eligible: true, old: old.map(job => job.name + '.' + job.action),
    recent: recent.map(job => job.name + '.' + job.action), writes,
    changed: before !== after, oldError: after.includes('OLD_READ_ERROR'),
    navigation: env.navigation.length - navigationBefore };
  if (page.onHide) page.onHide();
  return row;
}

Promise.all(routes.flatMap(route => ['failure', 'success'].map(outcome => check(route, outcome)))).then(rows => {
  const eligible = rows.filter(row => row.eligible);
  const affected = eligible.filter(row => row.changed || row.navigation);
  assert.equal(routes.length, 69);
  assert.ok(eligible.length >= 102);
  assert.deepEqual(affected, [], 'old reads must not change the newer visible state');
  console.log(JSON.stringify({ pages: routes.length, outcomes: 2, eligible: eligible.length,
    skipped: [...new Set(rows.filter(row => !row.eligible).map(row => row.route))], affected }, null, 2));
}).catch(error => { console.error(error.stack); process.exitCode = 1; });
