#!/usr/bin/env bash
set +x
set -euo pipefail
cd "$(dirname "$0")/.."

if [[ -z ${AUTH_ADMIN_PASSWORD:-} ]]; then
  IFS= read -rsp 'week09-admin password: ' AUTH_ADMIN_PASSWORD || true
  printf '\n'
fi
if [[ -z $AUTH_ADMIN_PASSWORD ]]; then
  printf 'FAIL Missing admin password\n' >&2
  exit 1
fi
export AUTH_ADMIN_PASSWORD

node --input-type=module - <<'NODE'
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';

const original = 'course-service';
const replica = 'course-service-replica';
const runId = Date.now() + '-' + randomUUID().slice(0, 8);
const password = process.env.AUTH_ADMIN_PASSWORD;
delete process.env.AUTH_ADMIN_PASSWORD;
const containerId = /^[0-9a-f]{12,64}$/;
const recordId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const instanceNames = ['course-1', 'course-2'];
let gateway;
let token;
let restoreOriginal = false;

function compose(...args) {
  return execFileSync('docker', ['compose', ...args], {
    encoding: 'utf8', stderr: 'inherit', timeout: 180_000, windowsHide: true,
  }).trim();
}

function running(service) {
  return compose('ps', '--status', 'running', '-q', service);
}

function transition(...args) {
  console.log('$ docker compose ' + args.join(' '));
  compose(...args);
}

async function api(method, path, payload) {
  const response = await fetch(gateway + path, {
    method,
    headers: {
      ...(token && { Authorization: 'Bearer ' + token }),
      ...(payload && { 'Content-Type': 'application/json' }),
    },
    body: payload && JSON.stringify(payload),
    signal: AbortSignal.timeout(7000),
  });
  const text = await response.text();
  return {
    status: response.status,
    instance: response.headers.get('x-course-instance'),
    readBody: () => JSON.parse(text),
  };
}

async function awaitReady(label, check) {
  const start = Date.now();
  const deadline = start + 90_000;
  let attempt = 0;
  do {
    const result = await check();
    attempt++;
    if (!result) {
      console.log(label + ' READY attempts=' + attempt + ' elapsed=' + ((Date.now() - start) / 1000).toFixed(1) + 's');
      return;
    }
    console.log(label + ' WAIT attempt=' + attempt + ' ' + result);
    if (Date.now() + 2000 >= deadline) break;
    await sleep(2000);
  } while (true);
  throw new Error(label + ' timed out waiting for readiness');
}

async function readinessGet(path) {
  let result;
  try {
    result = await api('GET', path);
  } catch (error) {
    return { pending: error.name === 'TimeoutError' ? 'HTTP timeout' : 'connection unavailable' };
  }
  if ([502, 503, 504].includes(result.status)) return { pending: 'HTTP ' + result.status };
  assert.equal(result.status, 200, path + ' GET returned unexpected HTTP status');
  return result;
}

function verifyFields(actual, expected) {
  for (const key of Object.keys(expected)) assert.equal(actual[key], expected[key], key + ' mismatch');
}

async function create(path, payload) {
  const result = await api('POST', path, payload);
  assert.equal(result.status, 201, path + ' POST returned unexpected HTTP status');
  const data = result.readBody();
  assert.match(data.id, recordId);
  verifyFields(data, payload);
  console.log('POST ' + path + ' HTTP 201 ' + JSON.stringify({ id: data.id, ...payload }));
  return { id: data.id, ...payload };
}

async function readCourse(label, course, expected, consecutive = 1) {
  const seen = new Set();
  let matches = 0;
  await awaitReady(label, async () => {
    const result = await readinessGet('/api/courses/' + course.id);
    if (result.pending) {
      matches = 0;
      return result.pending;
    }
    verifyFields(result.readBody(), course);
    assert.ok(instanceNames.includes(result.instance), 'Missing or unexpected X-Course-Instance');
    console.log(label + ' GET HTTP 200 X-Course-Instance=' + result.instance + ' ' + JSON.stringify(course));
    if (!expected.includes(result.instance)) {
      matches = 0;
      return 'waiting for ' + expected.join(', ');
    }
    seen.add(result.instance);
    matches++;
    return matches >= consecutive && expected.every(instance => seen.has(instance))
      ? null : 'waiting for expected instance responses';
  });
}

