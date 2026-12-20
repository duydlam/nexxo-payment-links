// nexxo-fp: b4730b0e
import { randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import assert from 'node:assert/strict';
import test from 'node:test';

// Only runs against the loopback Compose stack. Keep authentication material
// and public capability URLs out of assertion messages and CI output.
const origin = 'http://127.0.0.1:' + Number(process.env.HTTP_TEST_PORT ?? 3000) + '/api';
async function request(path, { body, bearer, key, status = body ? 201 : 200 } = {}) {
  const headers = { 'Content-Type': 'application/json', Origin: 'http://localhost:4200' };
  if (bearer) headers.Authorization = 'Bearer ' + bearer;
  if (key) headers['Idempotency-Key'] = key;
  const res = await fetch(origin + path, {
    method: body ? 'POST' : 'GET',
    headers,
    body: JSON.stringify(body),
  });
  assert.equal(res.status, status);
  if (res.ok && path.startsWith('/public/')) {
    assert.match(res.headers.get('access-control-expose-headers') ?? '', /\bx-server-time\b/i);
    checkClock(res);
  }
  return res.json();
}

function checkClock(response) {
  const sample = response.headers.get('x-server-time');
  assert.match(sample ?? '', /^\d{13}$/);
  assert.ok(Math.abs(Number(sample) - Date.now()) < 5000, 'expected a fresh server clock');
  assert.equal(response.headers.get('cache-control'), 'no-store');
}
async function result(url, reference) {
  for (let i = 0; i < 32; i++) {
    await wait(500);
    const view = await request(url + '/attempts/' + reference);
    if (view.status !== 'pending') return view;
  }
  throw new Error('Worker did not complete before the check deadline');
}

test(
  'HTTP contract, access control, duplicate delivery and background processing',
  { timeout: 45000 },
  async () => {
    const email = randomUUID() + '@example.test';
    const password = randomUUID();
    const signup = { email, password, displayName: 'Test Merchant' };
    const { accessToken: bearer } = await request('/auth/register', { body: signup });
    const { accessToken: other } = await request('/auth/register', {
      body: { ...signup, email: randomUUID() + '@example.test' },
    });
    const { accessToken: second } = await request('/auth/login', { body: { email, password } });
    await request('/auth/register', { body: signup, status: 409 });
    const body = { description: 'Summer rental', amount: '123450', currency: 'USD' };
    const key = randomUUID();
    const create = () => request('/invoices', { body, bearer, key });
    const [invoice, replay] = await Promise.all([create(), create()]);
    assert.ok(
      invoice.id === replay.id &&
        invoice.token === replay.token &&
        invoice.expiresAt === replay.expiresAt,
    );
    assert.equal(invoice.status, 'unpaid');
    await request('/invoices', { body: { ...body, amount: '5' }, key, bearer, status: 409 });
    for (const amount of [1, '-1', '1.1', '1e2', '9223372036854775808']) {
      await request('/invoices', {
        body: { ...body, amount },
        key: randomUUID(),
        bearer,
        status: 400,
      });
    }
    const hidden = await request('/invoices/' + invoice.id, { bearer: other, status: 404 });
    const absent = await request('/invoices/' + randomUUID(), { bearer: other, status: 404 });
    assert.equal(hidden.message, absent.message);
    const cancelAsOther = (id) =>
      request('/invoices/' + id + '/cancel', { bearer: other, body: {}, status: 404 });
    const hiddenCancel = await cancelAsOther(invoice.id);
    const absentCancel = await cancelAsOther(randomUUID());
    assert.equal(hiddenCancel.message, absentCancel.message);
    assert.equal((await request('/reconciliations', { bearer: other })).length, 0);
    const url = '/public/' + invoice.token;
    const view = await request(url);
    assert.deepEqual(Object.keys(view).sort(), [
      'amount',
      'currency',
      'description',
      'expiresAt',
      'merchantName',
      'status',
    ]);
    const fail = { method: 'bank', outcome: 'fail' };
    const charge = (data, id, status = 201) =>
      request(url + '/charge', { body: data, key: id, status });
    for (const currency of ['VND', 'USD']) {
      const free = await request('/invoices', {
        body: { ...body, amount: '0', currency },
        bearer,
        key: randomUUID(),
      });
      assert.equal(free.status, 'paid');
      await request('/public/' + free.token + '/charge', {
        body: fail,
        key: randomUUID(),
        status: 409,
      });
    }
    for (const override of [{ amount: '123449' }, { amount: '123451' }, { currency: 'VND' }])
      await charge({ ...fail, ...override }, randomUUID(), 400);
    const unchanged = await request(url);
    assert.equal(unchanged.amount, body.amount);
    assert.equal(unchanged.currency, body.currency);
    assert.equal(unchanged.status, 'unpaid');
    await charge(fail, undefined, 400);
    await request('/public/invalid/charge', { body: fail, key: randomUUID(), status: 404 });
    const keyA = randomUUID();
    const [a, duplicate] = await Promise.all([charge(fail, keyA), charge(fail, keyA)]);
    assert.ok(a.reference === duplicate.reference);
    assert.equal(a.status, 'pending');
    await charge(fail, randomUUID(), 409);
    await request('/invoices/' + invoice.id + '/cancel', { bearer, body: {}, status: 409 });
    const failed = await result(url, a.reference);
    assert.equal(failed.status, 'failed');
    assert.equal(failed.invoice.status, 'unpaid');
    const b = await charge({ method: 'wallet', outcome: 'success' }, randomUUID());
    const old = await charge(fail, keyA);
    assert.equal(old.status, 'failed');
    assert.equal(old.invoice.status, 'pending');
    await request('/auth/logout', { bearer, body: {} });
    await request('/invoices', { bearer, status: 401 });
    assert.equal((await result(url, b.reference)).invoice.status, 'paid');
    const final = await charge(fail, keyA);
    assert.equal(final.status, 'failed');
    assert.equal(final.invoice.status, 'paid');
    assert.equal((await request('/invoices/' + invoice.id, { bearer: second })).status, 'paid');
    await request('/auth/logout', { bearer: second, body: {} });
    await request('/auth/logout', { bearer: other, body: {} });
  },
);

test('Nginx routes malformed payment links to the same React shell as valid links', async () => {
  const base = 'http://127.0.0.1:' + Number(process.env.HTTP_WEB_PORT ?? 4200);
  const health = await fetch(base + '/api/health');
  assert.equal(health.status, 200);
  checkClock(health);
  assert.equal((await health.json()).status, 'ok');
  const root = await fetch(base);
  assert.equal(root.status, 200);
  const shell = await root.text();
  assert.match(shell, /id="root"/);
  for (const path of ['/pay/invalid', '/pay/invalid.png', '/pay/invalid.js', '/pay/a.b.css']) {
    const response = await fetch(base + path);
    assert.equal(response.status, 200, path);
    assert.equal(await response.text(), shell, path);
  }
  assert.equal((await fetch(base + '/missing-asset.js')).status, 404);
});
