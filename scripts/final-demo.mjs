// Exercises the upgraded CourseLens project. Sample records persist in the original databases.
import { readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { get, query, until } from './monitor-check.mjs';

const root = new URL('../',import.meta.url);
const workbench = 'http://127.0.0.1:28090';
const gateway = 'http://127.0.0.1:28088';
const accounts=JSON.parse(await readFile(new URL('.final-login.json',root),'utf8'));
const username='week09-user';
const credentials={username,password:accounts[username]};
let cookie;
async function api(path,method='GET',data) {
  const form = data instanceof FormData;
  const r=await fetch(workbench+'/api/'+path,{
    method,headers:{origin:workbench,...(cookie?{cookie}:{}),...(!form&&data?{'Content-Type':'application/json'}:{})},
    body:form?data:JSON.stringify(data),signal:AbortSignal.timeout(60000)
  });
  if(!r.ok)throw Error(method+' '+path+' HTTP '+r.status+' '+(await r.text()).slice(0,160));
  if(r.headers.has('set-cookie'))cookie=r.headers.get('set-cookie').split(';')[0];
  return r.status===204?null:r.json();
}
const docker=(...args)=>execFileSync('docker',['compose',...args],
  {cwd:fileURLToPath(root),encoding:'utf8',timeout:90000,windowsHide:true});
const loggedIn=await api('session/login','POST',credentials);
const ownerId=loggedIn.userId;
assert.ok(cookie && ownerId);
assert.equal((await fetch(gateway+'/api/courses')).status,401);
console.log('PASS anonymous gateway rejected, JWT workbench login OK');
const sample=async title=>api('courses','POST',{ownerId,title,sourceReference:'frontend/examples/课堂演示视频.mp4'});
const messages=async id=>(await api('notifications')).filter(m=>m.courseId===id);
const eventFor=async(id,taskId)=>until(async()=>(await messages(id)).find(e=>e.taskId===taskId),60000);
async function sampleRun(){
  const config=await api('tasks/notes/config');
  assert.equal(config.model,'local-transcript-mock','Only run the offline demo using NOTES_DEMO_MODE=true');
  assert.ok((await api('tasks/video/config')).available,'Media worker not ready');
  const before=await api('statistics?days=7');
  const course=await sample('微服务实践 · 字幕与视频处理 '+new Date().toLocaleTimeString('zh-CN'));
  const courseId=course.id;
  const event=await eventFor(courseId,null);
  assert.ok((await api('notifications/'+event.id+'/read','PATCH')).read);
  console.log('PASS course created and notification marked read',courseId);
  const sub=await readFile(new URL('frontend/examples/课堂演示字幕.srt',root),'utf8');
  await api('courses/'+courseId+'/transcript','POST',{fileName:'demo.srt',content:sub});
  const complete=async task=>{
    const finished=await until(async()=>{const row=await api('tasks/'+task.id);return ['FAILED','SUCCEEDED'].includes(row.status)&&row});
    assert.equal(finished.status,'SUCCEEDED',finished.failureReason||'Task failed');
    const note=await api('tasks/notes/'+task.id);
    assert.ok(note.content.summary && note.content.sections.length && note.transcript);
    const event=await eventFor(courseId,task.id);
    assert.equal(event.type,'TASK_SUCCEEDED');
    assert.ok((await api('notifications/'+event.id+'/read','PATCH')).read);
    console.log('PASS task',task.id,'note sections',note.content.sections.length,'transcript chars',note.transcript.length);
  };
  await complete(await api('tasks/notes','POST',{courseId}));
  const bytes=await readFile(new URL('frontend/examples/课堂演示视频.mp4',root));
  for(let i=0;i<2;i++){
    const start=performance.now(),form=new FormData();
    form.set('file',new Blob([bytes],{type:'video/mp4'}),'classroom.mp4');
    await complete(await api('tasks/video/upload/'+courseId,'POST',form));
    console.log('End to end including polling and notification',Math.round(performance.now()-start),'ms');
  }
  const manual=await api('tasks','POST',{courseId});
  await api('tasks/'+manual.id+'/cancel','POST');
  assert.equal((await eventFor(courseId,manual.id)).type,'TASK_FAILED');
  const after=await until(async()=>{const s=await api('statistics?days=7');return s.failedTasks>before.failedTasks&&s.succeededTasks>=before.succeededTasks+3&&s});
  assert.ok(after.totalVideoSeconds>=before.totalVideoSeconds+44 && after.trend.length===7);
  const list=await messages(courseId);
  assert.equal(list.length,5);
  console.log('PASS 5 unique notifications, 7-day trend, 3 successful tasks, 1 cancelled task, processed video duration delta',after.totalVideoSeconds-before.totalVideoSeconds,'s');
  await until(async()=>Number((await query('courselens_media_cache_hits_total'))[0].value[1])>=1);
  console.log('PASS Whisper cache hit observed by Prometheus');
}
async function outage(){
  const target='course-service-replica';
  const alerts=async()=> (await get('29093/api/v2/alerts')).filter(a=>a.labels.instance===target+':8080' && a.labels.alertname==='InstanceDown');
  const login=await fetch(gateway+'/api/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(credentials)});
  const {accessToken}=await login.json();
  const course=(await api('courses'))[0];
  assert.ok(course,'Create a course before running the drill');
  const check=async()=>{
    const response=await fetch(gateway+'/api/courses/'+course.id,{headers:{Authorization:'Bearer '+accessToken}});
    assert.equal(response.status,200);
    assert.equal((await response.json()).id,course.id);
    return response.headers.get('x-course-instance');
  };
  const instances=new Set();
  for(let i=0;i<6;i++)instances.add(await check());
  assert.ok(instances.has('course-1')&&instances.has('course-2'));
  console.log('PASS both instances serve the same course');
  const since=new Date().toISOString();
  try {
    docker('stop',target);
    await until(async()=> (await alerts()).length>0);
    console.log('PASS InstanceDown received by Alertmanager');
    for(let i=0;i<3;i++)assert.equal(await check(),'course-1');
    console.log('PASS gateway successfully read the same course three times from course-1');
    await until(()=>docker('logs','--since',since,'alert-log').split('\n').some(line=>line.includes(target)&&line.includes('firing')));
  } finally {docker('start',target)}
  await until(async()=> (await alerts()).length===0 && (await check())==='course-2');
  await until(()=>docker('logs','--since',since,'alert-log').split('\n').some(line=>line.includes(target)&&line.includes('resolved')));
  console.log('PASS course-2 recovered, local webhook received firing and resolved');
}
// Recreate only user-service with the requested listener setting. This never
// publishes control endpoints or stops the statistics consumer independently.
async function notificationsEnabled(enabled) {
  execFileSync('docker',['compose','up','-d','--no-deps','user-service'],{
    cwd:fileURLToPath(root),windowsHide:true,timeout:120000,
    env:{...process.env, NOTIFICATIONS_CONSUMER_ENABLED:String(enabled)}
  });
  await until(async()=>{
    if (!(await api('statistics')).trend) return false;
    const rows=docker('exec','-T','rabbitmq','rabbitmqctl','-q','list_queues','name','consumers');
    const counts=Object.fromEntries(rows.trim().split(/\r?\n/).map(row=>row.trim().split(/\s+/)));
    return counts['courselens.notifications.events'] === (enabled?'1':'0') &&
      counts['courselens.statistics.events'] === '1';
  },120000);
}
async function backlog(){
  const stats=await api('statistics');
  let created;
  try {
    await notificationsEnabled(false);
    created=await sample('异步通知 · 消费恢复示例 '+new Date().toLocaleTimeString('zh-CN'));
    await until(async()=> (await api('statistics')).coursesCreated>stats.coursesCreated);
    await until(()=>/courselens\.notifications\.events\s+[1-9]/.test(docker('exec','-T','rabbitmq','rabbitmqctl','list_queues','name','messages_ready')));
    assert.equal((await messages(created.id)).length,0);
    console.log('PASS notification consumer paused, statistics updated, message queued');
  } finally {
    await notificationsEnabled(true);
  }
  await eventFor(created.id,null);
  assert.equal((await messages(created.id)).length,1);
  console.log('PASS exactly one notification delivered after resuming consumption');
}
const mode=process.argv[2];
try {
  if(mode==='--outage')await outage();
  else if(mode==='--backlog')await backlog();
  else if(mode==='--samples')await sampleRun();
  else if(mode==='--retry-video') {
    const id=process.argv[3];
    assert.match(id??'',/^[a-f0-9-]{36}$/);
    assert.equal((await api('tasks/notes/config')).model,'local-transcript-mock');
    const previous=await api('tasks/'+id);
    assert.equal(previous.status,'FAILED');
    assert.equal((await api('courses/'+previous.courseId)).sourceReference,'frontend/examples/课堂演示视频.mp4');
    assert.ok((await api('tasks/video')).some(row=>row.taskId===id&&row.fileName==='classroom.mp4'&&!row.sourceUrl));
    const next=await api('tasks/video/'+id+'/retry','POST');
    assert.notEqual(next.id,id);
    assert.equal((await eventFor(previous.courseId,next.id)).type,'TASK_SUCCEEDED');
    const note=await api('tasks/notes/'+next.id);
    assert.ok(note.transcript.length>0&&note.content.sections.length);
    console.log('PASS retry produced a new task, transcript, note and success notification',next.id);
  } else throw Error('Specify --samples, --outage, --backlog or --retry-video <failed-demo-task-id>');
} finally {await api('session/logout','POST')}
