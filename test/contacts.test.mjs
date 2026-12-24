import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker.mjs';

const request = new Request('https://wedding.example/api/contacts');

test('contacts return only the two phone bindings, with Portuguese prefixes', async () => {
  const response = await worker.fetch(request, {
    WEDDING_PHONE_DANIEL: '000 000 001',
    WEDDING_PHONE_BEATRIZ: '+351 000-000-002',
    WEDDING_IBAN: 'unrelated',
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(await response.json(), { daniel: '+351000000001', beatriz: '+351000000002' });
});

test('one missing contact does not hide the other and invalid values are withheld', async () => {
  const response = await worker.fetch(request, { WEDDING_PHONE_BEATRIZ: '00351000000002' });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { daniel: null, beatriz: '+351000000002' });
  assert.equal((await worker.fetch(request, { WEDDING_PHONE_DANIEL: 'invalid' })).status, 503);
  assert.equal((await worker.fetch(new Request(request.url, { method:'POST' }), {})).status, 405);
});
