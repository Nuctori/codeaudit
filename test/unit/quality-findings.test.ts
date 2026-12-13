import {expect,it} from 'vitest';
import {regressions} from '../../src/lab/decay';
import {findings} from '../../src/lab/findings';
import {recover} from '../../src/lab/recovery';
function sample(xs:number[]){return {id:'f',partial:false,complexity:xs.at(-1)!,steps:xs.slice(1).map((after,at)=>({at,before:xs[at]!,after,nestingBefore:1,nestingAfter:1}))}}
it('never attributes a reverted increase to its old commit',()=>{
 expect(regressions([sample([10,30,10])])).toEqual([]);
 expect(regressions([sample([10,30,9,16])])[0]!.retained).toEqual([{at:2,points:6,levels:0}]);
 expect(regressions([sample([10,13,40,15])])[0]!.retained).toEqual([{at:0,points:3,levels:0},{at:1,points:2,levels:0}]);
});
it('preserves independent nesting and rejects an inconsistent history',()=>{
 const s=sample([5,5]);s.steps[0]!.nestingAfter=3;
 expect(regressions([s])[0]!.retained[0]!.levels).toBe(2);
 expect(regressions([{...s,complexity:8}])).toEqual([]);
});
it('keeps verification findings out of an isolated file population',()=>{
 const v={key:'f',kind:'function',file:'verify',parseError:false,nesting:4,complexity:30};
 const rows=findings(['app'],[v,{...v,key:'appFn',file:'app'}],regressions([sample([10,30])]),recover(['app'],[],[],[]),{classes:[],duplicates:[],unreferenced:[],limitations:[]});
 expect(rows).toEqual([{kind:'nested-branches',key:'appFn',file:'app',complexity:30,nesting:4}]);
});
