import assert from 'node:assert/strict';
import {setTimeout as sleep} from 'node:timers/promises';
export async function get(url) {
  const r = await fetch('http://127.0.0.1:'+url,{signal:AbortSignal.timeout(7000)});
  if(!r.ok)throw Error(url+' returned '+r.status);
  return r.json();
}
export const query=async expr=>(await get('29090/api/v1/query?query='+encodeURIComponent(expr))).data.result;
export async function until(check, timeout=120000) {
  let error;
  for(let end=Date.now()+timeout; Date.now()<end;){
    try {const value=await check();if(value)return value;}catch(e){error=e}
    await sleep(2000);
  }
  throw error??Error('Condition not reached in '+timeout+'ms');
}
const expected = ['user-service:8080','course-service:8080','course-service-replica:8080',
  'task-service:8080','note-service:8080','gateway-service:9090','media-service:8080','rabbitmq:15692'];
// Instant up queries can still return samples from removed targets after a restart.
async function activeTargets() {
  return (await get('29090/api/v1/targets?state=active')).data.activeTargets;
}
function ready(targets) {
  return targets.length === expected.length && expected.every(name =>
    targets.some(t => t.labels.instance === name && t.health === 'up'));
}
export async function verify(){
  const targets=await activeTargets();
  console.table(Object.fromEntries(targets.map(t=>[t.labels.instance, t.health.toUpperCase()])));
  const rules=(await get('29090/api/v1/rules')).data.groups.flatMap(g=>g.rules);
  assert.ok(rules.length>=6 && rules.every(r=>r.health==='ok'),'Prometheus rules');
  console.log(rules.length,'alert rules OK');
  const dash=await get('23000/api/search');
  for(const name of ['system','jobs']){
    const uid='cl-'+name;
    assert.ok(dash.some(d=>d.uid===uid));
    const {dashboard}=await get('23000/api/dashboards/uid/'+uid);
    for(const panel of dashboard.panels)for(const target of panel.targets)await query(target.expr);
    console.log(dashboard.title,dashboard.panels.length,'panels, valid PromQL');
  }
  const alerts=await get('29093/api/v2/alerts');
  console.log('Active alerts:',alerts.map(a=>a.labels.alertname+' '+(a.labels.instance??'')));
  assert.ok(ready(targets),'All '+expected.length+' targets should be UP');
}
if(process.argv[1]?.endsWith('monitor-check.mjs')){
  if(process.argv.includes('--wait'))await until(async()=>ready(await activeTargets()),240000);
  await verify();
}
