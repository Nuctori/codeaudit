import {execFileSync,spawnSync} from 'node:child_process';
import {copyFileSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {it,expect} from 'vitest';

it('keeps an explicit assembly graph isolated and emits compiler read/write roles in one SCIP',async()=>{
 const d=mkdtempSync(join(tmpdir(),'ca-compilation-'));
 try{
  const index=join(d,'result.scip'),config=join(d,'config.json');
  const write=(file:string,text:string)=>writeFileSync(join(d,file),text);
  write('Core.cs',`public class Store {
 public int Value; public int Size {get;set;}
 public static void Accept<T>(T x){}
 internal static void Hidden(){}
}`);
  write('Client.cs',`class Client {
 void Run(Store s, dynamic obj, System.Action action) {
  Store.Accept<int>(1);
  s.Value = 2;
  s.Size += s.Value;
  ++s.Value;
  var x = nameof(s.Size);
  action(); obj.Unknown();
  Store.Hidden();
  System.Console.WriteLine(1);
 }
}`);
  write('NoRef.cs','class Other { void Run(){ Store.Accept(2); } }');
  const settings={defines:['DEBUG'],assemblies:[{name:'Client',files:['Client.cs'],projectReferences:['Core']},{name:'Core',files:['Core.cs']},{name:'NoRef',files:['NoRef.cs']}]};
  write('config.json',JSON.stringify(settings));
  execFileSync(process.execPath,['scripts/roslyn/index.cjs',d,index,config],{stdio:'pipe'});
  const meta=JSON.parse(readFileSync(index+'.sha256.json','utf8'));
  const hash=(v:string)=>createHash('sha256').update(v).digest('hex');
  expect(meta.configSha256).toBe(hash(JSON.stringify(settings)));
  expect(meta.fingerprint).toBe(hash(JSON.stringify({sdk:meta.sdk,assemblies:meta.assemblies})));
  expect(meta.diagnostics.calls).toMatchObject({accepted:1,delegate:1,dynamic:1,diagnostic:2,external:1});
  expect(meta.diagnostics.filesWithErrors).toBe(2);
  expect(meta.diagnostics.state).toMatchObject({reads:3,writes:3});
  const report=await require(resolve('dist')).study(d,{scip:index,limit:0});
  expect(report.edges.map((e:any)=>[e.from,e.to])).toEqual([['Client.cs','Core.cs']]);
  const relations=report.ir.relations.filter((r:any)=>r.provider==='scip'&&['READS','WRITES'].includes(r.kind));
  expect(relations.map((r:any)=>[r.kind,r.line])).toEqual([['WRITES',4],['READS',5],['WRITES',5],['READS',5],['READS',6],['WRITES',6]]);
  expect(new Set(relations.map((r:any)=>r.to)).size).toBe(2);
 }finally{rmSync(d,{force:true,recursive:true})}
},90000);

it('rejects ambiguous source ownership, missing paths, dangling names and dependency cycles',()=>{
 const {plan,describe,fingerprint}=require(resolve('scripts/roslyn/config.cjs'));
 const a={name:'A',files:['a.cs']},b={name:'B',files:['b.cs']},files=['a.cs','b.cs'];
 for(const assemblies of [[],[a],[a,{...b,files:files}],[a,{...b,files:['../b.cs']}],[a,{...b,name:'a'}],[a,{...b,projectReferences:['X']}],[{...a,projectReferences:['B']},{...b,projectReferences:['A']}]] )expect(()=>plan({assemblies},files)).toThrow();
 const digest=(assemblies:any[])=>fingerprint('10',describe(plan({assemblies},files)));
 expect(digest([a,b])).toBe(digest([b,a]));
 expect(digest([a,b])).not.toBe(digest([a,{...b,projectReferences:['A']}]));
 expect(digest([a,b])).not.toBe(digest([a,{...b,defines:['NEW']}]));
 const dir=mkdtempSync(join(tmpdir(),'ca-fingerprint-'));
 try{
  const dll=join(dir,'fixture.dll');
  const units=[a,{...b,references:[dll]}];
  writeFileSync(dll,'alpha');const first=digest(units);
  writeFileSync(dll,'bravo');expect(digest(units)).not.toBe(first);
  expect(JSON.stringify(describe(plan({assemblies:units},files)))).not.toContain('fixture.dll');
 }finally{rmSync(dir,{recursive:true,force:true})}
});

it('keeps an existing provider output intact if a later assembly fails fingerprint validation',()=>{
 const root=mkdtempSync(join(tmpdir(),'ca-provider-rollback-'));
 try{
  const opts={cwd:root,encoding:'utf8' as const,timeout:60000};
  const version=Number(execFileSync('dotnet',['--version'],opts).split('.')[0]);
  const write=(name:string,text:string)=>writeFileSync(join(root,name),text);
  const read=(name:string)=>readFileSync(join(root,name),'utf8');
  copyFileSync('scripts/roslyn/Program.cs',join(root,'Program.cs'));
  write('NuGet.Config','<configuration><packageSources><clear/></packageSources></configuration>');
  write('Provider.csproj',`<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net${version}.0</TargetFramework><NuGetAudit>false</NuGetAudit></PropertyGroup><ItemGroup><Reference Include="Microsoft.CodeAnalysis" HintPath="$(MSBuildToolsPath)/Roslyn/bincore/Microsoft.CodeAnalysis.dll"/><Reference Include="Microsoft.CodeAnalysis.CSharp" HintPath="$(MSBuildToolsPath)/Roslyn/bincore/Microsoft.CodeAnalysis.CSharp.dll"/></ItemGroup></Project>`);
  execFileSync('dotnet',['build','Provider.csproj','--configfile','NuGet.Config','-p:ImportDirectoryBuildProps=false','-p:ImportDirectoryBuildTargets=false'],opts);
  const dll=join(root,'bin','Debug',`net${version}.0`,'Provider.dll');
  const unit={name:'A',defines:[],files:['A.cs'],references:[],referenceHashes:[],projectReferences:[]};
  const second={...unit,name:'B',files:['B.cs'],references:[dll],referenceHashes:['0'.repeat(64)]};
  write('A.cs','public class A {}');write('B.cs','public class B {}');
  write('input.json',JSON.stringify({root,units:[unit,second]}));
  write('sites.ndjson','existing');write('diagnostics.json','previous');
  const args=[dll,'input.json','sites.ndjson','diagnostics.json'];
  const failure=spawnSync('dotnet',args,opts);
  expect(failure.stderr).toContain('Metadata changed before compilation');
  expect(read('sites.ndjson')).toBe('existing');expect(read('diagnostics.json')).toBe('previous');
  expect(readdirSync(root).filter(f=>f.endsWith('.tmp'))).toEqual([]);
  second.referenceHashes=[createHash('sha256').update(readFileSync(dll)).digest('hex')];
  write('input.json',JSON.stringify({root,units:[unit,second]}));
  execFileSync('dotnet',args,opts);
  expect(read('sites.ndjson').trim().split('\n').map(line=>JSON.parse(line).file)).toEqual(['A.cs','B.cs']);
  expect(readdirSync(root).filter(f=>f.endsWith('.tmp'))).toEqual([]);
 }finally{rmSync(root,{recursive:true,force:true})}
},90000);
