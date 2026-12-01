// Actual P38 page; two synthetic bound residents and intercepted navigation only.
const assert = require('node:assert/strict');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');

const resident = id => ({ _id: id, communityId: 'community-' + id,
  buildingId: 'building-' + id, roles: ['resident'] });

async function setup() {
  const env = runtime((name, action) => {
    if (name === 'catalog' && action === 'getCommunity')
      return { enabledFeatures: { board: true, federation: false } };
    if (name === 'content' && action === 'listAds') return { list: [], hasMore: false };
    if (name === 'board' && action === 'list') return { list: [], hasMore: false, nextOffset: 0 };
    throw Error(`unexpected ${name}.${action}`);
  });
  env.app.globalData.user = resident('a');
  const page = env.instance('miniprogram/board/list/list.js');
  await page.onShow();
  assert.equal(page.data.needsBinding, false);
  return { env, page };
}

(async () => {
  const normal = await setup();
  normal.page.create();
  const normalUrl = normal.env.navigation.at(-1)?.[1] || '';

  const changed = await setup();
  changed.env.app.globalData.user = resident('b');
  await changed.page.create();
  const staleUrl = changed.env.navigation.at(-1)?.[1] || '';
  assert.equal(changed.page.data.needsBinding, false);
  assert.equal(changed.page.listOwnerId, 'b');
  changed.page.create();
  const refreshedUrl = changed.env.navigation.at(-1)?.[1] || '';

  const unbound = await setup();
  unbound.env.app.globalData.user = { _id: 'unbound', roles: ['resident'] };
  unbound.page.create();
  const unboundUrl = unbound.env.navigation.at(-1)?.[1] || '';

  assert.match(normalUrl, /\/board\/create\/create/);
  assert.equal(staleUrl, '');
  assert.match(refreshedUrl, /\/board\/create\/create/);
  assert.equal(unboundUrl, '/pages/bind/bind');
  console.log(JSON.stringify({ scope: 'P38 actual page; synthetic bound and unbound residents; no cloud writes',
    normalUrl, staleUrl, refreshedUrl, unboundUrl,
    requests: changed.env.requests.length }, null, 2));
})().catch(error => { console.error(error.stack); process.exitCode = 1; });
