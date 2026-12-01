const test = require('node:test');
const assert = require('node:assert/strict');
const dns = require('dns').promises;
const deepseek = require('../lib/deepseek');

function withLookup(addresses, run) {
  const original = dns.lookup;
  dns.lookup = async (hostname, options) => {
    const records = addresses[String(hostname).toLowerCase()];
    if (!records) return original(hostname, options);
    return options && options.all ? records : records[0];
  };
  return Promise.resolve().then(run).finally(() => { dns.lookup = original; });
}

function withFetch(handler, run) {
  const original = global.fetch;
  global.fetch = handler;
  return Promise.resolve().then(run).finally(() => { global.fetch = original; });
}

test('a provider host that resolves to a private address is refused before any request', async () => {
  let called = false;
  await withLookup({ 'rebind.example': [{ address: '10.0.0.5', family: 4 }] }, () => withFetch(async () => {
    called = true;
    return new Response('{}');
  }, async () => {
    await assert.rejects(
      deepseek.listProviderModels({ name: 'Rebind', baseUrl: 'https://rebind.example/v1', apiKey: 'sk-test' }),
      error => error.statusCode === 400 && /不能解析到本机或内网地址/.test(error.message),
    );
  }));
  assert.equal(called, false);
});

test('a provider request is pinned to the validated address and refuses redirects', async () => {
  const requests = [];
  await withLookup({ 'pinned.example': [{ address: '93.184.215.14', family: 4 }] }, () => withFetch(async (url, init) => {
    requests.push({ url: String(url), redirect: init.redirect, hasDispatcher: Boolean(init.dispatcher) });
    return new Response(JSON.stringify({ data: [{ id: 'model-a' }] }), { status: 200, headers: { 'content-type': 'application/json' } });
  }, async () => {
    const models = await deepseek.listProviderModels({ name: 'Pinned', baseUrl: 'https://pinned.example/v1', apiKey: 'sk-test' });
    assert.deepEqual(models, ['model-a']);
  }));
  assert.deepEqual(requests, [{ url: 'https://pinned.example/v1/models', redirect: 'error', hasDispatcher: true }]);
});

test('an unresolvable provider host reports the host instead of a generic failure', async () => {
  await withLookup({ 'missing.example': [] }, () => withFetch(async () => new Response('{}'), async () => {
    await assert.rejects(
      deepseek.listProviderModels({ name: 'Missing', baseUrl: 'https://missing.example/v1', apiKey: 'sk-test' }),
      error => /missing\.example|不能解析/.test(error.message),
    );
  }));
});
