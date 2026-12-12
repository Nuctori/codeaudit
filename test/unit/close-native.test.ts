import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {expect,it} from 'vitest';

function run(files:Record<string,string>,references:Record<string,string[]>){
 const root=mkdtempSync(join(tmpdir(),'ca-native-close-'));
 try{
  const index=join(root,'graph.scip'),config=join(root,'config.json');
  const assemblies=Object.keys(files).map(name=>{
   writeFileSync(join(root,name+'.cs'),files[name]!);
   return {name,files:[name+'.cs'],projectReferences:references[name]??[]};
  });
  writeFileSync(config,JSON.stringify({assemblies}));
  execFileSync(process.execPath,['scripts/roslyn/index.cjs',root,index,config,'--native'],{stdio:'pipe',timeout:80000});
  return JSON.parse(readFileSync(index+'.native.json','utf8')).documents;
 }finally{rmSync(root,{recursive:true,force:true})}
}

it('separates property and indexer bodies, initializers, nested functions and anonymous delegates',()=>{
 const [{flow}]=run({Features:`using System;
class Features {
 int X = 3, Y = 4;
 public int Value {get;} = 8;
 bool Positive => Value > 0;
 int this[bool first] => first ? X : Y;
 public int Run(int x) {
   int Local(int y) { Func<int,int> nested = z => z+1; return nested(y); }
   Func<int,int> transform = delegate(int n) { return n<0 ? -n : n; };
   return Local(transform(x));
 }
 Func<int,int> Factory {get;} = x => x*2;
 public int Missing => NoSuchSymbol;
 public string Secret => "LITERAL_NEVER_EMITTED";
}`},{});
 expect(flow.functions.map((f:any)=>[f.line,f.role]).sort()).toEqual([
  [3,'initializer'],[3,'initializer'],[4,'initializer'],[5,'property'],[6,'property'],[7,'method'],
  [8,'local'],[8,'lambda'],[9,'lambda'],[12,'initializer'],[12,'lambda'],[14,'property']
 ].sort());
 expect(flow.skipped).toBe(1);expect(flow.truncated).toBe(false);
 expect(flow.functions.find((f:any)=>f.line===6).blocks.some((b:any)=>b.condition!=='None')).toBe(true);
 expect(flow.functions.every((f:any)=>f.blocks.filter((b:any)=>b.kind==='Entry').length===1)).toBe(true);
 expect(JSON.stringify(flow)).not.toContain('LITERAL_NEVER_EMITTED');
},90000);

it('dispatches through direct source references without importing sibling, transitive, or DLL types',()=>{
 const docs=run({
  Contracts:'public interface I { int F(); } public class B:I { public virtual int F()=>1; }',
  Plugin:'public sealed class Plugin:B { public override int F()=>2; }',
  Hidden:'public sealed class Hidden:B { public override int F()=>3; }',
  Bridge:'public class Bridge { public int Use(Hidden x)=>x.F(); }',
  App:`public class App:B {
 public override int F()=>4;
 public int Run(I x)=>x.F();
 public int Call(B x)=>x.F();
 public string Render(object o)=>o.ToString();
}`
 },{Plugin:['Contracts'],Hidden:['Contracts'],Bridge:['Hidden','Contracts'],App:['Contracts','Plugin','Bridge']});
 const flow=docs.find((d:any)=>d.file==='App.cs').flow;
 expect(flow.possible.map((s:any)=>s.line)).toEqual([3,4]);
 for(const site of flow.possible)expect(site.candidates.map((c:any)=>c.name).sort()).toEqual(['App.F','B.F','Plugin.F']);
 expect(flow.limitations).toContain('dispatch outside source references');
},90000);
