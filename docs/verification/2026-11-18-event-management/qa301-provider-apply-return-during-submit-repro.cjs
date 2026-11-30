// Actual P13 with intercepted application result; synthetic accounts, no uploads or cloud writes.
const assert = require('node:assert/strict');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');

const deferred = () => {
  let resolve, reject;
  const promise = new Promise((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
};
const tick = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

async function run(outcome, returnBeforeReply) {
  const pending = deferred();
  let statusReads = 0, applyCalls = 0;
  const env = runtime((name, action) => {
    if (name === 'catalog' && action === 'listCommunities')
      return { list: [{ _id: 'synthetic-community', name: '合成小区' }], hasMore: false };
    if (name === 'provider' && action === 'myStatus') {
      statusReads += 1;
      return { provider: null };
    }
    if (name === 'provider' && action === 'apply') {
      applyCalls += 1;
      return pending.promise;
    }
    throw Error(`unexpected ${name}.${action}`);
  });
  env.app.globalData.user = { _id: 'synthetic-user', communityId: 'synthetic-community',
    phone: '138****0000', roles: ['resident'] };
  const page = env.instance('miniprogram/provider/apply/apply.js');
  await page.onLoad();
  assert.equal(page.data.ready, true);
  page.setData({ realName: '合成姓名', idLast4: '1234', agreed: true });
  const submitting = page.submit();
  await tick();
  assert.equal(applyCalls, 1);
  if (outcome !== 'normal') {
    page.onHide();
    if (returnBeforeReply) await page.onShow();
  }
  if (outcome === 'failure') pending.reject(Error('合成提交失败'));
  else pending.resolve({ _id: 'synthetic-provider', status: 'pending' });
  await submitting;
  if (outcome !== 'normal' && !returnBeforeReply) await page.onShow();
  if (outcome !== 'normal') await page.load();
  return { outcome, returnBeforeReply, statusReads, applyCalls,
    busy: page.data.busy, loading: page.data.loading, ready: page.data.ready,
    error: page.data.error, providerStatus: page.data.provider?.status || '' };
}

(async () => {
  const normal = await run('normal', false);
  assert.equal(normal.busy, false);
  assert.equal(normal.providerStatus, 'pending');
  const stale = [];
  for (const outcome of ['success', 'failure'])
    for (const returnBeforeReply of [true, false]) stale.push(await run(outcome, returnBeforeReply));
  for (const result of stale) {
    assert.equal(result.applyCalls, 1);
    assert.equal(result.statusReads, 1);
    assert.equal(result.busy, true);
    assert.equal(result.ready, false);
    assert.equal(result.error, '');
  }
  console.log(JSON.stringify({ scope: 'P13 actual page; synthetic apply success/failure and hide-return timing; no cloud writes',
    normalControl: normal, staleReturnCases: stale }, null, 2));
})().catch(error => { console.error(error.stack); process.exitCode = 1; });
