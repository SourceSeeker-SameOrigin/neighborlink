// Actual form pages when hidden and shown again while the first read is unresolved.
// Synthetic identity and catalog data only; no cloud or business writes.
const assert = require('node:assert/strict');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');
const tick = () => new Promise(setImmediate);
const oldError = '合成返回前的旧目录读取被拒';
const currentError = '合成返回后的当前目录读取被拒';
const forms = [
  { route: 'provider/apply/apply', options: {}, action: 'catalog.listCommunities',
    payload: { list: [{ _id: 'community-a', name: '当前小区' }], hasMore: false },
    oldPayload: { list: [{ _id: 'old', name: '旧小区' }], hasMore: false },
    displayed: data => data.communities[0]?.name, expectedDisplay: '当前小区',
    canRetry: data => data.errorKind === 'load' },
  { route: 'idle/create/create', options: {}, action: 'catalog.getCommunity',
    payload: { enabledFeatures: { idle: true, federation: false, idleEscrow: false } },
    oldPayload: { enabledFeatures: { idle: true, federation: true, idleEscrow: true } },
    displayed: data => data.federationEnabled, expectedDisplay: false,
    canRetry: data => data.loadError },
  { route: 'board/create/create', options: { type: 'ask' }, action: 'catalog.getCommunity',
    payload: { enabledFeatures: { board: true, federation: false, travelCarry: false }, dutyWindows: [] },
    oldPayload: { enabledFeatures: { board: true, federation: true, travelCarry: false }, dutyWindows: [] },
    displayed: data => data.federationEnabled, expectedDisplay: false,
    canRetry: data => data.loadError }
];

async function check(form, oldSucceeds, currentSucceeds, oldFirst) {
  const { route, options, action: expectedAction, payload, oldPayload, displayed, expectedDisplay, canRetry } = form;
  const pending = [];
  const env = runtime((name, action) => {
    const endpoint = name + '.' + action;
    if (endpoint === 'provider.myStatus' && route === 'provider/apply/apply') return { provider: null };
    assert.equal(endpoint, expectedAction);
    return new Promise((resolve, reject) => pending.push({ resolve, reject }));
  });
  env.app.globalData.user = { _id: 'resident-a', roles: ['resident'], communityId: 'community-a' };
  const page = env.instance('miniprogram/' + route + '.js');
  const initialLoad = page.onLoad(options);
  const initialShow = page.onShow();
  await tick();
  assert.equal(pending.length, 1, route + ' starts one business read');
  page.onHide();
  const currentLoad = page.onShow();
  await tick();
  assert.equal(pending.length, 2, route + ' starts a new read on return');
  const [initialRead, currentRead] = pending.splice(0);
  const finishOld = () => oldSucceeds ? initialRead.resolve(oldPayload) : initialRead.reject(Error(oldError));
  const finishCurrent = () => currentSucceeds ? currentRead.resolve(payload) : currentRead.reject(Error(currentError));
  const state = () => [page.data.loading, page.data.ready, page.data.error, Boolean(canRetry(page.data))];
  const expectedState = currentSucceeds ? [false, true, '', false] : [false, false, currentError, true];

  if (oldFirst) {
    finishOld();
    await Promise.all([initialLoad, initialShow]);
    assert.deepEqual(state(), [true, false, '', false], route + ' ignores an old result while loading');
    finishCurrent();
    await currentLoad;
  } else {
    finishCurrent();
    await currentLoad;
    assert.deepEqual(state(), expectedState, route + ' handles the current result');
    finishOld();
    await Promise.all([initialLoad, initialShow]);
  }
  assert.deepEqual(state(), expectedState, route + ' keeps only the current result');

  if (!currentSucceeds) {
    const retry = page.load();
    await tick();
    assert.equal(pending.length, 1, route + ' retries via one fresh catalog read');
    pending.shift().resolve(payload);
    await retry;
    assert.deepEqual(state(), [false, true, '', false], route + ' recovers from the current error');
  }
  assert.equal(displayed(page.data), expectedDisplay, route + ' displays only the fresh catalog');
  const endpoints = env.requests.map(([name, action]) => name + '.' + action);
  assert.equal(endpoints.filter(endpoint => endpoint === expectedAction).length, currentSucceeds ? 2 : 3);
  assert.deepEqual(endpoints.filter(endpoint => endpoint !== expectedAction),
    route === 'provider/apply/apply' ? ['provider.myStatus'] : []);
  assert.deepEqual(env.navigation, []);
  page.onHide();
}

async function main() {
  const results = [];
  for (const form of forms) {
    let scenarios = 0;
    let retries = 0;
    for (const oldSucceeds of [true, false]) {
      for (const currentSucceeds of [true, false]) {
        for (const oldFirst of [true, false]) {
          await check(form, oldSucceeds, currentSucceeds, oldFirst);
          scenarios++;
          if (!currentSucceeds) retries++;
        }
      }
    }
    results.push({ route: form.route, scenarios, retries });
  }
  console.log(JSON.stringify({ results, realCloudCalls: 0, realSubmissions: 0 }, null, 2));
}

const watchdog = setTimeout(() => { throw Error('Form regression did not finish'); }, 5000);
main()
  .catch(error => { console.error(error.stack); process.exitCode = 1; })
  .finally(() => clearTimeout(watchdog));
