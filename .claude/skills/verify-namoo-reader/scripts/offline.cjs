// Verification scaffolding, loaded through NODE_OPTIONS into the server and its
// child workers: every non-loopback DNS lookup fails, so opening an article does
// not fetch live feeds and overwrite the seeded entries.
const dns = require('node:dns');

const isLocal = host => /^(localhost|127\.0\.0\.1|::1)$/.test(String(host || ''));
const blocked = host => Object.assign(new Error(`verify offline: ${host}`), { code: 'ENOTFOUND', hostname: host });

const lookup = dns.lookup;
dns.lookup = function offlineLookup(host, options, callback) {
  if (isLocal(host)) return lookup.call(dns, host, options, callback);
  process.nextTick(typeof options === 'function' ? options : callback, blocked(host));
  return {};
};
const lookupAsync = dns.promises.lookup;
dns.promises.lookup = async (host, options) => {
  if (isLocal(host)) return lookupAsync.call(dns.promises, host, options);
  throw blocked(host);
};
