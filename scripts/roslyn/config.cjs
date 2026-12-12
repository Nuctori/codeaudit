'use strict';
const fs=require('node:fs'),path=require('node:path');
const {createHash}=require('node:crypto');
const hash=data=>createHash('sha256').update(data).digest('hex');
const byName=(a,b)=>a.name<b.name?-1:a.name>b.name?1:0;
const unique=list=>[...new Set(list)].sort();
const validName=x=>typeof x==='string'&&/^[\p{L}\p{N}_][\p{L}\p{N}_.-]{0,159}$/u.test(x);
const localDll=x=>typeof x==='string'&&path.isAbsolute(x)&&/\.dll$/i.test(x)&&
 !/^[\\/]{2}/.test(x)&&!x.includes('\0')&&
 (process.platform!=='win32'||/^[A-Za-z]:[\\/][^:]+$/.test(x));
function check(ok,message){if(!ok)throw Error(message)}
function keys(value,allowed){
 check(value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).every(k=>allowed.includes(k)),'Unexpected Roslyn configuration keys');
}
function flags({defines=[],references=[]}){
 check(Array.isArray(defines)&&defines.every(x=>typeof x==='string'&&/^[A-Za-z_]\w*$/.test(x)),'Expected preprocessor symbols');
 check(Array.isArray(references)&&references.every(localDll),'Expected absolute local DLL references');
 return {defines,references};
}
// Files must already be the scanner's canonical inventory, not user-supplied globs.
function plan(settings,files){
 keys(settings,['defines','references','assemblies']);
 const common=flags(settings),inputs=new Set(files),names=new Set(),nodes=new Map();
 const {assemblies=[{name:'Snapshot',files}]}=settings;
 check(Array.isArray(assemblies)&&assemblies.length>0&&inputs.size===files.length,'Invalid assembly or source inventory');
 for(const unit of assemblies){
  keys(unit,['name','files','defines','references','projectReferences']);
  const {name,files:owned,projectReferences=[]}=unit;
  check(validName(name)&&!names.has(name.toLowerCase()),'Invalid or duplicate assembly name');
  names.add(name.toLowerCase());
  check(Array.isArray(owned)&&owned.length&&owned.every(f=>typeof f==='string'&&inputs.delete(f)),'Unknown or multiply assigned C# input');
  check(Array.isArray(projectReferences)&&projectReferences.every(validName),'Expected projectReferences array');
  const local=flags(unit);
  nodes.set(name,{name,files:[...owned].sort(),projectReferences:unique(projectReferences),
   defines:unique([...common.defines,...local.defines]),references:unique([...common.references,...local.references])});
 }
 check(inputs.size===0,'Every C# input must have exactly one assembly owner');
 const pending=new Set(),ordered=new Map();
 function visit(name){
  if(ordered.has(name))return;
  check(nodes.has(name),'Unknown assembly dependency: '+name);
  check(!pending.has(name),'Cyclic assembly reference: '+name);
  pending.add(name);
  const unit=nodes.get(name);
  for(const dependency of unit.projectReferences)visit(dependency);
  pending.delete(name);ordered.set(name,unit);
 }
 for(const name of [...nodes.keys()].sort())visit(name);
 return [...ordered.values()];
}
function describe(units){
 const digests=new Map();
 function digest(file){
  if(!digests.has(file)){
   check(fs.statSync(file).isFile(),'Expected a regular metadata reference');
   digests.set(file,hash(fs.readFileSync(file)));
  }
  return digests.get(file);
 }
 return units.map(({name,files,projectReferences,defines,references})=>({name,files,projectReferences,defines,references:references.map(digest).sort()})).sort(byName);
}
const fingerprint=(sdk,assemblies)=>hash(JSON.stringify({sdk,assemblies}));
module.exports={plan,describe,fingerprint};
