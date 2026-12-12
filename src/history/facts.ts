import {observed} from './semantic';
import {unknownReasons} from '../core/unknownReasons';
import {posix, win32} from 'node:path';
import {compareCodepoints} from '../core/determinism';
import {isTestFile, testCoverage} from '../core/gov';
import {tarjan} from '../core/tarjan';
import {Purity, UNKNOWN_TARGET, type ScanReport} from '../core/types';

export interface Fact {
 id:string; hash:string; file:string; dir:string; name:string; line:number; end:number; kind:string;
 purity:'PURE'|'IMPURE'|'UNKNOWN'|null; complexity:number|null; direct:string[]; effects:string[];
 chain:number|null; unknown:number|null; calls:string[]; state:string[]; parseError:boolean;
 cycle:boolean|null; scipEdges?:{target:string;symbol:string;range:readonly number[]}[]; covered:boolean|null;
 unknownReasons?:Record<string,number>; writeKinds?:Record<string,string>;
}

function relativeFile(root:string, file:string):string {
 const style = posix.isAbsolute(file) && !file.startsWith('//') ? posix : win32;
 return posix.normalize((style.isAbsolute(file) ? style.relative(root, file) : file).replace(/\\/g, '/'));
}

/** Keep logical identities aligned with measure(), independent of source hash or absolute scan root. */
export function facts(report:ScanReport):Fact[] {
 const semantic=report.stats.semantic;
 const verdicts = observed(report).map(v => {
  const file = relativeFile(report.root, v.chunk.file);
  return file === v.chunk.file ? v : {...v, chunk:{...v.chunk, file}};
 }).sort((a,b) => compareCodepoints(a.chunk.file,b.chunk.file) || a.chunk.line-b.chunk.line || compareCodepoints(a.chunk.key,b.chunk.key));
 const coverage = semantic?null:testCoverage(verdicts);
 const uncovered = new Set(coverage?.uncovered.map(c => c.key));
 const occurrences = new Map<string,number>();
 const ids = new Map<string,string>();
 const families = new Map<string,string>();
 for (const {chunk:c} of verdicts) {
  const family = JSON.stringify([c.file,c.name]);
  const index = (occurrences.get(family) ?? 0) + 1;
  occurrences.set(family,index);
  ids.set(c.key,`${family}#${index}`);
  families.set(c.key,family);
 }
 // Only same-file overloads share a family. Keep all resolved calls in the evidence.
 const edges = new Map<string,Set<string>>();
 const rows = verdicts.map(({chunk:c,purity,effects,chain}):Fact => {
  const calls:string[] = [];
  const targets = new Set<string>();
  for (const key of c.calls) {
   const id = ids.get(key);
   if (key === UNKNOWN_TARGET || id === undefined) continue;
   calls.push(id);
   if (key !== c.key && (!c.name || families.get(c.key) !== families.get(key))) targets.add(key);
  }
  edges.set(c.key,targets);
  return {
   id:ids.get(c.key)!, hash:c.id, file:c.file, dir:posix.dirname(c.file), name:c.name,
   line:c.line, end:c.endLine, kind:c.kind ?? 'unknown', complexity:c.complexity ?? null,
   purity:semantic?null:purity === Purity.PURE ? 'PURE' : purity === Purity.IMPURE ? 'IMPURE' : 'UNKNOWN',
   direct:[...c.direct].sort(compareCodepoints), effects:semantic?[]:[...effects].sort(compareCodepoints),
   chain:!semantic&&Number.isFinite(chain) ? chain : null, unknown:semantic?null:c.unknownSites,
   ...(semantic?.mode==='scip'?{scipEdges:(c.scipEdges??[]).map(e=>({target:ids.get(e.target)!,range:e.range,symbol:e.symbol}))}:{}),
   calls:calls.sort(compareCodepoints), state:[...c.stateWrites].sort(compareCodepoints),
   parseError:c.parseError === true, cycle:false,
   ...(c.unknownSites?{unknownReasons:unknownReasons(c)}:{}),
   ...(c.stateWrites.length?{writeKinds:Object.fromEntries(c.stateWrites.map(w=>[w,c.stateScopes?.[w]?.kind??'unknown']))}:{}),
   covered:!coverage||coverage.status==='no-tests'||isTestFile(c.file) ? null : !uncovered.has(c.key),
  };
 });
 if(semantic?.mode==='syntax')return rows.map(row=>({...row,cycle:null}));
 const cyclic = new Set<string>();
 for (const group of tarjan(ids.keys(),edges)) {
  if (group.length > 1) for (const key of group) cyclic.add(ids.get(key)!);
 }
 for (const row of rows) row.cycle = cyclic.has(row.id);
 return rows;
}
