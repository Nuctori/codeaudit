import {createHash} from 'node:crypto';
import {readFileSync,statSync} from 'node:fs';
import type {SemanticStatus} from '../core/types';
import {nativeEvidence} from './native';
import {scanWitness} from './bindings';

const hash=(v:Buffer|string)=>createHash('sha256').update(v).digest('hex');
type Unit={name:string;files:string[];projectReferences:string[];defines:string[];references:string[]};
const strings=(v:unknown):v is string[]=>Array.isArray(v)&&v.every(x=>typeof x==='string');
const label=(v:unknown)=>typeof v==='string'&&/^[\p{L}\p{N}_+.-]{1,160}$/u.test(v);
function counts(value:unknown,keys:RegExp){
 if(!value||typeof value!=='object'||Array.isArray(value))return {};
 return Object.fromEntries(Object.entries(value).filter(([key,n])=>keys.test(key)&&Number.isSafeInteger(n)&&n>=0)) as Record<string,number>;
}
/** Untrusted sidecars supply only labels/counts. Read dependencies solely via an explicit local config. */
export function projectEvidence(status:SemanticStatus,index:string|undefined,config:string|undefined,edges:readonly {from:string;to:string}[],native?:string,context?:unknown){
 const witness=scanWitness(status);
 if(!index||!witness||status.tool!=='codeaudit-roslyn'){
  if(config||native||context)throw Error('显式配置需要有效的 Roslyn 索引');
  return null;
 }
 const path=index+'.sha256.json';
 if(!statAvailable(path)){
  if(!config&&!native)return null;
  throw Error('Roslyn 清单缺失或超限');
 }
 const m=JSON.parse(readFileSync(path,'utf8'));
 if(!m.assemblies&&!config&&!native)return null;
 if(m.version!==1||m.index!==witness.sha256||!Array.isArray(m.assemblies)||!label(m.sdk)||
    hash(JSON.stringify({sdk:m.sdk,assemblies:m.assemblies}))!==m.fingerprint)throw Error('程序集清单指纹不匹配');
 if(!m.files||typeof m.files!=='object'||Array.isArray(m.files))throw Error('无效程序集文件集合');
 const paths=new Set<string>(Object.keys(m.files));
 if(paths.size!==witness.files.size||[...paths].some(f=>!witness.files.has(f)||witness.files.get(f)!==m.files[f]))
  throw Error('程序集文件集合或内容与索引见证不一致');
 const units:Unit[]=m.assemblies,owners=new Map<string,string>(),names=new Set<string>();
 for(const u of units){
  if(!u||!label(u.name)||names.has(u.name)||!strings(u.files)||!strings(u.projectReferences)||!strings(u.defines)||!strings(u.references))throw Error('无效程序集记录');
  names.add(u.name);
  for(const f of u.files){if(!paths.delete(f))throw Error('程序集文件重复或未知');if(witness.verified.has(f))owners.set(f,u.name)}
 }
 if(paths.size||owners.size!==witness.verified.size||units.some(u=>u.projectReferences.some(x=>!names.has(x))))throw Error('程序集文件或引用缺失');
 if(config){
  if(!statAvailable(config))throw Error('Roslyn 配置缺失、超限或不是普通文件');
  const bytes=readFileSync(config);
  if(hash(bytes)!==m.configSha256)throw Error('Roslyn 配置已变化，请重新生成索引');
  const {plan,describe,fingerprint}=require('../../scripts/roslyn/config.cjs');
  const now=describe(plan(JSON.parse(bytes.toString('utf8')),Object.keys(m.files).sort()));
  if(fingerprint(m.sdk,now)!==m.fingerprint)throw Error('程序集或引用内容已变化，请重新生成索引');
 }
 const links=new Map<string,{from:string;to:string;sites:number}>();
 for(const e of edges){
  const from=owners.get(e.from),to=owners.get(e.to);
  if(!from||!to||from===to)continue;
  const key=JSON.stringify([from,to]),row=links.get(key)??{from,to,sites:0};row.sites++;links.set(key,row);
 }
 if(native&&m.configSha256&&!config)throw Error('原生证据须提供对应 --roslyn-config');
 if((context||m.context)&&JSON.stringify(context)!==JSON.stringify(m.context))throw Error('工程上下文与索引不一致，请提供同次 --context 与 --roslyn-config');
 const diag=m.diagnostics;
 return {...(native?{native:nativeEvidence(native,m,witness.verified)}:{}),sdk:m.sdk,fingerprint:m.fingerprint,configChecked:!!config,
  assemblies:units.map(u=>({name:u.name,files:u.files.filter(f=>owners.has(f)).length,indexedFiles:u.files.length,projectReferences:u.projectReferences})),
  links:[...links.values()],diagnostics:diag?{
   filesWithErrors:counts(diag,/^filesWithErrors$/).filesWithErrors??null,
   errors:counts(diag.errors,/^CS\d+$/),calls:counts(diag.calls,/^[A-Za-z]{1,40}$/),state:counts(diag.state,/^[A-Za-z]{1,40}$/)
  }:null};
}
function statAvailable(path:string){
 try{
  const stat=statSync(path);
  return stat.isFile()&&stat.size<=16*1024*1024;
 }catch(error){
  if((error as NodeJS.ErrnoException).code==='ENOENT')return false;
  throw error;
 }
}
