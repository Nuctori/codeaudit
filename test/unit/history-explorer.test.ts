import {it,expect} from 'vitest';
import {page} from '../../src/history/view';
import {metricEvidence} from '../../src/history/evidence';
import {definitions} from '../../src/history/metrics';
import type {Fact} from '../../src/history/facts';

it('accounts for every metric with locations or explicit aggregate provenance',()=>{
 const nodes=['a','b','c'].map((id,i)=>({id,name:id,file:id+'.ts',line:1,calls:[['b'],['a','c'],[]][i],purity:'PURE',covered:true,parseError:i===2} as Fact));
 const e=metricEvidence(nodes,[],{files:3,skippedFiles:2,parseErrors:1});
 expect(Object.keys(e).sort()).toEqual(Object.keys(definitions).sort());
 expect(e.knownEdges).toHaveLength(3);expect(e.cycles).toHaveLength(1);expect(e.backEdges).toHaveLength(2);
 expect(e.dagDepth.join(' ')).toContain('c.ts:1');expect(e.skippedFiles.join(' ')).toContain('2');
 expect(e.parseErrors[0]).toContain('c.ts:1');expect(e.coverage).toHaveLength(3);
});
import {runInNewContext} from 'node:vm';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

it('ignores unregistered and inherited metric keys without dropping valid evidence',()=>{
 const issues=['futureMetric','__proto__','constructor','toString','dead'].map(metric=>({metric,file:'a.ts',line:7,label:'fn'}));
 const e=metricEvidence([],issues,{});
 expect(Object.keys(e).sort()).toEqual(Object.keys(definitions).sort());
 expect(e.dead).toEqual(['a.ts:7 · fn']);
});

function withCleanup(body:()=>void,cleanup:()=>void){
 try {
  body();
 } catch (primary) {
  try { cleanup(); }
  catch (secondary) {
   throw new AggregateError([primary,secondary], '测试主体与临时目录清理均失败');
  }
  throw primary;
 }
 cleanup();
}

it('keeps the original test failure before a cleanup failure and preserves single errors',()=>{
 const primary=Error('assertion'),secondary=Error('cleanup');
 const fail=()=>{throw primary},clean=()=>{throw secondary},ok=()=>{};
 const capture=(body:()=>void,cleanup:()=>void)=>{try{withCleanup(body,cleanup)}catch(error){return error}};
 const both=capture(fail,clean);
 expect(both).toBeInstanceOf(AggregateError);
 expect((both as AggregateError).errors).toEqual([primary,secondary]);
 expect(capture(fail,ok)).toBe(primary);
 expect(capture(ok,clean)).toBe(secondary);
});

it('supports the same linked dashboard without Git, including JSON recheck',()=>{
 const dir=mkdtempSync(join(tmpdir(),'ca-view-'));
 withCleanup(()=>{
  writeFileSync(join(dir,'index.ts'),'export function inc(a:number){return a+1}');
  const json=join(dir,'snapshot.json');
  for(const args of [['scan',dir,'--no-cache','--json',json],['recheck',json]]){
   const out=join(dir,args[0]+'.html');
   execFileSync(process.execPath,['dist/cli.js',...args,'--html',out],{stdio:'pipe'});
   const html=readFileSync(out,'utf8');
   expect(html.includes('id="workbench"')).toBe(true);
   const data=JSON.parse(html.split('id="payload">')[1]!.split('</script>')[0]!);
   expect(data.snapshots).toHaveLength(1);expect(data.pool.some((x:any)=>x.name==='inc')).toBe(true);
  }
 },()=>rmSync(dir,{recursive:true,force:true}));
});

it('ships the linked explorer and its controls inside the offline file',()=>{
 const html=page('{}');
 for(const id of ['workbench','layer','trail','canvas','ledger','scopeSearch']) expect(html.includes(`id="${id}"`),id).toBe(true);
 expect(html).not.toMatch(/<script[^>]* src=/);
});

it('distinguishes new, removed and surviving edges, retains deleted evidence and stable map weights',()=>{
 const code=page('{}').split('<script>')[1]!.split('</script>')[0]!;
 const model=code.slice(code.indexOf('function projectSlice('),code.indexOf('// END SLICE'));
 const slice=runInNewContext(model+';projectSlice');
 const node=(id:string,calls:string[]=[])=>({id,file:id+'.ts',dir:id,name:id,calls,hash:id,complexity:1,unknown:0,direct:[],effects:[],state:[],purity:'PURE'});
 const a=node('a',['b','c']),b=node('b'),c=node('c'),d=node('d');
 const frames=[[a,b,c],[{...a,calls:['b','d']},b,d]];
 const ctx={path:[],layer:'complex',query:'',filter:'',only:false};
 const base=slice(frames,0,ctx),r=slice(frames,1,ctx);
 expect(r.groups.map((g:any)=>[g.id,g.size])).toEqual(base.groups.map((g:any)=>[g.id,g.size]));
 expect(r.edges.map((e:any)=>[e.to,e.count,e.added,e.removed]).sort()).toEqual([['b',1,0,0],['c',0,0,1],['d',1,1,0]]);
 expect(r.items.find((x:any)=>x.id==='c').status).toBe('removed');
 expect(base.items.every((x:any)=>x.status==='same')).toBe(true);
 expect(slice(frames,1,{...ctx,path:['a','a.ts']}).groups[0].label).toBe('a');
 expect(slice(frames,1,{...ctx,query:'b.ts'}).items.map((x:any)=>x.id)).toEqual(['b']);
});
