// Actual P07 page, synthetic session and order responses. No cloud or order writes.
const assert = require('node:assert/strict');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');

const deferred = () => {
  let resolve, reject;
  const promise = new Promise((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
};
const user = id => ({ _id: id, communityId: 'community-' + id, roles: ['resident'] });
const row = id => ({ _id: id, pricing: { payAmount: 100, goodsCap: 0 },
  createdAt: '2026-12-04T00:00:00Z' });
const tap = group => ({ currentTarget: { dataset: { group } } });
const flush = async () => { for (let i = 0; i < 20; i += 1) await Promise.resolve(); };
const ids = page => Array.from(page.data.orders, item => item._id);
const calls = env => env.requests.map(item => ({ group: item[2].group, offset: item[2].offset }));

async function pendingSessionUsesLastChoice() {
  const session = deferred(), result = deferred();
  const env = runtime(async (name, action) => {
    assert.equal(`${name}.${action}`, 'order.listMine');
    return result.promise;
  });
  env.app.globalData.user = user('a');
  env.app.ensureSession = () => session.promise;
  const page = env.instance('miniprogram/pages/orders/list.js');
  const reading = page.load(true);
  page.groupChange(tap('done'));
  page.groupChange(tap('aftersale'));
  assert.equal(page.data.group, 'aftersale');
  assert.deepEqual(ids(page), []);
  assert.equal(env.requests.length, 0);
  session.resolve(user('a'));
  await flush();
  assert.deepEqual(calls(env), [{ group: 'aftersale', offset: 0 }]);
  result.resolve({ list: [row('aftersale-1')], hasMore: false });
  await reading;
  assert.deepEqual(ids(page), ['aftersale-1']);
  assert.equal(page.data.loading, false);
  return 'latest tab during session';
}

async function failedSessionRetriesChosenGroup() {
  const session = deferred();
  const env = runtime(async (name, action) => {
    assert.equal(`${name}.${action}`, 'order.listMine');
    return { list: [row('done-1')], hasMore: false };
  });
  env.app.globalData.user = user('a');
  env.app.ensureSession = () => session.promise;
  const page = env.instance('miniprogram/pages/orders/list.js');
  const reading = page.load(true);
  page.groupChange(tap('done'));
  session.reject(Error('synthetic session failure'));
  await reading;
  assert.equal(page.data.group, 'done');
  assert.equal(page.data.error, 'synthetic session failure');
  assert.equal(page.data.loading, false);
  assert.equal(env.requests.length, 0);
  env.app.ensureSession = async () => user('a');
  await page.retry();
  assert.deepEqual(calls(env), [{ group: 'done', offset: 0 }]);
  assert.deepEqual(ids(page), ['done-1']);
  return 'failed session retries chosen tab';
}

async function lateResultsCannotOverwriteLastChoice() {
  const waiting = [deferred(), deferred(), deferred()];
  const env = runtime(async (name, action) => {
    assert.equal(`${name}.${action}`, 'order.listMine');
    return waiting[env.requests.length - 1].promise;
  });
  env.app.globalData.user = user('a');
  const page = env.instance('miniprogram/pages/orders/list.js');
  const first = page.load(true);
  await flush();
  const second = page.groupChange(tap('done'));
  await flush();
  const third = page.groupChange(tap('aftersale'));
  await flush();
  assert.deepEqual(env.requests.map(item => item[2].group), ['ongoing', 'done', 'aftersale']);
  waiting[2].resolve({ list: [row('aftersale-1')], hasMore: true });
  await third;
  waiting[0].resolve({ list: [row('ongoing-1')], hasMore: false });
  waiting[1].reject(Error('old synthetic failure'));
  await Promise.all([first, second]);
  assert.equal(page.data.group, 'aftersale');
  assert.deepEqual(ids(page), ['aftersale-1']);
  assert.equal(page.data.error, '');
  assert.equal(page.data.loading, false);
  return 'late success and failure ignored';
}

async function continuationAndSwitch() {
  const continuation = deferred(), nextGroup = deferred(), failedPage = deferred();
  let n = 0;
  const env = runtime(async (name, action) => {
    assert.equal(`${name}.${action}`, 'order.listMine');
    n += 1;
    if (n === 1) return { list: [row('ongoing-1')], hasMore: true };
    if (n === 2) return continuation.promise;
    if (n === 3) return nextGroup.promise;
    if (n === 4) return failedPage.promise;
    if (n === 5) return { list: [row('aftersale-2')], hasMore: false };
    throw Error('unexpected list request');
  });
  env.app.globalData.user = user('a');
  const page = env.instance('miniprogram/pages/orders/list.js');
  await page.load(true);
  const oldPage = page.load(false);
  await flush();
  const switched = page.groupChange(tap('aftersale'));
  await flush();
  assert.deepEqual(ids(page), []);
  assert.deepEqual(calls(env), [
    { group: 'ongoing', offset: 0 }, { group: 'ongoing', offset: 1 },
    { group: 'aftersale', offset: 0 }
  ]);
  nextGroup.resolve({ list: [row('aftersale-1')], hasMore: true });
  await switched;
  continuation.resolve({ list: [row('ongoing-2')], hasMore: false });
  await oldPage;
  assert.deepEqual(ids(page), ['aftersale-1']);
  const failed = page.load(false);
  await flush();
  failedPage.reject(Error('synthetic continuation failure'));
  await failed;
  assert.deepEqual(ids(page), ['aftersale-1']);
  assert.equal(page.data.error, 'synthetic continuation failure');
  await page.retry();
  assert.deepEqual(calls(env).slice(-2), [
    { group: 'aftersale', offset: 1 }, { group: 'aftersale', offset: 1 }
  ]);
  assert.deepEqual(ids(page), ['aftersale-1', 'aftersale-2']);
  return 'continuation switch and same-offset retry';
}

async function continuationSessionCannotSkipNewGroup() {
  const session = deferred();
  const env = runtime(async (name, action) => {
    assert.equal(`${name}.${action}`, 'order.listMine');
    return env.requests.length === 1 ? { list: [row('ongoing-1')], hasMore: true } :
      { list: [row('done-1')], hasMore: false };
  });
  env.app.globalData.user = user('a');
  const page = env.instance('miniprogram/pages/orders/list.js');
  await page.load(true);
  env.app.ensureSession = () => session.promise;
  const oldContinuation = page.load(false);
  const newGroup = page.groupChange(tap('done'));
  assert.equal(page.data.group, 'done');
  assert.deepEqual(ids(page), []);
  session.resolve(user('a'));
  await Promise.all([oldContinuation, newGroup]);
  assert.deepEqual(calls(env), [
    { group: 'ongoing', offset: 0 }, { group: 'done', offset: 0 }
  ]);
  assert.deepEqual(ids(page), ['done-1']);
  page.groupChange(tap('invalid'));
  assert.equal(env.requests.length, 2);
  return 'continuation session switches from first page';
}

async function ownerChangeAndHide() {
  const old = deferred();
  const env = runtime(async (name, action) => {
    assert.equal(`${name}.${action}`, 'order.listMine');
    return env.requests.length === 1 ? old.promise : { list: [row('b-done')], hasMore: false };
  });
  env.app.globalData.user = user('a');
  const page = env.instance('miniprogram/pages/orders/list.js');
  const first = page.load(true);
  await flush();
  env.app.globalData.user = user('b');
  await page.groupChange(tap('done'));
  old.resolve({ list: [row('a-ongoing')], hasMore: false });
  await first;
  assert.deepEqual(ids(page), ['b-done']);
  assert.equal(page.data.error, '');
  assert.deepEqual(env.requests.map(item => item[2].group), ['ongoing', 'done']);

  const hiddenRead = deferred();
  const hiddenEnv = runtime(() => hiddenRead.promise);
  hiddenEnv.app.globalData.user = user('a');
  hiddenEnv.wx.removeTabBarBadge = () => {};
  const hiddenPage = hiddenEnv.instance('miniprogram/pages/orders/list.js');
  const reading = hiddenPage.load(true);
  await flush();
  hiddenPage.onHide();
  hiddenRead.resolve({ list: [row('a-old')], hasMore: false });
  await reading;
  assert.deepEqual(ids(hiddenPage), []);
  assert.equal(hiddenPage.data.loading, false);
  return 'new owner and hidden page protected';
}

(async () => {
  const results = [];
  results.push(await pendingSessionUsesLastChoice());
  results.push(await failedSessionRetriesChosenGroup());
  results.push(await lateResultsCannotOverwriteLastChoice());
  results.push(await continuationAndSwitch());
  results.push(await continuationSessionCannotSkipNewGroup());
  results.push(await ownerChangeAndHide());
  console.log(JSON.stringify({ scope: 'QA358 recommended A, actual P07 with intercepted synthetic responses',
    results, cloudWrites: 0 }, null, 2));
})().catch(error => { console.error(error.stack); process.exitCode = 1; });
