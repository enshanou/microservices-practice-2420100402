import {readFileSync} from 'node:fs';
import {parseEnv} from 'node:util';
import {execFileSync} from 'node:child_process';
const root = new URL('../',import.meta.url);
// Only an explicit --demo may start the transcript stub.
const demo = process.argv.includes('--demo');
if (demo && process.argv.includes('--live')) throw Error('Choose --live or --demo.');
const local = parseEnv(readFileSync(new URL('.env',root),'utf8'));
const selected=Object.fromEntries(Object.entries(local).filter(([key,value])=>
  /^NOTES_(?:(?:GPT|DEEPSEEK|KIMI|CLAUDE)_)?(?:API_BASE_URL|API_KEY|MODEL)$/.test(key) && value.trim()));
if (demo) for (const key of Object.keys(selected)) selected[key] = '';
if (!demo && (!selected.NOTES_API_KEY || !selected.NOTES_MODEL || !selected.NOTES_API_BASE_URL
    || selected.NOTES_MODEL.trim() === 'local-transcript-mock'))
  throw Error('Configure NOTES_API_BASE_URL, NOTES_MODEL and NOTES_API_KEY in the original .env first');
if (!process.argv.includes('--check')) console.log(demo ? 'Offline demo: transcript excerpts only. No AI correction.'
  : 'Live notes: submitted content will use the configured provider and may incur charges.');
if(!process.argv.includes('--check')){
  execFileSync('docker',['compose','up','-d'],{
    cwd:root, env:{...process.env,...selected,NOTES_DEMO_MODE:String(demo)},stdio:'inherit',windowsHide:true
  });
}
