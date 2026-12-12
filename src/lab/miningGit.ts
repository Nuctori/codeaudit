import {execFileSync} from 'node:child_process';
import {extname} from 'node:path';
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
type Point={hash:string,complexity:number};
type Symbols=Map<string,Point|null>;
type SymbolRow={id:string,path:string,name:string,complexity:number,complexityTrend:number,touches:number,evidence:number[]};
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
 if(!tip)throw Error('missing commit');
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
    if(!deleted.has(a!))deleted.set(a!,[]);deleted.get(a!)!.push(path);
   }else if(kind==='A'&&ordinary(newMode!)){
    if(!created.has(b!))created.set(b!,[]);created.get(b!)!.push(path);
   }else paths.delete(path);
  }
  if(seen.size!==window[i]!.changes.length||window[i]!.changes.some(c=>!seen.has(c.path)))throw Error('different paths');
  for(const [oid,added] of created){
   const removed=deleted.get(oid);
   for(const to of added){
    const file=paths.get(to);paths.delete(to);
    if(!removed||removed.length!==1||added.length!==1||oid==='e69de29bb2d1d6434b8b29ae775ad8c2e48c5391')continue;
    const from=removed[0]!;renames.push({from,to,sha});
    if(file&&extname(from)===extname(to))paths.set(from,file);
   }
  }
 }
 return {edits,renames:renames.reverse()};
}

async function parseVersions(git:ReturnType<typeof reader>,edits:Edit[],limitations:string[]){
 const versions=new Map<string,Symbols>(),wanted=new Map<string,string>();
 for(const {file,before,after} of edits){
  for(const oid of [after,before]){
   const key=oid+extname(file);if(wanted.size<MAX_VERSIONS)wanted.set(key,oid);
  }
 }
 if(!wanted.size)return versions;
 const list=[...wanted.values()];
 const meta=git(['cat-file','--batch-check'],list.join('\n')+'\n').toString().split('\n');
 const queue:{key:string,oid:string,size:number}[]=[];let total=0,i=0;
 for(const [key,oid] of wanted){
  const fields=meta[i++]!.split(' '),size=Number(fields[2]);
  if(fields[0]!==oid||fields[1]!=='blob'||!Number.isSafeInteger(size)||size<0||size>MB||total+size>MAX_TOTAL)continue;
  queue.push({key,oid,size});total+=size;
 }
 if(queue.length<wanted.size||wanted.size===MAX_VERSIONS)limitations.push('符号采样受限：至多 256 个历史版本、每个 1 MiB、共 12 MiB，优先近期版本。');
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
     if(c.kind!=='function'||c.complexity===undefined)continue;
     const id=identity(c.kind,c.ownerClass?`${c.ownerClass}.${c.name}`:c.name);
     map.set(id,map.has(id)?null:{hash:chunkId(c.normText),complexity:c.complexity});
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
    let hash=c.id,trend=0;const evidence:number[]=[];
    for(const e of edits){
     const before=parsed.get(e.before+extname(file))?.get(key),after=parsed.get(e.after+extname(file))?.get(key);
     if(!before||!after||after.hash!==hash){interrupted++;break}
     if(before.hash!==after.hash){evidence.push(e.at);trend+=after.complexity-before.complexity}
     hash=before.hash;
    }
    if(evidence.length)symbols.push({id:c.key,path:file,name:c.name,complexity:c.complexity,complexityTrend:trend,touches:evidence.length,evidence:evidence.reverse()});
   }
  }
  if(interrupted)limitations.push('有 '+interrupted+' 条函数历史因身份歧义、内容变化、新增或版本缺失而断开；符号配对仅为已观察样本。');
  symbols.sort((a,b)=>b.touches-a.touches||cmp(a.id,b.id));
 }catch{limitations.push('Git 不可用、历史非连续或超出预算，无法完整验证符号变化。')}
 return {renames,symbols};
}
