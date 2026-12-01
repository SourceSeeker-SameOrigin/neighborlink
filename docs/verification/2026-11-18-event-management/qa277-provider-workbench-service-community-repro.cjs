// Actual provider application and workbench page with synthetic communities; no cloud access.
const assert = require('node:assert/strict');
const { fixture } = require('../2026-11-09-remediation/cloud-fixture.cjs');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');

async function applicationAcrossCommunities() {
  const db = fixture({ allowWrites: true, records: {
    users: [{ _id: 'worker', openid: 'worker', roles: ['resident'], communityId: 'home', phone: '13800000000' }],
    communities: [{ _id: 'home', status: 'active' }, { _id: 'service', status: 'active' }]
  } });
  db.setActor('worker');
  const result = await db.call('provider', 'apply', { communityId: 'service', realName: '测试服务员',
    idLast4: '1234', appliedLevel: 1, agreed: true,
    kycFileId: 'cloud://synthetic/kyc/worker/front.jpg',
    avatarFileId: 'cloud://synthetic/providers/worker/avatar.jpg' });
  assert.equal(result.ok, true, 'actual application accepts a service community distinct from home');
  assert.equal(db.data.users[0].communityId, 'home');
  assert.equal(db.data.providers[0].communityId, 'service');
  return { residentCommunity: 'home', serviceCommunity: db.data.providers[0].communityId };
}

async function page(homeFeature, serviceFeature) {
  const env = runtime((name, action) => {
    assert.equal(name, 'provider');
    if (action === 'myStatus') return { provider: { _id: 'provider-worker', status: 'approved',
      communityId: 'service', level: 1 }, todayCount: 0, todayIncome: 0,
      stationDeliveryEnabled: serviceFeature };
    if (action === 'myTasks') return { list: [], hasMore: false };
    if (action === 'hall') return { list: [], hasMore: false, nextOffset: 0 };
    throw Error('unexpected API action: ' + action);
  });
  env.app.globalData.user = { _id: 'worker', roles: ['resident'], communityId: 'home' };
  env.app.globalData.community = { _id: 'home', features: { stationDelivery: homeFeature } };
  env.app.globalData.provider = { _id: 'provider-worker', status: 'approved', communityId: 'service' };
  const workbench = env.instance('miniprogram/provider/workbench/workbench.js');
  await workbench.onShow();
  assert.equal(workbench.data.ready, true);
  const hall = env.instance('miniprogram/provider/hall/hall.js');
  await hall.onShow();
  assert.equal(hall.data.ready, true);
  const observed = { homeFeature, serviceFeature, shown: workbench.data.stationDeliveryEnabled,
    hallShown: hall.data.stationDeliveryEnabled,
    shouldShow: serviceFeature, requests: env.requests.map(args => args[0] + '.' + args[1]) };
  workbench.onHide();
  hall.onHide();
  return observed;
}

async function serviceHall(serviceFeature) {
  const db = fixture({ global: true, records: {
    users: [{ _id: 'worker', openid: 'worker', roles: ['resident'], communityId: 'home' }],
    providers: [{ _id: 'provider-worker', openid: 'worker', status: 'approved', level: 1,
      communityId: 'service', onDuty: true, insuranceUntil: new Date('2027-12-31T00:00:00Z') }],
    communities: [{ _id: 'home', status: 'active', features: { stationDelivery: !serviceFeature } },
      { _id: 'service', status: 'active', features: { stationDelivery: serviceFeature } }]
  } });
  db.setActor('worker');
  const status = await db.call('provider', 'myStatus');
  const result = await db.call('station', 'providerHall', { offset: 0 });
  return { ok: result.ok, code: result.code || '',
    statusFeature: status.data?.stationDeliveryEnabled };
}

(async () => {
  const application = await applicationAcrossCommunities();
  const hidden = await page(false, true);
  const misleading = await page(true, false);
  hidden.server = await serviceHall(true);
  misleading.server = await serviceHall(false);
  assert.equal(hidden.shown, true);
  assert.equal(hidden.hallShown, true);
  assert.equal(hidden.shouldShow, true);
  assert.equal(hidden.server.ok, true, 'service community is open');
  assert.equal(hidden.server.statusFeature, true, 'provider status uses service community');
  assert.equal(misleading.shown, false);
  assert.equal(misleading.hallShown, false);
  assert.equal(misleading.shouldShow, false);
  assert.equal(misleading.server.code, 'E_FEATURE_OFF', 'service community is closed');
  assert.equal(misleading.server.statusFeature, false, 'provider status hides closed service community');
  console.log(JSON.stringify({ scope: 'actual provider.apply and P14/P15 provider pages; synthetic data only',
    application, hidden, misleading, mismatches: 0, realCloudCalls: 0 }, null, 2));
})().catch(error => { console.error(error.stack); process.exitCode = 1; });
