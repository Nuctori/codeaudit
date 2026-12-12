import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {expect,it} from 'vitest';

it('exports Roslyn branch semantics separately from receiver-specific dispatch candidates',()=>{
 const dir=mkdtempSync(join(tmpdir(),'ca-native-'));
 try{
  const index=join(dir,'proof.scip');
  writeFileSync(join(dir,'Types.cs'),`interface I { int F(); }
abstract class Parent { public virtual int F()=>0; }
class Left : Parent,I { public override int F()=>1; }
sealed class Right : Left { public override int F()=>2; public int NonVirtual()=>base.F(); }
class Other : Parent { public override int F()=>3; }
class NotAnImplementation { public int F()=>4; }`);
  writeFileSync(join(dir,'Client.cs'),`class Client {
 int Choose(I value, bool a, bool b){
   if(a && b) return value.F();
   throw new System.Exception("SECRET_NATIVE_LITERAL");
 }
 int FromLeft(Left left)=>left.F();
 int Broken()=>Missing();
 int Static()=>new Right().NonVirtual();
}`);
  execFileSync(process.execPath,['scripts/roslyn/index.cjs',dir,index,'--native'],{stdio:'pipe',timeout:80000});
  const text=readFileSync(index+'.native.json','utf8');
  expect(text).not.toContain('SECRET_NATIVE_LITERAL');expect(text).not.toContain(dir.replaceAll('\\','/'));expect(text).not.toContain(JSON.stringify(dir).slice(1,-1));
  const docs=JSON.parse(text).documents,flow=docs.find((x:any)=>x.file==='Client.cs').flow;
  const choose=flow.functions.find((x:any)=>x.name==='Client.Choose');
  expect(choose.line).toBe(2);expect(choose.blocks.filter((b:any)=>b.condition!=='None')).toHaveLength(2);
  expect(choose.edges.some((e:any)=>e.kind==='Throw'&&e.to===null)).toBe(true);
  expect(choose.edges.some((e:any)=>e.kind==='Return')).toBe(true);
  expect(flow.functions.some((x:any)=>x.name==='Client.Broken')).toBe(false);
  expect(flow.skipped).toBeGreaterThanOrEqual(1);expect(flow.limitations.length).toBeGreaterThan(0);
  expect(flow.possible.map((x:any)=>[x.line,x.kind])).toEqual([[3,'interface'],[6,'virtual']]);
  for(const site of flow.possible){
   expect(site.candidates.map((c:any)=>c.name).sort()).toEqual(['Left.F','Right.F']);
   expect(site.candidates.every((c:any)=>c.file==='Types.cs')).toBe(true);
   expect(site.truncated).toBe(false);
  }
  expect(docs.find((x:any)=>x.file==='Types.cs').flow.possible).toHaveLength(0);
  const meta=JSON.parse(readFileSync(index+'.sha256.json','utf8'));
  expect(meta.diagnostics.calls.accepted).toBe(4);
 }finally{rmSync(dir,{recursive:true,force:true})}
},90000);

it('marks candidate truncation and uses the concrete inherited virtual implementation',()=>{
 const dir=mkdtempSync(join(tmpdir(),'ca-native-cap-'));
 try{
  const index=join(dir,'proof.scip');
  const implementations=Array.from({length:40},(_,i)=>`class C${i}:I {public int Run()=>${i};}`).join('\n');
  writeFileSync(join(dir,'Cap.cs'),`interface I {int Run();}
${implementations}
class Base {public virtual int Get()=>1;}
class Child:Base {}
class Sibling:Base {public override int Get()=>2;}
class Consumer {
 public int Value {get {return 1;} set {if(value<0)throw new System.Exception();}}
 public int Call(I arg)=>arg.Run();
 public int Inherited(Child arg)=>arg.Get();
}`);
  execFileSync(process.execPath,['scripts/roslyn/index.cjs',dir,index,'--native'],{stdio:'pipe',timeout:80000});
  const {flow}=JSON.parse(readFileSync(index+'.native.json','utf8')).documents[0];
  expect(flow.truncated).toBe(true);expect(flow.limitations).toContain('candidate budget');
  expect(flow.possible[0].truncated).toBe(true);expect(flow.possible[0].candidates).toHaveLength(32);
  expect(flow.possible[1].candidates.map((c:any)=>c.name)).toEqual(['Base.Get']);
  expect(flow.functions.filter((x:any)=>x.name.endsWith('_Value'))).toHaveLength(2);
 }finally{rmSync(dir,{recursive:true,force:true})}
},90000);
