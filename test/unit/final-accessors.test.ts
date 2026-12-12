import {afterEach,expect,it} from 'vitest';
import {mkdtempSync,writeFileSync,rmSync,readdirSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {scanProject} from '../../src';
import {programFlow} from '../../src/lab/flow';
const roots:string[]=[];
afterEach(()=>{for(const root of roots.splice(0))rmSync(root,{recursive:true,force:true})});
async function fixture(text:string){
 const dir=mkdtempSync(join(tmpdir(),'ca-accessors-'));roots.push(dir);
 writeFileSync(join(dir,'F.cs'),text);
 return {dir,report:await scanProject(dir,{useCache:false})};
}
it.each(['','int[] data=[];'])('keeps property initialization separate and one property per ordinal: %s',async(extra)=>{
 const {dir,report}=await fixture(`class C{${extra}
 int A {get;set;} = Seed();
 int B {get;init;}
 int Pair {
 get => fromGetter;
 private set { target=value; }
 }
 int Other { get=>other; init=>sink=value; }
 int Simple => more;
 }`);
 const d=await programFlow(dir,report,{accessors:true});
 expect(d.coverage).toMatchObject({total:5,bodyless:1,eligible:4,analyzed:4,ratio:1,bodies:6});
 expect(d.skipReasons).toEqual({bodyless:1});
 const prop=(name:string)=>d.functions.find(f=>f.name==='C.'+name)!;
 const a=prop('A');expect(a.role).toBe('initializer');expect(a.additionalBodies).toEqual([]);
 expect(a.blocks.some(b=>b.uses.includes('Seed'))).toBe(true);
 expect(a.blocks.some(b=>b.kind==='return')).toBe(false);
 expect(prop('Simple').role).toBe('get');
 const pair=prop('Pair');expect(pair.role).toBe('get');expect(pair.bodyLine).toBe(5);
 expect(pair.blocks.some(b=>b.uses.includes('fromGetter'))).toBe(true);
 expect(pair.blocks.some(b=>b.defs.includes('value'))).toBe(false);
 const setter=pair.additionalBodies[0]!;expect(setter.role).toBe('set');expect(setter.bodyLine).toBe(6);
 expect(setter.blocks.some(b=>b.uses.includes('fromGetter'))).toBe(false);
 expect(setter.defUse).toContainEqual({from:0,to:2,variable:'value'});
 const init=prop('Other').additionalBodies[0]!;expect(init.role).toBe('init');
 expect(init.blocks.some(b=>b.kind==='return')).toBe(false);
 expect(init.defUse).toContainEqual({from:0,to:2,variable:'value'});
});
it('isolates identical accessor blocks in the cache and skips the whole property on budget overflow',async()=>{
 const {dir,report}=await fixture('class C { int Pair { get=>x; set=>x=value; } }');
 const cacheDir=join(dir,'cache');
 const options={cacheDir,accessors:true};
 const cold=await programFlow(dir,report,options);
 expect(cold.functions).toHaveLength(1);expect(cold.coverage.bodies).toBe(2);
 const files=readdirSync(cacheDir);expect(files).toHaveLength(2);
 expect(files.every(f=>f.startsWith('flow-v2-'))).toBe(true);
 for(const f of files)expect(readFileSync(join(cacheDir,f),'utf8')).not.toContain('set=>x=value');
 expect(await programFlow(dir,report,options)).toEqual(cold);
 const tight=await programFlow(dir,report,{...options,maxBlocks:5});
 expect(tight.functions).toHaveLength(0);expect(tight.skipReasons).toEqual({blockLimit:1});
 expect(tight.coverage).toMatchObject({analyzed:0,eligible:1,ratio:0,bodies:0});
 expect((await programFlow(dir,report,{cacheDir})).skipReasons).toEqual({multipleAccessors:1});
});
it('does not merge duplicate accessor slots or execute a deferred initializer lambda',async()=>{
 const {dir,report}=await fixture('class C { int Broken {get=>1;get=>2;} System.Func<int> Fn {get;} = () => hidden; }');
 const d=await programFlow(dir,report,{accessors:true});
 expect(d.functions.map(f=>f.name)).toEqual(['C.Fn']);
 expect(d.functions[0]?.role).toBe('initializer');
 expect(d.functions[0]?.blocks.some(b=>b.uses.includes('hidden'))).toBe(false);
 expect(d.skipReasons).toEqual({unsupported:1});
});
