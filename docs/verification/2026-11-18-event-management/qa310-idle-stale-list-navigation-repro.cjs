// Actual P41 page; two synthetic bound residents and intercepted navigation only.
const assert = require('node:assert/strict');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');

const resident = id => ({ _id: id, communityId: 'community-' + id,
  buildingId: 'building-' + id, roles: ['resident'] });

async function setup() {
  const env = runtime((name, action) => {
    if (name === 'catalog' && action === 'getCommunity')
      return { enabledFeatures: { idle: true, federation: false } };
    if (name === 'idle' && action === 'list') return { list: [], hasMore: false, nextOffset: 0 };
    throw Error(`unexpected ${name}.${action}`);
  });
  env.app.globalData.user = resident('a');
  const page = env.instance('miniprogram/idle/list/list.js');
  await page.onShow();
  assert.equal(page.data.needsBinding, false);
  return { env, page };
}

async function check(entry, expected) {
  const normal = await setup();
  normal.page[entry]();
  const normalUrl = normal.env.navigation.at(-1)?.[1] || '';

  const changed = await setup();
  changed.env.app.globalData.user = resident('b');
  await changed.page[entry]();
  const staleUrl = changed.env.navigation.at(-1)?.[1] || '';
  assert.equal(changed.page.data.needsBinding, false);
  assert.equal(changed.page.listOwnerId, 'b');
  changed.page[entry]();
  const refreshedUrl = changed.env.navigation.at(-1)?.[1] || '';

  const unbound = await setup();
  unbound.env.app.globalData.user = { _id: 'unbound', roles: ['resident'] };
  unbound.page[entry]();
  const unboundUrl = unbound.env.navigation.at(-1)?.[1] || '';

  assert.match(normalUrl, expected);
  assert.equal(staleUrl, '');
  assert.match(refreshedUrl, expected);
  assert.equal(unboundUrl, '/pages/bind/bind');
  return { entry, normalUrl, staleUrl, refreshedUrl, unboundUrl };
}

(async () => {
  const create = await check('create', /\/idle\/create\/create/);
  const mine = await check('mine', /\/idle\/mine\/mine/);
  console.log(JSON.stringify({ scope: 'P41 actual page; synthetic bound and unbound residents; no cloud writes',
    create, mine }, null, 2));
})().catch(error => { console.error(error.stack); process.exitCode = 1; });
