import {afterEach,expect,it} from 'vitest';
import {mkdtempSync,writeFileSync,rmSync,readFileSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {scanProject} from '../../src';
import {programFlow} from '../../src/lab/flow';

const roots:string[]=[];
afterEach(()=>{for(const root of roots.splice(0))rmSync(root,{recursive:true,force:true})});
async function fixture(source:string,extension='cs'){
 const dir=mkdtempSync(join(tmpdir(),'ca-precision-flow-'));roots.push(dir);
 const path=join(dir,'File.'+extension);writeFileSync(path,source);
 const report=await scanProject(dir,{useCache:false});
 return {dir,path,report};
}
it.each(['','int[] data=[];'])('counts C# executable methods and excludes only proven declarations (%s)',async(extra)=>{
 const {dir,report}=await fixture(`interface I{ int Decl(); } class C{${extra}
 int Auto {get;set;}
 int Expr => n + 2;
 int Getter {get=>n;}
 int Empty() {}
 int Call(int x)=>x+1;
 int Pair {get=>n; set { n=value; }}
 int Init {get;} = Foo();
 }`);
 const d=await programFlow(dir,report);
 expect(d.coverage).toMatchObject({total:8,analyzed:4,bodyless:2,eligible:6,unknown:0,ratio:4/6,expressionBodies:3});
 expect(d.skipReasons).toEqual({bodyless:2,initializer:1,multipleAccessors:1});
 expect(d.functions.find(f=>f.name==='C.Expr')?.blocks.some(b=>b.kind==='return'&&b.uses.includes('n'))).toBe(true);
 expect(d.functions.find(f=>f.name==='C.Call')?.defUse).toContainEqual({from:0,to:2,variable:'x'});
});
it('has no fabricated coverage when the eligible denominator vanishes',async()=>{
 const {dir,report}=await fixture('interface A{void Run();}');
 expect((await programFlow(dir,report)).coverage).toMatchObject({eligible:0,ratio:null,bodyless:1});
 const small=await programFlow(dir,report,{maxFileBytes:1});
 expect(small.coverage).toMatchObject({eligible:1,ratio:0,unknown:1,bodyless:0});
 expect(small.skipReasons).toEqual({fileBytes:1});
});
it('splits by function without counting unvisited items as bodyless or losing batch order',async()=>{
 const {dir,report}=await fixture('const f=(x:number)=>x;\nfunction g(){return f(2)}\nfunction h(){return g()}','ts');
 const all=await programFlow(dir,report),a=await programFlow(dir,report,{batchSize:2}),b=await programFlow(dir,report,{batchSize:2,offset:a.nextOffset!});
 expect(all.functions.find(f=>f.name==='f')?.bodyKind).toBe('expression');
 expect(a.nextOffset).toBe(2);expect(b.nextOffset).toBeNull();
 expect([...a.functions,...b.functions]).toEqual(all.functions);
 expect(a.skipReasons).toEqual({outsideBatch:1});
 expect((await programFlow(dir,report,{maxFunctions:1})).skipReasons).toEqual({functionLimit:2});
 expect((await programFlow(dir,report,{maxBlocks:2})).skipReasons).toEqual({blockLimit:3});
 expect((await programFlow(dir,report,{maxFiles:0})).skipReasons).toEqual({fileLimit:3});
 for(const opts of [{maxBlocks:-1},{batchSize:0},{offset:1.5},{maxFileBytes:NaN}])await expect(programFlow(dir,report,opts)).rejects.toThrow(RangeError);
});
it('keeps cache private, deterministic and independent of caller effect summaries; refuses stale identity',async()=>{
 const {dir,path,report}=await fixture('function run(){const a="UNPUBLISHED_TOKEN"; return a} // MARKER_COMMENT','js');
 const cacheDir=join(dir,'cache'),cold=await programFlow(dir,report,{cacheDir});
 const keys=readdirSync(cacheDir);expect(keys).toHaveLength(1);
 const record=join(cacheDir,keys[0]!);expect(readFileSync(record,'utf8')).not.toMatch(/UNPUBLISHED_TOKEN|MARKER_COMMENT|function run|File.js/);
 expect(await programFlow(dir,report,{cacheDir})).toEqual(cold);
 expect((await programFlow(dir,report,{cacheDir,maxBlocks:1})).skipReasons).toEqual({blockLimit:1});
 const verdict=report.verdicts.find(v=>v.chunk.kind==='function')!;
 const updated={...report,verdicts:[{...verdict,effects:new Set([...verdict.effects,'io' as const])}]};
 expect((await programFlow(dir,updated,{cacheDir})).functions[0]?.summary.observed).toContain('io');
 writeFileSync(record,'{"blocks":[]}');expect(await programFlow(dir,report,{cacheDir})).toEqual(cold);
 const tiny=join(dir,'tiny-cache');
 expect(await programFlow(dir,report,{cacheDir:tiny,maxCacheBytes:1})).toEqual(cold);
 expect(readdirSync(tiny)).toEqual([]);
 writeFileSync(path,'function run(){return 7}');
 expect((await programFlow(dir,report,{cacheDir})).skipReasons).toEqual({stale:1});
});
it('retains input order across files, even if batching splits a file group',async()=>{
 const {dir}=await fixture('function a(){return 1}\nfunction b(){return 2}','ts');
 writeFileSync(join(dir,'other.ts'),'function c(){return 3}');
 const report=await scanProject(dir,{useCache:false});
 const order=['a','c','b'];
 const mixed={...report,verdicts:order.map(name=>report.verdicts.find(x=>x.chunk.name===name)!)};
 const all=await programFlow(dir,mixed);
 expect(all.functions.map(x=>x.name)).toEqual(order);
 const part1=await programFlow(dir,mixed,{batchSize:2});
 const part2=await programFlow(dir,mixed,{offset:2,batchSize:2});
 expect([...part1.functions,...part2.functions]).toEqual(all.functions);
});
it('classifies bounded functions and malformed files conservatively',async()=>{
 const big=await fixture('function large(){'+'foo();'.repeat(500)+'}','js');
 expect((await programFlow(big.dir,big.report)).skipReasons).toEqual({functionBlocks:1});
 const huge=await fixture('function huge(){'+'/*x*/'.repeat(14000)+'return 1}','ts');
 expect((await programFlow(huge.dir,huge.report)).skipReasons).toEqual({functionBytes:1});
});
