import {randomBytes,pbkdf2Sync} from 'node:crypto';
import {readFileSync,writeFileSync,existsSync,appendFileSync} from 'node:fs';
import {setTimeout as sleep} from 'node:timers/promises';
import {parseEnv,parseArgs} from 'node:util';

const root = new URL('../',import.meta.url);
const base = parseEnv(readFileSync(new URL('.env',root),'utf8'));
const file = new URL('.env',root);
const loginFile = new URL('.final-login.json',root);
const {values: args} = parseArgs({options:{
  nacos:{type:'boolean'}, 'user-id':{type:'string'}, 'admin-id':{type:'string'}
}});
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
function checkIds(user,admin) {
  if (!uuid.test(user) || !uuid.test(admin) || user === admin)
    throw Error('Choose distinct business user IDs. See docs/homework/week-14/workbench.md.');
}
for(const key of ['MYSQL_PASSWORD','MYSQL_ROOT_PASSWORD','NACOS_PASSWORD','NACOS_AUTH_TOKEN',
    'NACOS_AUTH_IDENTITY_KEY','NACOS_AUTH_IDENTITY_VALUE','WEEK09_JWT_SECRET','VIDEO_WORKER_TOKEN']){
  if (!base[key]) throw Error('Missing original .env setting: '+key);
}
const generated = ['GRAFANA_PASSWORD','WORKBENCH_USER_PASSWORD_HASH','WORKBENCH_ADMIN_PASSWORD_HASH'];
if (generated.some(k=>base[k]) && !generated.every(k=>base[k])) {
  throw Error('Incomplete settings in .env. Restore the existing monitoring and workbench credentials.');
}
if (!generated.some(k=>base[k])) {
  if (args.nacos) throw Error('Initialize .env first.');
  const user = args['user-id'] || base.AUTH_FINAL_USER_ID;
  const admin = args['admin-id'] || base.AUTH_FINAL_ADMIN_ID || '22222222-2222-4222-8222-222222222222';
  checkIds(user,admin);
  if (['user','admin'].some(role=>{
    const key = 'AUTH_FINAL_'+role.toUpperCase()+'_ID';
    return key in base && base[key] !== (role === 'user' ? user : admin);
  })) throw Error('Update the existing account IDs directly in .env.');
  const secret = () => randomBytes(24).toString('hex');
  const extra = {
    AUTH_FINAL_USER_ID:user, AUTH_FINAL_ADMIN_ID:admin,
    GRAFANA_PASSWORD:secret()
  };
  const existing = existsSync(loginFile);
  const login = existing ? JSON.parse(readFileSync(loginFile,'utf8')) : {};
  for (const role of ['user','admin']) {
    const name = 'week09-'+role;
    if (!existing) login[name] = randomBytes(18).toString('base64url');
    if (!login[name]) throw Error('Missing '+name+' in .final-login.json');
    const salt = randomBytes(16);
    extra['WORKBENCH_'+role.toUpperCase()+'_PASSWORD_HASH'] =
      salt.toString('base64url')+':'+pbkdf2Sync(login[name],salt,600000,32,'sha256').toString('base64url');
  }
  const options = {flag:'wx',mode:0o600};
  if (!existing) writeFileSync(loginFile,JSON.stringify(login,null,2),options);
  const settings = Object.entries(extra).filter(([key])=>!(key in base));
  appendFileSync(file,'\n# Workbench and monitoring\n'+
    settings.map(([k,v])=>k+"='"+v+"'").join('\n')+'\n');
  console.log('Added workbench and monitoring settings to .env.');
} else if (args['user-id'] || args['admin-id']) {
  throw Error('Settings already exist. Edit only AUTH_FINAL_USER_ID and AUTH_FINAL_ADMIN_ID in .env.');
}
const extra = parseEnv(readFileSync(file,'utf8'));
checkIds(extra.AUTH_FINAL_USER_ID,extra.AUTH_FINAL_ADMIN_ID);
if (!existsSync(loginFile)) throw Error('Restore the local .final-login.json before starting.');
if(args.nacos){
  const call=async(path,params)=>fetch('http://127.0.0.1:28848/nacos/v3/auth/user/'+path,{method:'POST',body:new URLSearchParams(params),signal:AbortSignal.timeout(4000)});
  const password=base.NACOS_PASSWORD;
  for(let i=0;i<60;i++){
    try {
      const login=async()=>{const r=await call('login',{username:base.NACOS_USERNAME || 'nacos',password});return r.ok && (await r.json()).accessToken};
      if(await login()){console.log('Nacos login OK');break}
    }catch{}
    if(i===59)throw Error('Nacos not ready or password mismatch');
    await sleep(2500);
  }
}
