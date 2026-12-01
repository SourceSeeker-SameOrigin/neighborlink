// Actual API/media-links code, synthetic CloudBase responses; no network or real private files.
const assert = require('node:assert/strict');
const path = require('node:path');

const cases = [
  { route: 'P20', name: 'order', action: 'detail' },
  { route: 'P21', name: 'admin', action: 'listProviders' },
  { route: 'P27', name: 'chat', action: 'adminPull' },
  { route: 'P30', name: 'merchant', action: 'adminList' }
];

async function check(target, inheritMediaPolicy, originalRedirect = false, losePage = true) {
  const apiPath = path.resolve('miniprogram/utils/api.js');
  const linksPath = path.resolve('miniprogram/utils/media-links.js');
  delete require.cache[apiPath];
  delete require.cache[linksPath];
  const api = require(apiPath);
  const links = require(linksPath);
  const file = 'cloud://synthetic/' + target.route + '.jpg';
  let active = true, calls = 0;
  let releaseForbidden;
  const forbiddenGate = new Promise(resolve => { releaseForbidden = resolve; });
  const navigation = [];
  global.wx = {
    cloud: { callFunction: async () => {
      calls += 1;
      if (calls === 1) return { result: { ok: true, data: { fileId: file,
        _media: { [file]: { url: 'https://synthetic.invalid/signed.jpg', expiresAt: Date.now() + 60000 } } } } };
      await forbiddenGate;
      return { result: { ok: false, code: 'E_FORBIDDEN', message: '合成权限拒绝' } };
    } },
    switchTab: options => navigation.push(options.url),
    showToast: () => { throw Error('silent refresh unexpectedly showed toast'); }
  };
  const options = { loading: false, silent: true, redirectOnForbidden: originalRedirect, isActive: () => active,
    ...(inheritMediaPolicy ? { mediaRedirectOnForbidden: false } : {}) };
  await api.call(target.name, target.action, {}, options);
  const refreshing = links.resolve(file, true);
  if (losePage) active = false;
  releaseForbidden();
  await assert.rejects(refreshing, error => error.code === 'E_FORBIDDEN');
  assert.equal(calls, 2);
  assert.deepEqual(navigation, originalRedirect && !losePage ? ['/pages/index/index'] : []);
  return { route: target.route, action: target.name + '.' + target.action,
    originalRedirectOnForbidden: originalRedirect, pageStillActive: active,
    mediaRedirectOnForbidden: options.mediaRedirectOnForbidden ?? 'unset', navigation, cloudRequests: 'synthetic' };
}

(async () => {
  const results = [];
  for (const target of cases) {
    results.push(await check(target, false));
    results.push(await check(target, true));
    results.push(await check(target, false, true, false));
  }
  delete global.wx;
  console.log(JSON.stringify({ scope: 'actual api.js and media-links.js; synthetic responses only', results }, null, 2));
})().catch(error => { delete global.wx; console.error(error.stack); process.exitCode = 1; });
