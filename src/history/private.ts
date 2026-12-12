import {createHash} from 'node:crypto';
import {closeSync, constants, fstatSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, extname, isAbsolute, join, relative, resolve, sep} from 'node:path';
import type Parser from 'web-tree-sitter';
import {defaultPacks, scanProject, type ScanReport} from '../index';
import {chunkId} from '../core/hash';
import {normalizeCode} from '../lang/ts-query';
import {initParser, loadLanguage, parseOriginal} from '../loader';
import {facts, type Fact} from './facts';

const ignored = new Set(['node_modules','.git','.hg','.svn','.godot','.codeaudit','dist','build','out','target','bin','obj','vendor','.venv','venv','__pycache__','.mypy_cache','.pytest_cache','.next','.nuxt','coverage','library','logs','temp','hybridclrdata','usersettings']);
const packs = new Map(defaultPacks.flatMap(pack=>pack.extensions.map(ext=>[ext,pack] as const)));
const digest = (bytes:Buffer)=>createHash('sha256').update(bytes).digest('hex');
function inside(root:string, path:string){
 const rel=relative(root,path);
 return rel!=='' && rel!=='..' && !rel.startsWith('..'+sep) && !isAbsolute(rel);
}

// Only ordinary, supported files enter the mirror. Pin file identity before reading.
function copySources(root:string, mirror:string){
 const hashes=new Map<string,string>();
 function walk(dir:string, depth:number){
  if(depth>512)throw Error('私有扫描目录过深');
  for(const ent of readdirSync(dir,{withFileTypes:true})){
   if(ent.isSymbolicLink()||(!ent.isDirectory()&&!ent.isFile())||/[\\:]/.test(ent.name))continue;
   if(ent.isDirectory()?ignored.has(ent.name.toLowerCase()):!packs.has(extname(ent.name)))continue;
   const path=join(dir,ent.name);
   const info=lstatSync(path,{bigint:true});
   if(info.isSymbolicLink()||!inside(root,realpathSync.native(path)))continue;
   if(info.isDirectory()){walk(path,depth+1);continue}
   if(!info.isFile()||info.nlink!==1n)continue;
   const fd=openSync(path,constants.O_RDONLY|(constants.O_NOFOLLOW??0));
   try {
    const stat=fstatSync(fd,{bigint:true});
    if(!stat.isFile()||stat.dev!==info.dev||stat.ino!==info.ino||stat.nlink!==1n||!inside(root,realpathSync.native(path)))throw Error('私有扫描源路径发生变化');
    if(stat.size>10n*1024n*1024n)throw Error(`私有扫描文件超过 10 MiB: ${relative(root,path)}`);
    const bytes=readFileSync(fd);
    const end=fstatSync(fd,{bigint:true});
    if(end.size!==BigInt(bytes.length)||end.mtimeNs!==stat.mtimeNs||end.ctimeNs!==stat.ctimeNs)throw Error('复制期间源码发生变化');
    const file=relative(root,path).split(sep).join('/');
    const dest=join(mirror,file);
    mkdirSync(dirname(dest),{recursive:true,mode:0o700});
    writeFileSync(dest,bytes,{flag:'wx',mode:0o600});
    hashes.set(file,digest(bytes));
   } finally { closeSync(fd) }
  }
 }
 walk(root,0);
 return hashes;
}

