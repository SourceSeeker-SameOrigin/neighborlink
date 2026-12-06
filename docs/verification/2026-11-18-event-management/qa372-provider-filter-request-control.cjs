// P21 actual page; synthetic admin and intercepted list calls. No cloud writes.
const assert = require('node:assert/strict');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');

const admin = { _id: 'qa372-admin', communityId: 'qa372-community', roles: ['admin'] };
const row = id => ({ _id: id, status: 'approved', certs: [] });
const empty = { list: [], hasMore: false };
const flush = async () => { for (let i = 0; i < 16; i += 1) await Promise.resolve(); };
const fixture = call => {
  const env = runtime(call);
  env.app.globalData.user = admin;
  return { env, page: env.instance('miniprogram/admin/providers/providers.js') };
};

async function main() {
  const results = [];
  {
    const { env, page } = fixture(async () => empty);
    await page.onShow();
    for (let index = 1; index < 5; index += 1) {
      page.filter({ detail: { value: String(index) } });
      await flush();
    }
    const statuses = env.requests.map(request => request[2].status);
    assert.deepEqual(statuses, ['pending', 'approved', 'rejected', 'suspended', '']);
    assert.equal(page.data.statusIndex, 4);
    assert.equal(page.data.loading, false);
    results.push({ case: 'five-filter-status-parameters', statuses, pass: true });
  }
  {
    let finishOld, finishNew;
    const { env, page } = fixture((_, action) => {
      assert.equal(action, 'listProviders');
      return new Promise(resolve => {
        if (!finishOld) finishOld = resolve;
        else finishNew = resolve;
      });
    });
    const oldRead = page.onShow();
    await flush();
    assert.equal(typeof finishOld, 'function');
    page.filter({ detail: { value: '1' } });
    await flush();
    assert.equal(typeof finishNew, 'function');
    finishNew({ list: [row('new-approved')], hasMore: false });
    await flush();
    finishOld({ list: [row('old-pending')], hasMore: false });
    await oldRead;
    assert.deepEqual(env.requests.map(request => request[2].status), ['pending', 'approved']);
    assert.equal(page.data.statusIndex, 1);
    assert.deepEqual(page.data.rows.map(item => item._id), ['new-approved']);
    assert.equal(page.data.loading, false);
    results.push({ case: 'late-old-filter-result-ignored', visibleIds: page.data.rows.map(item => item._id), pass: true });
  }
  {
    let calls = 0;
    const { env, page } = fixture(async () => {
      calls += 1;
      if (calls === 1) throw new Error('合成读取失败');
      return { list: [row('retry-result')], hasMore: false };
    });
    await page.onShow();
    assert.equal(page.data.loading, false);
    assert.match(page.data.error, /合成读取失败/);
    await page.retry();
    assert.deepEqual(env.requests.map(request => request[2].status), ['pending', 'pending']);
    assert.equal(page.data.error, '');
    assert.deepEqual(page.data.rows.map(item => item._id), ['retry-result']);
    results.push({ case: 'failed-filter-retry', visibleIds: page.data.rows.map(item => item._id), pass: true });
  }
  console.log(JSON.stringify({ scope: 'P21 actual page; synthetic identity and responses; cloud calls intercepted', results }, null, 2));
}

main().catch(error => { console.error(error.stack); process.exitCode = 1; });
