import {execFileSync} from 'node:child_process';
import {extname} from 'node:path';
import {createHash} from 'node:crypto';
import {defaultPacks} from '../index';
import {Extractor} from '../lang/extractor';
import {initParser,loadLanguage} from '../loader';
import {chunkId} from '../core/hash';
import type {ScanReport} from '../core/types';
import type {Revision} from '../history/evolution';
import {compareCodepoints as cmp} from '../core/determinism';

export function safePath(path:string){
 return !/[\\:\x00-\x1f\ufffd]/.test(path)&&path.split('/').every(p=>p&&p!=='.'&&p!=='..'&&!/^\.git$/i.test(p));
}
const MB=1024*1024,MAX_VERSIONS=256,MAX_TOTAL=12*MB;
type Rename={from:string,to:string,sha:string};
type Edit={file:string,before:string,after:string,at:number};
type Point={hash:string,complexity:number,nesting:number};
type Symbols=Map<string,Point|null>;
type Step={at:number,before:number,after:number,nestingBefore:number,nestingAfter:number};
type SymbolRow={id:string,path:string,name:string,complexity:number,complexityTrend:number,touches:number,evidence:number[],steps:Step[],partial:boolean};
const identity=(kind:string|undefined,name:string)=>JSON.stringify([kind,name]);

// Read raw object ids only. Even a path from a malicious commit is never joined to a local path.
function reader(root:string){
 const env={...process.env,GIT_OPTIONAL_LOCKS:'0',GIT_NO_LAZY_FETCH:'1'};
 for(const name of ['GIT_DIR','GIT_WORK_TREE','GIT_INDEX_FILE','GIT_COMMON_DIR','GIT_OBJECT_DIRECTORY','GIT_ALTERNATE_OBJECT_DIRECTORIES'])delete (env as NodeJS.ProcessEnv)[name];
 return (args:string[],input?:string)=>execFileSync('git',['--no-replace-objects','--literal-pathspecs',...args],{
  cwd:root,env,stdio:['pipe','pipe','pipe'],windowsHide:true,timeout:10000,maxBuffer:24*MB,input,
 });
}
function lineage(git:ReturnType<typeof reader>,window:readonly Revision[],targets:Set<string>){
 const tip=window.at(-1)!.sha;
 if(!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(tip??''))throw Error('missing commit');
 const empty=createHash(tip.length===40?'sha1':'sha256').update('blob 0\0').digest('hex');
 const partial=new Set<string>();
 function stop(path:string){const file=paths.get(path);paths.delete(path);if(file)partial.add(file)}
 const log=git(['log','--first-parent','--no-show-signature','--no-renames','--no-ext-diff','--no-textconv','--raw','--relative','--no-abbrev','-z','--format=%H',`-n${window.length}`,tip,'--']).toString().split('\0');
 const paths=new Map([...targets].map(p=>[p,p])),edits:Edit[]=[],renames:Rename[]=[];
 let pos=0;
 for(let i=window.length-1;i>=0;i--){
  const sha=log[pos++];if(sha!==window[i]!.sha)throw Error('non-contiguous window');
  const deleted=new Map<string,string[]>(),created=new Map<string,string[]>(),seen=new Set<string>();
  while(log[pos]?.trimStart().startsWith(':')){
   const raw=/^:(\d{6}) (\d{6}) ([a-f0-9]{40,64}) ([a-f0-9]{40,64}) ([AMDT])$/.exec(log[pos++]!.trimStart());
   const path=log[pos++]!;
   if(!raw||!safePath(path)||seen.has(path))throw Error('invalid delta');
   seen.add(path);
   const [,oldMode,newMode,a,b,kind]=raw;
   const ordinary=(mode:string)=>/^100(?:644|755)$/.test(mode);
   if(kind==='M'&&ordinary(oldMode!)&&ordinary(newMode!)){
    const file=paths.get(path);if(file&&a!==b)edits.push({file,before:a!,after:b!,at:i});
   }else if(kind==='D'&&ordinary(oldMode!)){
    // A work-tree recreation of a file absent at the pinned tip is not a successor.
     stop(path);
     if(!deleted.has(a!))deleted.set(a!,[]);deleted.get(a!)!.push(path);
   }else if(kind==='A'&&ordinary(newMode!)){
    if(!created.has(b!))created.set(b!,[]);created.get(b!)!.push(path);
   }else stop(path);
  }
  if(seen.size!==window[i]!.changes.length||window[i]!.changes.some(c=>!seen.has(c.path)))throw Error('different paths');
  for(const [oid,added] of created){
   const removed=deleted.get(oid);
   for(const to of added){
    if(!removed||removed.length!==1||added.length!==1||oid===empty){stop(to);continue}
    const from=removed[0]!;renames.push({from,to,sha});
    if(extname(from)!==extname(to)){stop(to);continue}
    const file=paths.get(to);paths.delete(to);
    if(file)paths.set(from,file);
   }
  }
 }
 return {edits,renames:renames.reverse(),partial};
}

