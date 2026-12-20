import {test} from 'node:test';
import assert from 'node:assert/strict';
import {checkSelection} from './verify-final-model.mjs';

const live = 'configured-model';
const mock = 'local-transcript-mock';
const config = model => ({configured:true,model,providers:[{id:'default',model}]});

test('online startup requires the configured live default', () => {
  assert.doesNotThrow(() => checkSelection(config(live),live));
  assert.throws(() => checkSelection(config(mock),live),/离线摘录/);
  assert.throws(() => checkSelection(config(mock),mock),/离线摘录/);
  assert.throws(() => checkSelection({configured:false},live),/尚未配置/);
  assert.throws(() => checkSelection(config('other'),live),/不一致/);
  assert.throws(() => checkSelection({...config(live),providers:[]},live),/不一致/);
});
test('offline exercises must never use a live model', () => {
  assert.doesNotThrow(() => checkSelection(config(mock),mock,true));
  assert.throws(() => checkSelection(config(live),mock,true),/离线演示/);
});
