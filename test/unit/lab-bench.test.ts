import {it,expect,afterEach} from 'vitest';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,rmSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';

const dirs:string[]=[];
function clean(pending:string[],remove:(dir:string)=>void){
 const errors:unknown[]=[];
 for(const dir of pending.splice(0)){
  try{remove(dir)}catch(error){pending.push(dir);errors.push(error)}
 }
 if(errors.length)throw new AggregateError(errors,'Benchmark directory cleanup failed');
}
afterEach(()=>clean(dirs,dir=>rmSync(dir,{recursive:true,force:true})));
it('attempts every cleanup, aggregates failures and retains only failed paths for retry',()=>{
 const pending=['first','second','third'],seen:string[]=[],a=Error('first'),b=Error('third');
 let caught:unknown;
 try{clean(pending,dir=>{seen.push(dir);if(dir==='first')throw a;if(dir==='third')throw b})}catch(error){caught=error}
 expect(seen).toEqual(['first','second','third']);expect(pending).toEqual(['first','third']);
 expect(caught).toBeInstanceOf(AggregateError);expect((caught as AggregateError).errors).toEqual([a,b]);
 clean(pending,()=>{});expect(pending).toEqual([]);
});
function run(...args:string[]){
 const cwd=mkdtempSync(join(tmpdir(),'bench-cli-'));dirs.push(cwd);
 const result=spawnSync(process.execPath,[resolve('scripts/bench/run.cjs'),...args],{cwd,encoding:'utf8',env:{...process.env,TEMP:cwd,TMP:cwd,TMPDIR:cwd},timeout:45000});
 expect(result.error).toBeUndefined();
 expect(result.stdout,result.stderr).toMatch(/^\{/);
 expect(readdirSync(cwd).filter(f=>f.startsWith('codeaudit-bench-'))).toEqual([]);
 return {status:result.status,json:JSON.parse(result.stdout)};
}
const small=['--lines','121','--samples','2','--nodes','1200'];
it('measures real cache behavior, index, Git, graph and offline HTML; fingerprints repeat across roots',()=>{
 const {status,json:r}=run(...small);
 expect(status,JSON.stringify(r)).toBe(0);
 expect(r.ok).toBe(true);
 expect(r.workload).toMatchObject({lines:121,nodes:1200,samples:2});
 expect(r.cache).toEqual({cold:0,warm:r.workload.files,incremental:r.workload.files-1});
 expect(r.workload.files).toBeGreaterThan(1);
 for(const stage of ['cold','warm','incremental','graph','largeGraph','scipDecode','scipScan','git','html']){
  const m=r.timings[stage];expect(m.samples).toBe(2);expect(m.p50Ms).toBeGreaterThan(0);expect(m.p95Ms).toBeGreaterThanOrEqual(m.p50Ms);
 }
 expect(r.memory.peakRssBytes).toBeGreaterThan(0);expect(r.html.bytes).toBeGreaterThan(1000);
 expect(r.scip.bound).toBeGreaterThan(0);expect(r.graph.knownEdges).toBe(r.scip.bound);
 expect(r.largeGraph).toMatchObject({nodes:1200,knownEdges:2400});expect(r.git.comparisons).toBeGreaterThan(1);
 expect(r.determinism.ok).toBe(true);expect(r.unmeasured.length).toBeGreaterThan(0);
 const path=join(dirs[0]!,'baseline.json');writeFileSync(path,JSON.stringify(r));
 for(const invalid of [{...r,ok:'false'},{...r,determinism:{...r.determinism,ok:'false'}}]){
  writeFileSync(path,JSON.stringify(invalid));
  const rejected=run(...small,'--baseline',path,'--tolerance','10000');
  expect.soft(rejected.status).toBe(2);expect.soft(rejected.json.error).toMatch(/successful run/);
 }
 writeFileSync(path,JSON.stringify(r));
 const again=run(...small,'--baseline',path,'--tolerance','10000');
 expect(again.status,JSON.stringify(again.json)).toBe(0);expect(again.json.determinism.hashes).toEqual(r.determinism.hashes);
},90000);
it('fails closed for a budget regression, corrupt baseline or invalid explicit size',()=>{
 const dir=mkdtempSync(join(tmpdir(),'bench-policy-'));dirs.push(dir);
 const path=join(dir,'base.json');writeFileSync(path,JSON.stringify({limits:{'html.bytes':1}}));
 const over=run(...small,'--baseline',path);
 expect(over.status).toBe(1);expect(over.json.ok).toBe(false);expect(over.json.regressions[0].metric).toBe('html.bytes');
 writeFileSync(path,'{}');expect(run(...small,'--baseline',path).status).toBe(2);
 expect(run('--lines','10.5').status).toBe(2);
},60000);
