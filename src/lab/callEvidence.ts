import type {Chunk,ScanReport} from '../core/types';
import {position} from '../scip/bindings';

export type Site={from:string;to:string;path:string;targetPath:string;symbol:string;range:readonly number[]};

/** Structural checks only. A saved observation is not a fresh source/index witness. */
export function callEvidence(report:ScanReport,chunks:readonly Chunk[]){
 const status=report.stats.semantic;
 const sites=new Map<string,Site|null>();let rejected=0;
 if(status?.mode!=='scip'||!Number.isSafeInteger(status.matched)||status.matched<=0)return {sites,rejected};
 // A non-conflicting site already stores its sole observation. Allocate a set only on conflict.
 const conflicts=new Map<string,Set<string>>();
 const identity=(site:Site)=>JSON.stringify([site.from,site.to,site.symbol]);
 const targets=new Map<string,Chunk|null>();
 for(const c of chunks)targets.set(c.key,targets.has(c.key)||c.parseError?null:c);
 for(const c of chunks){
  if(!targets.get(c.key)||!Array.isArray(c.scipEdges))continue;
  for(const e of c.scipEdges){
   const t=targets.get(e?.target),r:readonly number[]=e?.range;
   if(!t||typeof e.symbol!=='string'||!e.symbol.trim()||!Array.isArray(r)||
     ![3,4].includes(r.length)||!Array.from(r).every(v=>Number.isSafeInteger(v)&&v>=0)||
     r.length===4&&r[0]!==r[2]||r[1]!>=r.at(-1)!||r[0]!<c.line-1||r[0]!>=c.endLine){rejected++;continue}
   const range=[r[0]!,r[1]!,r[0]!,r.at(-1)!];
   const key=position(c.file,range),prior=sites.get(key);
   const site={from:c.key,to:t.key,path:c.file,targetPath:t.file,symbol:e.symbol,range};
   if(prior===undefined)sites.set(key,site);
   else if(prior===null)conflicts.get(key)!.add(identity(site));
   else if(prior.from!==site.from||prior.to!==site.to||prior.symbol!==site.symbol){
    conflicts.set(key,new Set([identity(prior),identity(site)]));
    sites.set(key,null);
   }
  }
 }
 for(const observations of conflicts.values())rejected+=observations.size;
 return {sites,rejected};
}
