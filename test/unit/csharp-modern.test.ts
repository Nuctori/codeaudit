import {it,expect} from 'vitest';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {scanProject,study} from '../../src';
it('parses C# 12 collections on original bytes and shares the tree choice with flow',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'ca-modern-'));
 try{
  writeFileSync(join(dir,'Modern.cs'),'using System;\nclass Modern { int[] data = [];\n public void Add(){data = [1,2]; Console.WriteLine(data.Length);} }');
  writeFileSync(join(dir,'Bad.cs'),'class Bad { int[] x = []; void Broken( { return ; }');
  const report=await scanProject(dir,{useCache:false});
  expect(report.stats.parseErrors).toBe(1);
  const result=await study(dir,{limit:0});
  expect(result.flow.functions.map(f=>f.name)).toContain('Modern.Add');
  expect(result.symbols.find(x=>x.name==='Modern.Add')?.direct).toContain('io');
  expect(result.edges).toEqual([]);
 }finally{rmSync(dir,{recursive:true,force:true})}
});
