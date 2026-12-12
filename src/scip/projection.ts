import {AsyncLocalStorage} from 'node:async_hooks';
import {createHash} from 'node:crypto';
import {readFileSync,statSync} from 'node:fs';
import {readNative} from './native';

const sha=(bytes:Buffer|string)=>createHash('sha256').update(bytes).digest('hex');
type Span=[number,number];
type Scope={inputs:Map<string,{hash:string;ranges:Span[]}>;accepted:Set<string>};
const active=new AsyncLocalStorage<Scope>();
function check(ok:unknown):asserts ok{
 if(!ok)throw Error('条件编译证据不完整或已漂移，请使用同次生成的索引、原生证据与配置');
}
export function prepareProjection(index?:string,native?:string,config?:string){
 check(index&&native&&config);
 const path=index+'.sha256.json';
 for(const p of [path,config]){const stat=statSync(p);check(stat.isFile()&&stat.size<=16*1024*1024)}
 const manifest=readFileSync(path),m=JSON.parse(manifest.toString('utf8'));
 check(m.version===1&&m.configSha256===sha(readFileSync(config))&&m.files&&typeof m.files==='object'&&!Array.isArray(m.files));
 const {documents,digest}=readNative(native,m);
 const inputs:Scope['inputs']=new Map(),accepted=new Set<string>(),remaining=new Set(Object.keys(m.files));
 for(const {file,inactive} of documents){
  check(remaining.delete(file)&&Array.isArray(inactive));
  if(!inactive.length)continue;
  let last=0;
  for(const r of inactive){
   check(Array.isArray(r)&&r.length===2&&r.every(Number.isSafeInteger)&&r[0]>=last&&r[1]>r[0]);
   last=r[1];
  }
  inputs.set(file,{hash:m.files[file],ranges:inactive});
 }
 check(!remaining.size);
 return {
  run:<T>(fn:()=>T)=>active.run({inputs,accepted},fn),
  verify:(current?:string)=>{
   check(current===digest&&sha(readFileSync(path))===sha(manifest)&&sha(readFileSync(config))===m.configSha256);
   return {files:[...accepted].sort(),eligible:inputs.size};
  }
 };
}
/** Only retry failed parses. Keep original UTF-16 offsets, CRLF and file hashes. */
export function projectionFor(file:string,source:string){
 const scope=active.getStore(),row=scope?.inputs.get(file);
 if(!scope||!row)return;
 check(sha(source)===row.hash);
 const parts:string[]=[];let pos=0;
 for(const [start,end] of row.ranges){
  check(end<=source.length);
  parts.push(source.slice(pos,start),source.slice(start,end).replace(/[^\r\n]/g,' '));
  pos=end;
 }
 parts.push(source.slice(pos));
 return {text:parts.join(''),accept:()=>scope.accepted.add(file)};
}
