#!/usr/bin/env node
'use strict';
const fs=require('node:fs'),path=require('node:path');
const {createHash}=require('node:crypto');
const {discoverFiles}=require('../../dist/engine/scan');
const {defaultPacks}=require('../../dist');
const {publish}=require('../../dist/lab/publish');
const {plan}=require('../roslyn/config.cjs');
const csproj=require('./csproj.cjs'),unity=require('./unity.cjs');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const digest=map=>sha(JSON.stringify([...map].sort(([a],[b])=>a<b?-1:a>b?1:0)));
const json=value=>JSON.stringify(value,null,2)+'\n';
const extensions=['.csproj','.asmdef','.asmref','.meta','.dll','.props','.targets'];
function scanInventory(root){
 const names=[...discoverFiles(root,[...defaultPacks,{extensions}]).keys()];
 return new Set(names.filter(f=>f.endsWith('.cs')||/\.(?:csproj|asmdef|asmref|asmdef\.meta|props|targets|dll)$/.test(f)).sort());
}
function local(value){
 if(!value||/^[/\\]{2}/.test(value)||value.replace(/^[A-Za-z]:[/\\]/,'').includes(':'))throw Error('Expected local filesystem paths');
 return path.resolve(value);
}
function inspect(root,requested){
 const report={schema:'codeaudit-context/1',ok:false,mode:requested??null,gaps:[],limits:['Scanner-discovered .cs files <=10 MiB only; no script execution, restore, MSBuild, generators, Unity imports or platform inference.','Snapshot only. Review gaps, SDK, defines, references and generated sources before indexing.']};
 const sources=new Map(),metadata=new Map(),seen=new Set();
 function warn(code,file){const key=JSON.stringify([code,file]);if(!seen.has(key)){seen.add(key);report.gaps.push({code,file})}}
 let config;
 try{
  const inventory=scanInventory(root);
  const projects=[],defs=[],files=new Set();
  const absolute=file=>{
   const location=path.join(root,file),real=fs.realpathSync.native(location);
   if(path.relative(root,real).split(path.sep).join('/')!==file||!fs.lstatSync(location).isFile())throw Error('non-regular-file');
   return location;
  };
  const load=(file,limit)=>{
   const location=absolute(file);
   if(fs.statSync(location).size>limit)throw Error('input-too-large');
   const bytes=fs.readFileSync(location);if(bytes.length>limit)throw Error('input-too-large');return bytes;
  };
  for(const f of inventory){
   if(f.endsWith('.cs')){
    if(fs.statSync(absolute(f)).size>10485760){warn('scanner-size-limit',f);continue}
    files.add(f);sources.set(f,sha(load(f,10485760)));
   }else if(/\.(?:csproj|asmdef|asmref|asmdef\.meta|props|targets)$/.test(f)){
    metadata.set(f,sha(load(f,4*1024*1024)));
    if(f.endsWith('.csproj'))projects.push(f);
    if(f.endsWith('.asmdef'))defs.push(f);
    if(/\.(?:props|targets)$/.test(f))warn('ignored-build-extension',f);
   }
  }
  if(!files.size)throw Error('no-csharp-inputs');
  if(!requested&&projects.length&&defs.length)throw Error('mixed-projects-select-mode');
  const mode=requested??(defs.length?'unity':'csproj');report.mode=mode;
  if(mode==='csproj'&&!projects.length||mode==='unity'&&!defs.length)throw Error('missing-project-context');
  if(projects.length&&defs.length)warn('unused-project-family',mode==='unity'?'csproj':'unity');
  const context={files,inventory,warn,
   read(file){
    const bytes=load(file,4*1024*1024);if(metadata.get(file)!==sha(bytes))throw Error('metadata-changed');
    try{return new TextDecoder('utf8',{fatal:true}).decode(bytes)}catch{throw Error('unsupported-text-encoding')}
   },
   dll(file){
    // Never probe paths taken from target XML/JSON. The inventory is authoritative.
    if(!file||!inventory.has(file)||!file.endsWith('.dll'))return;
    if(!metadata.has(file))metadata.set(file,sha(load(file,128*1024*1024)));
    return absolute(file);
   }
  };
  const assemblies=mode==='unity'?unity(defs,context):csproj(projects,context);
  const units=plan({assemblies},[...files]);
  const after=scanInventory(root);
  if(after.size!==inventory.size||[...inventory].some(f=>!after.has(f)))throw Error('inventory-changed');
  for(const f of inventory){
   if(f.endsWith('.cs')){
    if(sources.has(f)?sources.get(f)!==sha(load(f,10485760)):fs.statSync(absolute(f)).size<=10485760)throw Error('source-changed');
   }else if(metadata.has(f)&&metadata.get(f)!==sha(load(f,f.endsWith('.dll')?128*1024*1024:4*1024*1024)))throw Error('metadata-changed');
  }
  config=json({assemblies:units});
  report.assemblies=units.map(unit=>({name:unit.name,files:unit.files.length,projectReferences:unit.projectReferences,metadataReferences:unit.references.length}));
  report.configSha256=sha(config);report.ok=true;
 }catch(error){
  const code=/^[a-z][a-z-]+$/.test(error.message)?error.message:'invalid-or-ambiguous-context';
  report.failure=code;if(error.code)report.ioCode=error.code;
 }
 report.files=sources.size;report.sourceFingerprint=digest(sources);report.projectFingerprint=digest(metadata);
 report.metadataFiles=Object.fromEntries(metadata);
 return {report,config};
}
// Generated artifacts are compared to a fresh projection; never follow any path
// from a supplied manifest or configuration. Recheck both files after sampling.
function verifyContext(source,configPath,gapsPath){
 const root=fs.realpathSync.native(local(source));
 const read=file=>{
  const p=local(file),before=fs.lstatSync(p,{bigint:true});
  if(!before.isFile()||before.ino===0n||before.size>16n*1024n*1024n)throw Error('context-invalid-artifact');
  // Windows Node lacks O_NOFOLLOW. Pin the original regular file by device and
  // 64-bit file ID, checking the descriptor and directory entry before any I/O.
  const flags=fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW??0)|(fs.constants.O_NONBLOCK??0);
  const fd=fs.openSync(p,flags);
  try{
   const check=stat=>{
    if(!stat.isFile()||stat.dev!==before.dev||stat.ino!==before.ino||stat.size!==before.size||
       stat.mtimeNs!==before.mtimeNs||stat.ctimeNs!==before.ctimeNs)throw Error('context-artifact-changed');
   };
   const opened=fs.fstatSync(fd,{bigint:true});
   check(opened);check(fs.lstatSync(p,{bigint:true}));
   const bytes=Buffer.alloc(Number(opened.size));
   for(let offset=0;offset<bytes.length;){
    const n=fs.readSync(fd,bytes,offset,bytes.length-offset,offset);
    if(!n)throw Error('context-artifact-changed');
    offset+=n;
   }
   check(fs.fstatSync(fd,{bigint:true}));check(fs.lstatSync(p,{bigint:true}));
   return bytes;
  }finally{fs.closeSync(fd)}
 };
 const config=read(configPath),gaps=read(gapsPath);
 let prior;
 try{prior=JSON.parse(gaps.toString('utf8'))}catch{throw Error('context-invalid-report')}
 if(prior?.schema!=='codeaudit-context/1'||prior.ok!==true||!['csproj','unity'].includes(prior.mode))throw Error('context-invalid-report');
 if(prior.configSha256!==sha(config))throw Error('context-configuration-changed');
 const {report,config:current}=inspect(root,prior.mode);
 if(!report.ok)throw Error('context-projection-failed: '+report.failure);
 if(report.sourceFingerprint!==prior.sourceFingerprint)throw Error('context-source-changed');
 if(report.projectFingerprint!==prior.projectFingerprint)throw Error('context-project-changed');
 if(!config.equals(Buffer.from(current))||!gaps.equals(Buffer.from(json(report))))throw Error('context-projection-changed');
 if(!config.equals(read(configPath))||!gaps.equals(read(gapsPath)))throw Error('context-artifact-changed');
 const {mode,files,sourceFingerprint,projectFingerprint,configSha256}=report;
 return {mode,files,assemblies:report.assemblies.length,gaps:report.gaps.length,sourceFingerprint,projectFingerprint,configSha256};
}
function main(){
 const argv=process.argv.slice(2);
 if(argv[0]==='--verify'){
  if(argv.length!==4)throw Error('Usage: node scripts/context/index.cjs --verify <root> <config.json> <gaps.json>');
  try{console.log(JSON.stringify(verifyContext(...argv.slice(1))))}
  catch(e){console.error(e.code?'context-io-error: '+e.code:e.message);process.exitCode=1}
  return;
 }
 const [source,target,gaps,flag,mode,...extra]=argv;
 if(!source||!target||!gaps||extra.length||flag!==undefined&&(flag!=='--mode'||!['csproj','unity'].includes(mode)))
  throw Error('Usage: node scripts/context/index.cjs <root> <new-config.json> <new-gaps.json> [--mode csproj|unity]');
 const root=fs.realpathSync.native(local(source));
 const outputs=[target,gaps].map(f=>{
  const out=local(f),dest=path.join(fs.realpathSync.native(path.dirname(out)),path.basename(out));
  const rel=path.relative(root,dest);
  if(!/\.json$/i.test(dest)||(!path.isAbsolute(rel)&&rel.split(path.sep)[0]!=='..')||fs.lstatSync(dest,{throwIfNoEntry:false}))throw Error('Expected new .json files outside source root');
  return dest;
 });
 if(outputs[0].toLowerCase()===outputs[1].toLowerCase())throw Error('Output paths overlap');
 const {report,config}=inspect(root,mode);
 const artifacts=[{path:outputs[1],text:json(report)}];
 if(report.ok)artifacts.unshift({path:outputs[0],text:config});
 publish(artifacts);
 if(!report.ok){console.error(report.failure);process.exitCode=1;return}
 console.log(`${report.mode}: ${report.files} files, ${report.assemblies.length} assemblies, ${report.gaps.length} gaps`);
}
module.exports={verifyContext};
if(require.main===module){try{main()}catch(e){console.error(e.message);process.exitCode=2}}
