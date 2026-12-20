import {randomBytes,pbkdf2Sync} from 'node:crypto';
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {setTimeout as sleep} from 'node:timers/promises';
import {parseEnv} from 'node:util';
const root=new URL('../',import.meta.url), file=new URL('.env.final',root);
const secret=()=>randomBytes(24).toString('hex');
if (!existsSync(file)) {
  const env={
    MYSQL_ROOT_PASSWORD:secret(),NACOS_AUTH_TOKEN:randomBytes(48).toString('base64'),
    NACOS_AUTH_IDENTITY_KEY:'cl'+secret(),NACOS_AUTH_IDENTITY_VALUE:secret(),NACOS_PASSWORD:secret(),
    WEEK09_JWT_SECRET:secret(),RABBITMQ_PASSWORD:secret(),VIDEO_WORKER_TOKEN:secret(),
    GRAFANA_PASSWORD:secret(), NOTES_DEMO_MODE:'false'
  };
  for(const db of ['USER','COURSE','TASK','NOTIFICATION','STATISTICS','NOTE']) env[db+'_DB_PASSWORD']=secret();
  const login={};
  for (const role of ['user','admin']){
    const password=randomBytes(12).toString('base64url'),salt=randomBytes(16);
    login['week09-'+role]=password;
    env['WEEK09_'+role.toUpperCase()+'_PASSWORD_HASH']=salt.toString('base64url')+':'+pbkdf2Sync(password,salt,600000,32,'sha256').toString('base64url');
  }
  if(process.argv[2] && !process.argv[2].startsWith('--') && existsSync(process.argv[2])){
    const local=parseEnv(readFileSync(process.argv[2],'utf8'));
    for (const key of ['VIDEO_PYTHON','VIDEO_FFMPEG','VIDEO_WHISPER_MODEL']) if(local[key])env[key]=local[key];
  }
  writeFileSync(new URL('.final-login.json',root),JSON.stringify(login,null,2),{flag:'wx',mode:0o600});
  writeFileSync(file,Object.entries(env).map(([k,v])=>k+"='"+v+"'").join('\n')+'\n',{flag:'wx',mode:0o600});
  console.log('Created isolated local credentials in .env.final and .final-login.json');
}
const env=parseEnv(readFileSync(file,'utf8'));
if(!env.USER_DB_PASSWORD || !env.GRAFANA_PASSWORD) throw Error('Expected isolated final environment. Preserve older .env and run in a separate directory.');
if(process.argv.includes('--nacos')){
  const call=async(path,params)=>fetch('http://127.0.0.1:28848/nacos/v3/auth/user/'+path,{method:'POST',body:new URLSearchParams(params),signal:AbortSignal.timeout(4000)});
  const password=env.NACOS_PASSWORD;
  for(let i=0;i<60;i++){
    try {
      const login=async()=>{const r=await call('login',{username:'nacos',password});return r.ok && (await r.json()).accessToken};
      if(await login()){console.log('Nacos login OK');break}
      await call('admin',{password});
      if(await login()){console.log('Nacos initialized');break}
    }catch{}
    if(i===59)throw Error('Nacos not ready or password mismatch');
    await sleep(2500);
  }
}
