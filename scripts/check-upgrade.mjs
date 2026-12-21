import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {parseEnv} from 'node:util';

const root = new URL('../',import.meta.url);
const project = 'courselens-week06';
const storage = [
  ['user-db','/var/lib/mysql','user_data'],
  ['course-db','/var/lib/mysql','course_data'],
  ['task-db','/var/lib/mysql','task_data'],
  ['task-service','/app/media','video_data'],
  ['nacos','/home/nacos/data','nacos_data'],
  ['nacos','/home/nacos/logs','nacos_logs'],
  ['rabbitmq','/var/lib/rabbitmq','rabbit_data'],
];
const monitoring = [
  ['prometheus','/prometheus','metrics_data'],
  ['grafana','/var/lib/grafana','grafana_data'],
  ['alertmanager','/alertmanager','alerts_data']
];

// Compare the one resolved deployment against the original storage contract.
// Do not log rendered Compose configuration or any credential values.
export function checkUpgrade(config, volumes, env) {
  if (config.name !== project) throw Error('Unexpected Compose project. Check COMPOSE_PROJECT_NAME.');
  const service = name => config.services[name];
  // Infrastructure starts before the first monitoring containers are created.
  const monitoringStarted = monitoring.some(([,,key])=>volumes.has(project+'_'+key));
  for (const [name,target,key] of [...storage,...monitoring]) {
    const mount = service(name)?.volumes?.find(v=>v.target===target);
    const expected = project+'_'+key;
    if (mount?.type !== 'volume' || config.volumes[mount.source]?.name !== expected)
      throw Error('Storage changed for '+name+' at '+target);
    if (!volumes.has(expected) && (monitoringStarted || storage.some(v=>v[2]===key)))
      throw Error('Volume missing: '+expected+'. Check Docker context before starting.');
  }
  function setting(name,key,value) {
    if (!value || service(name)?.environment?.[key] !== value) throw Error('Check setting '+name+' '+key);
  }
  for (const kind of ['user','course','task']) {
    const db = kind+'-db';
    const name = kind+'-service';
    setting(db,'MYSQL_PASSWORD',env.MYSQL_PASSWORD);
    setting(db,'MYSQL_ROOT_PASSWORD',env.MYSQL_ROOT_PASSWORD);
    setting(db,'MYSQL_DATABASE','courselens_'+kind);
    setting(db,'MYSQL_USER',kind+'_app');
    for (const instance of kind==='course' ? [name,name+'-replica'] : [name]) {
      setting(instance,'DB_USER',kind+'_app');
      setting(instance,'DB_PASSWORD',env.MYSQL_PASSWORD);
      if (service(instance).environment.DB_URL?.split('?')[0] !== 'jdbc:mysql://'+db+':3306/courselens_'+kind)
        throw Error('Database changed for '+instance);
    }
  }
  setting('task-service','VIDEO_STORAGE_DIR','/app/media');
  for (const name of ['task-service','media-service']) setting(name,'VIDEO_WORKER_TOKEN',env.VIDEO_WORKER_TOKEN);
  setting('user-service','AUTH_JWT_SECRET',env.WEEK09_JWT_SECRET);
  setting('gateway-service','JWT_SECRET',env.WEEK09_JWT_SECRET);
  setting('rabbitmq','RABBITMQ_DEFAULT_PASS',env.RABBITMQ_PASSWORD || 'courselens-local-demo');
  setting('nacos','NACOS_AUTH_TOKEN',env.NACOS_AUTH_TOKEN);
  for (const name of ['user-service','course-service','course-service-replica','task-service',
    'note-service','gateway-service']) {
    setting(name,'NACOS_PASSWORD',env.NACOS_PASSWORD);
    if (service(name).environment.MESSAGING_ENABLED === 'true')
      setting(name,'SPRING_RABBITMQ_PASSWORD',env.RABBITMQ_PASSWORD || 'courselens-local-demo');
  }
}

function readDeployment() {
  const docker = (...args) => execFileSync('docker',args,{cwd:root,windowsHide:true,encoding:'utf8'});
  const config = JSON.parse(docker('compose','config','--format','json'));
  const volumes = new Set(docker('volume','ls','--format','{{.Name}}').trim().split(/\r?\n/));
  const env = parseEnv(readFileSync(new URL('.env',root),'utf8'));
  return {config,volumes,env};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const {config,volumes,env} = readDeployment();
  checkUpgrade(config,volumes,env);
  console.log('Verified '+config.name+' storage and database connections.');
}
