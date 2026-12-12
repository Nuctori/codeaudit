import type {Chunk} from './types';

/** Origin of unresolved sites, never evidence that a call is pure. Missing legacy metadata stays unclassified. */
export function unknownReasons(c:Chunk):Record<string,number>{
 const out:Record<string,number>=Object.create(null);
 let remaining=c.unknownSites;
 for(const site of c.unknownCalls??[]){
  if(remaining<=0)break;
  const origin=site?.origin;
  const reason=origin && ['standard','external','project','local','dynamic','unclassified'].includes(origin)?origin:
   String(site?.root).startsWith('literal:')?'standard':site?.root==='self'?'local':'unclassified';
  out[reason]=(out[reason]??0)+1;
  remaining--;
 }
 if(remaining>0)out.unclassified=(out.unclassified??0)+remaining;
 return out;
}
