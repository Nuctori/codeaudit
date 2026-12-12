import {isBuiltin} from 'node:module';
import {classifyUsage, type EffectTableUsage} from '../core/effectUsage';
import {chunkId} from '../core/hash';
import {stateClassifier} from '../core/stateScope';
import {UNKNOWN_TARGET, type Chunk, type Effect, type ScipEdge} from '../core/types';
import {UNRESOLVED_TARGET, type LangPack, type RawCall, type RawChunk, type RawFileFacts, type RawImport} from '../lang/pack';

type Bound = (file:string,chunk:RawChunk,call:RawCall)=>ScipEdge|undefined;
type Site = Chunk['unknownCalls'][number];
type Decision = Effect|'pure'|undefined;
type RecordUse = (slot:string,decision:Decision)=>Decision;

function identity(file:string,chunk:RawChunk):string {
 return chunk.name==='<module>' ? `module@${file}` : chunkId(chunk.normText);
}

/** The definition index and output must agree even for identical bodies in the same file. */
export function chunkKeys(file:RawFileFacts):string[] {
 const occurrences=new Map<string,number>();
 return file.chunks.map(chunk=>{
  const id=identity(file.file,chunk);
  const n=(occurrences.get(id)??0)+1;
  occurrences.set(id,n);
  return `${file.file}::${id}${n===1?'':'#'+n}`;
 });
}

function own<T>(table:Readonly<Record<string,T>>|undefined,key:string):T|undefined {
 return table && Object.hasOwn(table,key) ? table[key] : undefined;
}

/** A rule describes a direct effect only. It never identifies a project symbol. */
function tableRule(rule:Effect|readonly string[]|undefined,member:string,allowPure:boolean):Decision {
 if(typeof rule==='string')return rule;
 if(rule){
  let part=member;
  while(part){
   for(const spec of rule){
    const [key,effect='io']=spec.split(':');
    if(key!==part)continue;
    if(effect==='p')return part===member?'pure':undefined;
    return effect as Effect;
   }
   const dot=part.lastIndexOf('.');
   if(dot<0)break;
   part=part.slice(0,dot);
  }
 }
 return allowPure?'pure':undefined;
}

function moduleRule(pack:LangPack,imp:RawImport,call:RawCall,record:RecordUse):Decision {
 let name=imp.module;
 if(name.startsWith('.')||name.startsWith('/'))return undefined;
 for(const prefix of pack.stripModulePrefixes??[])if(name.startsWith(prefix))name=name.slice(prefix.length);
 // Bound to the declared framework namespace, not the alias spelling.
 if(pack.name==='csharp' && imp.imported===null && call.obj!==null){
  const known=/^(?:System(?:\.IO)?|UnityEngine)\.([A-Za-z_]\w*)$/.exec(name);
  if(known){
   const api=known[1]!;
   return record('global:'+api,tableRule(own(pack.impureGlobals,api),call.attr,pack.pureGlobals.has(api)));
  }
 }
 const head=imp.imported==='*'||imp.imported==='default'?'':imp.imported;
 const member=[head,call.obj===null?'':call.attr].filter(Boolean).join('.');
 return record('module:'+name,tableRule(own(pack.impureModules,name),member,pack.pureModules.has(name)));
}

/** A framework boundary explicitly includes parameter receivers such as ctx.service.*. */
function frameworkIo(pack:LangPack,obj:string,attr:string):boolean {
 const [head,member]=attr.split('.');
 if(member&&own(pack.frameworkAttrPrefix,head!)?.includes(member))return true;
 return !!own(pack.frameworkIo,obj)?.some(prefix=>attr===prefix||attr.startsWith(prefix+'.'));
}

function directRule(pack:LangPack,call:RawCall,record:RecordUse):Decision {
 const {obj,attr,receiver,ctor}=call;
 if(receiver!==null){
  const method=own(own(pack.builtinTypeEffects,receiver),attr);
  return method==='pure'?'pure':undefined;
 }
 if(ctor){
  const rule=own(pack.impureGlobals,ctor);
  if(typeof rule==='string')return record('global:'+ctor,rule);
  if(pack.pureCtor?.has(ctor))return 'pure';
 }
 if(attr===UNRESOLVED_TARGET)return undefined;
 if(obj===null){
  if(call.prop)return undefined;
  return record('builtin:'+attr,own(pack.impureBuiltins,attr)??(pack.pureBuiltins.has(attr)?'pure':undefined));
 }
 const [head,member]=attr.split('.');
 const framework=own(own(pack.frameworkPure,obj),head!);
 if(framework){
  const rule=typeof framework==='string'?framework:member?own(framework,member):undefined;
  return record(`pure:${obj}.${head}`,rule==='pure'?'pure':undefined);
 }
 return record('global:'+obj,tableRule(own(pack.impureGlobals,obj),attr,pack.pureGlobals.has(obj)));
}

