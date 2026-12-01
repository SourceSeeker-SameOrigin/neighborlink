// Actual P02 page code with synthetic communities and location; no cloud or address write.
const assert = require('node:assert/strict');
const { runtime } = require('../2026-11-09-remediation/page-fixture.cjs');

const all = [
  { _id: 'nearby', name: '附近小区', location: { lat: 30, lng: 120 } },
  { _id: 'remote', name: '远处小区', location: { lat: 31, lng: 121 } }
];

async function check(locationResult, nearbyList, boundCommunityId = null) {
  const env = runtime(async (name, action) => {
    if (name !== 'catalog') throw Error('unexpected service ' + name);
    if (action === 'listCommunities') return { list: all.map(item => ({ ...item })), hasMore: false };
    if (action === 'nearbyCommunities') return { list: nearbyList.map(item => ({ ...item })), hasMore: false, nextOffset: nearbyList.length };
    if (action === 'getCommunity') return { buildings: [{ _id: 'building-1', name: '一号楼', units: ['1单元'] }] };
    throw Error('unexpected action ' + action);
  });
  env.app.globalData.user = { _id: 'synthetic-resident', roles: ['resident'],
    communityId: boundCommunityId, buildingId: boundCommunityId ? 'building-1' : null };
  env.wx.getLocation = options => locationResult === 'allowed'
    ? options.success({ latitude: 30, longitude: 120 })
    : options.fail({ errMsg: 'synthetic location denied' });
  const page = env.instance('miniprogram/pages/bind/bind.js');
  await page.onLoad();
  return {
    locationResult,
    boundCommunityId,
    nearbyCount: nearbyList.length,
    selectableIds: Array.from(page.data.communities, item => item._id),
    selectedId: page.data.communities[page.data.communityIndex]?._id || null,
    nearbyCalls: env.requests.filter(request => request[1] === 'nearbyCommunities').length,
    loading: page.data.loading,
    error: page.data.error
  };
}

Promise.all([
  check('allowed', [all[0]]),
  check('allowed', []),
  check('denied', []),
  check('allowed', [all[0]], 'remote')
]).then(results => {
  assert.deepEqual(results[0].selectableIds, ['nearby', 'remote']);
  assert.deepEqual(results[1].selectableIds, ['nearby', 'remote']);
  assert.deepEqual(results[2].selectableIds, ['nearby', 'remote']);
  assert.deepEqual(results[3].selectableIds, ['nearby', 'remote']);
  assert.equal(results[3].selectedId, 'remote');
  assert.equal(results[3].nearbyCalls, 0);
  assert(results.every(result => !result.loading && !result.error));
  console.log(JSON.stringify({ scope: 'P02 actual page; synthetic location and communities',
    results, realLocationReads: 0, realAddressWrites: 0 }, null, 2));
}).catch(error => { console.error(error.stack); process.exitCode = 1; });
