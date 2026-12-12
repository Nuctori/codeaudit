import {afterEach,expect,it} from 'vitest';
import {spawnSync} from 'node:child_process';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {createHash} from 'node:crypto';

const dirs:string[]=[];
afterEach(()=>{for(const dir of dirs.splice(0))rmSync(dir,{recursive:true,force:true})});
function fixture(){
 const dir=mkdtempSync(join(tmpdir(),'ca-context-'));dirs.push(dir);
 const root=join(dir,'src');mkdirSync(root);
 function put(name:string,text:string){const file=join(root,name);mkdirSync(dirname(file),{recursive:true});writeFileSync(file,text)}
 function run(prefix='out',...flags:string[]){
  const config=join(dir,prefix+'.json'),report=join(dir,prefix+'-gaps.json');
  const result=spawnSync(process.execPath,[resolve('scripts/context/index.cjs'),root,config,report,...flags],{cwd:dir,encoding:'utf8',timeout:12000});
  expect(result.error).toBeUndefined();
  const read=(file:string)=>existsSync(file)?JSON.parse(readFileSync(file,'utf8')):undefined;
  return {config,settings:read(config),gaps:read(report),status:result.status,stderr:result.stderr};
 }
 return {put,run,root,dir};
}
const project=(xml:string)=>`<Project Sdk="Microsoft.NET.Sdk">${xml}</Project>`;
it('discovers SDK boundaries, explicit items, references and stable fingerprints without invoking targets',()=>{
 const {put,run,dir,root}=fixture();
 put('Core/Core.csproj',project(`<PropertyGroup><AssemblyName>Game.Core</AssemblyName></PropertyGroup><Target Name="Trap"><Exec Command="echo BAD &gt; ${join(dir,'trap')}" /></Target>`));
 put('Core/A.cs','public class A { public static int F()=>1; }');
 put('App/App.csproj',project(`<PropertyGroup><EnableDefaultCompileItems>false</EnableDefaultCompileItems><DefineConstants>DEBUG;CLIENT</DefineConstants></PropertyGroup><ItemGroup><Compile Include="*.cs"/><ProjectReference Include="..\\Core\\Core.csproj"/><PackageReference Include="Ignored"/></ItemGroup>`));
 put('App/B.cs','class B { int M()=>A.F(); }');put('Core/obj/skip.cs','bad');
 const r=run();expect(r.status,r.stderr).toBe(0);expect(existsSync(join(dir,'trap'))).toBe(false);
 expect(r.settings.assemblies).toMatchObject([{name:'Game.Core',files:['Core/A.cs']},{name:'App',files:['App/B.cs'],defines:['CLIENT','DEBUG'],projectReferences:['Game.Core']}]);
 expect(r.gaps.gaps.length).toBeGreaterThan(0);expect(JSON.stringify(r.gaps)).not.toContain(dir);
 expect(r.gaps.configSha256).toBe(createHash('sha256').update(readFileSync(r.config)).digest('hex'));
 expect(run('again').gaps).toEqual(r.gaps);
 const check=spawnSync(process.execPath,[resolve('scripts/roslyn/index.cjs'),root,join(dir,'test.scip'),r.config],{encoding:'utf8',timeout:70000});
 expect(check.status,check.stderr).toBe(0);
 put('App/B.cs','class B {}');expect(run('edited').gaps.sourceFingerprint).not.toBe(r.gaps.sourceFingerprint);
 put('Core/Core.csproj',project('<PropertyGroup><AssemblyName>Other</AssemblyName></PropertyGroup>'));
 expect(run('broken').gaps.projectFingerprint).not.toBe(r.gaps.projectFingerprint);
},90000);
it('resolves Unity GUID and asmref ownership, tracks missing DLLs and prevents mixed mode guessing',()=>{
 const {put,run}=fixture();const guid='ab'.repeat(16);
 put('A/X.asmdef',JSON.stringify({name:'X',noEngineReferences:true}));put('A/X.asmdef.meta',`guid: ${guid}\n`);
 put('A/X.cs','class X{}');put('A/UI/U.asmdef',JSON.stringify({name:'U',references:['GUID:'+guid],precompiledReferences:['Unknown.dll']}));put('A/UI/U.cs','class U{}');
 put('Ext/Extra.asmref',JSON.stringify({reference:'X'}));put('Ext/More.cs','class M{}');
 const r=run();expect(r.status,r.stderr).toBe(0);expect(r.settings.assemblies).toMatchObject([{name:'X',files:['A/X.cs','Ext/More.cs']},{name:'U',files:['A/UI/U.cs'],projectReferences:['X']}]);
 expect(r.gaps.gaps.some((x:any)=>x.code==='unresolved-dll')).toBe(true);
 put('X.csproj',project(''));expect(run('mixed').status).toBe(1);
 expect(run('chosen','--mode','unity').settings).toEqual(r.settings);
});
it.each([
 ['shared',{'X.csproj':project(''),'Y.csproj':project('')}],
 ['escape',{'X.csproj':project('<ItemGroup><Compile Include="../outside.cs"/></ItemGroup>')}],
 ['unsupported',{'X.csproj':project('<ItemGroup Condition="some"><Compile Remove="A.cs"/></ItemGroup>')}],
 ['xml',{'X.csproj':'<!DOCTYPE a SYSTEM "http://example.invalid/"><Project />'}],
 ['guid',{'X.asmdef':'{"name":"X"}','B/Y.asmdef':'{"name":"Y"}','X.asmdef.meta':'guid: '+ 'a'.repeat(32),'B/Y.asmdef.meta':'guid: '+ 'a'.repeat(32)}],
 ['duplicates',{'X.asmdef':'{"name":"X","name":"Y"}'}],
 ['cycle',{'X.asmdef':'{"name":"X","references":["Y"]}','B/Y.asmdef':'{"name":"Y","references":["X"]}','B/B.cs':'class B{}'}],
 ['orphan',{'B/X.asmdef':'{"name":"X"}'}],
] as const)('rejects unsafe or ambiguous ownership: %s',(_,metadata)=>{
 const {put,run}=fixture();put('A.cs','class A{}');for(const [file,text] of Object.entries(metadata))put(file,text);
 const r=run();expect(r.status,r.stderr).toBe(1);expect(r.settings).toBeUndefined();expect(r.gaps.ok).toBe(false);
});
