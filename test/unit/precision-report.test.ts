import {expect,it} from 'vitest';
import {scanProject} from '../../src/index';
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
it('rejects negative invocation coordinates in a warm fact cache',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'ca-cache-')),opts={useCache:true,cacheDir:join(dir,'.codeaudit')};
 await withCleanup(async()=>{
  writeFileSync(join(dir,'x.ts'),'function run(){function inside(){return 42} return inside()}');
  await scanProject(dir,opts);
  expect((await scanProject(dir,opts)).stats.cachedFiles).toBe(1);
  const file=join(opts.cacheDir,'cache.json'),data=JSON.parse(readFileSync(file,'utf8'));
  const call=data.files['x.ts'].facts.chunks.flatMap((c:any)=>c.calls).find((v:any)=>v.callRange);
  call.callRange=[0,-1,0,1];writeFileSync(file,JSON.stringify(data));
  expect((await scanProject(dir,opts)).stats.cachedFiles).toBe(0);
 },()=>rmSync(dir,{recursive:true,force:true}));
});
import {tmpdir} from 'node:os';
import {join} from 'node:path';
it('records unresolved module origins without assuming purity',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'ca-origin-'));
 await withCleanup(async()=>{
  writeFileSync(join(dir,'a.ts'),`import {a} from 'third-party'; import {b} from './b'; import {x} from 'node:diagnostics_channel'; import {channel} from 'diagnostics_channel'; export function work(){a(); b(); x(); channel()}`);
  writeFileSync(join(dir,'b.ts'),'export const y=0');
  const r=await scanProject(dir),x=facts(r).find(n=>n.name==='work')!;
  expect(x.purity).not.toBe('PURE');
  expect(x.unknownReasons).toMatchObject({external:1,project:1,standard:2});
 },()=>rmSync(dir,{recursive:true,force:true}));
});
import {deadChunks,testCoverage,isTestFile} from '../../src/core/gov';
import {facts} from '../../src/history/facts';
import {measure} from '../../src/history/metrics';
import {graphMetrics} from '../../src/core/topology';
import {reviewRuntime} from '../../src/history/review';
import {runInNewContext} from 'node:vm';
function symbol(key:string,name=key,calls:string[]=[]){
 return {chunk:{key,id:key,file:key+'.ts',line:1,endLine:2,kind:'function',calls:new Set(calls),name,unknownSites:0,unknownCalls:[],direct:new Set(),stateWrites:[],stateReads:[],complexity:13},purity:0,chain:Infinity,effects:new Set(),stateDeps:[]} as any;
}
const report=(...verdicts:any[])=>({root:'/project',stats:{files:verdicts.length,pure:verdicts.length,unknown:0,impure:0},verdicts} as any);
it('does not promote name-only parameter writes to shared state or mix unknown reasons',()=>{
 const a=symbol('a'),b=symbol('b');
 Object.assign(a.chunk,{stateWrites:['x'],stateScopes:{x:{kind:'parameter'}},unknownSites:4,unknownCalls:[{root:'variable',origin:'project'},{root:'literal:string'},{root:'bare',origin:'external'}]});
 Object.assign(b.chunk,{stateReads:['x'],stateScopes:{x:{kind:'parameter'}}});b.stateDeps=['x'];
 const r=report(a,b);
 expect(measure(r).metrics.stateCoupling).toBe(0);
 expect(facts(r)[0]).toMatchObject({unknownReasons:{project:1,standard:1,external:1,unclassified:1},writeKinds:{x:'parameter'}});
});
it('distinguishes runtime state from external packages in the source reader',()=>{
 expect(reviewRuntime.includes('运行时全局')).toBe(true);
});
it('does not claim test gaps when no tests were scanned',()=>{
 const r=report(symbol('f'));
 expect(testCoverage(r.verdicts).uncovered).toEqual([]);
 expect(facts(r)[0]?.covered).toBeNull();
 expect(measure(r).metrics).toMatchObject({coverage:null,uncovered:null});
});
it('recognizes conventional test files outside test folders',()=>{
 for(const f of ['src/a.spec.ts','src/a.test.tsx','src/test_a.py','src/a_test.go','src\\Tests\\unit.cs'])expect(isTestFile(f)).toBe(true);
 expect(isTestFile('src/contest.ts')).toBe(false);
});
it('preserves cross-file same-name calls in the global topology and metric evidence',()=>{
 const r=report(symbol('a','run',['b']),symbol('b','run',['a']));
 expect(graphMetrics(r.verdicts)).toMatchObject({knownEdges:2,cyclicComponents:1});
 expect(measure(r).metrics.cycles).toBe(1);
});
it('does not infer a high confidence dead function by lowercase spelling',()=>{
 const a=symbol('utility');expect(deadChunks([a])[0]?.confidence).toBe('suspected');
 a.chunk.file='utility.cs';expect(deadChunks([a])[0]?.confidence).toBe('suspected');
 a.chunk.parseError=true;expect(deadChunks([a])).toEqual([]);
});
it('a widely reused pure helper with no outgoing dependencies is not an automatic hotspot',()=>{
 const fn=runInNewContext(reviewRuntime.slice(reviewRuntime.indexOf('function reviewModel('),reviewRuntime.indexOf('// END REVIEW MODEL'))+';reviewModel');
 const rows=facts(report(symbol('helper'),...Array.from({length:12},(_,i)=>symbol('c'+i,'c'+i,['helper']))));
 const res=fn(rows,{},'2');
 expect(res.ranked.find((a:any)=>a.x.name==='helper').hot).toBe(false);
 expect(res.nodes.every((n:any)=>n.testable===0)).toBe(true);
});

async function withCleanup(body:()=>Promise<void>,cleanup:()=>void){
 try {
  await body();
 } catch (primary) {
  try { cleanup(); }
  catch (secondary) {
   throw new AggregateError([primary, secondary], '测试主体与临时目录清理均失败');
  }
  throw primary;
 }
 cleanup();
}
it('retains body and cleanup errors in causal order',async()=>{
 const primary=Error('body'),secondary=Error('cleanup');
 const fail=async()=>{throw primary},cleanup=()=>{throw secondary};
 const err=await withCleanup(fail,cleanup).catch(e=>e);
 expect(err).toBeInstanceOf(AggregateError);
 expect(err.errors[0]).toBe(primary);expect(err.errors[1]).toBe(secondary);
 await expect(withCleanup(fail,()=>{})).rejects.toBe(primary);
 await expect(withCleanup(async()=>{},cleanup)).rejects.toBe(secondary);
});
