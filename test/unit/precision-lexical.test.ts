import {expect, it, onTestFinished} from 'vitest';
import {mkdtempSync, writeFileSync, rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {scanProject} from '../../src/index';
import {scanIndexed} from '../scip-fixture';
async function fixture(source:string, ext='ts', sites:readonly [string,number,number][] = []) {
 const dir=mkdtempSync(join(tmpdir(),'ca-lexical-'));
 onTestFinished(()=>rmSync(dir,{recursive:true,force:true}));
 const file='fixture.'+ext;
 writeFileSync(join(dir,file),source);
 const report=sites.length
  ? await scanIndexed(dir,sites.map(([name,site,def])=>[file,name,file,name,site,def] as const))
  : await scanProject(dir);
 const chunks=report.verdicts.map(v=>v.chunk);
 return (name:string,index=0)=>chunks.filter(x=>x.name===name)[index]!;
}

it.each(['ts','js','tsx'])('SCIP resolves nested recursion, forward declarations and sibling arrows in %s', async ext=>{
 const source='function outer(){ const visit=()=>visit(); function step(){return visit()} return step() } function other(){const visit=()=>0;return visit()}';
 const plain=await fixture(source,ext);
 for(const name of ['outer','step','other'])expect(plain(name).calls,name).toEqual(new Set(['?']));
 const f=await fixture(source,ext,[['visit',1,0],['visit',2,0],['visit',4,3],['step',1,0]]);
 expect([...f('outer').calls]).toEqual([f('step').key]);
 const visits=[f('visit'),f('visit',1)];
 const recur=visits.find(c=>c.calls.has(c.key))!;
 const sibling=visits.find(c=>c.calls.size===0)!;
 expect([...f('step').calls]).toEqual([recur.key]);
 expect([...recur.calls]).toEqual([recur.key]);
 expect([...f('other').calls]).toEqual([sibling.key]);
});

it('respects block scope, nested params, class methods, declaration hoisting and callback sites',async()=>{
 const f=await fixture(`function f(){return 1}
 function run(){ {const f=()=>2;[1].map(f)} return f() }
 class C { go(){return work(); function work(){return 1}} }
 function shadow(f:()=>void){function inner(){f()} inner()} function sibling(){work()}`,'ts',[['f',3,0],['work',0,1]]);
 const run=f('run');
 expect(run.calls.has('?')).toBe(true); // callback argument isn't an indexed call
 const defs=[f('f'),f('f',1)];
 expect(run.calls).toEqual(new Set(['?',defs.find(c=>c.line===1)!.key]));
 expect(run.calls.has(defs.find(c=>c.line===2)!.key)).toBe(false);
 expect(f('C.go').calls).toEqual(new Set([f('C.work').key]));
 expect(f('inner').calls).toEqual(new Set(['?']));
 expect(f('sibling').calls).toEqual(new Set(['?']));
});

it('does not leak a file-level function through class, loop or catch masks',async()=>{
 const f=await fixture(`function target(){return 1} function blocked(){class target{}; target()}
 function loop(xs){for(const target of xs){target()}} function raised(){try{}catch(target){target()}}`);
 for(const n of ['blocked','loop','raised'])expect(f(n).calls,n).toEqual(new Set(['?']));
});

it('does not pick an invalidated variable, TDZ target, parameter, or sibling scope',async()=>{
 const f=await fixture(`function f(){return 1} function before(){ f(); const f=()=>2; }
 function changed(){let f=()=>0;f=external; f()}
 function bad({f}){f()} function owner(){function hidden(){} } function outside(){hidden()}
 function mix(){const ok=()=>1; ok(); missing()}`,'ts',[['ok',1,0]]);
 for(const n of ['before','changed','bad','outside'])expect(f(n).calls,n).toEqual(new Set(['?']));
 expect(f('mix').calls).toEqual(new Set(['?',f('ok').key]));
 expect(f('mix').unknownCalls.map(c=>c.attr)).toEqual(['missing']);
});
