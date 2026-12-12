'use strict';
const {posix}=require('node:path');
function object(text){
 let value;
 try{value=JSON.parse(text)}catch{throw Error('invalid-unity-json')}
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('invalid-unity-json');
 // JSON.parse uses last-key-wins. Count raw property tokens as well to reject
 // repeated (including escaped) top-level keys, without interpreting strings.
 let depth=0,count=0;
 for(const [token] of text.matchAll(/"(?:[^"\\]|\\.)*"|[{}\[\]:]/g)){
  if(token==='{'||token==='[')depth++;
  if(token==='}'||token===']')depth--;
  if(token===':'&&depth===1)count++;
 }
 if(count!==Object.keys(value).length)throw Error('duplicate-unity-key');return value;
}
function strings(value){
 if(value===undefined)return [];
 if(!Array.isArray(value)||value.some(x=>typeof x!=='string'||!x))throw Error('invalid-unity-array');
 return value;
}
module.exports=function unity(paths,context){
 const {read,files,inventory,warn,dll}=context;
 const owners=new Map(),units=new Map(),guid=new Map(),requests=new Map(),libraries=new Map();
 for(const p of inventory)if(/\.dll$/i.test(p)){
  const key=posix.basename(p).toLowerCase();libraries.set(key,libraries.has(key)?null:p);
 }
 function boundary(file,unit){
  const dir=posix.dirname(file);
  if(owners.has(dir))throw Error('multiple-unity-boundaries');owners.set(dir,unit);
 }
 function resolve(ref){
  const unit=/^GUID:[0-9a-f]{32}$/i.test(ref)?guid.get(ref.slice(5).toLowerCase()):units.get(ref);
  if(!unit)throw Error('unknown-unity-reference');return unit;
 }
 for(const file of paths){
  const raw=object(read(file));
  if(typeof raw.name!=='string'||units.has(raw.name))throw Error('invalid-unity-name');
  const unit={name:raw.name,files:[],projectReferences:[],defines:[],references:[]};
  units.set(raw.name,unit);boundary(file,unit);requests.set(unit,strings(raw.references));
  if(inventory.has(file+'.meta')){
   const ids=read(file+'.meta').split(/\r?\n/).filter(s=>/^guid:/.test(s));
   const key=ids.length===1&&/^guid:\s*([0-9a-f]{32})\s*$/i.exec(ids[0]);
   if(!key||guid.has(key[1].toLowerCase()))throw Error('ambiguous-unity-guid');
   guid.set(key[1].toLowerCase(),unit);
  }
  if(raw.noEngineReferences!==true)warn('unity-engine-not-loaded',file);
  if(raw.overrideReferences!==true)warn('unity-auto-references-not-loaded',file);
  if(['defineConstraints','includePlatforms','excludePlatforms','versionDefines'].some(k=>raw[k]!==undefined&&(!Array.isArray(raw[k])||raw[k].length)))
   warn('unity-conditions-not-evaluated',file);
  for(const name of strings(raw.precompiledReferences)){
   const key=name.toLowerCase();
   if(libraries.get(key)===null)throw Error('ambiguous-unity-dll');
   const ref=dll(libraries.get(key));if(ref)unit.references.push(ref);else warn('unresolved-dll',file);
  }
 }
 for(const [unit,refs] of requests)unit.projectReferences=refs.map(ref=>resolve(ref).name);
 for(const file of inventory)if(file.endsWith('.asmref')){
  const ref=object(read(file)).reference;
  if(typeof ref!=='string')throw Error('invalid-unity-asmref');boundary(file,resolve(ref));
 }
 for(const file of files){
  let dir=posix.dirname(file);
  while(!owners.has(dir)&&dir!=='.')dir=posix.dirname(dir);
  const unit=owners.get(dir);
  if(!unit)throw Error('missing-unity-owner');unit.files.push(file);
 }
 return [...units.values()];
};
