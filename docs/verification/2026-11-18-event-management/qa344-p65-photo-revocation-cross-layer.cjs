// Actual P65 page, media utility and station entry; all database and media operations are synthetic.
const assert = require('node:assert/strict');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');
const { setup } = require('./station-delivery-cloud.cjs');

async function scenario(revokeAt, failDelete = false, storageFailure = false) {
  const backend = setup();
  assert.equal((await backend.callStation('acceptBatch')).ok, true);
  const calls = [];
  let chooseCalls = 0, uploadCalls = 0;
  const resident = backend.data.users.find(row => row._id === 'resident-0');
  const env = runtime(async (name, action, data) => {
    assert.equal(name, 'station');
    calls.push(action);
    const result = await backend.call(name, action, data);
    if (!result.ok) throw Object.assign(Error(result.message), { code: result.code });
    return result.data;
  });
  env.app.globalData.user = { _id: 'u', roles: ['provider'], communityId: 'c' };
  if (storageFailure) env.wx.setStorageSync = () => { throw Error('合成本机存储失败'); };
  env.wx.chooseMedia = options => {
    chooseCalls++;
    if (revokeAt === 'after-camera') resident.prefs.doorDelivery = false;
    options.success({ tempFiles: [{ tempFilePath: '/synthetic/photo.jpg' }] });
  };
  env.wx.cloud = { uploadFile: async ({ cloudPath }) => {
    uploadCalls++;
    if (revokeAt === 'after-upload') resident.prefs.doorDelivery = false;
    return { fileID: 'cloud://synthetic/' + cloudPath };
  } };
  const page = env.instance('miniprogram/station/batch/batch.js');
  page.onLoad({ id: 'batch-A' });
  page.options = { id: 'batch-A' };
  page.visible = true;
  await page.load();
  await page.start();
  if (revokeAt === 'before-camera') resident.prefs.doorDelivery = false;
  backend.faults.failDeleteFile = failDelete;
  await page.delivered({ currentTarget: { dataset: { id: 'item-0' } } });
  const expectedStatus = storageFailure ? 'pending' : revokeAt === 'none' ? 'delivered' : 'skipped';
  assert.equal(page.data.batch.items[0].status, expectedStatus);
  assert.equal(backend.batch().items[0].status, expectedStatus);
  assert.equal(page.data.busy, false);
  assert.equal(uploadCalls, ['after-upload', 'none'].includes(revokeAt) ? 1 : 0);
  assert.equal(chooseCalls, revokeAt === 'before-camera' ? 0 : 1);
  assert.equal(backend.deleted.length, (revokeAt === 'after-upload' && !failDelete) || storageFailure ? 1 : 0);
  if (revokeAt === 'after-upload' && failDelete) {
    assert.equal(page.data.localCleanupCount, 1);
    assert.equal(backend.batch().photoCleanupPending.length, 1);
    assert.match(page.data.error, /照片清理未完成/);
    backend.faults.failDeleteFile = false;
    await page.retryCleanup();
    assert.equal(backend.deleted.length, 1);
    assert.equal(backend.batch().photoCleanupPending.length, 0);
    assert.equal(page.data.localCleanupCount, 0);
    assert.equal(page.data.error, '');
    assert.equal(calls.filter(action => action === 'recordDelivery').length, 1);
  } else assert.equal(page.data.localCleanupCount, 0);
  if (storageFailure) assert.match(page.data.error, /本机无法保存照片状态/);
  const result = { revokeAt, failDelete, storageFailure, chooseCalls, uploadCalls, deleted: backend.deleted.length,
    status: backend.batch().items[0].status, recordCalls: calls.filter(action => action === 'recordDelivery').length,
    cleanupPending: (backend.batch().photoCleanupPending || []).length };
  page.onUnload();
  return result;
}

async function run() {
  const results = [];
  for (const point of ['before-camera', 'after-camera', 'after-upload', 'none']) {
    results.push(await scenario(point));
  }
  results.push(await scenario('after-upload', true));
  results.push(await scenario('none', false, true));
  return { scope: 'actual page, media utility and station entry; synthetic local data only', results,
    realCloudCalls: 0 };
}

if (require.main === module) run().then(result => console.log(JSON.stringify(result, null, 2)), error => {
  console.error(error);
  process.exitCode = 1;
});
module.exports = { run };
