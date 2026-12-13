import { isIP } from 'node:net';

const nacos = new URL('http://' + process.env.NACOS_SERVER_ADDR);
const instancesUrl = new URL('/nacos/v3/client/ns/instance/list', nacos);
instancesUrl.search = new URLSearchParams({
  namespaceId: process.env.NACOS_NAMESPACE || 'public',
  groupName: process.env.NACOS_GROUP || 'COURSELENS_2420100402',
  serviceName: 'course-service',
});

let token;
let renewAt = 0;
let instances = [];
let refreshAt = 0;
let refreshing;
let next = 0;

async function getToken() {
  if (Date.now() < renewAt) return token;
  const response = await fetch(new URL('/nacos/v3/auth/user/login', nacos), {
    method: 'POST',
    body: new URLSearchParams({
      username: process.env.NACOS_USERNAME,
      password: process.env.NACOS_PASSWORD,
    }),
    signal: AbortSignal.timeout(3000),
  });
  if (!response.ok) throw new Error('Nacos login failed');
  const { accessToken, tokenTtl } = await response.json();
  if (typeof accessToken !== 'string' || !accessToken || !Number.isFinite(tokenTtl) || tokenTtl <= 0) {
    throw new Error('Invalid Nacos login response');
  }
  token = accessToken;
  renewAt = Date.now() + Math.max(0, tokenTtl - 30) * 1000;
  return token;
}

async function refreshInstances() {
  const response = await fetch(instancesUrl, {
    headers: { accessToken: await getToken() },
    signal: AbortSignal.timeout(3000),
  });
  if (response.status === 401 || response.status === 403) renewAt = 0;
  if (!response.ok) throw new Error('Nacos lookup failed');
  const { code, data } = await response.json();
  if (code !== 0 || !Array.isArray(data)) throw new Error('Invalid Nacos instance list');

  const addresses = data.filter(instance => instance.healthy && instance.enabled && instance.weight > 0
    && isIP(instance.ip) && Number.isInteger(instance.port) && instance.port > 0 && instance.port <= 65535)
    .map(({ ip, port }) => 'http://' + (isIP(ip) === 6 ? '[' + ip + ']' : ip) + ':' + port);
  const urls = [...new Set(addresses)].sort();
  if (urls.join() !== instances.map(instance => instance.origin).join()) {
    console.log('Nacos course-service eligible instances: ' + (urls.join(', ') || '(none)'));
  }
  instances = urls.map(url => new URL(url));
  refreshAt = Date.now() + 2000;
}

export async function discoverCourse() {
  if (Date.now() >= refreshAt) {
    refreshing ??= refreshInstances().finally(() => { refreshing = undefined; });
    await refreshing;
  }
  if (!instances.length) return null;
  const instance = instances[next % instances.length];
  next = (next + 1) % instances.length;
  return instance;
}
