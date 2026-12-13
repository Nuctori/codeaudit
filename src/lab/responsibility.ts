import {extname} from 'node:path';
import {compareCodepoints as cmp} from '../core/determinism';
import {isTestFile} from '../core/gov';
import type {Chunk,ScanReport} from '../core/types';
import {position,scanWitness} from '../scip/bindings';
import type {buildIR} from './ir';

type IR=Awaited<ReturnType<typeof buildIR>>;
type Ref=Pick<Chunk,'key'|'file'|'line'|'name'>;
type MethodGroup={file:string;name:string;methods:number;lcom4:number|null;tcc:number|null;groups:string[][]};
const byLocation=(a:Ref,b:Ref)=>cmp(a.file,b.file)||a.line-b.line||cmp(a.key,b.key);
const identity=(file:string,name:string)=>JSON.stringify([file,name]);

// Public/private visibility is absent from ScanReport. An entry hint is not proof of invocation.
function entryHint(c:Ref){
 const leaf=c.name.split('.').at(-1)!;
 return isTestFile(c.file)||/^(?:main|Main|__init__|constructor)$/.test(leaf)||
  (extname(c.file)==='.cs'&&/^(?:Awake|Start|FixedUpdate|LateUpdate|Update|OnEnable|OnDisable|OnDestroy|_Ready|_Process|_PhysicsProcess|_Input|_EnterTree|_ExitTree)$/.test(leaf));
}

