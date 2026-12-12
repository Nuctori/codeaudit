import {it,expect,afterEach} from 'vitest';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {scanProject} from '../../src/index';
import {readWindow,type Revision} from '../../src/history/evolution';
import {mining} from '../../src/lab/mining';
const dirs:string[]=[];
function temp(){const d=mkdtempSync(join(tmpdir(),'ca-lab-mining-'));dirs.push(d);return d}
afterEach(()=>{for(const d of dirs.splice(0))rmSync(d,{recursive:true,force:true})});
function rows(list:string[][]):Revision[]{return list.map((paths,i)=>({sha:String(i+1).padStart(40,'0'),date:'2025-03-03',subject:'NEVER_EMIT_SOURCE',changes:paths.map(path=>({path,added:1,removed:2}))}))}
it('computes joint statistics on one eligible population and ages by commit even without Git',async()=>{
 const root=temp(),r=await scanProject(root),w=rows([['A','B'],['A'],['C'],['A','B'],['A','B',...Array.from({length:31},(_,i)=>'x'+i)]]);
 const m=await mining(root,r,w);const p=m.pairs[0]!;
 expect(p).toMatchObject({a:'A',b:'B',together:2,denA:3,denB:2,fromA:2/3,fromB:1,jaccard:2/3,lift:4/3});
 expect(p.pmi).toBeCloseTo(Math.log2(4/3));expect(p.decayedTogether).toBeLessThan(2);expect(p.stability).toBeGreaterThan(0);
 expect(m.files[0]).toMatchObject({touches:4,trend:0});expect(JSON.stringify(m)).not.toContain('NEVER_EMIT_SOURCE');
 expect((await mining(root,r,[])).limitations.length).toBeGreaterThan(0);
});
it('excludes unsafe paths, duplicate touches, and reports recurring and cooling files',async()=>{
 const root=temp(),r=await scanProject(root),w=rows([['A','A','B','../secret','C:/secret'],['A','B'],['A'],['A'],['A'],['A'],['A'],['A']]);
 const m=await mining(root,r,w);expect(m.files.map(f=>f.path)).toEqual(['A','B']);expect(m.files[0]).toMatchObject({touches:8,lifecycle:'persistent'});expect(m.files[1]!.lifecycle).toBe('cooling');expect(m.pairs[0]!.together).toBe(2);
});
it('uses exact renames and compares normalized symbol changes, not whole-file churn',async()=>{
 const root=temp(),git=(...args:string[])=>execFileSync('git',['-c','user.name=Test','-c','user.email=test@example.invalid','-c','commit.gpgsign=false',...args],{cwd:root,stdio:'pipe'});
 git('init','-q');const add=(name:string,n:number)=>{writeFileSync(join(root,name),`function stable(){return 'NEVER_EMIT_SOURCE'}\nfunction first(x){${'if(x)return x;'.repeat(n)}return 0}\nfunction other(x){return x+${n}}`);git('add','-A');git('commit','-qm','NEVER_EMIT_SOURCE')};
 add('old.ts',0);add('old.ts',1);git('mv','old.ts','current.ts');git('commit','-qm','renamed');add('current.ts',2);
 const w=readWindow(root,3),r=await scanProject(root),m=await mining(root,r,w);
 expect(m.renames).toEqual([expect.objectContaining({from:'old.ts',to:'current.ts'})]);
 expect(m.symbols.find(s=>s.name==='first')).toMatchObject({touches:2,complexityTrend:2});expect(m.symbols.find(s=>s.name==='stable')?.touches??0).toBe(0);
 expect(m.symbolPairs[0]?.together).toBe(2);expect(JSON.stringify(m)).not.toContain('NEVER_EMIT_SOURCE');
 expect((await mining(root,r,w)).symbols).toEqual(m.symbols);
 const bogus=w.map(v=>({...v,sha:'f'.repeat(40)}));expect((await mining(root,r,bogus)).symbols).toEqual([]);
});

it('does not follow either duplicate copy, an uncommitted rewrite or ambiguous definitions',async()=>{
 const root=temp(),git=(...args:string[])=>execFileSync('git',['-c','user.name=Test','-c','user.email=test@example.invalid','-c','commit.gpgsign=false',...args],{cwd:root,stdio:'pipe'});
 git('init','-q');const commit=()=>{git('add','-A');git('commit','-qm','update')};
 for(const n of [1,2]){writeFileSync(join(root,'old.ts'),'function first(){return '+n+'}');commit()}
 git('mv','old.ts','current.ts');writeFileSync(join(root,'copy.ts'),'function first(){return 2}');commit();
 const m=await mining(root,await scanProject(root),readWindow(root,2));expect(m.renames).toEqual([]);expect(m.symbols).toEqual([]);
 writeFileSync(join(root,'current.ts'),'function first(){return 3}');commit();writeFileSync(join(root,'current.ts'),'function first(){return 4}');
 const dirty=await mining(root,await scanProject(root),readWindow(root,3));expect(dirty.symbols).toEqual([]);expect(dirty.limitations.some(s=>s.includes('断开'))).toBe(true);
});
it('reports unavailable cross-window stability and retains original evidence coordinates',async()=>{
 const root=temp(),w=rows([['a','b'],['a','b']]);const m=await mining(root,await scanProject(root),w);
 expect(m.pairs[0]!.stability).toBeNull();expect(m.pairs[0]!.evidence).toEqual([0,1]);expect(m.pairs[0]!.smallSample).toBe(true);
});
