// Reproduce activity management's first-session identity race with actual page code.
// Synthetic admins and intercepted reads only; no cloud activity or writes.
const assert = require('node:assert/strict');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');

const admin = id => ({ _id: id, roles: ['admin'], communityId: 'community-' + id });
const organizer = (id, role) => ({ _id: id, roles: [role], communityId: 'community-a' });
const directory = { list: [{ _id: 'community-a', name: '合成小区' }], hasMore: false };
const activities = { list: [], hasMore: false };

async function run(phase) {
  let resolveSession, finishDirectory, finishActivities;
  const env = runtime((name, action) => {
    if (name === 'catalog' && action === 'listCommunities') {
      if (phase === 'late-directory' || phase === 'late-role')
        return new Promise(resolve => { finishDirectory = () => resolve(directory); });
      return directory;
    }
    if (name === 'catalog' && action === 'getCommunity') return directory.list[0];
    if (name === 'event' && action === 'adminList') {
      if (phase === 'late-activities') return new Promise(resolve => { finishActivities = () => resolve(activities); });
      return activities;
    }
    throw Error('unexpected API: ' + name + '.' + action);
  });
  const first = phase === 'normal-property' ? organizer('a', 'property') :
    phase === 'normal-merchant' ? organizer('a', 'merchant') : admin('a');
  const second = admin('b');
  env.app.globalData.user = phase === 'first-session' || phase === 'first-role' ? null : first;
  env.app.ensureSession = phase === 'first-session' || phase === 'first-role'
    ? () => new Promise(resolve => { resolveSession = resolve; }) : async () => first;
  const page = env.instance('miniprogram/events/manage/manage.js');
  const pending = page.onShow();
  if (phase === 'first-session' || phase === 'first-role') {
    env.app.globalData.user = phase === 'first-role' ? { ...first, roles: ['resident'] } : second;
    resolveSession(first);
  } else if (phase === 'late-directory' || phase === 'late-activities' || phase === 'late-role') {
    const finish = () => phase === 'late-activities' ? finishActivities : finishDirectory;
    for (let i = 0; i < 30 && !finish(); i++) await Promise.resolve();
    assert.equal(typeof finish(), 'function', `${phase} read must begin`);
    env.app.globalData.user = phase === 'late-role' ? { ...first, roles: ['resident'] } : second;
    finish()();
  }
  await pending;
  const observed = { phase, loading: page.data.loading, ready: page.data.ready,
    error: page.data.error, list: page.data.list.length,
    requests: env.requests.map(request => request[0] + '.' + request[1]) };
  const desired = ['normal', 'normal-property', 'normal-merchant'].includes(phase)
    ? !observed.loading && observed.ready && !observed.error && observed.requests.length === 2
    : !observed.loading && !observed.ready && !observed.list &&
      /登录.*变化|身份.*变化/.test(observed.error) &&
      observed.requests.length === (phase === 'first-session' || phase === 'first-role' ? 0 :
        phase === 'late-directory' || phase === 'late-role' ? 1 : 2);
  page.onHide();
  return { ...observed, desired };
}

async function runRevokedAfterLoad(operation) {
  const env = runtime((name, action) => {
    if (name === 'catalog' && action === 'listCommunities') return directory;
    if (name === 'event' && action === 'adminList') return {
      list: [{ _id: 'activity-a', status: 'published', title: '合成活动' }], hasMore: true
    };
    if (name === 'event' && action === 'cancelEvent') return {};
    if (name === 'event' && action === 'create') return { eventId: 'activity-new', status: 'draft', reviewRequired: true };
    throw Error('unexpected API: ' + name + '.' + action);
  });
  const first = admin('a');
  env.app.globalData.user = first;
  env.app.ensureSession = async () => env.app.globalData.user;
  const page = env.instance('miniprogram/events/manage/manage.js');
  await page.onShow();
  assert.equal(page.data.ready, true);
  env.app.globalData.user = { ...first, roles: ['resident'] };
  if (operation === 'cancel') await page.action('cancelEvent', 'activity-a');
  else if (operation === 'create') {
    page.setData({ title: '合成活动', desc: '仅用于隔离检查', location: '合成场地',
      startDate: '2026-12-30', endDate: '2026-12-31', deadlineDate: '2026-12-29' });
    await page.createActivity();
  }
  else await page.loadMoreEvents();
  const requests = env.requests.map(request => request[0] + '.' + request[1]);
  const observed = { phase: 'revoked-' + operation, loading: page.data.loading,
    ready: page.data.ready, error: page.data.error, requests,
    desired: requests.length === 2 && !page.data.ready && /权限|身份.*变化/.test(page.data.error) };
  page.onHide();
  return observed;
}

async function runCommunityChangedAfterLoad(operation) {
  let createdInput;
  const env = runtime((name, action, input) => {
    if (name === 'catalog' && action === 'getCommunity') return { _id: input.communityId, name: '合成小区' };
    if (name === 'event' && action === 'adminList') return {
      list: [{ _id: 'activity-a', status: 'published', title: 'A 小区活动' }], hasMore: false
    };
    if (name === 'event' && action === 'cancelEvent') return {};
    if (name === 'event' && action === 'create') {
      createdInput = input;
      return { eventId: 'activity-new', status: 'draft', reviewRequired: true };
    }
    if (name === 'event' && action === 'lookupCreation')
      return { eventId: 'activity-new', status: 'draft', reviewRequired: true };
    throw Error('unexpected API: ' + name + '.' + action);
  });
  const first = organizer('same', 'property');
  env.app.globalData.user = first;
  env.app.ensureSession = async () => env.app.globalData.user;
  const page = env.instance('miniprogram/events/manage/manage.js');
  await page.onShow();
  assert.equal(page.data.ready, true);
  assert.equal(page.data.communityId, 'community-a');
  env.app.globalData.user = { ...first, communityId: 'community-b' };
  if (operation === 'cancel') await page.action('cancelEvent', 'activity-a');
  else {
    page.setData({ title: 'A 小区待提交活动', desc: '仅用于隔离检查', location: '合成场地',
      startDate: '2026-12-30', endDate: '2026-12-31', deadlineDate: '2026-12-29' });
    await page.createActivity();
  }
  const requests = env.requests.map(request => request[0] + '.' + request[1]);
  const observed = { phase: 'community-changed-' + operation, requests,
    createdCommunityIds: createdInput?.communityIds, desired: requests.length === 2 &&
      !page.data.ready && /小区.*变化|身份.*变化/.test(page.data.error) };
  page.onHide();
  return observed;
}

(async () => {
  const results = [];
  for (const phase of ['normal', 'normal-property', 'normal-merchant', 'first-session', 'first-role', 'late-directory', 'late-role', 'late-activities'])
    results.push(await run(phase));
  for (const operation of ['cancel', 'next-page', 'create']) results.push(await runRevokedAfterLoad(operation));
  for (const operation of ['cancel', 'create']) results.push(await runCommunityChangedAfterLoad(operation));
  const failed = results.filter(result => !result.desired);
  assert.equal(results.length, 13);
  assert.equal(failed.length, 0, 'identity, role, and community changes must invalidate old activity scope');
  console.log(JSON.stringify({ scope: 'P50 actual page; synthetic administrators and organizers; no cloud calls',
    controlsPassed: 3, boundariesFailed: failed.length, failed }, null, 2));
})().catch(error => { console.error(error.stack); process.exitCode = 1; });
