import {copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {afterEach,expect,it} from 'vitest';
import {scanProject, type ScanReport} from '../../src/index';
import {scanIndexed} from '../scip-fixture';
const dirs:string[]=[];
afterEach(()=>{for(const dir of dirs.splice(0)) rmSync(dir,{recursive:true,force:true})});
function temp(){const root=mkdtempSync(join(tmpdir(),'ca-imports-'));dirs.push(root);return root}
async function scan(files: Record<string,string>,edges:Parameters<typeof scanIndexed>[1]){
 const root=temp();
 for(const [file,source] of Object.entries(files))writeFileSync(join(root,file),source);
 return {plain:await scanProject(root),indexed:await scanIndexed(root,edges)};
}
function chunk(r:ScanReport,file:string,name:string){
 const matches=r.verdicts.filter(v=>v.chunk.file===file&&v.chunk.name===name);
 expect(matches,`${file}:${name}`).toHaveLength(1);
 return matches[0]!.chunk;
}
it('links destructured literal imports in the CLI without leaking through parameter shadows',async()=>{
 const {plain,indexed:r}=await scan({'lib.ts':'export function work(){console.log(1)}','caller.ts':`async function main(){const {work: run}=await import('./lib');run();function hidden(run){run()}}`},[['caller.ts','run','lib.ts','work',1]]);
  expect(chunk(plain,'caller.ts','main').calls).toEqual(new Set(['?']));
 const key=chunk(r,'lib.ts','work').key;
 expect(chunk(r,'caller.ts','main').calls.has(key)).toBe(true);
 expect(chunk(r,'caller.ts','hidden').calls.has(key)).toBe(false);
});
it('links the real history test wrapper to the production replay, not to itself',async()=>{
 const root=temp();
 for(const file of ['test/unit/history-git.test.ts','src/history/git.ts']){
  mkdirSync(dirname(join(root,file)),{recursive:true}); copyFileSync(file,join(root,file));
 }
  const plain=await scanProject(root);
  expect(chunk(plain,'test/unit/history-git.test.ts','replay').calls).toEqual(new Set(['?']));
  const r=await scanIndexed(root,[['test/unit/history-git.test.ts','replay','src/history/git.ts','replay',1,1]]);
 const wrapper=chunk(r,'test/unit/history-git.test.ts','replay');
 expect(wrapper.calls.has(chunk(r,'src/history/git.ts','replay').key)).toBe(true);
 expect(wrapper.calls.has(wrapper.key)).toBe(false);
});
for(const ext of ['ts','js','tsx'])it(`SCIP binds the indexed literal import but not dynamic paths or shadowed names (${ext})`,async()=>{
 const file=`consumer.${ext}`, target=`lib.${ext}`;
 const {plain,indexed:r}=await scan({[target]:`export function go(){return 42}`,[file]:`
 function go(){return 0}
 async function read(go){return (await import('./lib')).go()}
 async function dynamic(path){return (await import(path)).go()}
 async function template(path){return (await import(\`./\${path}\`)).go()}
 async function computed(){return (await import('./lib' + suffix)).go()}
 async function plain(){return import('./lib').go()}
 async function shadow(go){return go()}
  `},[[file,'go',target,'go',2]]);
  expect(chunk(plain,file,'read').calls).toEqual(new Set(['?']));
 const dest=chunk(r,target,'go').key;
 expect(chunk(r,file,'read').calls.has(dest)).toBe(true);
 expect(chunk(r,file,'read').calls.has(chunk(r,file,'go').key)).toBe(false);
 for(const name of ['dynamic','template','computed','plain','shadow'])expect(chunk(r,file,name).calls.has(dest),name).toBe(false);
});
it('SCIP selects indexed exports over stars, skips ambiguous stars, and never binds a re-export into local scope',async()=>{
 const {plain,indexed:r}=await scan({
  'left.ts':`export function ping(){return 1}; export default function first(){return 2}`,
  'right.ts':`export function ping(){return 3}; export default function second(){return 4}`,
  'both.ts':`export * from './left'; export * from './right'; export function localUse(){return ping()}`,
  'chosen.ts':`export * from './left'; export {ping} from './right'; export function self(){return ping()}`,
  'use.ts':`import {ping as other} from './both'; import {ping} from './chosen'; export function run(){return ping()} export function ambiguous(){return other()} async function direct(){return (await import('./right')).default()}`,
  },[['use.ts','ping','right.ts','ping'],['use.ts','default','right.ts','second']]);
  expect(chunk(plain,'use.ts','run').calls).toEqual(new Set(['?']));
 const a=chunk(r,'left.ts','ping').key,b=chunk(r,'right.ts','ping').key;
 expect(chunk(r,'use.ts','run').calls.has(b)).toBe(true);
 expect(chunk(r,'use.ts','direct').calls.has(chunk(r,'right.ts','second').key)).toBe(true);
 for(const v of [chunk(r,'both.ts','localUse'),chunk(r,'chosen.ts','self'),chunk(r,'use.ts','ambiguous')]){
  expect(v.calls.has(a)||v.calls.has(b),v.name).toBe(false);
 }
});
it('SCIP binds source, renamed, default and star exports without promoting type-only or private imports',async()=>{
 const {plain,indexed:r}=await scan({
  'lib.ts':`export function a(){return 1} export function b(){return 2} export default function c(){return 3} export function hidden(){return 4}`,
  'barrel.ts':`import { b as bound, hidden } from './lib'; export { bound as publicB }; export { a as publicA, default as publicC } from './lib.js';`,
  'wild.ts':`export * from './barrel'`,
  'forward.ts':`import {a as original} from './lib'; export default original;`,
  'consume.ts':`import callDefault from './forward'; export function load(){return callDefault()}`,
  'types.ts':`export type {a} from './lib'; export {type b} from './lib';`,
  'use.ts':`import { publicA,publicB,publicC,hidden } from './wild'; import {a,b} from './types'; export function run(){ publicA();publicB();publicC();hidden() } export function skip(){a();b()}`,
  },[['consume.ts','callDefault','lib.ts','a'],['use.ts','publicA','lib.ts','a'],['use.ts','publicB','lib.ts','b'],['use.ts','publicC','lib.ts','c']]);
  expect(chunk(plain,'use.ts','run').calls).toEqual(new Set(['?']));
 expect(chunk(r,'consume.ts','load').calls.has(chunk(r,'lib.ts','a').key)).toBe(true);
 const calls=chunk(r,'use.ts','run').calls;
 for(const key of ['a','b','c'])expect(calls.has(chunk(r,'lib.ts',key).key),key).toBe(true);
 expect(calls.has(chunk(r,'lib.ts','hidden').key)).toBe(false);
 for(const key of ['a','b'])expect(chunk(r,'use.ts','skip').calls.has(chunk(r,'lib.ts',key).key)).toBe(false);
});
