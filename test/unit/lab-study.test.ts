import {afterEach,expect,it,vi} from 'vitest';
import {mkdtempSync,writeFileSync,rmSync,readFileSync,readdirSync,linkSync,fstatSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {runStudy} from '../../src/lab/command';
import {spawnSync,execFileSync} from 'node:child_process';
import {study} from '../../src/lab/study';
import {renderStudy} from '../../src/lab/view';
const dirs:string[]=[];
function dir(){const root=mkdtempSync(join(tmpdir(),'ca-study-'));dirs.push(root);return root}
afterEach(()=>{for(const root of dirs.splice(0))rmSync(root,{recursive:true,force:true})});
it('rejects missing ranges and keeps Git-only files visible with no static score',async()=>{
 const root=dir();const git=(...args:string[])=>execFileSync('git',['-c','user.name=Local','-c','user.email=test@local','-c','commit.gpgsign=false',...args],{cwd:root,stdio:'pipe'});
 git('init','-q');for(let i=0;i<3;i++){
  writeFileSync(join(root,'a.lua'),`return ${i}`);writeFileSync(join(root,'b.sql'),`select ${i}`);git('add','.');git('commit','-qm','</script><script>malicious()');
 }
 const data=await study(root,{limit:2});expect(data.snapshot.scanned).toBe(0);expect(data.commits).toHaveLength(2);
 expect(data.hotspots.find(x=>x.path==='a.lua')).toMatchObject({touches:2,complexity:null,frontier:false});
 expect(data.pairs[0]?.observed).toBeNull();expect(renderStudy(data)).not.toContain('</script><script>malicious()');
 await expect(study(root,{limit:-3})).rejects.toThrow();
});
it('keeps index-free scans deterministic without a repository or raw source',async()=>{
 const root=dir();writeFileSync(join(root,'a.ts'),`function run(x:number){if(x){return 2}return 1} // PRIVATE_MARKER_12`);
 const d=await study(root);expect(d.snapshot.mode).toBe('syntax');expect(d.snapshot.history).toBe('unavailable');
 expect(d.hotspots[0]?.touches).toBeNull();expect(d.hotspots[0]?.complexity).toBeGreaterThan(1);
 const html=renderStudy(d);expect(html).not.toContain('PRIVATE_MARKER_12');expect(html).not.toContain(root);
 expect(Buffer.from(html)).toEqual(Buffer.from(renderStudy(await study(root))));
});
it('SCIP and syntax show identical source identities while unindexed references never enter CALLS',async()=>{
 const root=resolve('scripts/precision-check/ts');
 const bare=await study(root,{limit:0});const indexed=await study(root,{scip:join(root,'index.scip'),limit:0});
 expect(indexed.snapshot.bound).toBe(3);expect(indexed.edges.length).toBe(3);expect(bare.edges).toEqual([]);
 expect(bare.symbols.map(x=>x.key)).toEqual(indexed.symbols.map(x=>x.key));
 expect(indexed.ir.relations.filter(x=>x.kind==='CALLS')).toHaveLength(3);
 expect(indexed.commits).toEqual([]);expect(indexed.snapshot.history).toBe('disabled');
});
it('refuses destructive CLI path collisions and malformed option values',()=>{
 const root=dir(),f=join(root,'index.scip.json');writeFileSync(f,'keep');
 const reject=(args:string[],reason:string)=>{
  const result=spawnSync(process.execPath,['dist/cli.js','study',root,...args],{encoding:'utf8'});
  expect(result.error).toBeUndefined();expect(result.status).toBe(2);
  expect(result.stderr).toContain(reason);expect(readFileSync(f,'utf8')).toBe('keep');
 };
 reject(['--json',f,'--scip',f],'报告输出不得覆盖输入索引、哈希清单或其他报告');
 reject(['--limit','-1','--json',f],'缺失或重复参数: --limit');
 reject(['--limit','501','--json',join(root,'new.json')],'study --limit 取值 0–500');
});
vi.mock('node:fs',async original=>{
 const fs=await original<typeof import('node:fs')>();
 return {...fs,linkSync:vi.fn(fs.linkSync),writeFileSync:vi.fn(fs.writeFileSync),fstatSync:vi.fn(fs.fstatSync)};
});
it('rejects equal-size changes beyond the parser cap during analysis',async()=>{
 const root=dir(),file=join(root,'large.ts'),data=Buffer.alloc(10*1024*1024+1,32);
 writeFileSync(file,data);const pending=study(root,{limit:0});
 data[data.length-1]=33;writeFileSync(file,data);
 await expect(pending).rejects.toThrow('分析期间源码发生变化');
});
it('does not leave JSON behind after a second publish fails; identical retry succeeds',async()=>{
 const root=dir(),json=join(root,'result.json'),html=join(root,'result.html');
 const args=[root,'--limit','0','--json',json,'--html',html];
 const real=await vi.importActual<typeof import('node:fs')>('node:fs');
 vi.mocked(linkSync).mockImplementationOnce(real.linkSync).mockImplementationOnce(()=>{throw Error('second publish failed')});
 await expect(runStudy(args)).rejects.toThrow('second publish failed');
 expect(readdirSync(root)).toEqual([]);
 await runStudy(args);expect(readdirSync(root).sort()).toEqual(['result.html','result.json']);
 expect(readFileSync(html,'utf8')).toContain(JSON.parse(readFileSync(json,'utf8')).snapshot.stamp);
});
it('preserves an independently created destination during rollback',async()=>{
 const root=dir(),json=join(root,'result.json'),html=join(root,'result.html');
 const real=await vi.importActual<typeof import('node:fs')>('node:fs');
 vi.mocked(linkSync).mockImplementationOnce(real.linkSync).mockImplementationOnce((src,dest)=>{
  writeFileSync(html,'other writer',{flag:'wx'});real.linkSync(src,dest);
 });
 await expect(runStudy([root,'--limit','0','--json',json,'--html',html])).rejects.toMatchObject({code:'EEXIST'});
 expect(readdirSync(root)).toEqual(['result.html']);expect(readFileSync(html,'utf8')).toBe('other writer');
});

it('cleans all private temporary files if staging fails before publishing',async()=>{
 const root=dir(),args=[root,'--limit','0','--json',join(root,'a.json'),'--html',join(root,'b.html')];
 const real=await vi.importActual<typeof import('node:fs')>('node:fs');
 vi.mocked(writeFileSync).mockImplementationOnce(real.writeFileSync).mockImplementationOnce(()=>{throw Error('disk full')});
 await expect(runStudy(args)).rejects.toThrow('disk full');expect(readdirSync(root)).toEqual([]);
 vi.mocked(fstatSync).mockImplementationOnce(()=>{throw Error('stat failed')});
 await expect(runStudy(args)).rejects.toThrow('stat failed');expect(readdirSync(root)).toEqual([]);
});