/** Local shadowing can veto a builtin match, never supply an edge. */
function context(file:RawFileFacts,pack:LangPack,record:RecordUse){
 const imports=new Map<string,RawImport|null>();
 for(const imp of file.imports){
  if('reexport' in imp && imp.reexport)continue;
  imports.set(imp.local,imports.has(imp.local)?null:imp);
 }
 const names=new Set(file.chunks.map(c=>c.name));
 for(const c of file.chunks)if(c.kind==='module')for(const name of c.assigned)names.add(name);
 const classify=stateClassifier(file);
 return (raw:RawChunk,id:string,key:string,bound?:Bound):Chunk=>{
  const direct=new Set<Effect>(),calls=new Set<string>(),scipEdges:ScipEdge[]=[],unknownCalls:Site[]=[];
  const writes=new Set(raw.stateWrites);
  const shadowed=new Set([...raw.params,...raw.assigned]);
  const members=own(file.memberNames,raw.ownerClass??raw.name);
  for(const call of raw.calls){
   // A bare local slot read is not an invocation. Do not suppress potential getters.
   if(call.prop && call.obj===null && raw.kind==='function' &&
      (raw.declared?.includes(call.attr)||raw.params.includes(call.attr)) && !members?.includes(call.attr))continue;
   const edge=call.prop?undefined:bound?.(file.file,raw,call);
   if(edge){calls.add(edge.target);scipEdges.push(edge);continue}
   const {obj,attr,receiver}=call;
   const root=obj??call.ctor??attr;
   const imp=imports.get(root);
   const local=shadowed.has(root)||names.has(root);
   const type=own(raw.paramTypes,root);
   if(obj && type && raw.params.includes(root) && own(pack.builtinMutators,type)?.has(attr))writes.add(root);
   let result:Decision;
   if(receiver!==null)result=directRule(pack,call,record);
   else if(obj && frameworkIo(pack,obj,attr))result='io';
   else if(!local && imp)result=moduleRule(pack,imp,call,record);
   else if(!local && imp===undefined)result=directRule(pack,call,record);
   if(result && result!=='pure')direct.add(result);
   const callback=pack.hofAlwaysArgs.has(attr)||pack.hofCallsArgs.has(attr)&&call.argFns.length>0;
   if(result&&!callback)continue;
   const self=obj!==null&&pack.selfNames.includes(obj);
   const origin=attr===UNRESOLVED_TARGET?'dynamic':local||self?'local':imp?.module.startsWith('.')?'project':
    receiver!==null||imp&&['javascript','typescript','tsx'].includes(pack.name)&&isBuiltin(imp.module)?'standard':imp?'external':'unclassified';
   const category=receiver!==null?'literal:'+receiver:obj===null?'bare':self?'self':own(pack.frameworkIo,obj)?'frame:'+obj:'variable';
   calls.add(UNKNOWN_TARGET);
   unknownCalls.push({attr,obj,root:category,origin});
  }
  if(writes.size)direct.add('state');
  return {id,key,file:file.file,name:raw.ownerClass?`${raw.ownerClass}.${raw.name}`:raw.name,
   line:raw.line,endLine:raw.endLine,nesting:raw.nesting,complexity:raw.complexity,kind:raw.kind,
   calls,direct,scipEdges,unknownCalls,unknownSites:unknownCalls.length,
   thrownTypes:raw.thrownTypes,catches:raw.catches,stateReads:raw.stateReads,stateWrites:[...writes],stateScopes:classify(raw,writes)};
 };
}

/** Pure syntax projection: only the supplied semantic provider can issue a CALLS edge. */
export function syntaxChunks(facts:readonly RawFileFacts[],packsByName:ReadonlyMap<string,LangPack>,bound?:Bound):{chunks:Chunk[];effectTableUsage:EffectTableUsage[]}{
 const hits=new Map<string,number>(),misses=new Map<string,number>(),chunks:Chunk[]=[];
 for(const file of facts){
  const pack=packsByName.get(file.lang);
  if(!pack)throw new Error(`No language pack for ${file.lang}: ${file.file}`);
  const project=context(file,pack,(slot,result)=>{
   const counts=result?hits:misses;
   const key=file.lang+'\0'+slot;
   counts.set(key,(counts.get(key)??0)+1);
   return result;
  });
  const keys=chunkKeys(file);
  file.chunks.forEach((raw,i)=>chunks.push(project(raw,identity(file.file,raw),keys[i]!,bound)));
 }
 return {chunks,effectTableUsage:classifyUsage(packsByName,hits,misses)};
}
