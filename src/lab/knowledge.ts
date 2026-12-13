import {createHash} from 'node:crypto';
import type {Study} from './study';

const kinds=['project','module','file','symbol','commit','state','entity'] as const;
type Kind=typeof kinds[number];
export interface KnowledgeRef {kind:Kind;id:string}
export interface Annotation {
 target:KnowledgeRef; category:string; title:string; description:string;
 source:{kind:'human'|'llm';name?:string}; reviewStatus:'pending'|'approved'|'rejected';
 businessGroup?:string; evidence?:KnowledgeRef[]; contentHash:string; stale:boolean;
}
export interface Knowledge {snapshotStamp:string;annotations:Annotation[]}

function object(raw:unknown,path:string,keys:string[]){
 if(!raw||typeof raw!=='object'||Array.isArray(raw)||![Object.prototype,null].includes(Object.getPrototypeOf(raw)))throw Error(`${path}: expected object`);
 for(const key of Object.keys(raw))if(!keys.includes(key))throw Error(`${path}: unexpected field ${key}`);
 return raw as Record<string,unknown>;
}
function text(value:unknown,path:string){
 if(typeof value!=='string'||!value.trim())throw Error(`${path}: expected nonblank string`);
 return value;
}
function digest(value:unknown,path:string){
 if(typeof value!=='string'||!/^[a-f0-9]{64}$/.test(value))throw Error(`${path}: expected SHA-256`);
 return value;
}
function ref(raw:unknown,path:string):KnowledgeRef{
 const r=object(raw,path,['kind','id']);
 if(!kinds.some(k=>k===r.kind))throw Error(`${path}: unknown reference kind`);
 const id=text(r.id,path+'.id');
 if(r.kind==='project'&&id!=='project')throw Error(`${path}: invalid project id`);
 return {kind:r.kind as Kind,id};
}
// Keep the original rows, never join a duplicate key to an arbitrary fact.
function index(d:Study){
 const rows=new Map<Kind,Map<string,object|null>>();
 function add(kind:Kind,id:string,row:object){
  let entries=rows.get(kind);
  if(!entries)rows.set(kind,entries=new Map());
  entries.set(id,entries.has(id)?null:row);
 }
 add('project','project',d.snapshot);
 for(const m of d.graph.modules)add('module',m.path,m);
 for(const f of d.hotspots)add('file',f.path,f);
 for(const s of d.symbols)add('symbol',s.key,s);
 for(const c of d.commits)add('commit',c.sha,c);
 for(const e of d.ir.entities){add('entity',e.id,e);if(e.kind==='state')add('state',e.id,e)}
 return rows;
}
// JSON round trips omit undefined properties; object member order is not content.
function fingerprint(value:unknown){
 const json=JSON.stringify(value,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)
  ?Object.fromEntries(Object.keys(v).sort().map(key=>[key,v[key]])):v);
 return createHash('sha256').update(json).digest('hex');
}
/** Pure overlay. Retain the original witnesses even on a stale re-import. */
export function knowledge(d:Study,raw:unknown):Knowledge{
 const k=object(raw,'knowledge',['snapshotStamp','annotations']);
 const snapshotStamp=digest(k.snapshotStamp,'snapshotStamp');
 const old=snapshotStamp!==digest(d.snapshot.stamp,'snapshot.stamp');
 if(!Array.isArray(k.annotations))throw Error('knowledge.annotations: expected array');
 const rows=index(d);
 const annotations=Array.from(k.annotations,(item:unknown,i):Annotation=>{
  const path=`annotations[${i}]`;
  const a=object(item,path,['target','category','title','description','source','reviewStatus','businessGroup','evidence','contentHash','stale']);
  const target=ref(a.target,path+'.target');
  const source=object(a.source,path+'.source',['kind','name']);
  if(source.kind!=='human'&&source.kind!=='llm')throw Error(`${path}: invalid source.kind`);
  const reviewStatus='reviewStatus' in a?a.reviewStatus:'pending';
  if(reviewStatus!=='pending'&&reviewStatus!=='approved'&&reviewStatus!=='rejected')throw Error(`${path}: invalid reviewStatus`);
  if(source.kind==='llm'&&reviewStatus!=='pending')throw Error(`${path}: llm cannot claim human review`);
  if('stale' in a&&typeof a.stale!=='boolean')throw Error(`${path}: invalid stale flag`);
  const prior='contentHash' in a?digest(a.contentHash,path+'.contentHash'):undefined;
  const note:Omit<Annotation,'contentHash'|'stale'>={target,category:text(a.category,path+'.category'),title:text(a.title,path+'.title'),
   description:text(a.description,path+'.description'),source:{kind:source.kind},reviewStatus};
  if('name' in source)note.source.name=text(source.name,path+'.source.name');
  if('businessGroup' in a)note.businessGroup=text(a.businessGroup,path+'.businessGroup');
  if('evidence' in a){
   if(!Array.isArray(a.evidence))throw Error(`${path}: expected evidence array`);
   note.evidence=Array.from(a.evidence,(r,j)=>ref(r,`${path}.evidence[${j}]`));
  }
  const facts=[target,...note.evidence??[]].map(({kind,id})=>{
   const row=rows.get(kind)?.get(id);
   // A removed object may survive only as a stale, previously witnessed note.
   if(row===null||(!row&&!(old&&prior)))throw Error(`${path}: unknown or ambiguous ${kind} id: ${id}`);
   return row;
  });
  const hash=fingerprint({snapshotStamp,note,facts});
  return {...note,contentHash:prior??hash,stale:old||a.stale===true||!!prior&&prior!==hash};
 });
 return {snapshotStamp,annotations};
}

/** Report actionable coverage without listing each IR alias as another gap. */
export function knowledgeGaps(d:Study,k?:Knowledge){
 const overlay=k??d.knowledge;
 const reasons=['missing','rejected','stale','pending','approved'] as const;
 const status=new Map<string,number>();
 const key=(r:KnowledgeRef)=>`${r.kind}:${r.id}`;
 if(overlay)for(const a of knowledge(d,overlay).annotations){
  const id=key(a.target),rank=reasons.indexOf(a.stale?'stale':a.reviewStatus);
  status.set(id,Math.max(status.get(id)??0,rank));
 }
 const gaps:{target:KnowledgeRef;reason:Exclude<typeof reasons[number],'approved'>}[]=[];
 function check(target:KnowledgeRef){
  const reason=reasons[status.get(key(target))??0]!;
  if(reason!=='approved')gaps.push({target,reason});
 }
 check({kind:'project',id:'project'});
 for(const m of d.graph.modules)check({kind:'module',id:m.path});
 for(const s of d.symbols)check({kind:'symbol',id:s.key});
 return gaps;
}