/** Lightweight, file-local proxies. No line-based reassignment of file-scoped SCIP state reads. */
export function responsibility(report:ScanReport,ir:IR){
 const limitations=[
  '同文件唯一类名与限定名、区间匹配只给出成员归属候选；不跨文件拼接分部类，不按同名推断调用。',
  'LCOM4 代理按共享显式实例槽或核验的类内调用分组；TCC 代理为共享实例槽的方法对占比。分母是匹配的方法声明，不限公开方法；无状态证据时 TCC 未知。',
  '重复组使用同扩展名的规范化函数声明指纹（含签名），不证明语义等价；短函数或无体声明也可能重复。',
  '未观察引用仅限已复核定义。external 是测试或入口命名提示，unknown 表示外部可达性未知；反射、框架回调、未索引代码与动态调用仍可能引用，不是缺陷或删除建议。',
 ];
 const semantic=report.stats.semantic;
 const witness=semantic?.mode==='scip'?scanWitness(semantic):undefined;
 const verified=new Set(ir.verifiedFiles.filter(f=>witness?.verified.has(f)));
 const entities=new Map(ir.entities.map(e=>[e.id,e]));
 const ambiguous=new Set<string>(),seen=new Set<string>();
 for(const {chunk:c} of report.verdicts){if(seen.has(c.key))ambiguous.add(c.key);seen.add(c.key)}
 const chunks=report.verdicts.map(v=>v.chunk).filter(c=>{
  const e=entities.get(c.key);
  return !ambiguous.has(c.key)&&!c.parseError&&e&&e.file===c.file&&e.line===c.line&&
   (c.kind==='class'&&e.kind==='type'||c.kind==='function'&&e.kind==='function'&&!c.name.endsWith('<static-init>'));
 }).sort(byLocation);
 const ref=(c:Chunk):Ref=>({key:c.key,file:c.file,line:c.line,name:entities.get(c.key)!.name});
 const byKey=new Map(chunks.map(c=>[c.key,c]));
 const owners=new Map<string,Chunk|null>(),members=new Map<string,Chunk[]>();
 for(const c of chunks)if(c.kind==='class'){
  const k=identity(c.file,c.name);owners.set(k,owners.has(k)?null:c);
 }
 const functions=chunks.filter(c=>c.kind==='function');
 const fingerprints=new Map<string,Ref[]>();
 for(const c of functions){
  if(/^[a-f0-9]{16}$/.test(c.id)){
   const k=identity(extname(c.file),c.id);
   if(!fingerprints.has(k))fingerprints.set(k,[]);
   fingerprints.get(k)!.push(ref(c));
  }
  const dot=c.name.lastIndexOf('.');if(dot<=0)continue;
  const owner=owners.get(identity(c.file,c.name.slice(0,dot)));
  if(!owner||c.line<owner.line||c.endLine>owner.endLine)continue;
  if(!members.has(owner.key))members.set(owner.key,[]);
  members.get(owner.key)!.push(c);
 }
 const duplicates=[...fingerprints.values()].filter(group=>group.length>1)
  .map(members=>({fingerprint:byKey.get(members[0]!.key)!.id,members}))
  .sort((a,b)=>b.members.length-a.members.length||byLocation(a.members[0]!,b.members[0]!));
 const defined=new Set<string>(),referenced=new Set<string>(),calls=new Map<string,Set<string>>();
 if(witness)for(const r of ir.relations){
  if(r.provider!=='scip'||!verified.has(r.file))continue;
  const target=byKey.get(r.to);if(target?.kind!=='function'||!verified.has(target.file))continue;
  if(r.kind==='DEFINES'&&r.certainty==='exact'&&r.range&&target.file===r.file&&witness.names.get(position(r.file,r.range))===r.to)defined.add(r.to);
  if(['REFERENCES','REFERENCE','IMPORTS','READS','WRITES','IMPLEMENTS','CALLS'].includes(r.kind))referenced.add(r.to);
  if(r.kind!=='CALLS'||r.certainty!=='exact'||r.from===r.to)continue;
  const caller=byKey.get(r.from);
  if(!caller||caller.file!==r.file||!caller.calls.has(r.to))continue;
  if(!calls.has(r.from))calls.set(r.from,new Set());
  calls.get(r.from)!.add(r.to);
 }
 const unreferenced=functions.filter(c=>defined.has(c.key)&&!referenced.has(c.key))
  .map(c=>({...ref(c),reachability:entryHint(c)?'external' as const:'unknown' as const}));
 if(!verified.size)limitations.push('缺少同次核验索引，不列未观察引用候选，职责分群只依据语法实例槽。');
 const classes:MethodGroup[]=[];
 let budget=1_000_000,omitted=0;
 for(const owner of owners.values()){
  if(!owner)continue;
  const methods=members.get(owner.key)??[],n=methods.length;
  if(n<2)continue;
  const result:MethodGroup={file:owner.file,name:ref(owner).name,methods:n,lcom4:null,tcc:null,groups:[]};
  classes.push(result);
  const index=new Map(methods.map((m,i)=>[m.key,i])),parent=methods.map((_,i)=>i);
  function root(i:number){while(parent[i]!==i){parent[i]=parent[parent[i]!]!;i=parent[i]!}return i}
  const connect=(i:number,j:number)=>{parent[root(j)]=root(i)};
  const slots=new Map<string,number[]>();let observed=false;
  for(const [i,m] of methods.entries()){
   for(const slot of new Set([...m.stateReads,...m.stateWrites])){
    const scope=m.stateScopes?.[slot];
    if(scope?.kind!=='instance'||scope.owner!==owner.name||!/^(self|this)\.[\p{L}\p{N}_@$#]+$/u.test(slot))continue;
    const field=slot.slice(slot.indexOf('.')+1);
    if(!slots.has(field))slots.set(field,[]);
    const group=slots.get(field)!;
    if(group.at(-1)===i)continue;
    if(group.length)connect(group[0]!,i);
    group.push(i);observed=true;
   }
   for(const key of calls.get(m.key)??[]){const j=index.get(key);if(j!==undefined){connect(i,j);observed=true}}
  }
  if(!observed)continue;
  const components=new Map<number,string[]>();
  for(const [i,c] of methods.entries()){
   const id=root(i);if(!components.has(id))components.set(id,[]);
   components.get(id)!.push(c.key);
  }
  result.groups=[...components.values()];result.lcom4=result.groups.length;
  if(!slots.size)continue;
  // Union-find remains linear in accesses even if TCC would need a quadratic pair expansion.
  let cost=0;for(const ids of slots.values())cost+=ids.length*(ids.length-1)/2;
  if(cost>budget){omitted++;continue}
  budget-=cost;
  const pairs=new Set<number>();
  for(const ids of slots.values())for(let j=1;j<ids.length;j++)for(let i=0;i<j;i++)pairs.add(ids[i]!*n+ids[j]!);
  result.tcc=pairs.size/(n*(n-1)/2);
 }
 if(omitted)limitations.push(`${omitted} 个类超出实例槽方法对预算，未估算 TCC；未将截断值当作零。`);
 return {classes,duplicates,unreferenced,limitations};
}
