import {randomUUID} from 'node:crypto';
import {closeSync, openSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import {basename, dirname, join, resolve} from 'node:path';
import {changedImpact} from '../core/influence';
import {renderTechdebtHtml} from '../core/htmlreport';
import {replay, type Frame} from './git';
import {definitions, measure} from './metrics';
import {page} from './view';
import {readWindow,evolution} from './evolution';
import {renderEvolution} from './evolutionView';
import {facts, type Fact} from './facts';
import {observed} from './semantic';
import {metricEvidence} from './evidence';

export function timeline(frames:Frame[]) {
 const rows=frames.map(({report, ...meta},i)=>{
  const paths=new Set(meta.files);
  // Include callers that disappear with removed or renamed files as well.
  const prev=frames[i-1]?.report;
  const before=prev && prev.stats.semantic?.mode===report.stats.semantic?.mode && report.stats.semantic?.mode!=='syntax' ? changedImpact(observed(prev),paths).affected:[];
  const now=report.stats.semantic?.mode==='syntax'?[]:changedImpact(observed(report),paths).affected;
  const callers=new Map<string,string>();
  for(const c of [...before,...now]) callers.set(JSON.stringify([c.file,c.name,c.line]),`${c.file}:${c.line} · ${c.name} → ${c.viaName ?? '?'} · ${c.depth} 层`);
  return {...meta,semantic:report.stats.semantic,...measure(report),callers:[...callers.values()]};
 });
 return rows;
}
import {churn} from './churn';
import {privateSnapshot} from './private';
type PrivateData={history:Awaited<ReturnType<typeof churn>>,definitions:Record<string,string>};
export async function runReview(args:string[]){
 const root=resolve(args.shift()||'.');
 let out='',limit=30,enabled=false;
 while(args.length){
  const option=args.shift();
  if(option==='--private-source')enabled=true;
  else if(option==='--html')out=args.shift()||'';
  else if(option==='--limit')limit=Number(args.shift());
  else throw Error('未知选项 '+option);
 }
 if(!enabled||! /\.html?$/i.test(out)||!Number.isSafeInteger(limit)||limit<1||limit>500)throw Error('用法：review <目录> --private-source --html <本地文件.html> [--limit 30]');
 const snapshot=await privateSnapshot(root);
 const {report}=snapshot, nodes=facts(report);
 const history=await churn(root,nodes,limit);
 const incoming=new Map<string,number>();
 for(const n of nodes)for(const id of n.calls)incoming.set(id,(incoming.get(id)||0)+1);
 const signals=new Set(measure(report).issues.map(i=>JSON.stringify([i.file,i.line])));
 const definitions:Record<string,string>=Object.create(null);
 for(const n of nodes){
  const code=snapshot.definitions[n.id];
  if(code&&(signals.has(JSON.stringify([n.file,n.line]))||history.edits[n.id]||n.cycle||n.calls.length>=10||(incoming.get(n.id)||0)>=10))definitions[n.id]=code;
 }
 const html=dashboard([{sha:'私有快照',subject:'工作区静态分析 · 修改次数仅来自已提交历史',date:report.stats.scannedAt,files:[],report}],basename(root),{definitions,history});
 writeDashboard(out,html);
 console.log(`私有报告 · ${report.stats.files} 文件 · ${nodes.length} 符号 · ${Object.keys(definitions).length} 定义 · ${history.count} 次对比`);
}
export function dashboard(frames:Frame[],name:string,privateData?:PrivateData,evolutionPage?:string) {
 const last=frames[frames.length-1];
 if(!last) throw Error('没有可回放的 Git 提交');
 const detail=last.report.stats.semantic?null:renderTechdebtHtml(last.report.verdicts,last.report.stats,{title:'最新快照 · '+last.sha.slice(0,8)});
 // Intern equal facts across commits. Preserve row order and source coordinates.
 const pool:Fact[]=[];
 const index=new Map<string,number>();
 const snapshots=frames.map(({report})=>facts(report).map(fact=>{
  const key=JSON.stringify(fact);
  const known=index.get(key);
  if(known!==undefined) return known;
  const id=pool.push(fact)-1;
  index.set(key,id);
  return id;
 }));
 const rows=timeline(frames);
 const locations:string[]=[];
 const ids=new Map<string,number>();
 const records=rows.map((row,i)=>{
  const evidence=metricEvidence(snapshots[i]!.map(id=>pool[id]!),row.issues,row.metrics);
  return Object.fromEntries(Object.entries(evidence).map(([key,lines])=>[key,lines.map(line=>{
   if(!ids.has(line))ids.set(line,locations.push(line)-1);
   return ids.get(line)!;
  })]));
 });
 return page(JSON.stringify({name,rows,defs:definitions,detail,pool,snapshots,locations,records,privateData,evolutionPage}).replace(/</g,'\\u003c'));
}
export async function runHistory(args:string[]){
 const root=resolve(args[0]&&!args[0].startsWith('-')?args.shift()!:'.');
 let limit=30,out='';
 while(args.length){
  const option=args.shift(), value=args.shift();
  if(option==='--html' && value && /\.html?$/i.test(value)) out=value;
  else if(option==='--limit' && value && /^\d+$/.test(value)) limit=Number(value);
  else throw Error('用法: history [目录] --html <file.html> [--limit 30]');
 }
 if(!out||!Number.isSafeInteger(limit)||limit<1) throw Error('需要 --html <file.html> 和正整数范围');
 const {frames,hits}=await replay(root,limit);
 const latest=frames.at(-1);
  const evolutionPage=latest?renderEvolution(evolution(readWindow(root,Math.min(500,limit),latest.sha))):undefined;
  const html = dashboard(frames, basename(root),undefined,evolutionPage);
 writeDashboard(out,html);
 console.log(`${frames.length} 个快照 · ${hits} 个缓存命中 · ${out}`);
}

export function writeDashboard(out:string,html:string){
 const target = resolve(out);
 const temp = join(dirname(target), `.codeaudit-${randomUUID()}.tmp`);
 // Only clean up a file we successfully created. Never truncate the previous report.
 const fd = openSync(temp, 'wx', 0o600);
 try {
  try {
   writeFileSync(fd, html, 'utf8');
  } finally {
   closeSync(fd);
  }
  renameSync(temp, target);
 } catch (error) {
  rmSync(temp, {force:true});
  throw error;
 }
}
