import {readFileSync} from 'node:fs';
import {parseEnv} from 'node:util';
import {pathToFileURL} from 'node:url';
import {until} from './monitor-check.mjs';

const root = new URL('../', import.meta.url);
const origin = 'http://127.0.0.1:28090';
const mock = 'local-transcript-mock';

export function checkSelection(config, expected, demo = false) {
  if (config?.configured !== true || !config.model) throw Error('笔记服务尚未配置可用模型。');
  if (demo) {
    if (config.model !== mock) throw Error('当前并非离线演示模式，请勿提交离线测试数据。');
    return;
  }
  if (config.model === mock) throw Error('工作台仍在离线摘录模式，在线演示已停止。');
  if (!expected || config.model !== expected ||
      !config.providers?.some(p => p.id === 'default' && p.model === expected)) {
    throw Error('工作台默认模型和 .env 中的 NOTES_MODEL 不一致，在线演示已停止。');
  }
}

async function verify() {
  const demo = process.argv.includes('--demo');
  const media = !process.argv.includes('--skip-media');
  const expected = demo ? mock : parseEnv(readFileSync(new URL('.env',root),'utf8')).NOTES_MODEL?.trim();
  const username = 'week09-user';
  const password = JSON.parse(readFileSync(new URL('.final-login.json',root),'utf8'))[username];
  if (!password) throw Error('缺少本机演示账号，检查 .final-login.json。');
  let cookie = '';
  async function api(path, body) {
    const response = await fetch(origin + '/api/' + path, {
      method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(10000),
      headers: {origin, cookie, 'content-type':'application/json'},
      body: body ? JSON.stringify(body) : undefined
    });
    if (!response.ok) throw Error(path + ' HTTP ' + response.status);
    if (path === 'session/login') {
      cookie = response.headers.get('set-cookie')?.split(';')[0];
      if (!cookie) throw Error('未能建立工作台会话。');
    }
    return response.status === 204 ? null : response.json();
  }
  try {
    await until(async () => {
      if (!cookie) {
        const session = await api('session');
        if (session.mode !== 'final') throw Error('28090 端口未运行结课版工作台。');
        await api('session/login',{username,password});
      }
      const config = await api('tasks/notes/config');
      checkSelection(config, expected, demo);
      if (media && !(await api('tasks/video/config')).available) throw Error('本机视频转写服务尚未就绪。');
      return true;
    }, 60000);
    console.log(demo ? 'OFFLINE DEMO | 仅摘录字幕' : 'LIVE | 工作台默认模型 ' + expected);
    if (media) console.log('本机视频转写服务已就绪');
  } finally {
    if (cookie) await api('session/logout',{}).catch(()=>{});
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  verify().catch(error => {
    console.error('工作台检查失败，' + error.message);
    process.exitCode = 1;
  });
}
