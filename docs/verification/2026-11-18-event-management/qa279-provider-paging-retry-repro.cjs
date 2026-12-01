// Actual provider hall and earnings pages with synthetic pagination; no cloud or business writes.
const assert = require('node:assert/strict');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');

async function hall() {
  const offsets = [];
  let failNextPage = true;
  const env = runtime(async (name, action, data) => {
    if (name + '.' + action === 'provider.myStatus') return { provider: { _id: 'provider-a',
      status: 'approved', communityId: 'c' }, stationDeliveryEnabled: false };
    assert.equal(name + '.' + action, 'provider.hall');
    offsets.push(data.offset);
    if (data.offset === 20 && failNextPage) {
      failNextPage = false;
      throw Error('合成续页网络失败');
    }
    const start = data.offset;
    const count = start === 0 ? 20 : 1;
    return { list: Array.from({ length: count }, (_, i) =>
      ({ _id: 'order-' + (start + i), estimatedIncome: 300 })),
    hasMore: start === 0, nextOffset: start + count };
  });
  env.app.globalData.user = { _id: 'provider-a', roles: ['resident'], communityId: 'c' };
  env.app.globalData.provider = { _id: 'provider-a', status: 'approved', communityId: 'c' };
  const page = env.instance('miniprogram/provider/hall/hall.js');
  await page.onShow();
  assert.equal(page.data.tasks.length, 20);
  await page.more();
  assert.equal(page.data.tasks.length, 20, 'network failure keeps the first page');
  assert.match(page.data.error, /合成续页网络失败/);
  const failedOffset = offsets.at(-1);
  await page.retry();
  const retryOffset = offsets.at(-1);
  const result = { offsets, failedOffset, retryOffset,
    visibleTasks: page.data.tasks.length, nextOffset: page.nextOffset,
    error: page.data.error };
  assert.equal(failedOffset, 20);
  assert.equal(retryOffset, 20, 'retry the failed page');
  assert.equal(page.data.tasks.length, 21);
  page.onHide();
  return result;
}

async function earnings() {
  const offsets = [];
  let failNextPage = true;
  const env = runtime(async (name, action, data) => {
    if (name + '.' + action === 'payout.list') return { list: [], hasMore: false, nextOffset: 0 };
    assert.equal(name + '.' + action, 'provider.earnings');
    offsets.push(data.offset);
    if (data.offset === 20 && failNextPage) {
      failNextPage = false;
      throw Error('合成收入续页网络失败');
    }
    const start = data.offset;
    const count = start === 0 ? 20 : 1;
    return { list: Array.from({ length: count }, (_, i) =>
      ({ _id: 'ledger-' + (start + i), amount: 300, createdAt: '2026-11-29T00:00:00Z' })),
    pending: 300, settled: 0, available: 300, canWithdraw: false,
    payoutEnabled: false, hasMore: start === 0 };
  });
  env.app.globalData.user = { _id: 'provider-a', roles: ['resident', 'provider'], communityId: 'c' };
  env.app.globalData.provider = { _id: 'provider-a', status: 'approved', communityId: 'c' };
  const page = env.instance('miniprogram/provider/earnings/earnings.js');
  await page.onShow();
  assert.equal(page.data.rows.length, 20);
  await page.load();
  assert.equal(page.data.rows.length, 20);
  assert.match(page.data.error, /合成收入续页网络失败/);
  const failedOffset = offsets.at(-1);
  await page.retry();
  const retryOffset = offsets.at(-1);
  const result = { offsets, failedOffset, retryOffset,
    visibleRows: page.data.rows.length, error: page.data.error };
  assert.equal(failedOffset, 20);
  assert.equal(retryOffset, 20, 'income retries the failed page');
  assert.equal(page.data.rows.length, 21);
  page.onHide();
  return result;
}

async function workbenchControl() {
  const offsets = [];
  let failNextPage = true;
  const env = runtime(async (name, action, data) => {
    if (name + '.' + action === 'provider.myStatus')
      return { provider: { _id: 'provider-a', status: 'approved', communityId: 'c' }, todayIncome: 0, todayCount: 0 };
    assert.equal(name + '.' + action, 'provider.myTasks');
    offsets.push(data.offset || 0);
    if (data.offset === 20 && failNextPage) {
      failNextPage = false;
      throw Error('合成工作台续页网络失败');
    }
    const start = data.offset || 0;
    const count = start === 0 ? 20 : 1;
    return { list: Array.from({ length: count }, (_, i) =>
      ({ _id: 'task-' + (start + i), pricing: { payAmount: 300, goodsCap: 0 },
        createdAt: '2026-11-29T00:00:00Z' })), hasMore: start === 0 };
  });
  env.app.globalData.user = { _id: 'provider-a', roles: ['resident', 'provider'], communityId: 'c' };
  env.app.globalData.provider = { _id: 'provider-a', status: 'approved', communityId: 'c' };
  const page = env.instance('miniprogram/provider/workbench/workbench.js');
  await page.onShow();
  assert.equal(page.data.tasks.length, 20);
  await page.more();
  assert.match(page.data.error, /合成工作台续页网络失败/);
  await page.retry();
  assert.deepEqual(offsets, [0, 20, 20], 'workbench retry remains on the failed page');
  assert.equal(page.data.tasks.length, 21);
  page.onHide();
  return { offsets, visibleTasks: 21 };
}

Promise.all([hall(), earnings(), workbenchControl()]).then(([taskHall, income, workbench]) => {
  console.log(JSON.stringify({ scope: 'actual P15/P17 pages; synthetic tasks, income and network failures',
    taskHall, income, workbenchControl: workbench,
    realCloudCalls: 0, realAccepts: 0, realPayouts: 0 }, null, 2));
}).catch(error => { console.error(error.stack); process.exitCode = 1; });
