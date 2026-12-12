import {create,toBinary} from '@bufbuild/protobuf';
import {IndexSchema,PositionEncoding} from '@scip-code/scip';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {scanProject} from '../src/index';

type Edge=readonly [string,string,string,string,number?,number?];
type Occ={range:number[],symbol:string,symbolRoles:number};
// Explicit test evidence only. Never derive the expected edges from an analyzer output.
export function fixtureIndex(root:string,edges:readonly Edge[]){
 const docs=new Map<string,{relativePath:string,text:string,occurrences:Occ[],positionEncoding:PositionEncoding}>();
 const hits=new Map<string,number[][]>();
 function at(file:string,token:string,ordinal?:number){
  if(!docs.has(file))docs.set(file,{relativePath:file,text:readFileSync(join(root,file),'utf8'),occurrences:[],positionEncoding:PositionEncoding.UTF16CodeUnitOffsetFromLineStart});
  const doc=docs.get(file)!,key=JSON.stringify([file,token]);
  let all=hits.get(key);
  if(!all){
   const escaped=token.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
   const rx=new RegExp('(?<![\\p{L}\\p{N}_$])'+escaped+'(?![\\p{L}\\p{N}_$])','gu');
   all=doc.text.split('\n').flatMap((line,n)=>[...line.matchAll(rx)].map(m=>[n,m.index!,m.index!+token.length]));hits.set(key,all);
  }
  const range=all.at(ordinal??-1);if(!range)throw Error(`Missing fixture location ${file}:${token}#${ordinal}`);
  return {doc,range};
 }
 for(const [from,token,to,name,site,def=0] of edges){
  const d=at(to,name,def),r=at(from,token,site),symbol=`fixture project x 1 ${to}/${name}(${def}).`;
  d.doc.occurrences.push({range:d.range,symbol,symbolRoles:1});r.doc.occurrences.push({range:r.range,symbol,symbolRoles:0});
 }
 return toBinary(IndexSchema,create(IndexSchema,{documents:[...docs.values()]}));
}
export async function scanIndexed(root:string,edges:readonly Edge[],opts?:Parameters<typeof scanProject>[1]){
 const dir=mkdtempSync(join(tmpdir(),'ca-test-index-')),scip=join(dir,'index.scip');
 try{
  writeFileSync(scip,fixtureIndex(root,edges));
  const report=await scanProject(root,{...opts,scip});
  rmSync(dir,{recursive:true,force:true});return report;
 }catch(primary){
  try{rmSync(dir,{recursive:true,force:true})}catch(secondary){throw new AggregateError([primary,secondary])}
  throw primary;
 }
}
