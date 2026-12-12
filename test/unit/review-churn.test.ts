import {expect,it} from 'vitest';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,rmSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {churn} from '../../src/history/churn';
import {scanProject} from '../../src/index';
import {facts} from '../../src/history/facts';

it('counts changed definitions, not neighbours, line movement, initial additions or uncommitted changes',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'ca-churn-')),root=join(dir,'src');
 const git=(...args:string[])=>execFileSync('git',args,{cwd:dir});
 try{
  mkdirSync(root);git('init','-q');
  for(let i=0;i<5;i++){
   writeFileSync(join(root,'a.ts'),'\n'.repeat(i)+'export function alpha(){return '+i+'}\nexport function beta(){return 0}\n');
   git('add','src');git('-c','user.name=Test','-c','user.email=t@example.org','commit','-qm','change '+i);
  }
  const fs=facts(await scanProject(root));
  writeFileSync(join(root,'a.ts'),'export function alpha(){return 123456}');
  const r=await churn(root,fs,3);
  expect(r.count).toBe(3);
  expect(r.edits[fs.find(x=>x.name==='alpha')!.id]).toHaveLength(3);
  expect(r.edits[fs.find(x=>x.name==='beta')!.id]||[]).toEqual([]);
 } finally {rmSync(dir,{force:true,recursive:true})}
},30000);