function showTopology() {
  console.log('$ docker compose ps ' + original + ' ' + replica);
  console.log(compose('ps', original, replica));
  for (const service of [original, replica]) {
    const id = running(service);
    if (!id) continue;
    assert.match(id, containerId);
    const ip = execFileSync('docker', [
      'inspect', '--format', '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}', id,
    ], { encoding: 'utf8', timeout: 10_000, windowsHide: true }).trim();
    console.log(service + ' container=' + id + ' address=' + ip + ':8080');
  }
}

try {
  console.log('\n[1/4] Single instance baseline run=' + runId);
  transition('stop', replica);
  transition('up', '-d', '--no-build', 'gateway-service');
  const binding = compose('port', 'gateway-service', '8080');
  gateway = (process.env.GATEWAY_URL || 'http://' + binding).replace(/\/+$/, '');
  console.log('Gateway ' + gateway);
  const originalId = running(original);
  assert.match(originalId, containerId);
  assert.equal(running(replica), '', 'Replica must be stopped for the baseline');
  showTopology();

  await awaitReady('gateway health', async () => (await readinessGet('/api/health')).pending);
  let login;
  await awaitReady('gateway login', async () => {
    login = await api('POST', '/api/auth/login', { username: 'week09-admin', password });
    if ([502, 503, 504].includes(login.status)) return 'HTTP ' + login.status;
    assert.equal(login.status, 200, 'Admin login did not succeed');
    return null;
  });
  const session = login.readBody();
  assert.equal(session.role, 'ADMIN');
  assert.ok(session.accessToken, 'Admin token missing');
  token = session.accessToken;
  const owner = await create('/api/users', { displayName: 'Week12-' + runId });
  let baselineReads = 0;
  await awaitReady('course route', async () => {
    const result = await readinessGet('/api/courses');
    baselineReads = result.pending ? 0 : baselineReads + 1;
    return baselineReads >= 3 ? null : result.pending || 'confirming route after discovery refresh';
  });

  function createCourse(phase) {
    return create('/api/courses', {
      ownerId: owner.id,
      title: 'Week12-' + runId + '-' + phase,
      sourceReference: 'week12-scaling/' + runId + '/' + phase,
    });
  }

  const before = await createCourse('baseline');
  await readCourse('baseline', before, ['course-1']);

  console.log('\n[2/4] Two instances read the original record');
  transition('up', '-d', '--no-build', '--no-deps', replica);
  assert.equal(running(original), originalId, 'Scale-out replaced the original container');
  assert.match(running(replica), containerId);
  showTopology();
  await readCourse('dual', before, instanceNames);

  console.log('\n[3/4] Stop original; read and write through replica');
  restoreOriginal = true;
  transition('stop', original);
  assert.equal(running(original), '');
  assert.match(running(replica), containerId);
  await readCourse('replica reads baseline', before, ['course-2'], 3);
  showTopology();
  const during = await createCourse('original-stopped');
  assert.notEqual(during.id, before.id);
  await readCourse('replica reads new record', during, ['course-2']);

  console.log('\n[4/4] Restore original and scale in');
  transition('start', original);
  assert.equal(running(original), originalId, 'Expected to restart the original container');
  restoreOriginal = false;
  await readCourse('original restored', before, instanceNames);
  transition('up', '-d', '--no-build', '--no-deps', '--scale', replica + '=0', replica);
  assert.equal(running(original), originalId);
  assert.equal(running(replica), '');
  showTopology();
  await readCourse('scaled-in baseline', before, ['course-1'], 3);
  await readCourse('scaled-in new record', during, ['course-1']);
  console.log('PASS Week 12 course-service scaling');
} catch (error) {
  console.error('FAIL Week 12: ' + error.message);
  process.exitCode = 1;
  if (restoreOriginal) {
    try {
      transition('start', original);
    } catch {
      console.error('Could not restart course-service. Check docker compose ps.');
    }
  }
}
NODE
