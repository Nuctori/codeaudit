import {it,expect} from 'vitest';
import {mkdtempSync,rmSync,writeFileSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {study} from '../../src';

it('keeps optional native evidence out of static edges and rejects stale, truncated or cross-version data',async()=>{
 const root=mkdtempSync(join(tmpdir(),'ca-native-wire-'));
 try{
  const scip=join(root,'unit.scip'),side=scip+'.sha256.json',native=scip+'.native.json';
  writeFileSync(join(root,'Example.cs'),'interface I {int F();}\nclass A:I {public int F()=>1; public int Run(I x)=>x.F();}');
  execFileSync(process.execPath,['scripts/roslyn/index.cjs',root,scip,'--native'],{stdio:'pipe',timeout:60000});
  const base=await study(root,{scip,limit:0}),run=()=>study(root,{scip,limit:0,native,inter:true});
  const enriched=await run();
  expect(enriched.project?.native?.functions.length).toBeGreaterThan(0);
  expect(enriched.project?.native?.possible.length).toBe(1);
  expect(enriched.edges).toEqual(base.edges);
  const original=readFileSync(native,'utf8'),manifest=JSON.parse(readFileSync(side,'utf8'));
  writeFileSync(native,original.slice(1));await expect(run()).rejects.toThrow('原生证据');
  for(const key of ['producer','source','index','fingerprint']){
   const data=JSON.parse(original);data[key]='0'.repeat(64);const bytes=JSON.stringify(data);
   writeFileSync(native,bytes);manifest.native.sha256=createHash('sha256').update(bytes).digest('hex');
   if(key==='producer')manifest.native.producer=data[key];else manifest.native.producer=data.producer;
   writeFileSync(side,JSON.stringify(manifest));await expect(run()).rejects.toThrow('原生证据');
  }
 }finally{rmSync(root,{recursive:true,force:true})}
},90000);
