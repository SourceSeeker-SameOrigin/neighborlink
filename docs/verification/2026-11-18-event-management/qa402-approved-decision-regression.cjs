// Approved QA373/376/391/395 regressions. All page and cloud reads are intercepted.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');

const tick = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
const admin = { _id: 'admin-a', communityId: 'community-a', roles: ['admin'] };
const list = name => ({ list: [{ _id: name, status: 'completed', pricing: { payAmount: 100, goodsCap: 0 }, createdAt: Date.now() }], hasMore: false, readOnly: false });

async function orders() {
  let oldResolve, oldReject;
  let paidReads = 0;
  const env = runtime((_, action, input) => {
    assert.equal(action, 'listOrders');
    if (input.status === 'paid' && paidReads++ < 3) return new Promise((resolve, reject) => { oldResolve = resolve; oldReject = reject; });
    return list(input.status || 'all');
  });
  env.app.globalData.user = admin;
  const page = env.instance('miniprogram/admin/orders/orders.js');
  await page.onShow();
  const old = page.filter({ detail: { value: '3' } });
  await tick();
  assert.equal(page.data.loading, true);
  await page.filter({ detail: { value: '7' } });
  assert.equal(page.data.statusIndex, 7);
  assert.equal(page.data.rows[0]._id, 'completed');
  oldResolve(list('stale'));
  await old;
  assert.equal(page.data.rows[0]._id, 'completed');

  const failed = page.filter({ detail: { value: '3' } });
  await tick();
  await page.filter({ detail: { value: '1' } });
  oldReject(Error('old request failed'));
  await failed;
  assert.equal(page.data.rows[0]._id, 'pending_quote');
  assert.equal(page.data.error, '');

  const changed = page.filter({ detail: { value: '3' } });
  await tick();
  env.app.globalData.user = { _id: 'resident', communityId: 'community-b', roles: ['resident'] };
  page.filter({ detail: { value: '7' } });
  assert.match(page.data.error, /身份已变化/);
  assert.equal(page.data.rows.length, 0);
  oldResolve(list('stale-again'));
  await changed;
  assert.equal(page.data.rows.length, 0);
  env.app.globalData.user = { ...admin, _id: 'admin-b' };
  await page.retry();
  assert.equal(page.data.rows[0]._id, 'paid');
  assert.equal(page.data.error, '');

  const statuses = ['', 'pending_quote', 'pending_pay', 'paid', 'accepted', 'in_service', 'delivered', 'completed', 'disputed', 'refunded', 'cancelled', 'closed'];
  const idle = runtime((_, action, input) => list(input.status || 'all'));
  idle.app.globalData.user = admin;
  const idlePage = idle.instance('miniprogram/admin/orders/orders.js');
  await idlePage.onShow();
  for (let i = 1; i < statuses.length; i++) await idlePage.filter({ detail: { value: String(i) } });
  assert.deepEqual(idle.requests.map(x => x[2].status), statuses);
  return { latestFilter: true, lateSuccessAndFailureIgnored: true, identityAndRetry: true, idleStatuses: statuses.length };
}

async function banner() {
  const source = fs.readFileSync('miniprogram/admin/orders/orders.wxml', 'utf8');
  assert.match(source, /wx:if="\{\{readOnly && !loading && !error\}\}" class="muted">物业只读视图/);
  const visible = data => data.readOnly && !data.loading && !data.error;
  assert.equal(visible({ readOnly: true, loading: true, error: '' }), false);
  assert.equal(visible({ readOnly: true, loading: false, error: '读取失败' }), false);
  assert.equal(visible({ readOnly: true, loading: false, error: '' }), true);
  assert.equal(visible({ readOnly: false, loading: false, error: '' }), false);
  return { adminLoading: false, error: false, propertyReady: true, adminReady: false };
}

