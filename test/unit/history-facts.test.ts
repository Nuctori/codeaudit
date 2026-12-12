import {expect, it} from 'vitest';
import {Purity, UNKNOWN_TARGET, type Chunk, type ScanReport, type Verdict} from '../../src/core/types';
import {testCoverage} from '../../src/core/gov';
import {graphMetrics} from '../../src/core/topology';

function symbol(key:string, overrides:Partial<Chunk> = {}): Verdict {
 const chunk:Chunk = {
  key, id:`hash-${key}`, file:'src/main.ts', name:key, line:1, endLine:3, kind:'function', nesting:0,
  direct:new Set(), calls:new Set(), unknownSites:0, unknownCalls:[], thrownTypes:[], catches:[],
  stateReads:[], stateWrites:[], ...overrides,
 };
 return {chunk,purity:Purity.PURE,chain:Infinity,chainDev:Infinity,chainPath:[],chainCertain:true,
  effects:new Set(),throwsTypes:[],stateDeps:[],provenance:'static'};
}
function report(verdicts:Verdict[],root='/repo'): ScanReport {
 return {root,mode:'audit',verdicts,stats:{files:0,chunks:verdicts.length,skippedFiles:0,parseErrors:0,pure:0,
  impure:0,unknown:0,annotationRejected:[],annotationUnmatched:[],impureApplied:0,unknownRate:0,cycles:0,
  cachedFiles:0,scannedAt:'',staleEdges:0,invariantViolations:0,provenance:{annotated:0,derived:0}}};
}
it('projects resolved calls, propagation and state writes without mutating the report',async()=>{
 const {facts}=await import('../../src/history/facts');
 const caller={...symbol('entry',{calls:new Set(['sink','ghost',UNKNOWN_TARGET]),unknownSites:3,complexity:4}),
  effects:new Set(['state','io']),purity:Purity.IMPURE,chain:1};
 const sink={...symbol('sink',{direct:new Set(['state','io']),stateWrites:['z','a'],stateReads:['b']}),
  effects:new Set(['io','state']),purity:Purity.IMPURE,chain:0};
 const input=report([caller,sink]);
 const rows=facts(input), target=rows.find(r=>r.name==='sink')!;
 expect(rows).toHaveLength(2);
 expect(rows.find(r=>r.name==='entry')).toEqual({id:expect.any(String),hash:'hash-entry',file:'src/main.ts',dir:'src',name:'entry',line:1,end:3,kind:'function',purity:'IMPURE',complexity:4,direct:[],effects:['io','state'],chain:1,unknown:3,unknownReasons:{unclassified:3},calls:[target.id],state:[],parseError:false,cycle:false,covered:null});
 expect(target).toMatchObject({chain:0,complexity:null,direct:['io','state'],state:['a','z']});
 expect(sink.chunk.stateWrites).toEqual(['z','a']);
});
it('matches production-only test reachability and nontrivial topology cycles',async()=>{
 const {facts}=await import('../../src/history/facts');
 const source=[symbol('test',{file:'tests/case.test.ts',calls:new Set(['a'])}),symbol('a',{calls:new Set(['b'])}),
  symbol('b',{calls:new Set(['a'])}),symbol('self',{calls:new Set(['self'])}),
  symbol('x',{name:'overload',calls:new Set(['y'])}),symbol('y',{name:'overload',calls:new Set(['x'])})];
 const rows=facts(report(source));
 expect(rows.filter(r=>r.covered).length).toBe(testCoverage(source).covered);
 expect(rows.filter(r=>r.covered===null).map(r=>r.name)).toEqual(['test']);
 expect(rows.filter(r=>r.covered).map(r=>r.name).sort()).toEqual(['a','b']);
 expect(graphMetrics(source).cyclicComponents).toBe(1);
 expect(rows.filter(r=>r.cycle).map(r=>r.name).sort()).toEqual(['a','b']);
});
it('keeps cycles between identically named functions in different files', async()=>{
 const {facts}=await import('../../src/history/facts');
 const rows=facts(report([
  symbol('first',{file:'/repo/src/a.ts',name:'run',calls:new Set(['second'])}),
  symbol('second',{file:'src/b.ts',name:'run',calls:new Set(['first'])}),
  symbol('third',{file:'src/c.ts',name:'run',calls:new Set(['first'])}),
 ]));
 expect(rows.filter(r=>r.cycle).map(r=>r.file)).toEqual(['src/a.ts','src/b.ts']);
});
it('retains identity across content, line and input order changes; distinguishes overloads and paths',async()=>{
 const {facts}=await import('../../src/history/facts');
 const a=symbol('a',{file:'D:\\repo\\src\\a.ts',name:'C.f',line:5});
 const b=symbol('b',{file:'src/a.ts',name:'C.f',line:2});
 const c=symbol('c',{file:'other.ts',name:'C.f'});
 const first=facts(report([a,b,c],'D:/repo'));
 const second=facts(report([c,b,symbol('edited',{file:'/repo/src/a.ts',name:'C.f',line:15})]));
 expect(new Set(first.map(r=>r.id)).size).toBe(3);
 expect(first.find(r=>r.hash==='hash-a')?.id).toBe(second.find(r=>r.hash==='hash-edited')?.id);
 expect(first.find(r=>r.hash==='hash-c')?.dir).toBe('.');
 expect(first.find(r=>r.hash==='hash-a')?.file).toBe('src/a.ts');
});
it('keeps unknown verdicts distinct from pure and returns JSON-safe missing values',async()=>{
 const {facts}=await import('../../src/history/facts');
 expect(facts(report([]))).toEqual([]);
 const rows=facts(report([symbol('pure'),{...symbol('uncertain',{parseError:true}),purity:Purity.UNKNOWN}]));
 expect(rows.find(r=>r.name==='pure')).toMatchObject({purity:'PURE',chain:null});
 expect(rows.find(r=>r.name==='uncertain')).toMatchObject({purity:'UNKNOWN',parseError:true});
 expect(JSON.parse(JSON.stringify(rows))).toEqual(rows);
});
