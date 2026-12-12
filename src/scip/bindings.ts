
import {readFileSync,statSync} from 'node:fs';
import type {RawFileFacts,RawCall,RawChunk} from '../lang/pack';
import type {ScipEdge,SemanticStatus} from '../core/types';
import {chunkKeys} from '../engine/syntax';
import {decodeIndex,toUtf16,type Document,type Index} from './decode';


/** Private witnesses for this in-memory scan, never copied into a report. */
// files covers the entire content-checked Roslyn compilation; verified is the syntax-safe subset.
type Witness={roslyn:boolean;verifyCall(file:string,target:string,symbol:string,range:readonly number[]):boolean;sha256:string;verified:ReadonlyMap<string,string>;files:ReadonlyMap<string,string>;names:ReadonlyMap<string,string|null>};
const witnesses=new WeakMap<SemanticStatus,Witness>();
export function scanWitness(status:SemanticStatus){return witnesses.get(status)}

// A producer can retain a hash manifest alongside indexes with Document.text omitted.
// Only compare keys against paths discovered by the scanner. Never open paths from the index.
function loadHashes(path:string,indexHash:string):Record<string,string>|undefined {
 const sidecar=path+'.sha256.json';
 try{
  if(statSync(sidecar).size>16*1024*1024)return;
  const data=JSON.parse(readFileSync(sidecar,'utf8'));
  if(data.version===1&&data.files&&typeof data.files==='object'&&!Array.isArray(data.files)&&data.index===indexHash)return data.files;
 }catch{ /* absent or malformed manifest is not proof of freshness */ }
}
export function validator(index:Index,path:string){
 const hashes=index.documents.some(d=>!d.text)?loadHashes(path,index.sha256):undefined;
 const counts=new Map<string,number>();
 for(const d of index.documents)counts.set(d.path,(counts.get(d.path)??0)+1);
 return (doc:Document,source:string,hash:string)=>{
  if(counts.get(doc.path)!==1)return 'unverified';
  const sha=hashes&&Object.hasOwn(hashes,doc.path)?hashes[doc.path]:undefined;
  if(!doc.text&&!sha)return 'unverified';
  return (doc.text?doc.text!==source:sha!==hash)?'stale':'ok';
 };
}
/** Undefined: ambiguous encoding. Null: invalid coordinates. */
export function checkedRange(range:number[],encoding:Document['encoding'],lines:string[]){
 const r=toUtf16(range,encoding==='unknown'?'utf16':encoding,lines);
 if(r&&encoding==='unknown'&&(['utf8','utf32'] as const).some(enc=>toUtf16(range,enc,lines)?.join()!==r.join()))return;
 return r??null;
}
function unique(map:Map<string,string|null>,key:string,id:string){
 if(!map.has(key))map.set(key,id);
 else if(map.get(key)!==id)map.set(key,null);
}
export const position=(file:string,r:readonly number[])=>JSON.stringify([file,...r]);
export async function bindings(path:string|undefined,files:readonly RawFileFacts[],sources:ReadonlyMap<string,string>){
 const semantic:SemanticStatus={mode:'syntax',documents:0,matched:0,stale:0,unverified:0,calls:0,bound:0,warnings:[]};
 for(const f of files)for(const c of f.chunks)for(const call of c.calls)if(!call.prop)semantic.calls++;
 const fallback=(message:string)=>{semantic.warnings.push(message);return {semantic,bind:undefined}};
 if(!path)return fallback('无 SCIP 索引：仅语法分析，不推断调用关系。');
 try{
  const index=await decodeIndex(path);
  semantic.tool=index.tool;semantic.documents=index.documents.length;
  const filesByPath=new Map(files.map(f=>[f.file,f]));
  const validate=validator(index,path),verified=new Map<string,string>();
  // An added extension or partial class can change overload resolution in unchanged callers.
  if(index.tool==='codeaudit-roslyn'){
   const inputs=files.filter(f=>f.file.endsWith('.cs'));
   const paths=new Set(index.documents.map(doc=>doc.path));
   const sameFiles=paths.size===index.documents.length&&paths.size===inputs.length&&
    inputs.every(f=>paths.has(f.file));
   const current=sameFiles&&index.documents.every(doc=>{
    const f=filesByPath.get(doc.path),text=sources.get(doc.path);
    return f!==undefined&&text!==undefined&&validate(doc,text,f.contentHash)==='ok';
   });
   if(!current){
    semantic.unverified=index.documents.length;
    return fallback('Roslyn 编译单元文件集合或内容已变化，整份索引停用，请重新生成。');
   }
   semantic.warnings.push('Roslyn 提供静态源码证据；依赖、条件符号或 SDK 变化后须重新生成。不包含完整工程引用与运行时派发。');
  }
  const targets=new Map<string,string|null>(),refs=new Map<string,string|null>(),names=new Map<string,string|null>();
  const definitions=new Map<string,string|null>();
  for(const doc of index.documents){
   const f=filesByPath.get(doc.path),source=sources.get(doc.path);
   if(!f||source===undefined||f.parseError){semantic.unverified++;continue}
   const status=validate(doc,source,f.contentHash);
   if(status!=='ok'){semantic[status]++;continue}
   verified.set(f.file,f.contentHash);
   semantic.matched++;
   semantic.verifiedCalls=(semantic.verifiedCalls??0)+f.chunks.reduce((n,c)=>n+c.calls.filter(a=>!a.prop).length,0);
   const lines=source.split(/\r?\n/), keys=chunkKeys(f);
   f.chunks.forEach((chunk,i)=>{if(chunk.nameRange)unique(names,position(f.file,chunk.nameRange),keys[i]!)});
   for(const occurrence of doc.occurrences){
    const {symbol}=occurrence;
    // Older producers omit PositionEncoding. Accept only if ALL three encodings agree.
    const r=checkedRange(occurrence.range,doc.encoding,lines);
    if(r===undefined)continue;
    const id=JSON.stringify([symbol.startsWith('local ')?doc.path:null,symbol]);
    if(!r||r[0]!==r[2]||r[1]===r[3]){if(occurrence.definition)targets.set(id,null);continue}
    const key=position(f.file,r);
    if(occurrence.definition){
     unique(definitions,key,id);
     const target=names.get(key);
     if(target)unique(targets,id,target);else targets.set(id,null);
    }else unique(refs,key,id);
   }
  }
  if(semantic.stale||semantic.unverified)semantic.warnings.push(`排除 ${semantic.stale} 个过期文档，${semantic.unverified} 个无法核验的文档。`);
  if(!semantic.matched)return fallback('SCIP 未匹配可核验的文档。请确认扫描根与索引根一致，并提供内嵌源码或同次索引的哈希清单。');
  for(const [key,id] of definitions)if(!id){const name=names.get(key);if(name)names.set(key,null)}
  const allowed=new Set([...names.values()].filter(Boolean));
  semantic.mode='scip';
  const inventory=index.tool==='codeaudit-roslyn'
   ?new Map(index.documents.map(d=>[d.path,filesByPath.get(d.path)!.contentHash])):verified;
  const confirmed=new Map<string,{target:string;symbol:string}>();
  function verifyCall(file:string,target:string,symbol:string,range:readonly number[]){
   const original=confirmed.get(position(file,range));
   return !!original&&original.target===target&&original.symbol===symbol;
  }
  witnesses.set(semantic,{roslyn:index.tool==='codeaudit-roslyn',sha256:index.sha256,files:inventory,verified,names,verifyCall});
  function bind(file:string,_chunk:RawChunk,call:RawCall):ScipEdge|undefined {
   if(call.prop||!call.callRange)return;
   const key=position(file,call.callRange),id=refs.get(key);
   if(!id||definitions.has(key))return;
   const target=targets.get(id);if(!target||!allowed.has(target))return;
   semantic.bound++;
   const symbol=JSON.parse(id)[1];
   confirmed.set(key,{target,symbol});
   return {target,symbol,range:call.callRange};
  }
  return {semantic,bind};
 }catch(error){return fallback('SCIP 读取失败，降级为语法分析：'+(error instanceof Error?error.message:'无效索引'))}
}