async function api() {
  const events = [];
  let resolveOne, resolveTwo;
  const env = runtime((_, action) => new Promise(resolve => {
    if (action === 'one') resolveOne = resolve;
    else resolveTwo = resolve;
  }), { realApi: true });
  env.app.globalData.user = { _id: 'user', communityId: 'community' };
  env.wx.showLoading = () => events.push('showLoading');
  env.wx.hideLoading = () => events.push('hideLoading');
  env.wx.showToast = ({ title }) => events.push('toast:' + title);
  env.wx.switchTab = () => events.push('switchTab');
  const call = env.load('miniprogram/utils/api.js').call;
  const success = call('test', 'one');
  await tick();
  resolveOne({ ok: true });
  await success;
  assert.deepEqual(events, ['showLoading', 'hideLoading']);

  events.length = 0;
  const failure = call('test', 'one').catch(e => e);
  await tick();
  resolveOne(Promise.reject(Error('network')));
  const error = await failure;
  assert.equal(error.message, 'network');
  assert.deepEqual(events, ['showLoading', 'hideLoading', 'toast:network']);

  events.length = 0;
  const first = call('test', 'one').catch(e => e);
  const second = call('test', 'two');
  await tick();
  resolveOne(Promise.reject(Error('first failed')));
  await first;
  assert.equal(events.filter(x => x === 'hideLoading').length, 0);
  resolveTwo({ ok: true });
  await second;
  assert.equal(events.filter(x => x === 'showLoading').length, 1);
  assert.equal(events.filter(x => x === 'hideLoading').length, 1);

  events.length = 0;
  const silent = call('test', 'one', {}, { silent: true, isActive: () => false }).catch(e => e);
  await tick();
  resolveOne(Promise.reject(Error('inactive')));
  await silent;
  assert.deepEqual(events, ['showLoading', 'hideLoading']);

  events.length = 0;
  const moved = call('test', 'one').catch(e => e);
  await tick();
  env.app.globalData.user = { _id: 'user', communityId: 'community-b' };
  resolveOne(Promise.reject(Error('old failure')));
  const movedError = await moved;
  assert.equal(movedError.code, 'E_SESSION_CHANGED');
  assert.deepEqual(events, ['showLoading', 'hideLoading', 'toast:登录资料已变化，请重新加载']);
  env.app.globalData.user = { _id: 'user', communityId: 'community' };

  events.length = 0;
  env.wx.cloud.callFunction = async () => ({ result: { ok: false, code: 'E_FORBIDDEN', message: '无权限' } });
  const forbidden = call('test', 'one').catch(e => e);
  await forbidden;
  assert.deepEqual(events, ['showLoading', 'hideLoading', 'toast:无权限', 'switchTab']);
  return { success: true, failureOrder: true, concurrentCounter: true, inactiveSilent: true, identityChanged: true, forbiddenRedirect: true };
}

async function hall() {
  const provider = { _id: 'provider', communityId: 'service', status: 'approved' };
  async function scenario(mutate, expectedReads, expectedError) {
    let finishSession;
    const reads = [];
    const env = runtime((name, action) => {
      reads.push(`${name}.${action}`);
      if (action === 'myStatus') return { provider, stationDeliveryEnabled: false };
      return { list: [], hasMore: false };
    });
    const original = { _id: 'user', communityId: 'home-a', roles: ['resident'] };
    env.app.globalData.user = null;
    env.app.globalData.provider = provider;
    env.app.ensureSession = () => new Promise(resolve => { finishSession = resolve; });
    const page = env.instance('miniprogram/provider/hall/hall.js');
    const pending = page.onShow();
    env.app.globalData.user = original;
    mutate(env);
    finishSession(original);
    await pending;
    assert.deepEqual(reads, expectedReads);
    assert.equal(page.data.ready, !expectedError);
    if (expectedError) {
      assert.match(page.data.error, /身份已变化/);
      env.app.globalData.provider = provider;
      env.app.ensureSession = async () => env.app.globalData.user;
      await page.retry();
      assert.equal(page.data.ready, true);
      assert.deepEqual(reads, ['provider.myStatus', 'provider.hall']);
    }
    page.onHide();
  }
  await scenario(env => { env.app.globalData.user = { _id: 'user', communityId: 'home-b', roles: ['resident'] }; }, [], true);
  await scenario(env => { env.app.globalData.user = { _id: 'other', communityId: 'home-a', roles: ['resident'] }; }, [], true);
  await scenario(env => { env.app.globalData.provider = { ...provider, status: 'suspended' }; }, [], true);
  await scenario(() => {}, ['provider.myStatus', 'provider.hall'], false);
  let finishStatus;
  const lateReads = [];
  const late = runtime((_, action) => {
    lateReads.push(action);
    if (action === 'myStatus') return new Promise(resolve => { finishStatus = resolve; });
    return { list: [], hasMore: false };
  });
  late.app.globalData.user = { _id: 'user', communityId: 'home-a', roles: ['resident'] };
  late.app.globalData.provider = provider;
  const latePage = late.instance('miniprogram/provider/hall/hall.js');
  const pending = latePage.onShow();
  await tick();
  assert.equal(typeof finishStatus, 'function');
  late.app.globalData.user = { _id: 'user', communityId: 'home-b', roles: ['resident'] };
  finishStatus({ provider, stationDeliveryEnabled: false });
  await pending;
  assert.deepEqual(lateReads, ['myStatus']);
  assert.equal(latePage.data.ready, false);
  assert.match(latePage.data.error, /身份已变化/);
  latePage.onHide();
  return { sameUserNewCommunity: true, newUser: true, revokedProvider: true, normalFirstRead: true, lateStatusIgnored: true, retry: true };
}

(async () => console.log(JSON.stringify({ qa373: await orders(), qa376: await banner(), qa391: await api(), qa395: await hall(), cloudWrites: 0 }, null, 2)))()
  .catch(error => { console.error(error.stack); process.exitCode = 1; });
