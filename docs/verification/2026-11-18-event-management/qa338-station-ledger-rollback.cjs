// Actual station entry with a one-shot ledger write fault in the local transaction fixture.
const assert = require('node:assert/strict');
const { setup } = require('./station-delivery-cloud.cjs');

function failNextLedgerWrite(backend) {
  const collection = backend.db.collection.bind(backend.db);
  let failed = false;
  backend.db.collection = name => {
    const table = collection(name);
    if (name !== 'ledger') return table;
    const doc = table.doc.bind(table);
    table.doc = id => {
      const record = doc(id);
      const set = record.set.bind(record);
      record.set = async value => {
        if (!failed) {
          failed = true;
          throw Error('合成账本写入失败');
        }
        return set(value);
      };
      return record;
    };
    return table;
  };
  return () => failed;
}

function checkRolledBack(backend, before, writesBefore) {
  assert.equal(JSON.stringify(backend.batch()), before);
  assert.equal(backend.batch().status, 'assigned');
  assert.equal(backend.batch().items[1].status, 'pending');
  assert.equal((backend.data.ledger || []).length, 0);
  assert.equal(backend.writes.length, writesBefore);
}

function checkSettled(backend) {
  assert.equal(backend.batch().status, 'done');
  assert.equal(backend.data.ledger.length, 1);
  assert.equal(backend.data.ledger[0]._id, 'station_batch-A');
  assert.equal(backend.data.ledger[0].amounts.gross, 50);
  assert.equal(backend.data.ledger[0].amounts.provider, 40);
  assert.equal(backend.batch().ledgerId, 'station_batch-A');
}

async function runRecordFailure() {
  const backend = setup();
  await backend.start();
  assert.equal((await backend.record(0)).ok, true);
  const before = JSON.stringify(backend.batch()), writesBefore = backend.writes.length;
  const faultUsed = failNextLedgerWrite(backend);
  const failed = await backend.record(1, 'failed');
  assert.equal(faultUsed(), true);
  assert.equal(failed.ok, false);
  checkRolledBack(backend, before, writesBefore);

  const retry = await backend.record(1, 'failed');
  assert.equal(retry.ok, true);
  assert.equal(backend.batch().items[1].status, 'failed');
  checkSettled(backend);
  const writesAfter = backend.writes.length;
  assert.equal((await backend.record(1, 'failed')).ok, false);
  assert.equal(backend.writes.length, writesAfter);
  assert.equal(backend.data.ledger.length, 1);
  return { path: 'final recordDelivery failed', firstOk: failed.ok, retryOk: retry.ok,
    statusAfterFailure: 'assigned/pending', writesAfterFailure: 0,
    statusAfterRetry: 'done/failed', ledgerCount: 1, grossFen: 50, providerFen: 40 };
}

async function runConsentFailure() {
  const backend = setup();
  await backend.start();
  assert.equal((await backend.record(0)).ok, true);
  backend.data.users.find(user => user._id === 'resident-1').prefs.doorDelivery = false;
  const before = JSON.stringify(backend.batch()), writesBefore = backend.writes.length;
  const faultUsed = failNextLedgerWrite(backend);
  const failed = await backend.callStation('checkDoorDeliveryConsent', { itemId: 'item-1' });
  assert.equal(faultUsed(), true);
  assert.equal(failed.ok, false);
  checkRolledBack(backend, before, writesBefore);

  const retry = await backend.callStation('checkDoorDeliveryConsent', { itemId: 'item-1' });
  assert.equal(retry.ok, true);
  assert.equal(retry.data.allowed, false);
  assert.equal(backend.batch().items[1].status, 'skipped');
  checkSettled(backend);
  const writesAfter = backend.writes.length;
  assert.equal((await backend.callStation('checkDoorDeliveryConsent', { itemId: 'item-1' })).ok, false);
  assert.equal(backend.writes.length, writesAfter);
  assert.equal(backend.data.ledger.length, 1);
  return { path: 'final consent skip failed', firstOk: failed.ok, retryOk: retry.ok,
    statusAfterFailure: 'assigned/pending', writesAfterFailure: 0,
    statusAfterRetry: 'done/skipped', ledgerCount: 1, grossFen: 50, providerFen: 40 };
}

async function run() {
  return { scope: 'actual station entry, local transactional data only; one-shot ledger write fault',
    cases: [await runRecordFailure(), await runConsentFailure()], cloudCalls: 0 };
}

if (require.main === module) run().then(result => console.log(JSON.stringify(result, null, 2)), error => {
  console.error(error);
  process.exitCode = 1;
});
module.exports = { run, failNextLedgerWrite };
