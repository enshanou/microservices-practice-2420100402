import {readFile} from 'node:fs/promises';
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
export async function verify(){
  const targets=await query('up');
  console.table(Object.fromEntries(targets.map(t=>[t.metric.instance, t.value[1]==='1'?'UP':'DOWN'])));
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
  assert.ok(targets.length===10 && targets.every(t=>t.value[1]==='1'),'All 10 targets should be UP');
}
if(process.argv[1]?.endsWith('monitor-check.mjs')){
  if(process.argv.includes('--wait'))await until(async()=>Number((await query('sum(up)'))[0].value[1])===10,240000);
  await verify();
}
