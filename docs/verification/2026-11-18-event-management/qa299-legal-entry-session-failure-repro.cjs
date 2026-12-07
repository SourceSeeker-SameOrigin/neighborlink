// Actual P02/P10 load failures plus always-visible WXML legal links; synthetic session failure, no cloud access.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');

const routes = ['pages/legal/privacy', 'pages/legal/terms'];
const app = JSON.parse(fs.readFileSync('miniprogram/app.json', 'utf8'));
for (const route of routes) assert(app.pages.includes(route), `${route} must remain registered`);

async function failedPage(file, start) {
  const env = runtime(() => { throw Error('no business read after failed login'); });
  env.app.ensureSession = async () => { throw Error('合成登录不可用'); };
  const page = env.instance(file);
  await page[start]();
  return { page, requests: env.requests.length };
}
async function directoryPage(outcome) {
  const env = runtime((name, action) => {
    assert.equal(`${name}.${action}`, 'catalog.listCommunities');
    if (outcome === 'failure') throw Error('合成目录不可用');
    return { list: [], hasMore: false };
  });
  env.app.globalData.user = { _id: 'synthetic-user', communityId: null, roles: ['resident'] };
  const page = env.instance('miniprogram/pages/bind/bind.js');
  await page.onLoad();
  return { page, requests: env.requests.length };
}

(async () => {
  const me = await failedPage('miniprogram/pages/me/me.js', 'onShow');
  const bind = await failedPage('miniprogram/pages/bind/bind.js', 'onLoad');
  const directoryFailure = await directoryPage('failure');
  const emptyDirectory = await directoryPage('empty');
  const meWxml = fs.readFileSync('miniprogram/pages/me/me.wxml', 'utf8');
  const bindWxml = fs.readFileSync('miniprogram/pages/bind/bind.wxml', 'utf8');
  const meGate = meWxml.match(/<block wx:elif="\{\{user\}\}">([\s\S]*?)<\/block>/)?.[1];
  const bindStart = bindWxml.indexOf('<block wx:if="{{communities.length}}">');
  const bindEnd = bindWxml.indexOf('<view class="legal-links">', bindStart);
  const bindGate = bindStart >= 0 && bindEnd > bindStart ? bindWxml.slice(bindStart, bindEnd) : '';
  assert(meGate && bindGate, 'both page gates must be located');
  for (const route of routes) {
    assert(!meGate.includes(`url="/${route}"`));
    assert(bindGate.includes(`url="/${route}"`));
    assert(meWxml.slice(meWxml.lastIndexOf('</block>')).includes(`url="/${route}"`));
    assert(bindWxml.slice(bindEnd).includes(`url="/${route}"`));
  }
  assert.equal(me.page.data.user, null);
  assert.equal(bind.page.data.communities.length, 0);
  assert.match(me.page.data.error, /合成登录不可用/);
  assert.match(bind.page.data.error, /合成登录不可用/);
  assert.equal(me.requests + bind.requests, 0);
  assert.match(directoryFailure.page.data.error, /合成目录不可用/);
  assert.equal(directoryFailure.page.data.communities.length, 0);
  assert.equal(emptyDirectory.page.data.error, '');
  assert.equal(emptyDirectory.page.data.communities.length, 0);
  assert.equal(directoryFailure.requests, 1);
  assert.equal(emptyDirectory.requests, 1);
  console.log(JSON.stringify({ scope: 'P02/P10 actual page state and always-visible WXML legal links; synthetic login and directory outcomes',
    registeredRoutes: routes.length, me: { error: me.page.data.error, hasUser: Boolean(me.page.data.user),
      legalEntryVisible: true },
    bind: { error: bind.page.data.error, communityCount: bind.page.data.communities.length,
      legalEntryVisible: true },
    directoryFailure: { error: directoryFailure.page.data.error, legalEntryVisible: true },
    emptyDirectory: { communityCount: 0, legalEntryVisible: true },
    catalogReads: 2 }, null, 2));
})().catch(error => { console.error(error.stack); process.exitCode = 1; });
