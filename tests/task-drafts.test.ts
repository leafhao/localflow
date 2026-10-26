import test from 'node:test';
import assert from 'node:assert/strict';
import { taskDrafts, putTaskDraft, removeTaskDraft } from '../src/ui/taskDrafts';
test('task drafts isolate tasks, migrate legacy data and only remove the selected task', () => {
 const data = new Map<string,string>();
 const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
 Object.defineProperty(globalThis, 'localStorage', {configurable:true,value:{
  getItem:(key:string)=>data.get(key) ?? null,
  setItem:(key:string,value:string)=>data.set(key,value),
  removeItem:(key:string)=>data.delete(key),
 }});
 try {
  const a={task:{id:'a'},draft:{title:'A unsaved'}}, b={task:{id:'b'},draft:{title:'B unsaved'}};
  data.set('localflow-draft',JSON.stringify(a));
  assert.deepEqual(taskDrafts().a,a);
  assert.equal(data.has('localflow-draft'),false);
  putTaskDraft(b);removeTaskDraft('b');
  assert.deepEqual(taskDrafts(),{a});
  putTaskDraft({task:null,draft:{title:'new'}});removeTaskDraft('a');
  assert.equal(taskDrafts().new.draft.title,'new');
 } finally {
  if(previous)Object.defineProperty(globalThis,'localStorage',previous);
  else Reflect.deleteProperty(globalThis,'localStorage');
 }
});
