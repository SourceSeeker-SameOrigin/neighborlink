// Actual station entry, synthetic transaction and storage deletion only.
const assert = require('node:assert/strict');
const { setup } = require('./station-delivery-cloud.cjs');

const photo = 'cloud://synthetic/station/batch-A/new-photo.jpg';
const cleanup = s => s.callStation('cleanupDeliveryPhoto',
  { itemId: 'item-0', photoFileId: photo });

async function run() {
  const results = [];
  {
    const s = setup(); await s.start();
    s.data.users.find(row => row._id === 'resident-0').prefs.doorDelivery = false;
    assert.equal((await s.callStation('checkDoorDeliveryConsent', { itemId: 'item-0' })).data.status, 'skipped');
    const first = await cleanup(s);
    assert.equal(first.ok, true);
    assert.equal(first.data.cleaned, true);
    assert.deepEqual(s.deleted, [photo]);
    assert.equal(s.batch().photoCleanupPending.length, 0);
    const again = await cleanup(s);
    assert.equal(again.ok, true);
    assert.equal(s.deleted.length, 1);
    results.push('skipped-photo-cleaned-once');
  }
  {
    const s = setup(); await s.start();
    const registered = await s.callStation('recordDelivery',
      { itemId: 'item-0', status: 'delivered', photoFileId: photo });
    assert.equal(registered.ok, true);
    const result = await cleanup(s);
    assert.equal(result.ok, true);
    assert.equal(result.data.retained, true);
    assert.equal(s.deleted.length, 0);
    results.push('referenced-proof-retained');
  }
  {
    const s = setup(); await s.start();
    const result = await cleanup(s);
    assert.equal(result.ok, true);
    assert.equal(s.deleted.length, 1);
    const late = await s.callStation('recordDelivery',
      { itemId: 'item-0', status: 'delivered', photoFileId: photo });
    assert.equal(late.code, 'E_BAD_STATE');
    assert.equal(s.batch().items[0].status, 'pending');
    results.push('discarded-photo-cannot-be-late-proof');
  }
  {
    const s = setup(); await s.start();
    s.faults.failDeleteFile = true;
    const failed = await cleanup(s);
    assert.equal(failed.code, 'E_STORAGE');
    assert.equal(s.batch().photoCleanupPending.length, 1);
    assert.equal(s.deleted.length, 0);
    s.faults.failDeleteFile = false;
    const retried = await s.callStation('retryDeliveryPhotoCleanup');
    assert.equal(retried.ok, true);
    assert.equal(retried.data.cleaned, 1);
    assert.equal(s.batch().photoCleanupPending.length, 0);
    assert.deepEqual(s.deleted, [photo]);
    results.push('delete-failure-keeps-server-retry-record');
  }
  {
    const s = setup(); await s.start();
    const wrongFolder = await s.callStation('cleanupDeliveryPhoto',
      { itemId: 'item-0', photoFileId: 'cloud://synthetic/station/other/photo.jpg' });
    assert.equal(wrongFolder.ok, false);
    s.setActor('other');
    const wrongOwner = await cleanup(s);
    assert.equal(wrongOwner.ok, false);
    assert.equal(s.deleted.length, 0);
    results.push('folder-and-owner-protected');
  }
  return { scope: 'actual station entry; synthetic local storage only', results, cloudWrites: 0 };
}

if (require.main === module) run().then(result => console.log(JSON.stringify(result, null, 2)), error => {
  console.error(error);
  process.exitCode = 1;
});
module.exports = { run };
