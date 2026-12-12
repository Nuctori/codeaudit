import {createHash} from 'node:crypto';
import {readFileSync,realpathSync,statSync} from 'node:fs';
import {isAbsolute,join,relative,sep} from 'node:path';
import {callEvidence} from './callEvidence';
import type {Chunk,ScanReport} from '../core/types';
import {checkedRange,position,scanWitness,validator} from '../scip/bindings';
import {decodeIndex,type ExtendedDocument} from '../scip/decode';

export type Entity={id:string;kind:string;name:string;file:string;line:number;scipKind?:string;scope?:string};
export type Relation={kind:string;from:string;to:string;file:string;line:number;provider:string;certainty:string;range?:readonly number[]};
type Info=ExtendedDocument['symbols'][number];
const hash=(value:string)=>createHash('sha256').update(value).digest('hex');
const fileId=(file:string)=>'file:'+file;
const relativeFile=(path:string)=>!/[\\:\0]/.test(path)&&path.split('/').every(p=>p&&p!=='.'&&p!=='..');
// Do not copy verbatim symbols, signatures, documentation, comments or path-bearing names.
const label=(name:string,fallback:string)=>/^[\p{L}\p{N}_@.$#<>`+~:-]{1,200}$/u.test(name)?name:fallback;
const symbolId=(file:string,symbol:string)=>'symbol:'+hash(JSON.stringify([symbol.startsWith('local ')?file:null,symbol]));
const read=(root:string,file:string)=>{
 const path=realpathSync.native(join(root,file)),rel=relative(root,path);
 if(!rel||isAbsolute(rel)||rel==='..'||rel.startsWith('..'+sep))return;
 const stat=statSync(path);if(!stat.isFile()||stat.size>10*1024*1024)return;
 return readFileSync(path,'utf8');
};
function kind(name:string){
 switch(name){
  case 'Class':case 'Interface':case 'Struct':case 'Type':case 'Enum':case 'Trait':case 'TypeAlias':return 'type';
  case 'Field':case 'Property':case 'StaticField':case 'StaticProperty':case 'StaticVariable':return 'state';
  case 'Method':case 'Function':case 'Constructor':case 'StaticMethod':return 'function';
  case 'Parameter':case 'SelfParameter':return 'parameter';
  case 'Module':case 'Namespace':case 'Package':return 'module';
  default:return 'symbol';
 }
}

/** File → occurrence is intentionally file-scoped. Only explicit SCIP enclosingSymbol, not line overlap, establishes ownership. */
export async function buildIR(root:string,report:ScanReport,scip?:string){
 const entities=new Map<string,Entity>(),relations:Relation[]=[],limitations:string[]=[];
 const chunks=new Map<string,Chunk>(),files=new Set<string>(),verified=new Set<string>();
 const add=(entity:Entity)=>{if(!entities.has(entity.id))entities.set(entity.id,entity)};
 function relation(kind:string,from:string,to:string,file:string,line:number,provider='tree-sitter',certainty='exact',range?:readonly number[]){
  relations.push({kind,from,to,file,line,provider,certainty,...(range?{range}:{})});
 }
 // Resolve uniqueness before projecting any entities, state slots or edges. Never pick a winner by order.
 const ambiguousKeys=new Set<string>();
 for(const {chunk:c} of report.verdicts){
  if(!relativeFile(c.file)||!c.key||/[\\\r\n]|(?:^|:)(?:[A-Za-z]:)?\//.test(c.key))continue;
  if(chunks.has(c.key))ambiguousKeys.add(c.key);
  else chunks.set(c.key,c);
 }
 for(const key of ambiguousKeys)chunks.delete(key);
 for(const c of chunks.values()){
  const file=c.file,container=fileId(file);
  files.add(file);
  add({id:container,kind:'file',name:file,file,line:1});
  add({id:c.key,kind:c.kind==='class'?'type':c.kind??'chunk',name:label(c.name,'<chunk>'),file,line:c.line});
  relation('CONTAINS',container,c.key,file,c.line);
  for(const [op,list] of [['READS',c.stateReads],['WRITES',c.stateWrites]] as const){
   for(const slot of list){
    const id='state:'+hash(JSON.stringify([c.key,slot])),scope=c.stateScopes?.[slot]?.kind??'unknown';
    add({id,name:label(slot,'<state>'),kind:'state',scope,file,line:c.line});
    relation(op,c.key,id,file,c.line,'tree-sitter','candidate');
   }
  }
 }
 const state=report.stats.semantic, witness=state&&scanWitness(state);
 const defects={ambiguousChunkKeys:ambiguousKeys.size,unindexedFiles:0,rejectedDocuments:0,invalidRanges:0,ambiguousDefinitions:0,excludedCalls:0,unknownSites:0};
 if(ambiguousKeys.size)limitations.push(`已排除 ${ambiguousKeys.size} 个重复块身份及其关联证据。`);
 if(chunks.size!==report.verdicts.length)limitations.push('已排除路径或身份无效的块。');
 const {sites,rejected}=callEvidence(report,[...chunks.values()]);
 defects.excludedCalls=rejected;
 for(const c of chunks.values())defects.unknownSites+=c.unknownSites;
 const refs=new Map<string,string|null>(),aliases=new Map<string,string|null>();
 function unique(map:Map<string,string|null>,key:string,target:string|null){
  if(!map.has(key))map.set(key,target);else if(map.get(key)!==target)map.set(key,null);
 }
 async function enrich(){
  if(!scip||!witness||state?.mode!=='scip')return;
  const index=await decodeIndex(scip,true);
  if(index.sha256!==witness.sha256){limitations.push('索引与扫描快照不一致，未合并。');return}
  const {SymbolRole:R,SymbolInformation_Kind:K}=await import('@scip-code/scip');
  const validate=validator(index,scip),base=realpathSync.native(root);
  const docs:{doc:ExtendedDocument;sites:{id:string;r:number[];roles:number}[]}[]=[];
  const external=new Map(index.externalSymbols.map(info=>[symbolId('',info.symbol),info]));
  const local=new Set<string>(),locations=new Map<string,string|null>(),owners=new Map<string,string|null>(),infoById=new Map<string,Info>(),definitions=new Map<string,{file:string,line:number}>();
  const identity=(file:string,symbol:string)=>{const id=symbolId(file,symbol);if(symbol.startsWith('local '))local.add(id);return id};
  defects.rejectedDocuments+=index.rejectedPaths;
  for(const doc of index.documents){
   const file=doc.path,sha=witness.verified.get(file);
   let source:string|undefined;
   if(sha&&files.has(file))try{source=read(base,file)}catch{ /* failed or moved source */ }
   if(source===undefined||!sha||hash(source)!==sha||validate(doc,source,sha)!=='ok'){defects.rejectedDocuments++;continue}
   verified.add(file);
   const lines=source.split(/\r?\n/),sites:{id:string;r:number[];roles:number}[]=[];
   for(const info of doc.symbols)if(info.symbol)infoById.set(identity(file,info.symbol),info);
   for(const o of doc.occurrences){
    const r=checkedRange(o.range,doc.encoding,lines);
    if(!r||r[0]!==r[2]||r[1]! >= r[3]!){defects.invalidRanges++;continue}
    const id=identity(file,o.symbol),key=position(file,r);
    if(o.definition){
     definitions.set(id,{file,line:r[0]!+1});
     unique(locations,id,key);
     unique(owners,key,id);
     const candidate=witness.names.get(key);
     unique(aliases,id,candidate&&chunks.has(candidate)?candidate:null);
    }else unique(refs,key,id);
    sites.push({id,r,roles:o.roles});
   }
   docs.push({doc,sites});
  }
  // Neither multiple definitions of a symbol nor multiple identities at a single declaration are unique.
  for(const [id,key] of locations)if(!key||owners.get(key)!==id){
   aliases.set(id,null);definitions.delete(id);defects.ambiguousDefinitions++;
  }
  function entity(id:string,file:string,line:number){
   const key=aliases.get(id)??id;
   const def=definitions.get(id),outside=!def&&!infoById.has(id)&&external.has(id);
   const info=infoById.get(id)??external.get(id),scipKind=info&&K[info.kind];
   if(!entities.has(key))add({id:key,file:def?.file??file,line:def?.line??line,
    name:label(info?.displayName??'','<symbol>'),kind:outside?'external':local.has(id)?'local':kind(scipKind??''),scipKind});
   else if(scipKind)entities.get(key)!.scipKind=scipKind;
   return key;
  }
  for(const {doc,sites} of docs){
   const file=doc.path;
   for(const {id,r,roles} of sites){
    const line=r[0]!+1,to=entity(id,file,line),from=fileId(file);
    relation(roles&R.Definition?'DEFINES':'REFERENCES',from,to,file,line,'scip','exact',r);
    if(roles&R.ReadAccess)relation('READS',from,to,file,line,'scip','exact',r);
    if(roles&R.WriteAccess)relation('WRITES',from,to,file,line,'scip','exact',r);
    if(roles&R.Import)relation('IMPORTS',from,to,file,line,'scip','exact',r);
   }
   for(const info of doc.symbols){
    if(!info.symbol)continue;
    const id=identity(file,info.symbol),line=definitions.get(id)?.file===file?definitions.get(id)!.line:1;
    const from=entity(id,file,line);
    if(info.enclosingSymbol)relation('CONTAINS',entity(identity(file,info.enclosingSymbol),file,line),from,file,line,'scip','metadata');
    for(const rel of info.relationships){
     if(!rel.symbol)continue;
     const to=entity(identity(file,rel.symbol),file,line);
     if(rel.isReference)relation('REFERENCE',from,to,file,line,'scip','metadata');
     if(rel.isDefinition)relation('DEFINITION',from,to,file,line,'scip','metadata');
     if(rel.isImplementation)relation('IMPLEMENTS',from,to,file,line,'scip','metadata');
     if(rel.isTypeDefinition)relation('TYPE_DEFINITION',from,to,file,line,'scip','metadata');
    }
   }
  }
 }
 const recheck=!!scip;
 if(recheck&&witness){
  // Enrichment only appends new entities/relations and annotates existing nodes with scipKind.
  // Roll back the whole projection, not just verifiedFiles, if a later document fails.
  const entityCount=entities.size,relationCount=relations.length;
  try{await enrich()}catch{
   relations.length=relationCount;
   let ordinal=0;
   for(const [id,node] of entities){
    if(ordinal++>=entityCount)entities.delete(id);
    else delete node.scipKind;
   }
   refs.clear();aliases.clear();verified.clear();
   limitations.push('无法核验 SCIP 索引，调用证据不可用。');
  }
 }
 else limitations.push('无可复验的同次索引，未补充 SCIP 元数据。');
 for(const [key,edge] of sites){
  if(!edge)continue;
  const file=edge.path;
  if(!chunks.get(edge.from)!.calls.has(edge.to)){defects.excludedCalls++;continue}
  if(recheck){
   const id=symbolId(file,edge.symbol);
   if(refs.get(key)!==id||aliases.get(id)!==edge.to){defects.excludedCalls++;continue}
  }
  relation('CALLS',edge.from,edge.to,file,edge.range[0]!+1,'scip',recheck?'exact':'snapshot',edge.range);
 }
 defects.unindexedFiles=files.size-verified.size;
 if(defects.unindexedFiles)limitations.push('有文件缺少已核验的 SCIP 文档，不能把缺边视为没有调用。');
 if(defects.rejectedDocuments)limitations.push('部分文档缺失、重复、版本不符或不可用；未采用其语义。');
 if(defects.invalidRanges||defects.excludedCalls||defects.ambiguousDefinitions)limitations.push('已排除无效坐标、歧义或无法复验证据。');
 if(defects.unknownSites)limitations.push('存在未解析站点；静态调用不代表运行时派发或完整执行路径。');
 limitations.push('状态槽按块隔离，仅为候选；SCIP 读写按文件记录，不推断别名或隐式调用。仅消费单一索引，外部符号不展开。');
 return {entities:[...entities.values()],relations,limitations,verifiedFiles:[...verified].sort(),defects};
}