async function parseVersions(git:ReturnType<typeof reader>,edits:Edit[],limitations:string[]){
 const versions=new Map<string,Symbols>();
 // Sample complete adjacent pairs only. Skip oversized pairs without spending
 // the remaining slots on disconnected older history or unusable half-pairs.
 const queue:{key:string,oid:string,size:number}[]=[],picked=new Set<string>(),blocked=new Set<string>();
 const sizes=new Map<string,number>();let total=0;
 const batch=512;
 for(let offset=0;offset<edits.length;offset+=batch){
  const rows=edits.slice(offset,offset+batch);
  const missing=[...new Set(rows.flatMap(e=>blocked.has(e.file)?[]:[e.after,e.before]).filter(id=>!sizes.has(id)))];
  if(missing.length){
   const meta=git(['cat-file','--batch-check'],missing.join('\n')+'\n').toString().split('\n');
   missing.forEach((id,i)=>{
    const fields=meta[i]?.split(' '),n=Number(fields?.[2]);
    sizes.set(id,fields?.[0]===id&&fields[1]==='blob'&&Number.isSafeInteger(n)&&n>=0?n:Infinity);
   });
  }
  for(const {file,after,before} of rows){
   if(blocked.has(file))continue;
   const pair=[after,before].map(oid=>({oid,key:oid+extname(file),size:sizes.get(oid)!})).filter(x=>!picked.has(x.key));
   const bytes=pair.reduce((sum,q)=>sum+q.size,0);
   if(pair.some(x=>x.size>MB)||queue.length+pair.length>MAX_VERSIONS||total+bytes>MAX_TOTAL){blocked.add(file);continue}
   for(const q of pair){picked.add(q.key);queue.push(q)}
   total+=bytes;
  }
  if(queue.length>=MAX_VERSIONS||total===MAX_TOTAL)break;
 }
 if(blocked.size||queue.length===MAX_VERSIONS||total===MAX_TOTAL)limitations.push('符号采样受限：至多 256 个历史版本、每个 1 MiB、共 12 MiB，优先近期完整版本对。');
 if(!queue.length)return versions;
 const data=git(['cat-file','--batch'],queue.map(q=>q.oid+'\n').join(''));
 const parser=await initParser(),pool=new Map<string,Extractor>();let offset=0,skipped=0;
 try{
  for(const {key,oid,size} of queue){
   const end=data.indexOf(10,offset),next=end+size+1;
   if(end<0||data.toString('ascii',offset,end)!==`${oid} blob ${size}`||data[next]!==10)throw Error('truncated blob');
   const blob=data.subarray(end+1,next);offset=next+1;
   const pack=defaultPacks.find(p=>p.extensions.includes(extname(key)));if(!pack)continue;
   let ex=pool.get(pack.name);if(!ex){ex=new Extractor(parser,pack,await loadLanguage(pack));pool.set(pack.name,ex)}
   try{
    const raw=ex.extract(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(blob),key);
    if(raw.parseError){skipped++;continue}
    const map:Symbols=new Map();
    for(const c of raw.chunks){
     if(c.kind!=='function')continue;
     const id=identity(c.kind,c.ownerClass?`${c.ownerClass}.${c.name}`:c.name);
     map.set(id,map.has(id)||c.complexity===undefined?null:{hash:chunkId(c.normText),complexity:c.complexity,nesting:c.nesting});
    }
    versions.set(key,map);
   }catch{skipped++}
  }
 }finally{for(const ex of pool.values())ex.dispose()}
 if(skipped)limitations.push(`无法可靠解析 ${skipped} 个历史版本，已中止相关追踪。`);
 return versions;
}

export async function symbolHistory(root:string,report:ScanReport,window:readonly Revision[],limitations:string[]){
 const symbols:SymbolRow[]=[],renames:Rename[]=[];
 let interrupted=0;
 if(!window.length)return {symbols,renames};
 limitations.push('仅追溯当前快照与最近已提交版本内容一致、同种类同限定名且唯一的函数；重载、断链、增删和改名不猜测。路径变更只认同次唯一删除和新增的同内容 blob。');
 try{
  const candidates=new Map<string,Map<string,ScanReport['verdicts'][number]['chunk']|null>>();
  for(const {chunk:c} of report.verdicts){
   if(!safePath(c.file)||c.kind!=='function'||c.parseError)continue;
   if(!candidates.has(c.file))candidates.set(c.file,new Map());
   const map=candidates.get(c.file)!,k=identity(c.kind,c.name);map.set(k,map.has(k)?null:c);
  }
  const git=reader(root),data=lineage(git,window,new Set(candidates.keys()));
  renames.push(...data.renames);
  const parsed=await parseVersions(git,data.edits,limitations);
  const groups=new Map<string,Edit[]>();
  for(const edit of data.edits){if(!groups.has(edit.file))groups.set(edit.file,[]);groups.get(edit.file)!.push(edit)}
  for(const [file,edits] of groups){
   for(const [key,c] of candidates.get(file)!){
    if(!c||c.complexity===undefined){interrupted++;continue}
    let current:Point={hash:c.id,complexity:c.complexity,nesting:c.nesting};
    let partial=data.partial.has(file);
    const steps:Step[]=[];
    for(const e of edits){
     const before=parsed.get(e.before+extname(file))?.get(key),after=parsed.get(e.after+extname(file))?.get(key);
     if(!before||!after||after.hash!==current.hash||after.complexity!==current.complexity||after.nesting!==current.nesting){partial=true;break}
     if(before.hash!==after.hash||before.complexity!==after.complexity||before.nesting!==after.nesting){
      steps.push({at:e.at,before:before.complexity,after:after.complexity,nestingBefore:before.nesting,nestingAfter:after.nesting});
     }
     current=before;
    }
    if(partial)interrupted++;
    if(!steps.length)continue;
    steps.reverse();
    symbols.push({id:c.key,path:file,name:c.name,complexity:c.complexity,complexityTrend:c.complexity-current.complexity,
     touches:steps.length,evidence:steps.map(step=>step.at),steps,partial});
   }
  }
  if(interrupted)limitations.push('有 '+interrupted+' 条函数历史因身份歧义、内容变化、新增或版本缺失而断开；符号配对仅为已观察样本。');
  symbols.sort((a,b)=>b.touches-a.touches||cmp(a.id,b.id));
 }catch{limitations.push('Git 不可用、历史非连续或超出预算，无法完整验证符号变化。')}
 return {renames,symbols};
}
