import {it,expect} from 'vitest';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {study} from '../../src';

it('isolates explicit compiler retries, preserves positions, and rejects stale project inputs',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'ca-scope-'));
 try{
  const root=join(dir,'src'),config=join(dir,'audit.json'),context=join(dir,'gaps.json'),scip=join(dir,'test.scip');
  const {mkdirSync}=await import('node:fs');mkdirSync(root);
  const project=join(root,'Demo.csproj');
  writeFileSync(project,'<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><DefineConstants>FEATURE</DefineConstants></PropertyGroup></Project>');
  writeFileSync(join(root,'Example.cs'),['class Demo {',' static bool Yes()=>true;', ' static bool No()=>false;', ' bool Run(){', '#if FEATURE', ' return Yes();', '#else', ' this is not C# $$$', '#endif', ' }','}'].join('\r\n'));
  const run=(...args:string[])=>execFileSync(process.execPath,args,{stdio:'pipe',timeout:60000});
  run('scripts/context/index.cjs',root,config,context);
  run('scripts/roslyn/index.cjs',root,scip,config,'--native','--context',context);
  const opts={limit:0,scip,roslynConfig:config,context,native:scip+'.native.json',conditional:true};
  const [selected,raw]=await Promise.all([study(root,opts),study(root,{limit:0})]);
  expect(raw.snapshot.parseErrors).toBe(1);
  expect(selected.conditional?.files).toEqual(['Example.cs']);
  expect(selected.snapshot.parseErrors).toBe(0);
  expect(selected.edges.map(e=>e.range[0])).toEqual([5]);
  await expect(study(root,{...opts,context:undefined})).rejects.toThrow('上下文');
  await expect(study(root,{...opts,native:undefined})).rejects.toThrow('条件编译');
  writeFileSync(project,readFileSync(project,'utf8').replace('FEATURE','OTHER'));
  await expect(study(root,opts)).rejects.toThrow();
 }finally{rmSync(dir,{recursive:true,force:true})}
},90000);
