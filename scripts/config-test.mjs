import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const cwd = fileURLToPath(new URL('../', import.meta.url));
const services = ['user-service', 'course-service', 'task-service'];
const instances = [...services, 'course-service-replica'];
const logger = 'com.zjgsu.oes';
const base = 'http://127.0.0.1:8848/nacos/v3';
const levelLine = /^(\s*logging\.level\.com\.zjgsu\.oes[ \t]*=[ \t]*)(TRACE|DEBUG|INFO|WARN|ERROR|OFF)([ \t]*)(?=\r?$)/m;

function docker(...args) {
  const result = spawnSync('docker', args, { cwd, encoding: 'utf8', timeout: 20_000 });
  if (result.status !== 0) throw new Error('Docker command failed: ' + args.slice(0, 2).join(' '));
  return result.stdout.trim();
}

async function api(path, options) {
  const response = await fetch(base + path, { redirect: 'error', signal: AbortSignal.timeout(8000), ...options });
  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new Error('Nacos returned invalid JSON (HTTP ' + response.status + ')');
  }
  return { response, payload };
}

async function login(username, password) {
  const { response, payload } = await api('/auth/user/login', {
    method: 'POST', body: new URLSearchParams({ username, password }),
  });
  if (!response.ok || !payload.accessToken) {
    throw new Error('Nacos login failed (HTTP ' + response.status + '). Check the local .env and Nacos initialization.');
  }
  return { accessToken: payload.accessToken };
}

function configKey(namespaceId, env, service) {
  return { namespaceId, groupName: 'COURSELENS_CONFIG_' + env, dataId: service + '.properties' };
}

async function getConfig(headers, key) {
  const { response, payload } = await api('/admin/cs/config?' + new URLSearchParams(key), { headers });
  if (response.ok && payload.code === 0 && typeof payload.data?.content === 'string') return payload.data;
  if (payload.code === 20004 || response.status === 404) return null;
  throw new Error('Cannot read ' + key.groupName + ' / ' + key.dataId +
    ' (HTTP ' + response.status + ', Nacos ' + payload.code + ')');
}

async function publish(headers, key, config) {
  const body = new URLSearchParams({ ...key, content: config.content, type: config.type || 'properties' });
  for (const field of ['desc', 'appName', 'configTags']) {
    if (config[field]) body.set(field, config[field]);
  }
  const { response, payload } = await api('/admin/cs/config', { headers, method: 'POST', body });
  if (!response.ok || payload.code !== 0 || payload.data !== true) {
    throw new Error('Cannot publish ' + key.groupName + ' / ' + key.dataId +
      ' (HTTP ' + response.status + ', Nacos ' + payload.code + ')');
  }
}

async function seed(headers, namespace) {
  for (const env of ['dev', 'test']) {
    for (const service of services) {
      const key = configKey(namespace, env, service);
      if (await getConfig(headers, key)) {
        console.log('KEEP ' + key.groupName + ' / ' + key.dataId);
        continue;
      }
      const content = await readFile(resolve(cwd, 'docs/nacos', env, key.dataId), 'utf8');
      await publish(headers, key, { content, type: 'properties' });
      console.log('CREATED ' + key.groupName + ' / ' + key.dataId);
    }
  }
}

const queryLogger = String.raw`
  const [service, logger] = process.argv.slice(1);
  fetch('http://' + service + ':8080/actuator/loggers/' + logger, { signal: AbortSignal.timeout(2500) })
    .then(async response => {
      if (!response.ok) return console.log(JSON.stringify({ status: response.status }));
      const { configuredLevel, effectiveLevel } = await response.json();
      console.log(JSON.stringify({ configuredLevel, effectiveLevel }));
    })
    .catch(() => console.log('{}'));
`;

