import {createHash} from 'node:crypto';
import {readFileSync,statSync} from 'node:fs';
import {resolve} from 'node:path';

const hash=(bytes:Buffer|string)=>createHash('sha256').update(bytes).digest('hex');
const integer=(n:unknown):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0;
const label=(s:unknown):s is string=>typeof s==='string'&&s.length>0&&s.length<=1024&&!/[\r\n\0\\]/.test(s);
type Block={id:number,kind:string,reachable:boolean,condition:string,operations:number};
type Edge={from:number,to:number|null,kind:string,branch:string};
type FunctionRow={role?:string,name:string,line:number,blocks:Block[],edges:Edge[]};
type Candidate={name:string,file:string,line:number};
type Possible={line:number,column:number,kind:string,target:string,candidates:Candidate[],truncated:boolean};
type Flow={functions:FunctionRow[],possible:Possible[],skipped:number,limitations:string[],truncated:boolean};
const kinds=new Set(['READ_CONSTANT','READ_FIELD','WRITE_FIELD','READ_PROPERTY','WRITE_PROPERTY','TYPE','IMPLEMENTS','INHERITS','SUBSCRIBE','UNSUBSCRIBE','DELEGATE']);
export type Dependency={from:string;to:string;kind:string;line:number;column:number;targetLine:number};
type Document={file:string,flow:Flow,inactive?:[number,number][],dependencies:{items:Omit<Dependency,'from'>[];truncated:boolean}};
type Manifest={index:string;fingerprint:string;files:Record<string,string>;native?:{schema:string;sha256:string;producer:string}};
function requireValid(ok:unknown):asserts ok{
 if(!ok)throw Error('Roslyn 原生证据缺失、结构异常或版本不匹配，请重新生成');
}
function validFunction(row:FunctionRow){
 requireValid(row&&(!Object.hasOwn(row,'role')||label(row.role))&&label(row.name)&&integer(row.line)&&row.line>0&&Array.isArray(row.blocks)&&row.blocks.length&&Array.isArray(row.edges));
 const ids=new Set<number>();
 for(const b of row.blocks){
  requireValid(b&&integer(b.id)&&!ids.has(b.id)&&label(b.kind)&&typeof b.reachable==='boolean'&&typeof b.condition==='string'&&integer(b.operations));
  ids.add(b.id);
 }
 for(const e of row.edges)requireValid(e&&ids.has(e.from)&&(e.to===null||ids.has(e.to))&&label(e.kind)&&label(e.branch));
}
/** Does not discover files from the manifest. The path must be explicitly supplied by the caller. */
export function readNative(path:string,m:Manifest){
 const ref=m.native;
 requireValid(ref?.schema==='codeaudit.native/1');
 const stat=statSync(path);
 requireValid(stat.isFile()&&stat.size<=128*1024*1024);
 const bytes=readFileSync(path);
 requireValid(bytes.length===stat.size&&hash(bytes)===ref.sha256);
 const data=JSON.parse(bytes.toString('utf8'));
 const producer=hash(JSON.stringify(['Program.cs','NativeFlow.cs','Dependencies.cs'].map(f=>hash(readFileSync(resolve(__dirname,'../../scripts/roslyn',f))))));
 requireValid(ref.producer===producer&&data.schema===ref.schema&&data.producer===producer&&data.index===m.index&&
  data.fingerprint===m.fingerprint&&data.source===hash(JSON.stringify(m.files))&&Array.isArray(data.documents));
 return {documents:data.documents as Document[],schema:ref.schema,producer,digest:ref.sha256};
}
export function nativeEvidence(path:string,m:Manifest,verified:ReadonlyMap<string,string>){
 const data=readNative(path,m);
 const paths=new Set(Object.keys(m.files));
 const functions:(FunctionRow&{file:string})[]=[],possible:(Possible&{file:string})[]=[];
 let skipped=0,truncatedFiles=0,excludedFiles=0;
 const limitations=new Set<string>();
 const relations:Dependency[]=[];let truncatedDependencies=0;
 for(const {file,flow,dependencies} of data.documents as Document[]){
  requireValid(paths.delete(file));
  requireValid(dependencies&&Array.isArray(dependencies.items)&&typeof dependencies.truncated==='boolean');
  if(!verified.has(file)){excludedFiles++;continue}
  if(dependencies.truncated)truncatedDependencies++;
  for(const item of dependencies.items){
   requireValid(item&&typeof item.to==='string'&&Object.hasOwn(m.files,item.to)&&kinds.has(item.kind)&&
    [item.line,item.column,item.targetLine].every(v=>integer(v)&&v>0));
   const {to,kind,line,column,targetLine}=item;
   if(to!==file&&verified.has(to))relations.push({from:file,to,kind,line,column,targetLine});
  }
  requireValid(flow&&integer(flow.skipped)&&Array.isArray(flow.functions)&&Array.isArray(flow.possible)&&
   typeof flow.truncated==='boolean'&&Array.isArray(flow.limitations));
  skipped+=flow.skipped;if(flow.truncated)truncatedFiles++;
  for(const note of flow.limitations){requireValid(label(note));limitations.add(note)}
  for(const row of flow.functions){validFunction(row);functions.push({...row,file})}
  for(const row of flow.possible){
   requireValid(row&&integer(row.line)&&row.line>0&&integer(row.column)&&row.column>0&&['interface','virtual'].includes(row.kind)&&label(row.target)&&Array.isArray(row.candidates)&&typeof row.truncated==='boolean');
   for(const c of row.candidates)requireValid(c&&typeof c.file==='string'&&Object.hasOwn(m.files,c.file)&&integer(c.line)&&c.line>0&&label(c.name));
   const candidates=row.candidates.filter(c=>verified.has(c.file));
   possible.push({...row,candidates,truncated:row.truncated||candidates.length!==row.candidates.length,file});
  }
 }
 requireValid(!paths.size);
 return {relations,truncatedDependencies,schema:data.schema,producer:data.producer,digest:data.digest,functions,possible,skipped,truncatedFiles,excludedFiles,limitations:[...limitations]};
}
