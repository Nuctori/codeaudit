import {expect,it,vi} from 'vitest';
import * as decoder from '../../src/scip/decode';
import {scanProject} from '../../src';
import {architecture} from '../../src/lab/architecture';
import {callEvidence} from '../../src/lab/callEvidence';
import {buildIR} from '../../src/lab/ir';
import type {ScanReport} from '../../src/core/types';

const root='scripts/precision-check/ts';
it('rolls back partial entities and relations if SCIP enrichment fails after emitting metadata',async()=>{
 const scip=root+'/index.scip',report=await scanProject(root,{scip});
 const index=await decoder.decodeIndex(scip,true);
 const info=index.documents.at(-1)!.symbols.at(-1)!;
 Object.defineProperty(info,'relationships',{get(){throw Error('late metadata failure')}});
 const mock=vi.spyOn(decoder,'decodeIndex').mockResolvedValueOnce(index);
 try{
  const ir=await buildIR(root,report,scip);
  expect(ir.verifiedFiles).toEqual([]);
  expect(ir.relations.some(r=>r.provider==='scip')).toBe(false);
  expect(ir.entities.some(e=>e.scipKind||e.id.startsWith('symbol:'))).toBe(false);
  expect(ir.relations.some(r=>r.kind==='CONTAINS')).toBe(true);
 }finally{mock.mockRestore()}
});
async function projection(){
 const report=await scanProject(root,{scip:root+'/index.scip'});
 const caller=report.verdicts.find(v=>v.chunk.scipEdges?.length===2)!.chunk;
 const [first,second]=caller.scipEdges!;
 const withEdges=(scipEdges:unknown):ScanReport=>({...report,verdicts:report.verdicts.map(v=>({...v,chunk:{...v.chunk,scipEdges:v.chunk===caller?scipEdges as typeof caller.scipEdges:[]}}))});
 return {first:first!,second:second!,withEdges};
}
it('keeps snapshot IR and architecture aligned on malformed, contradictory and repeated sites',async()=>{
 const {first,second,withEdges}=await projection();
 const sparse=[...first.range];delete sparse[1];
 const report=withEdges([{...first,range:sparse}, {...first,symbol:' '}, second,second,{...second,symbol:'other'}]);
 expect(architecture(report).evidence).toEqual([]);
 const ir=await buildIR(root,report);
 expect(ir.relations.filter(r=>r.kind==='CALLS')).toEqual([]);
 expect(ir.defects.excludedCalls).toBe(4);
});
it('counts distinct conflicts once regardless of duplicate order or range encoding',async()=>{
 const {first:a,second,withEdges}=await projection();
 const [row,start,,end]=a.range;
 const copy={...a,range:[row,start,end]},b={...a,symbol:'other'},c={...a,target:second.target};
 for(const entries of [[a,copy,b],[a,b,copy],[b,a,copy],[a,b,a,b],[a,b,c,b,c,copy]]){
  const report=withEdges([...entries,second]);
  const expected=entries.includes(c)?3:2;
  expect(callEvidence(report,report.verdicts.map(v=>v.chunk)).rejected).toBe(expected);
  expect((await buildIR(root,report)).defects.excludedCalls).toBe(expected);
  expect(architecture(report).evidence.map(e=>e.range)).toEqual([second.range]);
 }
});
it('isolates malformed records while preserving one normalized legacy call site',async()=>{
 const {first,withEdges}=await projection();
 const [row,start,,end]=first.range;
 const report=withEdges([null,{...first,range:[row,start,end]}]);
 const graph=architecture(report);
 expect(graph.evidence).toHaveLength(1);
 const ir=await buildIR(root,report);
 expect(ir.relations.filter(r=>r.kind==='CALLS')).toMatchObject([{certainty:'snapshot',range:first.range,to:first.target}]);
 expect(ir.defects.excludedCalls).toBe(1);
});