async function verifyLevel(service, expected) {
  const deadline = Date.now() + 60_000;
  let current;
  do {
    current = JSON.parse(docker('compose', 'exec', '-T', 'gateway-service', 'node', '-e', queryLogger, service, logger));
    if (current.configuredLevel === expected && current.effectiveLevel === expected) {
      console.log('PASS ' + service + ' configuredLevel=' + expected + ' effectiveLevel=' + expected);
      return;
    }
    await delay(1500);
  } while (Date.now() < deadline);
  throw new Error(service + ' expected ' + expected + ', observed ' + JSON.stringify(current) +
    '. Check the running environment and WEEK10_ACTUATOR_ENDPOINTS.');
}

function taskIdentity() {
  const id = docker('compose', 'ps', '-q', 'task-service');
  if (!id) throw new Error('task-service is not running');
  return docker('inspect', '--format', '{{slice .Id 0 12}} {{slice .Image 7 19}} {{.State.StartedAt}} {{.RestartCount}}', id);
}

async function verifyAndRefresh(headers, namespace, env, checkOnly) {
  const entries = new Map();
  for (const service of services) {
    const key = configKey(namespace, env, service);
    const config = await getConfig(headers, key);
    const level = config?.content.match(levelLine)?.[2];
    if (!level) throw new Error('Missing logger setting in ' + key.groupName + ' / ' + key.dataId + '. Run --seed first.');
    entries.set(service, { key, config, level });
  }
  console.log('\n[Configuration read] namespace=' + namespace + ' group=COURSELENS_CONFIG_' + env);
  for (const service of instances) {
    await verifyLevel(service, entries.get(service.replace(/-replica$/, '')).level);
  }
  if (checkOnly) return;

  const target = 'task-service';
  const { key, config, level } = entries.get(target);
  const next = level === 'ERROR' ? 'WARN' : 'ERROR';
  const content = config.content.replace(levelLine, (_, prefix, oldLevel, suffix) => prefix + next + suffix);
  const before = taskIdentity();
  console.log('\n[Dynamic refresh] ' + key.groupName + ' / ' + key.dataId);
  console.log('Before (container image started-at restarts) ' + before);
  if ((await getConfig(headers, key))?.md5 !== config.md5) throw new Error('Configuration changed before the test.');
  try {
    await publish(headers, key, { ...config, content });
    console.log('Published ' + logger + ': ' + level + ' -> ' + next);
    await verifyLevel(target, next);
  } finally {
    const current = await getConfig(headers, key);
    if (current?.content === content) {
      await publish(headers, key, config);
      console.log('Restored ' + logger + ': ' + next + ' -> ' + level);
      await verifyLevel(target, level);
    } else if (current?.content !== config.content) {
      throw new Error('Nacos content changed during the test. Check the configuration history.');
    }
  }
  const after = taskIdentity();
  console.log('After  (container image started-at restarts) ' + after);
  if (before !== after) throw new Error('task-service was restarted or replaced during the test.');
  console.log('PASS dynamic refresh and restore without restart or rebuild');
}

async function main() {
  const mode = process.argv[2];
  if (process.argv.length > 3 || ![undefined, '--seed', '--check'].includes(mode)) {
    throw new Error('Usage: bash scripts/config-test.sh [--seed | --check]');
  }
  const composeJson = docker('compose', 'config', '--format', 'json');
  let settings;
  try {
    settings = JSON.parse(composeJson).services['user-service'].environment;
  } catch {
    throw new Error('Cannot read resolved Compose settings.');
  }
  const env = settings.WEEK10_CONFIG_ENV;
  const namespace = settings.NACOS_CONFIG_NAMESPACE;
  if (!['dev', 'test'].includes(env)) throw new Error('Week 10 verification is available for dev/test only.');
  const headers = await login(settings.NACOS_USERNAME, settings.NACOS_PASSWORD);
  if (mode === '--seed') await seed(headers, namespace);
  else await verifyAndRefresh(headers, namespace, env, mode === '--check');
  console.log('\nPASS Week 10 ' + (mode === '--seed' ? 'Nacos config seed' : 'Nacos Config tests'));
}

main().catch(error => {
  console.error('FAIL ' + error.message);
  process.exitCode = 1;
});
