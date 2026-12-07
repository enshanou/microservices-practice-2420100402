#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
# Use the gateway container as a client on the private Compose network.
docker compose exec -T gateway-service node --input-type=module - <<'NODE'
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setTimeout as sleep} from 'node:timers/promises';

async function api(service, path, payload) {
  const url = 'http://' + service + ':8080/api/' + path;
  const response = await fetch(url, {
    method: payload ? 'POST' : 'GET',
    headers: {'Content-Type':'application/json'},
    body: payload && JSON.stringify(payload),
    signal: AbortSignal.timeout(10000)
  });
  if (response.status !== (payload ? 201 : 200)) {
    throw new Error(url + ' returned ' + response.status + ' ' + await response.text());
  }
  return response.json();
}

const title = 'Week11-' + randomUUID();
const owner = await api('user-service', 'users', {displayName:'Week11 messaging'});
const path = 'users/' + owner.id + '/course-notifications';
assert.deepEqual(await api('user-service', path), []);
console.log('BEFORE notifications=[] ownerId=' + owner.id);
const course = await api('course-service', 'courses', {ownerId:owner.id, title, sourceReference:'week11-message-test'});
console.log('CREATED courseId=' + course.id);
for (let attempt = 0; attempt < 30; attempt++) {
  const notices = await api('user-service', path);
  if (notices.length) {
    assert.equal(notices.length, 1);
    const notice = notices[0];
    assert.equal(notice.courseId, course.id);
    assert.equal(notice.ownerId, owner.id);
    assert.equal(notice.title, title);
    assert.match(notice.eventId, /^[0-9a-f-]{36}$/);
    console.log('AFTER', JSON.stringify(notice, null, 2));
    console.log('PASS Week 11 RabbitMQ course notification');
    process.exit(0);
  }
  await sleep(1000);
}
throw new Error('Timed out waiting for notification for course ' + course.id);
NODE
