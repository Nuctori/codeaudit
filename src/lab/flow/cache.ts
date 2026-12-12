import {createHash} from 'node:crypto';
import {lstatSync,mkdirSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import type {SyntaxNode} from '../../lang/pack';
import type {solve} from './solve';
import {MAX_BLOCKS,type Role} from './cfg';

// Store only solver facts, never the node, raw text, literal environment, verdict or path.
export type Solved=ReturnType<typeof solve>&{limitations:string[]};
const digest=(text:string)=>createHash('sha256').update(text).digest('hex');
const ENTRY_BYTES=2*1024*1024;
const version='flow-v3';
const prefix=version+'-';

/** Optional trusted local cache; checksum detects damaged entries, not malicious writers. */
export function flowCache(dir:string|undefined,maxBytes:number){
 if(!dir||!maxBytes)return;
 let remaining=maxBytes;
 try{
  mkdirSync(dir,{recursive:true,mode:0o700});
  if(!lstatSync(dir).isDirectory())return;
  for(const name of readdirSync(dir)){
   if(name.startsWith(prefix)&&name.endsWith('.json'))remaining-=lstatSync(join(dir,name)).size;
  }
 }catch{return}
 return (fn:SyntaxNode,body:SyntaxNode,role:Role,language:string,compute:()=>Solved):Solved=>{
  // Include raw function bytes via SHA, not normalized chunk ID: comments can shift line evidence.
  // Unchanged tokens may have a different structure after a file-wide grammar retry.
  const key=digest(JSON.stringify([version,language,role,body.type,body.startIndex-fn.startIndex,body.endIndex-fn.startIndex,fn.type,fn.startPosition.row,fn.startPosition.column,fn.toString(),fn.text]));
  const file=join(dir,prefix+key+'.json');
  try{
   const stat=lstatSync(file,{throwIfNoEntry:false});
   if(stat?.isFile()&&stat.size<=Math.min(ENTRY_BYTES,maxBytes)){
    const record=JSON.parse(readFileSync(file,'utf8'));
    if(record.key===key&&record.checksum===digest(key+JSON.stringify(record.value))){
     const value=record.value as Solved;
     if(Array.isArray(value.blocks)&&value.blocks.length>=2&&value.blocks.length<=MAX_BLOCKS&&
      [value.edges,value.defUse,value.slices,value.controlDeps,value.limitations].every(Array.isArray))return value;
    }
   }
  }catch{ /* unreadable or truncated: solve again */ }
  const value=compute();
  if(remaining>0){
   const bytes=JSON.stringify({key,checksum:digest(key+JSON.stringify(value)),value});
   const size=Buffer.byteLength(bytes);
   if(size<=Math.min(remaining,ENTRY_BYTES)){
    try{writeFileSync(file,bytes,{mode:0o600,flag:'wx'});remaining-=size}catch{ /* never overwrite an existing entry */ }
   }
  }
  return value;
 };
}
