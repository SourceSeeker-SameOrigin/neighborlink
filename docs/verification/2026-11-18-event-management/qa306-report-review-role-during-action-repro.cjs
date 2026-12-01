// P26 actual report review handlers; synthetic administrators and intercepted calls only.
const assert = require('node:assert/strict');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');

const user = id => ({ _id: id, communityId: 'synthetic-community', roles: ['admin'] });
const report = { _id: 'synthetic-report', status: 'pending', targetType: 'post',
  targetId: 'synthetic-post', communityId: 'synthetic-community', authorUserId: 'synthetic-author' };

async function setup(delayedAction = '') {
  const writes = [];
  let release;
  const env = runtime((name, action, data) => {
    if (name === 'content' && action === 'listReports') return { list: [report], hasMore: false };
    if (name === 'content' && ['resolveReport', 'moderateContent'].includes(action)) {
      writes.push({ action, data });
      if (action === delayedAction) return new Promise((resolve, reject) => {
        release = outcome => outcome === 'failure' ? reject(new Error('合成审核失败')) : resolve({});
      });
      return {};
    }
    throw Error(`unexpected ${name}.${action}`);
  });
  env.app.globalData.user = user('a');
  const page = env.instance('miniprogram/admin/reports/reports.js');
  await page.onShow();
  assert.equal(page.data.rows.length, 1);
  return { env, page, writes, getRelease: () => release };
}

const event = dataset => ({ currentTarget: { dataset } });
const tick = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

(async () => {
  const normalReview = await setup();
  await normalReview.page.resolve(event({ index: 0, status: 'upheld' }));
  assert.deepEqual(normalReview.writes.map(item => item.action), ['resolveReport']);

  const normalModeration = await setup();
  await normalModeration.page.moderate(event({ index: 0, kind: 'hide' }));
  assert.deepEqual(normalModeration.writes.map(item => item.action), ['moderateContent']);

  const changedReview = await setup();
  changedReview.env.app.globalData.user = user('b');
  await changedReview.page.resolve(event({ index: 0, status: 'upheld' }));
  assert.equal(changedReview.writes.length, 0);

  const hiddenModeration = await setup();
  hiddenModeration.page.onHide();
  await hiddenModeration.page.moderate(event({ index: 0, kind: 'hide' }));
  assert.equal(hiddenModeration.writes.length, 0);

  const lateReview = await setup('resolveReport');
  const pendingReview = lateReview.page.resolve(event({ index: 0, status: 'upheld' }));
  await tick();
  assert.equal(typeof lateReview.getRelease(), 'function');
  lateReview.env.app.globalData.user = user('b');
  lateReview.getRelease()('success');
  await pendingReview;
  assert.match(lateReview.page.data.error, /身份已变化/);
  assert.equal(lateReview.page.data.rows.length, 0);
  assert.equal(lateReview.page.data.busy, false);

  const lateFailure = await setup('resolveReport');
  const pendingFailure = lateFailure.page.resolve(event({ index: 0, status: 'upheld' }));
  await tick();
  assert.equal(typeof lateFailure.getRelease(), 'function');
  lateFailure.env.app.globalData.user = user('b');
  lateFailure.getRelease()('failure');
  await pendingFailure;
  assert.equal(lateFailure.page.data.rows.length, 0);
  assert.equal(lateFailure.page.data.busy, false);

  const lateModerationRole = await setup('moderateContent');
  const pendingModerationRole = lateModerationRole.page.moderate(event({ index: 0, kind: 'hide' }));
  await tick();
  assert.equal(typeof lateModerationRole.getRelease(), 'function');
  lateModerationRole.env.app.globalData.user = user('b');
  lateModerationRole.getRelease()('success');
  await pendingModerationRole;
  assert.equal(lateModerationRole.page.data.rows.length, 0);
  assert.equal(lateModerationRole.page.data.busy, false);

  const lateModeration = await setup('moderateContent');
  const pendingModeration = lateModeration.page.moderate(event({ index: 0, kind: 'hide' }));
  await tick();
  assert.equal(typeof lateModeration.getRelease(), 'function');
  lateModeration.page.onHide();
  lateModeration.getRelease()('success');
  await pendingModeration;
  assert.equal(lateModeration.page.data.rows.length, 0);

  console.log(JSON.stringify({ scope: 'P26 actual handlers; synthetic identities and intercepted calls',
    controlsPassed: 4, staleBoundaries: 3, normalReviewWrites: normalReview.writes.length,
    normalModerationWrites: normalModeration.writes.length,
    changedReviewWrites: changedReview.writes.length,
    hiddenModerationWrites: hiddenModeration.writes.length,
    lateReviewState: { rows: lateReview.page.data.rows.length, busy: lateReview.page.data.busy },
    lateFailureState: { rows: lateFailure.page.data.rows.length, busy: lateFailure.page.data.busy },
    lateModerationRoleState: { rows: lateModerationRole.page.data.rows.length,
      busy: lateModerationRole.page.data.busy },
    lateReviewWrites: lateReview.writes.length,
    lateModerationWrites: lateModeration.writes.length }, null, 2));
})().catch(error => { console.error(error.stack); process.exitCode = 1; });
