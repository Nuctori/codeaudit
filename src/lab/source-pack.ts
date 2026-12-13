import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {lstatSync} from 'node:fs';
import {dirname,extname,resolve} from 'node:path';
import {safePath} from './miningGit';
import {sourceStamp,type Study} from './study';

export interface SourcePack {
 files:Record<string,string>;
 blobs:Record<string,string>;
 diffs:Array<{sha:string,parent:string,path:string,oldPath:string,patch:string}>;
 warnings:string[];
}
const MiB=1024*1024;
const oid=/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
const utf8=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
function valid(path:string){return path.length<=1024&&safePath(path)&&!path.split('/').some(p=>/[. ]$/.test(p))}

// Only accept paths returned by the scanner, never resolve filenames supplied by the report.
function snapshot(root:string,d:Study,pack:SourcePack,source:boolean){
 for(let dir=root;;dir=dirname(dir)){
  if(!lstatSync(dir).isDirectory())throw Error('源码根目录无效或包含符号链接');
  if(dir===dirname(dir))break;
 }
 const analyzed=new Set(d.hotspots.map(h=>h.path));
 for(const s of d.symbols)analyzed.add(s.file);
 const files=new Set<string>();
 let bytes=0,skipped=0,offset=0,buf:Buffer|undefined;
 // Capture the very bytes hashed by study, not a second read after verification.
 const stamp=sourceStamp(root,undefined,(name,size,chunk)=>{
  if(!offset){
   if(!valid(name)||!analyzed.has(name)||files.size>=20000||size>2*MiB){skipped++;return}
   files.add(name);
   if(!source)return;
   buf=Buffer.allocUnsafe(size);
  }
  if(!buf)return;
  offset+=chunk.copy(buf,offset);
  if(offset!==size)return;
  const data=buf;buf=undefined;offset=0;
  const hash=createHash('sha256').update(data).digest('hex');
  if(!(hash in pack.blobs)){
   if(data.includes(0)||bytes+size>32*MiB){skipped++;return}
   try{pack.blobs[hash]=utf8.decode(data)}catch{skipped++;return}
   bytes+=size;
  }
  pack.files[name]=hash;
 });
 if(stamp!==d.snapshot.stamp)throw Error('源码根目录与分析快照不一致（snapshot.stamp），已拒绝打包');
 if(skipped)pack.warnings.push('已跳过未分析、不安全、非文本或超限文件（最多 20000 个文件，每个 2 MiB，源码合计 32 MiB）。');
 return files;
}

function reader(root:string){
 const env:NodeJS.ProcessEnv={};
 for(const [k,v] of Object.entries(process.env))if(!/^GIT_/i.test(k))env[k]=v;
 Object.assign(env,{GIT_OPTIONAL_LOCKS:'0',GIT_NO_LAZY_FETCH:'1',GIT_ALLOW_PROTOCOL:'',GIT_TERMINAL_PROMPT:'0',GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:process.platform==='win32'?'NUL':'/dev/null'});
 const until=Date.now()+30000;
 return (args:string[],maxBuffer:number)=>{
  const timeout=Math.min(10000,until-Date.now());
  if(timeout<=0)throw Error('timeout');
  return utf8.decode(execFileSync('git',['--no-replace-objects','--literal-pathspecs','-c','core.fsmonitor=false','-c','core.bigFileThreshold=2m',...args],{
   cwd:root,env,stdio:['ignore','pipe','pipe'],windowsHide:true,timeout,maxBuffer,
  }));
 };
}
const flags=['--relative','--no-ext-diff','--no-textconv','--no-color','--raw','--no-abbrev','-z','-M','-l200'];
type Candidate=Omit<SourcePack['diffs'][number],'patch'>&{priority:boolean,raw:string};

