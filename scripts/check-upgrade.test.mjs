import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {checkUpgrade} from './check-upgrade.mjs';

// Resolve the actual YAML with test-only values. No daemon, login or live volumes needed.
const env = Object.fromEntries([
  'MYSQL_PASSWORD','MYSQL_ROOT_PASSWORD','NACOS_AUTH_TOKEN','NACOS_AUTH_IDENTITY_KEY',
  'NACOS_AUTH_IDENTITY_VALUE','NACOS_PASSWORD','WEEK09_JWT_SECRET','VIDEO_WORKER_TOKEN',
  'AUTH_FINAL_USER_ID','AUTH_FINAL_ADMIN_ID','WORKBENCH_USER_PASSWORD_HASH',
  'WORKBENCH_ADMIN_PASSWORD_HASH','GRAFANA_PASSWORD','RABBITMQ_PASSWORD'
].map(key=>[key,'test-'+key]));
const config = JSON.parse(execFileSync('docker',
  ['compose','--env-file','.env.example','-f','compose.yaml','config','--format','json'],{
    cwd:new URL('../',import.meta.url),windowsHide:true,encoding:'utf8',
    env:{...process.env,...env,COMPOSE_PROJECT_NAME:'courselens-week06'}
  }));
const volumes = new Set(Object.values(config.volumes).map(v=>v.name));
test('the default deployment retains storage and database assignments',()=>{
  checkUpgrade(config,volumes,env);
  const original = new Set([...volumes].filter(n=>!/_((metrics|grafana|alerts)_data)$/.test(n)));
  checkUpgrade(config,original,env);
  const java = Object.values(config.services).filter(s=>s.environment?.JAVA_TOOL_OPTIONS);
  assert.equal(java.length,5); // Four services, two course instances.
  assert.equal(new Set(java.map(s=>s.image)).size,4);
  assert.equal(Object.values(config.services).filter(s=>s.image.startsWith('mysql:')).length,3);
});
test('reject a split project, changed mounts, wrong DB settings and partial data loss',()=>{
  for (const change of [
    c=>c.name='other', c=>c.services['task-service'].volumes=[],
    c=>c.volumes.video_data.name='other_video_data',
    c=>c.services['course-service-replica'].environment.DB_URL='jdbc:mysql://mysql/other',
    c=>c.services['task-service'].environment.DB_PASSWORD='',
    c=>c.services['user-service'].environment.DB_URL='jdbc:mysql://task-db:3306/courselens_user'
  ]) {
    const copy=structuredClone(config);
    change(copy);
    assert.throws(()=>checkUpgrade(copy,volumes,env));
  }
  const missing = new Set(volumes);
  missing.delete('courselens-week06_metrics_data');
  assert.throws(()=>checkUpgrade(config,missing,env),/missing/);
  missing.add('courselens-week06_metrics_data');
  missing.delete('courselens-week06_course_data');
  assert.throws(()=>checkUpgrade(config,missing,env),/missing/);
});
