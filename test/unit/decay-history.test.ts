import {afterEach,expect,it} from 'vitest';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {scanProject} from '../../src/index';
import {readWindow} from '../../src/history/evolution';
import {symbolHistory} from '../../src/lab/miningGit';

const roots:string[]=[];
afterEach(()=>{for(const root of roots.splice(0))rmSync(root,{recursive:true,force:true})});
function fixture(){
 const root=mkdtempSync(join(tmpdir(),'ca-decay-'));roots.push(root);
 const git=(...args:string[])=>execFileSync('git',['-c','user.name=Test','-c','user.email=test@example.invalid','-c','commit.gpgsign=false',...args],{cwd:root,stdio:'pipe'});
 git('init','-q');
 const put=(src:string,path='a.ts')=>writeFileSync(join(root,path),src);
 function save(src:string,path?:string){put(src,path);git('add','-A');git('commit','-qm','fixture')}
 const history=async (limit=20)=>symbolHistory(root,await scanProject(root),readWindow(root,limit),[]);
 return {root,git,put,save,history};
}
const fn=(body:string)=>`function run(x:number){${body}return 0}`;
const base=fn(''),one=fn('if(x)return 1;'),nested=fn('if(x){if(x>2)return 2;}');
it('traces edits in first-parent order across an exact move, ties, nesting and rollback',async()=>{
 const {git,save,history}=fixture();
 save(base);save(one);git('mv','a.ts','b.ts');git('commit','-qm','move');
 save(nested,'b.ts');save(nested.replace('return 2','return 3'),'b.ts');save(base,'b.ts');
 const {symbols}=await history();
 expect(symbols).toHaveLength(1);
 expect(symbols[0]).toMatchObject({path:'b.ts',touches:4,evidence:[0,2,3,4],complexity:1,complexityTrend:0,partial:false,steps:[
  {at:0,before:1,after:2,nestingBefore:0,nestingAfter:1},
  {at:2,before:2,after:3,nestingBefore:1,nestingAfter:2},
  {at:3,before:3,after:3,nestingBefore:2,nestingAfter:2},
  {at:4,before:3,after:1,nestingBefore:2,nestingAfter:0},
 ]});
});
it('never crosses an ambiguous overload, deletion, or broken parse to an older same-name function',async()=>{
 for(const broken of [base+'\n'+one,'function other(){}','function run(']){
  const {save,history}=fixture();save(base);save(one);save(broken);save(base);save(nested);
  const r=await history();expect(r.symbols).toHaveLength(1);
  expect(r.symbols[0]).toMatchObject({evidence:[3],partial:true,complexityTrend:2,steps:[{at:3,before:1,after:3,nestingBefore:0,nestingAfter:2}]});
  expect((await history(1)).symbols[0]?.partial).toBe(false);
 }
});
it('requires both current measurements and a unique current identity, not the hash alone',async()=>{
 const {root,save,put,history}=fixture();save(base);save(one);
 const report=await scanProject(root),w=readWindow(root,1),row=report.verdicts.find(v=>v.chunk.name==='run')!;
 const read=()=>symbolHistory(root,report,w,[]);
 const values={complexity:row.chunk.complexity,nesting:row.chunk.nesting};
 for(const field of ['complexity','nesting']){
  Object.assign(row.chunk,{[field]:99});expect((await read()).symbols).toEqual([]);Object.assign(row.chunk,values);
 }
 put(one+'\n'+nested);expect((await history()).symbols).toEqual([]);
 put(nested);expect((await history()).symbols).toEqual([]);
});
it('keeps the 256-version budget for complete pairs even when the first predecessor is oversized',async()=>{
 const {save,put,history}=fixture();
 for(const version of [0,1]){
  for(let i=0;i<128;i++)put(`function run(){return ${i+version*128}}`,`z${i}.ts`);
  save(version?one:base+'/*'+'x'.repeat(1024*1024)+'*/');
 }
 const {symbols}=await history();
 expect(symbols).toHaveLength(128);
 expect(symbols.every(s=>!s.partial&&s.path!=='a.ts'&&s.steps.length===1&&s.steps[0]?.at===0)).toBe(true);
},30000);
it('marks a suffix after an ambiguous file split partial and rejects a deleted file recreated only in the work tree',async()=>{
 const {git,save,put,history}=fixture();save(base);save(one);git('mv','a.ts','b.ts');put(one,'copy.ts');save(one,'b.ts');save(nested,'b.ts');
 expect((await history()).symbols[0]).toMatchObject({partial:true,evidence:[2]});
 git('rm','b.ts');git('commit','-qm','delete');put(nested,'b.ts');
 expect((await history()).symbols).toEqual([]);
});
