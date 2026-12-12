import {expect,it} from 'vitest';
import {existsSync,mkdirSync,mkdtempSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {facts} from '../../src/history/facts';

async function fixture(run:(root:string,base:string,snapshot:typeof import('../../src/history/private').privateSnapshot)=>Promise<void>){
 expect(existsSync('src/history/private.ts'),'private snapshot API').toBe(true);
 const {privateSnapshot}=await import('../../src/history/private');
 const base=mkdtempSync(join(tmpdir(),'ca-private-test-'));
 try{
  const root=join(base,'project');mkdirSync(root);
  await run(root,base,privateSnapshot);
 }catch(error){
  try{rmSync(base,{recursive:true,force:true})}catch(cleanup){throw new AggregateError([error,cleanup])}
  throw error;
 }
 rmSync(base,{recursive:true,force:true});
}

it('returns exact same-line functions and entire class definitions without module text',()=>fixture(async(root,_,snapshot)=>{
 const first='function alpha(){return "你好"}',second='function beta(){return 2}';
 const cls='class Box {\r\n  read(){return 4}\r\n}';
 writeFileSync(join(root,'main.ts'),`throw Error('DO_NOT_RUN'); ${first} ${second} // unrelated\r\n${cls}\r\n`);
 const {report,definitions}=await snapshot(root);
 expect(report.root).toBe(root);
 const list=facts(report);
 for(const [name,value] of [['alpha',first],['beta',second],['Box',cls],['Box.read','read(){return 4}']]){
  const symbol=list.find(x=>x.name===name);
  expect(symbol,name).toBeDefined();expect(definitions[symbol!.id]).toBe(value);
 }
 expect(Object.values(definitions)).toHaveLength(4);
 expect(Object.values(definitions).join('')).not.toMatch(/DO_NOT_RUN|unrelated/);
}));

it('skips generated and linked paths and rejects a linked root',()=>fixture(async(root,base,snapshot)=>{
 for(const name of ['node_modules','dist','.git','.godot','obj','vendor']){
  mkdirSync(join(root,name));writeFileSync(join(root,name,'ignore.ts'),'function unwanted(){}');
 }
 const outside=join(base,'outside');mkdirSync(outside);writeFileSync(join(outside,'foreign.ts'),'function foreign(){}');
 symlinkSync(outside,join(root,'linked'),'junction');
 writeFileSync(join(root,'only.py'),'def local():\n    return 1\n');
 const {report,definitions}=await snapshot(root);
 expect(report.stats.files).toBe(1);expect(Object.values(definitions)).toEqual(['def local():\n    return 1']);
 await expect(snapshot(join(root,'linked'))).rejects.toThrow();
}));

it('retains a verified clean definition beside a broken sibling, never the broken node',()=>fixture(async(root,_,snapshot)=>{
 const valid='public int Clean(){return 1;}';
 writeFileSync(join(root,'partial.cs'),'namespace Demo;\nclass X { '+valid+' public void Broken( { } }');
 const result=await snapshot(root);
 expect(result.report.stats.parseErrors).toBe(1);
 expect(Object.values(result.definitions)).toEqual([valid]);
}));

it('does not expose parse errors or synthetic module sources',()=>fixture(async(root,_,snapshot)=>{
 writeFileSync(join(root,'broken.ts'),'function missing(){');
 writeFileSync(join(root,'empty.ts'),'const notADefinition = 3;');
 expect(Object.keys((await snapshot(root)).definitions)).toEqual([]);
}));
