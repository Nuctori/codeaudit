import {expect, it} from 'vitest';
import {spawnSync} from 'node:child_process';
import {join} from 'node:path';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';

function run(strict=false,config=''){
 const result=spawnSync(process.execPath,['scripts/lab/quality.cjs',...(strict?['--strict']:[])],{
  env:{...process.env,CODEAUDIT_LAB_CONFIG:config},encoding:'utf8',timeout:100_000,maxBuffer:16*1024*1024
 });
 expect(result.error).toBeUndefined();
 expect(result.stdout.trim().split('\n')).toHaveLength(1);
 return {status:result.status,r:JSON.parse(result.stdout)};
}

it('accepts regressions only when green; exposes provenance, all languages, split metrics and negative controls',()=>{
 const {status,r}=run();
 expect(r.checks.filter((x:any)=>!x.ok)).toEqual([]);
 expect(status).toBe(0);expect(r.ok).toBe(true);expect(r.admitted).toBe(false);
 expect(r.limitations.length).toBeGreaterThan(0);
 for(const language of ['typescript','javascript','tsx','csharp','go','python']){
  for(const split of ['development','holdout']){
   const rows=r.metrics.filter((x:any)=>x.language===language&&x.split===split&&x.source==='generated');
   for(const type of ['definition','directCall','directIO']){
    const row=rows.find((x:any)=>x.type===type);
    expect(row).toMatchObject({fp:0,fn:0,precision:1,recall:1,f1:1,coverage:1,abstention:0});expect(row.tp).toBeGreaterThan(0);
   }
  }
 }
 expect(r.checks.some((c:any)=>c.kind==='counterexample')).toBe(true);
 expect(r.checks.some((c:any)=>c.kind==='metamorphic')).toBe(true);
 expect(r.checks.some((c:any)=>c.kind==='differential')).toBe(true);
 expect(r.mutations.killed).toBe(r.mutations.total);expect(r.mutations.total).toBeGreaterThanOrEqual(6);
 expect(r.mutations.inputs).toHaveLength(12);expect(r.mutations.inputs.every((x:any)=>x.killed)).toBe(true);
 expect(r.metrics.filter((x:any)=>x.type==='callSite')).toHaveLength(12);
 expect(r.checks.some((x:any)=>x.kind==='differential'&&x.id.endsWith('.type-checker'))).toBe(true);
 expect(r.metrics.filter((m:any)=>m.source==='compiler')).toHaveLength(4);
});

it('fails strict admission even on exact generated fixtures without a real held-out population',()=>{
 const {status,r}=run(true);expect(r.ok).toBe(true);expect(r.admitted).toBe(false);expect(status).toBe(1);
 expect(r.admission.every((x:any)=>x.projects===0&&x.samples===0)).toBe(true);
});

it('a version-pinned real fixture with an incorrect truth label fails closed in ordinary mode',()=>{
 const dir=mkdtempSync(join(tmpdir(),'lab-quality-test-'));
 const text='function original(){}\n';
 const config=join(dir,'lab.json');
 const sample={project:'demo',split:'holdout',language:'typescript',root:'.',files:{'x.ts':createHash('sha256').update(text).digest('hex')},definitions:['x.ts:1:wrong']};
 try{
  writeFileSync(join(dir,'x.ts'),text);writeFileSync(config,JSON.stringify({samples:[sample]}));
  const {status,r}=run(false,config);expect(status).toBe(1);expect(r.ok).toBe(false);
  expect(r.metrics.find((x:any)=>x.source==='real')).toMatchObject({tp:0,fp:1,fn:1,precision:0,recall:0});
  writeFileSync(join(dir,'x.ts'),text+'// stale');
  const bad=run(false,config);expect(bad.status).not.toBe(0);expect(bad.r.ok).toBe(false);
  expect(JSON.stringify(bad.r.checks)).toMatch(/hash|digest|stale/i);
 }finally{rmSync(dir,{force:true,recursive:true})}
});
