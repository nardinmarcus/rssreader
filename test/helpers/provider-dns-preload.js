// AI provider calls resolve their host and connect only to a validated public address.
// Test provider hosts have no real DNS, so map them to a fixed public address; tests mock
// fetch and never open a connection. Other hosts keep whatever lookup is already installed.
const dns = require('dns').promises;

const PUBLIC_TEST_ADDRESS = { address: '93.184.215.14', family: 4 };
const PROVIDER_TEST_HOSTS = new Set([
  'api.deepseek.com',
  'api.anthropic.com',
  'api.openai.com',
  'openrouter.ai',
  'api.moonshot.cn',
  'api.kimi.com',
  'open.bigmodel.cn',
  'maas-api.antdigital.com',
  'gateway.example',
]);

if (!dns.lookup.namooProviderStub) {
  const previous = dns.lookup.bind(dns);
  const lookup = async (hostname, options) => {
    const host = String(hostname || '').toLowerCase();
    if (PROVIDER_TEST_HOSTS.has(host) || /^mock-[a-z0-9-]*\.example$/.test(host)) {
      return options && options.all ? [{ ...PUBLIC_TEST_ADDRESS }] : { ...PUBLIC_TEST_ADDRESS };
    }
    return previous(hostname, options);
  };
  lookup.namooProviderStub = true;
  dns.lookup = lookup;
}
