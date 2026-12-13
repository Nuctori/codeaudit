import {it,expect} from 'vitest';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {readWindow} from '../../src/history/evolution';
import {coupling} from '../../src/lab/coupling';

const e=(from:string,to:string,n=0)=>({from,to,range:[n,0,n,1]});
it('keeps each directed witness, excludes self, duplicate and conflicting sites, and closes longer paths',()=>{
 const edges=[e('a','a',12),e('a','b'),e('a','b'),e('b','a'),e('b','c',1),e('c','a'),e('c','b',2),e('c','x',2)];
 const result=coupling('.',edges,[]);
 expect(result).toEqual(coupling('.',edges.reverse(),[]));
 expect(result.pairs).toHaveLength(1);
 expect(result.pairs[0]).toMatchObject({a:'a',b:'b',ab:1,ba:1,sites:2});
 expect(result.cycles[0]?.files).toEqual(['a','b','c']);
 expect(result.cycles[0]?.steps.map(x=>[x.from,x.to,x.line,x.origin.status])).toEqual([['a','b',1,'noHistory'],['b','c',2,'noHistory'],['c','a',1,'noHistory']]);
});
it('uses outgoing cross-file call sites as the denominator and resolves equal top targets deterministically',()=>{
 const edges=Array.from({length:6},(_,i)=>e('x',i%2?'y':'z',i));
 expect(coupling('.',edges.slice(0,4),[]).concentrated).toEqual([]);
 expect(coupling('.',[...edges,e('x','x',7)],[]).concentrated).toEqual([{from:'x',to:'y',sites:3,total:6,share:.5,targets:2}]);
});
function repo(run:(root:string,save:(a:string,b:string)=>string)=>void){
 const dir=mkdtempSync(join(tmpdir(),'ca-coupling-')),root=join(dir,'app');
 const git=(...args:string[])=>execFileSync('git',args,{cwd:dir,encoding:'utf8',stdio:'pipe'}).trim();
 try{
  mkdirSync(root);
  git('init','-q');git('config','user.name','DO_NOT_EMIT');git('config','user.email','hidden@example.org');git('config','core.autocrlf','false');
  const save=(a:string,b:string)=>{writeFileSync(join(root,'a.ts'),a);writeFileSync(join(root,'b.ts'),b);git('add','.');git('commit','-qm','PRIVATE_SUBJECT');return git('rev-parse','HEAD')};
  run(root,save);
 }finally{rmSync(dir,{recursive:true,force:true})}
}
const pair=[e('a.ts','b.ts',1),e('b.ts','a.ts')];
it('checks exact unique line text on the first-parent chain, not joint touches or semantic first use',()=>repo((root,save)=>{
 save('x\n','PRIVATE_B();\n');
 const sha=save('PRIVATE_A();\n','PRIVATE_B();\ny\n');
 save('// shifted\nPRIVATE_A();\n','PRIVATE_B();\nz\n');
 const history=readWindow(root,2),result=coupling(root,pair,history);
 expect(result.pairs[0]?.steps[0]).toMatchObject({line:2,origin:{status:'added',sha,line:1}});
 expect(result.pairs[0]?.steps[1]?.origin.status).toBe('beforeWindow');
 expect(JSON.stringify(result)).not.toMatch(/PRIVATE_|DO_NOT_EMIT|hidden@example/);
 expect(coupling(root,pair,[history[0]!]).pairs[0]?.steps[0]?.origin.status).toBe('changed');
 writeFileSync(join(root,'a.ts'),'// shifted\nnew();\n');
 expect(coupling(root,pair,history).pairs[0]?.steps[0]?.origin.status).toBe('changed');
}));
it('does not assign duplicate lines or execute target filters',()=>repo((root,save)=>{
 save('x\n','y\n');save('x\nx\n','z\n');
 writeFileSync(join(root,'.gitattributes'),'*.ts filter=unsafe diff=unsafe\n');
 const mark=join(root,'marker').replaceAll('\\','/');
 for(const field of ['filter.unsafe.clean','filter.unsafe.smudge','diff.unsafe.textconv'])execFileSync('git',['config',field,`echo trigger > "${mark}"`],{cwd:root});
 const result=coupling(root,pair,readWindow(root,1));
 expect(result.pairs[0]?.steps[0]?.origin.status).toBe('ambiguous');
 expect(result.pairs[0]?.steps[1]?.origin.status).toBe('added');
 expect(existsSync(mark)).toBe(false);
}));
it('reports only the latest continuous run of an exact line and declines a non-contiguous history',()=>repo((root,save)=>{
 save('x\ncall()\n','z\n');
 save('x\ny\n','z\n');
 const latest=save('x\ncall()\n','z\n');
 save('x\ncall()\n','q\n');
 const win=readWindow(root,3);
 expect(coupling(root,pair,win).pairs[0]?.steps[0]?.origin).toMatchObject({status:'added',sha:latest,line:2});
 expect(coupling(root,pair,[win[0]!,win[2]!]).pairs[0]?.steps[0]?.origin.status).toBe('unavailable');
}));
it('limits history evidence to 32 directions even for dense cycles',()=>{
 const edges=Array.from({length:80},(_,i)=>[e('root','f'+i,i),e('f'+i,'root')]).flat();
 const result=coupling('.',edges,[{sha:'not-a-sha',date:'',subject:'',changes:[]}]);
 expect(result.provenance).toEqual({checked:32,added:0,limit:32});
 expect(result.pairs.flatMap(p=>p.steps).filter(s=>s.origin.status==='budget')).toHaveLength(128);
});
it('isolates an invalid UTF-8 historical blob without losing another file’s evidence',()=>repo((root,save)=>{
 writeFileSync(join(root,'a.ts'),Buffer.from([0xff,0x0a]));
 writeFileSync(join(root,'b.ts'),'before\n');
 execFileSync('git',['add','.'],{cwd:root,stdio:'pipe'});
 execFileSync('git',['commit','-qm','start'],{cwd:root,stdio:'pipe'});
 const sha=save('x\na();\n','b();\n');
 const {steps}=coupling(root,pair,readWindow(root,1)).pairs[0]!;
 expect(steps[0]?.origin.status).toBe('unavailable');
 expect(steps[1]?.origin).toMatchObject({status:'added',sha,line:1});
}));
it('labels both directions as over budget when the entire blob batch is too large',()=>repo((root,save)=>{
 const large='x'.repeat(2*1024*1024+1);
 save(large,large);save(large+'a',large+'b');
 const {steps}=coupling(root,pair,readWindow(root,1)).pairs[0]!;
 expect(steps.map(step=>step.origin.status)).toEqual(['budget','budget']);
}));
