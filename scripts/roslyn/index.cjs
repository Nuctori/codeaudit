#!/usr/bin/env node
'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFileSync}=require('node:child_process');
const {createHash}=require('node:crypto');
const {create,toBinary}=require('@bufbuild/protobuf');
const {discoverFiles}=require('../../dist/engine/scan');
const {defaultPacks}=require('../../dist');
const sha=b=>createHash('sha256').update(b).digest('hex');
const {plan,describe,fingerprint}=require('./config.cjs');
const argv=process.argv.slice(2),native=argv.includes('--native');
if(native)argv.splice(argv.indexOf('--native'),1);
const at=argv.indexOf('--context'),context=at<0?null:argv.splice(at,2)[1];
const [source,target,config,...extra]=argv;
async function main(){
 if(!source||!target||extra.length||argv.some(x=>x.startsWith('--'))||(at>=0&&(!context||!config))||!target.endsWith('.scip'))throw Error('Usage: node scripts/roslyn/index.cjs <one-source-root> <new.scip> [config.json] [--native] [--context gaps.json]');
 const root=fs.realpathSync(source),out=path.resolve(target),manifest=out+'.sha256.json';
 if(fs.existsSync(out)||fs.existsSync(manifest)||(native&&fs.existsSync(out+'.native.json')))throw Error('Output or manifest already exists');
 const verify=()=>context?require('../context/index.cjs').verifyContext(root,config,context):undefined;
  const checked=verify();
  const configBytes=config?fs.readFileSync(config):null;
 const settings=configBytes?JSON.parse(configBytes.toString('utf8')):{};
 const files=[...discoverFiles(root,defaultPacks).keys()].filter(f=>f.endsWith('.cs')&&fs.statSync(path.join(root,f)).size<=10485760).sort();
 if(!files.length)throw Error('No C# inputs');
 const units=plan(settings,files),assemblies=describe(units);
 const {defines=[],references=[]}=settings;
 const ordered=units.flatMap(x=>x.files);
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ca-compiler-'));
 try{
  const write=(name,data)=>fs.writeFileSync(path.join(dir,name),data,{flag:'wx'});
  const env={...process.env,DOTNET_CLI_TELEMETRY_OPTOUT:'1',DOTNET_NOLOGO:'1'};
  const sdkOptions={cwd:dir,env,timeout:300000};
  const dotnet=(...args)=>execFileSync('dotnet',args,{...sdkOptions,stdio:'inherit'});
  const sdk=execFileSync('dotnet',['--version'],{...sdkOptions,encoding:'utf8'}).trim();
  const major=Number(sdk.split('.')[0]);if(!Number.isInteger(major)||major<8)throw Error('Requires .NET SDK 8+');
  fs.copyFileSync(path.join(__dirname,'Program.cs'),path.join(dir,'Program.cs'));
  if(native)for(const name of ['NativeFlow.cs','Dependencies.cs'])fs.copyFileSync(path.join(__dirname,name),path.join(dir,name));
  write('NuGet.Config','<configuration><packageSources><clear/></packageSources></configuration>');
  write('Provider.csproj',`<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><OutputType>Exe</OutputType>${native?'<DefineConstants>CODEAUDIT_NATIVE</DefineConstants>':''}<TargetFramework>net${major}.0</TargetFramework><NuGetAudit>false</NuGetAudit></PropertyGroup><ItemGroup><Reference Include="Microsoft.CodeAnalysis" HintPath="$(MSBuildToolsPath)/Roslyn/bincore/Microsoft.CodeAnalysis.dll"/><Reference Include="Microsoft.CodeAnalysis.CSharp" HintPath="$(MSBuildToolsPath)/Roslyn/bincore/Microsoft.CodeAnalysis.CSharp.dll"/></ItemGroup></Project>`);
  const expected=new Map(assemblies.map(u=>[u.name,u.references]));
  write('input.json',JSON.stringify({root,units:units.map(u=>({...u,referenceHashes:expected.get(u.name)}))}));
  dotnet('build','Provider.csproj','--configfile','NuGet.Config','-v:q','-p:ImportDirectoryBuildProps=false','-p:ImportDirectoryBuildTargets=false');
  dotnet(`bin/Debug/net${major}.0/Provider.dll`,'input.json','sites.ndjson','diagnostics.json');
  const diagnostics=JSON.parse(fs.readFileSync(path.join(dir,'diagnostics.json'),'utf8'));
  if(fingerprint(sdk,describe(units))!==fingerprint(sdk,assemblies))throw Error('Metadata references changed during indexing');
  const {IndexSchema,PositionEncoding,SymbolRole,SymbolInformation_Kind}=await import('@scip-code/scip');
  const hashes=Object.create(null),documents=[],nativeDocs=[];
  for(const line of fs.readFileSync(path.join(dir,'sites.ndjson'),'utf8').trimEnd().split('\n')){
   const {file,sha:hash,occurrences,flow,inactive,dependencies}=JSON.parse(line);
   if(native){if(!flow)throw Error('Missing native evidence');nativeDocs.push({file,flow,inactive,dependencies})}
   if(ordered[documents.length]!==file||sha(fs.readFileSync(path.join(root,file)))!==hash)throw Error('Source changed during indexing');
   hashes[file]=hash;
   const symbols=[];
   const entries=occurrences.map(o=>{
    const symbol=`codeaudit-roslyn . . . m${sha(JSON.stringify([o.path,o.offset]))}${o.kind==='Method'?'()':''}.`;
    if(o.definition)symbols.push({symbol,displayName:o.name,kind:SymbolInformation_Kind[o.kind]});
    return {symbol,range:o.range,symbolRoles:o.definition?SymbolRole.Definition:(o.read?SymbolRole.ReadAccess:0)|(o.write?SymbolRole.WriteAccess:0)};
   });
   documents.push({relativePath:file,language:'csharp',positionEncoding:PositionEncoding.UTF16CodeUnitOffsetFromLineStart,occurrences:entries,symbols});
  }
  if(documents.length!==files.length)throw Error('Incomplete compiler output');
  const bytes=toBinary(IndexSchema,create(IndexSchema,{metadata:{toolInfo:{name:'codeaudit-roslyn',version:sdk}},documents}));
  const meta={version:1,index:sha(bytes),files:hashes,defines,sdk,assemblies,diagnostics,configSha256:configBytes?sha(configBytes):null,fingerprint:fingerprint(sdk,assemblies),references:references.map(f=>sha(fs.readFileSync(f)))};
  if(checked){
   if(checked.configSha256!==meta.configSha256||JSON.stringify(checked)!==JSON.stringify(verify()))throw Error('Project context changed during indexing');
   meta.context=checked;
  }
  const outputs=[{path:out,text:bytes}];
  if(native){
   const schema='codeaudit.native/1',producer=sha(JSON.stringify(['Program.cs','NativeFlow.cs','Dependencies.cs'].map(name=>sha(fs.readFileSync(path.join(dir,name))))));
   const text=JSON.stringify({schema,producer,index:meta.index,fingerprint:meta.fingerprint,source:sha(JSON.stringify(hashes)),documents:nativeDocs});
   if(Buffer.byteLength(text)>128*1024*1024)throw Error('Native evidence exceeds 128 MiB; split the compilation');
   meta.native={schema,producer,sha256:sha(text)};
   outputs.push({path:out+'.native.json',text});
  }
  outputs.push({path:manifest,text:JSON.stringify(meta)});
  const {publish}=require('../../dist/lab/publish');
  publish(outputs);
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
}
main().catch(e=>{console.error(e.message);process.exitCode=1});
