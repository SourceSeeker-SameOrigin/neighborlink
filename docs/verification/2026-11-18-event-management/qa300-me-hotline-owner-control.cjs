// Actual P10 hotline handler with synthetic session and intercepted native dialer.
const assert = require('node:assert/strict');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');

const user = id => ({ _id: id, communityId: 'community-' + id, roles: ['resident'], prefs: {} });
async function setup(hotline) {
  const env = runtime((name, action) => {
    if (name === 'chat' && action === 'list') return { unreadTotal: 0 };
    throw Error(`unexpected ${name}.${action}`);
  });
  env.app.globalData.user = user('a');
  env.app.globalData.community = { _id: 'community-a', hotline, enabledFeatures: {}, features: {} };
  const calls = [], toasts = [];
  env.wx.makePhoneCall = options => calls.push(options.phoneNumber);
  env.wx.showToast = options => toasts.push(options.title);
  const page = env.instance('miniprogram/pages/me/me.js');
  await page.onShow();
  return { env, page, calls, toasts };
}

(async () => {
  const normal = await setup('13800000000');
  normal.page.callHotline();
  assert.deepEqual(normal.calls, ['13800000000']);
  const placeholder = await setup('400-000-0000');
  placeholder.page.callHotline();
  assert.equal(placeholder.calls.length, 0);
  assert.deepEqual(placeholder.toasts, ['请在首页查看客服电话']);
  normal.env.app.globalData.user = user('b');
  normal.page.callHotline();
  assert.deepEqual(normal.calls, ['13800000000']);
  assert.equal(normal.page.data.user, null);
  console.log(JSON.stringify({ scope: 'P10 actual hotline handler; synthetic sessions and intercepted dialer',
    controlsPassed: 3, normalCalls: normal.calls.length, placeholderToasts: placeholder.toasts,
    staleOwnerDialed: false }, null, 2));
})().catch(error => { console.error(error.stack); process.exitCode = 1; });
