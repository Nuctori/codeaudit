import {it,expect} from 'vitest';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {study} from '../../src';
import {create,toBinary} from '@bufbuild/protobuf';

it('accepts reordered C# inputs but rejects an equal-size index with a repeated and missing document',async()=>{
 const {IndexSchema}=await import('@scip-code/scip');
 const root=mkdtempSync(join(tmpdir(),'ca-roslyn-paths-'));
 try{
  const scip=join(root,'paths.scip');
  const docs=['A','B','C'].map(name=>({relativePath:name+'.cs',text:`class ${name} {}`}));
  for(const doc of docs)writeFileSync(join(root,doc.relativePath),doc.text);
  const check=async(documents:typeof docs)=>{
   const model=create(IndexSchema,{metadata:{toolInfo:{name:'codeaudit-roslyn'}},documents});
   writeFileSync(scip,toBinary(IndexSchema,model));
   return (await study(root,{scip,limit:0})).snapshot;
  };
  expect(await check([...docs].reverse())).toMatchObject({mode:'scip',matched:3});
  const invalid=await check([docs[0]!,docs[0]!,docs[2]!]);
  expect(invalid).toMatchObject({mode:'syntax',matched:0,unverified:3});
  expect(invalid.warnings[0]).toContain('整份索引停用');
 }finally{rmSync(root,{recursive:true,force:true})}
});
it('binds float/double overloads, generic and lambda calls, skips ambiguous and dynamic targets',async()=>{
 const root=mkdtempSync(join(tmpdir(),'ca-roslyn-'));
 try{
  const target=join(root,'Target.cs'),index=join(root,'result.scip');
  writeFileSync(target,`static class Target {
 public static double Pick(this string s,double v)=>v;
 public static float Pick(this string s,float v)=>v;
 public static T Echo<T>(T v)=>v;
 public static void Amb(string v){}
 public static void Amb(System.Exception v){}
}`);
  writeFileSync(join(root,'Entry.cs'),`class Entry {
 void Run(dynamic obj){ int[] data=[];
 var tag="测试🌸"; tag.Pick(1f); tag.Pick(1d);
 System.Action a=()=>Target.Echo<int>(3);
 obj.Pick(1f); Target.Amb(null); var name=nameof(Target.Pick);
 }
}`);
  const produce=()=>execFileSync(process.execPath,['scripts/roslyn/index.cjs',root,index],{stdio:'pipe'});
  produce();const d=await study(root,{scip:index,limit:0});
  expect(d.edges.map(e=>d.symbols.find(x=>x.key===e.callee)?.line)).toEqual([3,2,4]);
  expect(d.ir.relations.filter(r=>r.kind==='CALLS')).toHaveLength(3);
  expect(()=>produce()).toThrow();
  const added=join(root,'Other.cs');writeFileSync(added,'class Other {}');
  const stale=await study(root,{scip:index,limit:0});
  expect(stale.snapshot.mode).toBe('syntax');expect(stale.edges).toEqual([]);
  rmSync(added);writeFileSync(target,'class Target {}');
  expect((await study(root,{scip:index,limit:0})).edges).toEqual([]);
 }finally{rmSync(root,{recursive:true,force:true})}
},90000);