// Follow only current analyzed files backwards. A creation ends the lineage;
// crossing a deletion, type change or ambiguous transition would join unrelated files.
function candidates(git:ReturnType<typeof reader>,d:Study,files:Set<string>){
 const {commits,symbols}=d.evolution,tip=commits.at(-1)?.sha;
 if(!tip||!oid.test(tip)||commits.length>500)throw Error('invalid window');
 const priority=new Set<string>();
 for(const s of symbols)for(const i of s.evidence)priority.add(i+':'+s.path);
 const log=git(['log','--first-parent','--diff-merges=first-parent','--no-show-signature','--no-notes','--format=%H %P',...flags,`-n${commits.length}`,tip,'--'],16*MiB).split('\0');
 const paths=new Map([...files].map(p=>[p,p]));
 const rows:Candidate[]=[];
 let pos=0;
 for(let i=commits.length-1;i>=0;i--){
  const [sha,parent]=log[pos++]!.split(' ');
  if(!sha||sha!==commits[i]!.sha)throw Error('non-contiguous history');
  if(i===0&&parent==='')break; // A root commit has no first-parent comparison.
  if(!parent||!oid.test(parent)||(i>0&&parent!==commits[i-1]!.sha))throw Error('non-contiguous history');
  const moves=new Map<string,string>();
  while(log[pos]?.trimStart().startsWith(':')){
   const raw=log[pos++]!.trimStart();
   const m=/^:(\d{6}) (\d{6}) ([a-f0-9]+) ([a-f0-9]+) ([AMDT]|R\d{3})$/.exec(raw);
   if(!m)throw Error('invalid delta');
   const kind=m[5]![0],oldPath=log[pos++]!,path=kind==='R'?log[pos++]!:oldPath;
   // A renamed-away path may have been recreated locally after the pinned tip.
   if(kind==='R')paths.delete(oldPath);
   const current=paths.get(path);
   if(!current)continue;
   if(kind!=='M')paths.delete(path);
   if(!valid(oldPath)||extname(oldPath)!==extname(path)||!/^100(644|755)$/.test(m[2]!)||
      (kind!=='A'&&!/^100(644|755)$/.test(m[1]!)))continue;
   if(kind==='R')moves.set(oldPath,current);
   if(kind==='M'&&m[3]===m[4])continue;
   rows.push({sha,parent,path,oldPath,priority:priority.has(i+':'+current),raw:raw+'\0'+oldPath+'\0'+(kind==='R'?path+'\0':'')});
  }
  for(const [from,current] of moves)paths.set(from,current);
 }
 return rows.sort((a,b)=>Number(b.priority)-Number(a.priority));
}

function patches(root:string,d:Study,files:Set<string>,pack:SourcePack){
 const git=reader(root);
 const rows=candidates(git,d,files);
 let total=0;
 for(const row of rows.slice(0,128)){
  const {sha,parent,path,oldPath,raw}=row;
  try{
   const result=git(['diff-tree','--no-commit-id','-r',...flags,'-p','-U3',parent,sha,'--',...new Set([oldPath,path])],512*1024);
   // Require exactly one delta, including both modes, blob IDs and literal paths.
   if(!result.startsWith(raw+'\0diff --git '))continue;
   const patch=result.slice(raw.length+1);
   if(patch.includes('\0')||(!patch.includes('\n@@ ')&&!raw.endsWith(' R100\0'+oldPath+'\0'+path+'\0')))continue;
   const size=Buffer.byteLength(patch);
   if(total+size>12*MiB)break;
   pack.diffs.push({sha,parent,path,oldPath,patch});total+=size;
  }catch{/* unavailable, oversized or invalid UTF-8: no synthetic patch */}
 }
 if(pack.diffs.length<rows.length)pack.warnings.push('部分差异不可取回、非文本或超限（最多尝试 128 项，每项 512 KiB，合计 12 MiB）。');
}

export function buildSourcePack(root:string,d:Study,options:{source:boolean;diff:boolean}):SourcePack{
 const pack:SourcePack={files:Object.create(null),blobs:Object.create(null),diffs:[],warnings:[]};
 if(options.source!==true&&options.diff!==true)return pack;
 if(!/^[a-f0-9]{64}$/.test(d.snapshot.stamp))throw Error('缺少有效的 snapshot.stamp');
 root=resolve(root);
 const files=snapshot(root,d,pack,options.source===true);
 if(options.diff===true){
  try{patches(root,d,files,pack)}catch{pack.warnings.push('无法核验本地 Git 首父历史，未打包差异。')}
 }
 return pack;
}
