// Actual 69 route lifecycles while synthetic business reads remain pending.
// This is a triage scan; each finding needs a page-specific reproduction.
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');

const app = JSON.parse(fs.readFileSync('miniprogram/app.json', 'utf8'));
const routes = [...app.pages, ...app.subPackages.flatMap(pkg =>
  pkg.pages.map(route => pkg.root + '/' + route))];
const options = { id: 'synthetic-id', merchantId: 'synthetic-merchant',
  serviceId: 'synthetic-service', conversationId: 'synthetic-conversation' };
const tick = () => new Promise(setImmediate);

async function check(route) {
  const pending = [];
  const env = runtime((name, action) => new Promise((resolve, reject) =>
    pending.push({ name, action, resolve, reject })));
  env.app.globalData.user = { _id: 'synthetic-user', communityId: 'synthetic-community',
    buildingId: 'synthetic-building', roles: ['resident', 'admin', 'property', 'merchant', 'provider', 'station'] };
  env.app.globalData.provider = { _id: 'synthetic-provider', status: 'approved', communityId: 'synthetic-community' };
  Object.assign(env.wx, { setNavigationBarTitle() {}, stopPullDownRefresh() {},
    removeTabBarBadge() {}, setTabBarBadge() {} });
  const page = env.instance('miniprogram/' + route + '.js');
  if (page.onLoad) Promise.resolve(page.onLoad(options)).catch(() => {});
  if (page.onShow) Promise.resolve(page.onShow()).catch(() => {});
  for (let i = 0; i < 6; i++) await tick();
  const before = env.requests.length;
  if (!before || !page.onHide || !page.onShow) return { route, before, eligible: false };
  page.onHide();
  Promise.resolve(page.onShow()).catch(() => {});
  for (let i = 0; i < 6; i++) await tick();
  const after = env.requests.length;
  return { route, before, after, fresh: after > before, pending: pending.map(item => item.name + '.' + item.action),
    loading: page.data.loading, ready: page.data.ready, error: page.data.error || '' };
}

Promise.all(routes.map(check)).then(rows => {
  const eligible = rows.filter(row => row.after !== undefined);
  const noFresh = eligible.filter(row => !row.fresh);
  assert.deepEqual(noFresh.map(row => row.route).sort(), [],
    'every comparable page must issue a new read after returning');
  console.log(JSON.stringify({ pages: routes.length, eligible: eligible.length,
    fresh: eligible.filter(row => row.fresh).length,
    noFresh }, null, 2));
}).catch(error => { console.error(error.stack); process.exitCode = 1; });