// Line spans alone can leak siblings or trailing comments. Match the extractor's
// normalized AST identity and slice the exact syntax node instead of full lines.
function extract(parser:Parser, source:string, rows:Fact[], output:Record<string,string>){
 const pack=packs.get(extname(rows[0]!.file))!;
 const lineCount=source.split('\n').length;
 const key=(kind:string,line:number,end:number,hash:string)=>`${kind}:${line}:${end}:${hash}`;
 const candidates=new Map<string,Fact[]>();
 for(const x of rows){
  if(!['function','class'].includes(x.kind)||!Number.isSafeInteger(x.line)||!Number.isSafeInteger(x.end)||x.line<1||x.end<x.line||x.end>lineCount)continue;
  const k=key(x.kind,x.line,x.end,x.hash);
  const list=candidates.get(k)??[]; list.push(x); candidates.set(k,list);
 }
 if(!candidates.size)return;
 const {tree}=parseOriginal(parser,source);
 try {
  const seen=new Map<string,string|null>();
  const stack=[tree.rootNode];
  while(stack.length){
   const node=stack.pop()!;
   for(const child of node.namedChildren)stack.push(child);
   if(!pack.chunkNodes.includes(node.type)||node.hasError)continue;
   const kind=pack.classNodes.includes(node.type)?'class':'function';
   const k=key(kind,node.startPosition.row+1,node.endPosition.row+1,chunkId(normalizeCode(node)));
   if(!candidates.has(k)||node.startIndex<0||node.endIndex>source.length||node.startIndex>=node.endIndex)continue;
   if(source.slice(node.startIndex,node.endIndex)!==node.text)continue;
   // Some grammars attach an unrelated trailing line comment to the declaration.
   let tail=node;
   while(tail.childCount){
    const child=tail.children.slice().reverse().find(c=>!c.isExtra && !c.type.includes('comment'));
    if(!child)break;
    tail=child;
   }
   const end=tail.endIndex;
   if(end<=node.startIndex||end>node.endIndex)continue;
   const text=source.slice(node.startIndex,end);
   seen.set(k,seen.has(k)?null:text);
  }
  for(const [k,items] of candidates){
   const text=seen.get(k);
   if(text&&items.length===1)output[items[0]!.id]=text;
  }
 }finally{tree.delete()}
}

async function analyze(root:string,mirror:string){
 const hashes=copySources(root,mirror);
 const report={...await scanProject(mirror,{useCache:false}),root};
 const byFile=new Map<string,Fact[]>();
 for(const row of facts(report)){
  if(!hashes.has(row.file))throw Error('分析结果包含未验证的文件');
  const list=byFile.get(row.file)??[];list.push(row);byFile.set(row.file,list);
 }
 const definitions:Record<string,string>=Object.create(null);
 const ParserCtor=await initParser();
 const parsers=new Map<string,Parser>();
 try{
  for(const [file,hash] of hashes){
   const path=join(mirror,file);
   if(!inside(mirror,realpathSync.native(path))||!lstatSync(path).isFile())throw Error('私有镜像路径异常');
   const bytes=readFileSync(path);
   if(digest(bytes)!==hash)throw Error('私有镜像内容不匹配');
   const rows=byFile.get(file);
   if(!rows)continue;
   const source=bytes.toString('utf8');
   if(!Buffer.from(source).equals(bytes))continue;
   const pack=packs.get(extname(file))!;
   let parser=parsers.get(pack.wasm);
   if(!parser){
    const language=await loadLanguage(pack);
    parser=new ParserCtor();parsers.set(pack.wasm,parser);parser.setLanguage(language);
   }
   extract(parser,source,rows,definitions);
  }
 }finally{for(const parser of parsers.values())parser.delete()}
 return {report,definitions};
}

/** Snapshot current local sources only; never run Git, project code or build hooks. */
export async function privateSnapshot(root:string):Promise<{report:ScanReport,definitions:Record<string,string>}>{
 const requested=resolve(root);
 if(process.platform==='win32'&&requested.startsWith('\\\\'))throw Error('私有扫描仅支持本地目录');
 for(let path=requested;;path=dirname(path)){
  const info=lstatSync(path);
  if(info.isSymbolicLink()||!info.isDirectory())throw Error('私有扫描路径必须为非链接目录');
  if(path===dirname(path))break;
 }
 const base=realpathSync.native(requested), temp=realpathSync.native(tmpdir());
 if(base===temp||inside(base,temp))throw Error('临时目录必须独立于源码树');
 const mirror=mkdtempSync(join(temp,'codeaudit-private-'));
 let result;
 try {result=await analyze(base,mirror)}
 catch(error){
  try{rmSync(mirror,{recursive:true,force:true})}catch(cleanup){throw new AggregateError([error,cleanup],'私有扫描和清理均失败')}
  throw error;
 }
 rmSync(mirror,{recursive:true,force:true});
 return result;
}
