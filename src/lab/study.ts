import {createHash} from 'node:crypto';
import {closeSync,fstatSync,openSync,readSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {defaultPacks,scanProject} from '../index';
import {discoverFiles} from '../engine/scan';
import {compareCodepoints as cmp} from '../core/determinism';
import {unknownReasons} from '../core/unknownReasons';
import {readWindow,type Revision} from '../history/evolution';
import {releaseGraph,type ReleaseOptions} from './release';
import {scopes} from './scopes';
import {coupling} from './coupling';
import {startup} from './startup';
import {scanWitness} from '../scip/bindings';
import {findings} from './findings';
import {recover} from './recovery';
import {responsibility} from './responsibility';
import {regressions} from './decay';
import {architecture} from './architecture';
import {mining} from './mining';
import {buildIR} from './ir';
import {programFlow} from './flow';
import {compareLayers,frontier} from './cross';

import {classifyOrigin,originSummary,type Evidence} from './origin';
import {prepareProjection} from '../scip/projection';
import {projectEvidence} from '../scip/project';
import type {FlowOptions} from './flow';
export interface StudyOptions { release?:ReleaseOptions; scip?:string; limit?:number; flow?:FlowOptions; roslynConfig?:string;native?:string;context?:string;conditional?:boolean;inter?:boolean|'deep' }
/** Guard multi-pass evidence joins against a work tree edited mid-study. */
export function sourceStamp(root:string,origins?:Map<string,Evidence>,onChunk?:(name:string,size:number,chunk:Buffer)=>void){
 const h=createHash('sha256');
 const buffer=Buffer.allocUnsafe(256*1024);
 for(const name of discoverFiles(root,defaultPacks).keys()){
  const fd=openSync(join(root,name),'r');
  try{
   const {size}=fstatSync(fd);
   h.update(JSON.stringify([name,size]));
   if(!size)onChunk?.(name,0,Buffer.alloc(0));
   for(let remaining=size;remaining>0;){
    const bytes=readSync(fd,buffer,0,Math.min(buffer.length,remaining),null);
    if(!bytes)throw Error('分析期间源码发生变化：'+name);
    if(origins&&remaining===size)origins.set(name,classifyOrigin(name,buffer.toString('utf8',0,Math.min(2048,bytes))));
    h.update(buffer.subarray(0,bytes));
    onChunk?.(name,size,buffer.subarray(0,bytes));
    remaining-=bytes;
   }
   if(fstatSync(fd).size!==size)throw Error('分析期间源码发生变化：'+name);
  }catch(primary){
   try{closeSync(fd)}catch(close){throw new AggregateError([primary,close],'计算源码指纹与关闭文件均失败')}
   throw primary;
  }
  closeSync(fd);
 }
 return h.digest('hex');
}
function revisions(root:string,limit:number):{history:'disabled'|'unavailable'|'empty'|'observed';window:Revision[]}{
 if(limit===0)return {history:'disabled',window:[]};
 try{
  const window=readWindow(root,limit);
  return {history:window.length?'observed':'empty',window};
 }catch(e){
  const err=e as NodeJS.ErrnoException & {stderr?:Buffer|string};
  if(err.code==='ENOENT'||/not a git repository|不是一个 git 仓库/i.test(String(err.stderr)))return {history:'unavailable',window:[]};
  throw e;
 }
}
export async function study(directory:string,options:StudyOptions={}){
 const root=resolve(directory),limit=options.limit??30;
 if(!Number.isSafeInteger(limit)||limit<0||limit>500)throw Error('study --limit 取值 0–500');
 const labels=new Map<string,Evidence>();
 const stamp=sourceStamp(root,labels);
 const {history,window}=revisions(root,limit);
 if(options.context&&(!options.roslynConfig||!options.scip))throw Error('--context 需要 --scip 与 --roslyn-config');
 const verifyContext=():{mode:string;files:number;assemblies:number;gaps:number;sourceFingerprint:string;projectFingerprint:string;configSha256:string}|undefined=>
  options.context?require('../../scripts/context/index.cjs').verifyContext(root,options.roslynConfig,options.context):undefined;
 const context=verifyContext();
 const projection=options.conditional?prepareProjection(options.scip,options.native,options.roslynConfig):undefined;
 const run=<T>(fn:()=>T)=>projection?projection.run(fn):fn();
 const report=await run(()=>scanProject(root,{scip:options.scip,useCache:false}));
 const meta=report.stats.semantic!;
 const ir=await buildIR(root,report,options.scip);
 const graph=architecture(report);
 const edges=graph.evidence.map(e=>({from:e.path,to:e.targetPath,caller:e.from,callee:e.to,range:e.range,symbol:e.symbol}));
 // Independent projections must agree before history or impact is attached.
 const edgeId=(a:string,b:string,r:readonly number[])=>JSON.stringify([a,b,...r]);
 const calls=new Set(ir.relations.filter(r=>r.kind==='CALLS').map(r=>edgeId(r.from,r.to,r.range??[])));
 if(calls.size!==edges.length||edges.some(e=>!calls.has(edgeId(e.caller,e.callee,e.range)))||ir.verifiedFiles.length!==meta.matched)
  throw Error('调用与索引快照不一致，已中止报告生成。请重新核验同一份索引及源码。');
 const verified=new Set(ir.verifiedFiles);
 const project=projectEvidence(meta,options.scip,options.roslynConfig,edges,options.native,context);
 const release=options.release?await releaseGraph(options.release,meta,options.scip):null;
 if(release&&(!project?.native||release.sdk!==project.sdk||release.producer!==project.native.producer))throw Error('发布与全仓索引的 SDK 或原生证据版本不一致');
 const dependencies=project?.native?.relations??[];
 const flow=await run(()=>programFlow(root,report,{accessors:true,...options.flow}));
 const inter=options.inter?await run(async()=>(await import('./inter.js')).interFlow(root,report,flow,options.inter==='deep')):null;
 const changes=await mining(root,report,window);
 const regress=regressions(changes.symbols);
 const verifiedFiles=ir.verifiedFiles;
 const graphs=scopes(graph.modules.map(m=>({path:m.path,origin:labels.get(m.path)?.origin??'unknown'})),edges,dependencies,release,changes.pairs,
  project?.native?.possible.flatMap(p=>p.candidates.map(c=>({from:p.file,to:c.file})))??[],verifiedFiles);
 const product=new Set(graphs.metrics.filter(x=>x.businessFanIn!==null).map(x=>x.path));
 const useBusiness=!release&&product.size>0;
 const included=(e:{from:string;to:string})=>!useBusiness||product.has(e.from)&&product.has(e.to);
 const coreCalls=release?.calls??edges.filter(included);
 const coreFiles=release?.files??(useBusiness?[...product]:verifiedFiles);
 const coreDeps=release?.dependencies??dependencies.filter(included);
 const loops=coupling(root,coreCalls,window);
 const recovery=coreFiles.length?recover(coreFiles,coreCalls,coreDeps,changes.pairs):null;
 const roles=responsibility(report,ir);
 const entry=startup(root,window.at(-1)?.sha,scanWitness(meta)?.verified??new Map());
 const focus=release?'runtime':useBusiness?'business':'total';
 if(sourceStamp(root)!==stamp)throw Error('分析期间源码发生变化，已中止跨快照关联，请重试。');
 const conditional=projection?.verify(project?.native?.digest);
 if(conditional?.files.some(f=>!verified.has(f)))throw Error('条件编译投影缺少索引见证');
 if(context&&JSON.stringify(context)!==JSON.stringify(verifyContext()))throw Error('分析期间工程上下文发生变化');
 const symbols=report.verdicts.map(({chunk:c,effects,chainPath,throwsTypes})=>({
  key:c.key,file:c.file,line:c.line,end:c.endLine,name:c.name,kind:c.kind??'unknown',
  complexity:c.complexity??null,nesting:c.nesting,parseError:!!c.parseError,
  direct:[...c.direct].sort(cmp),observed:meta.mode==='scip'?[...effects].sort(cmp):null,
  chain:meta.mode==='scip'?chainPath:null,throws:throwsTypes,reads:c.stateReads,writes:c.stateWrites,
  scopes:c.stateScopes,unknown:unknownReasons(c),unknownSites:c.unknownSites
 })).sort((a,b)=>cmp(a.file,b.file)||a.line-b.line||cmp(a.key,b.key));
 const pairs=compareLayers(changes.pairs,edges,verified);
 const max=new Map<string,number>(),count=new Map<string,number>();
 for(const x of symbols){
  if(x.kind!=='function'||x.parseError||x.complexity===null)continue;
  count.set(x.file,(count.get(x.file)??0)+1);
  max.set(x.file,Math.max(max.get(x.file)??0,x.complexity));
 }
 const modules=new Map(graph.modules.map(m=>[m.path,m]));
 const touched=new Map(changes.files.map(x=>[x.path,x]));
 const paths=new Set([...labels.keys(),...symbols.map(s=>s.file),...touched.keys()]);
 const rows=[...paths].sort(cmp).map(path=>{
  const edits=touched.get(path),m=modules.get(path);
  return {path,...(labels.get(path)??classifyOrigin(path)),complexity:max.get(path)??null,functions:count.get(path)??0,
   touches:edits?.touches??null,trend:edits?.trend??null,lifecycle:edits?.lifecycle??null,
   verified:verified.has(path),fanIn:m?.fanIn??null,fanOut:m?.fanOut??null};
 });
 const origins=originSummary(rows,symbols,edges,flow.functions,meta.mode==='scip');
 const best=frontier(rows);
 const hotspots=rows.map(row=>({...row,frontier:best.has(row.path)})).sort((a,b)=>Number(b.frontier)-Number(a.frontier)||(b.touches??-1)-(a.touches??-1)||cmp(a.path,b.path));
 const commits=window.map(({sha,date,changes})=>({sha,date,count:changes.length}));
 const {pairs:_pairs,...evolution}=changes;
 const limitations=[...new Set([...meta.warnings,...ir.limitations,...graph.limitations,...flow.limitations,...changes.limitations,...(inter?.limitations??[]),
   ...(project?.native?['Roslyn 控制流按原生执行体统计；候选派发限当前程序集与显式直接源码引用，非真实运行轨迹。',...project.native.limitations]:[]),
   '部分 C# 条件写入由双语法区间见证；通用语句流不展开隐式空值短路，写入不代表必然执行。',
   'C# 扩展块仅在接收者与成员边界均可核验时按原始范围投影，不是完整语言或运行时证明。',
   '来源是文件路径或首部标记的推断，不是人工标签。路径包含历史记录；未度量项不计入分层前沿。',
  ...(window.length?['静态事实取当前工作区，修改次数取提交历史；同路径不保证同一逻辑实体。']:['没有可用的相邻提交对比，演化不可评估。'])])];
 return {schema:'codeaudit.study/1',snapshot:{...meta,stamp,history,scanned:report.stats.files,parseErrors:report.stats.parseErrors,skipped:report.stats.skippedFiles},
  hotspots,origins,project:project&&{...project,native:project.native&&{...project.native,relations:undefined}},context,conditional,inter,
   release,dependencies:project?.native?dependencies:undefined,scopes:graphs,quality:{entry,focus,regress,loops,recovery,roles,findings:findings(coreFiles,symbols,regress,recovery,roles)},symbols,edges,ir,graph,flow,evolution,pairs,commits,limitations};
}
export type Study=Awaited<ReturnType<typeof study>> & {
  sourcePack?:import('./source-pack').SourcePack;
  knowledge?:import('./knowledge').Knowledge;
};
