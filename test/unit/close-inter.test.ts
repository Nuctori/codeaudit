import {afterAll,beforeAll,it,expect} from 'vitest';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {scanProject} from '../../src';
import {programFlow} from '../../src/lab/flow';
import {interFlow} from '../../src/lab/inter';

const root=mkdtempSync(join(tmpdir(),'ca-mapped-'));
const scip=join(root,'cases.scip');
async function analyze(){
 const report=await scanProject(root,{scip}),flow=await programFlow(root,report);
 const projection=await interFlow(root,report,flow);
 return {projection,flow};
}
let data:Awaited<ReturnType<typeof analyze>>;
beforeAll(async()=>{
 for(const version of ['Classic','Modern']){
  writeFileSync(join(root,version+'.cs'),`static class ${version} {
  static int Pick(int first, int middle=10488375, int last=3)=>first+middle+last;
  static int All(int first=1, int second=2)=>first+second;
  static int Order(int first,int a,int b)=>Pick(last:b, first:a);
  static int Mixed(int a,int b)=>Pick(first:a, b);
  static int Omitted(int a)=>Pick(a);
  static int None()=>All();
  static bool Take(bool active, string note=null)=>active;
  static bool Literal()=>Take(note:"private-literal", active:true);
  static int WithRef(ref int value)=>value;
  static int RejectRef(int value)=>WithRef(value:ref value);
  static int Spread(params int[] values)=>values.Length;
  static int RejectParams(int a)=>Spread(a);
  static int Extend(this int self,int amount=1)=>self+amount;
  static int RejectReceiver(int value)=>Extend(value,amount:10);
  static int RejectDynamic(dynamic value)=>Pick(first:value);
  static int Label(int last,int first,int a,int b)=>Pick(last:b,first:a);
  ${version==='Modern'?'static int[] Marker()=>[];':''}
 }`);
 }
 execFileSync(process.execPath,['scripts/roslyn/index.cjs',root,scip],{stdio:'pipe'});
 data=await analyze();
},90000);
afterAll(()=>rmSync(root,{recursive:true,force:true}));
for(const version of ['Classic','Modern']){
 const byName=(name:string)=>data.flow.functions.find(x=>x.file===version+'.cs'&&x.name.split('.').at(-1)===name)!;
 const edges=(name:string)=>data.projection.relations.filter(e=>e.caller===byName(name).key);
 it(`maps ${version} explicit arguments to formal slots and never invents default transfers`,()=>{
  expect(edges('Order').filter(e=>e.kind==='argument')).toMatchObject([{position:2,argument:'b',parameter:'last'},{position:0,argument:'a',parameter:'first'}]);
  expect(edges('Mixed').filter(e=>e.kind==='argument')).toMatchObject([{position:0,argument:'a'},{position:1,argument:'b'}]);
  expect(edges('Omitted').filter(e=>e.kind==='argument')).toMatchObject([{position:0,argument:'a'}]);
  expect(edges('None').map(e=>e.kind)).toEqual(['return']);
  expect(edges('Literal').filter(e=>e.kind==='argument').map(e=>[e.position,e.argument])).toEqual([[1,undefined],[0,undefined]]);
  expect(JSON.stringify(data.projection)).not.toContain('10488375');
  expect(JSON.stringify(data.projection)).not.toContain('private-literal');
 });
 it(`excludes ${version} argument labels from caller variable reads`,()=>{
  const uses=byName('Label').blocks.flatMap(b=>b.uses);
  expect(uses).toEqual(expect.arrayContaining(['a','b']));
  expect(uses).not.toContain('last');expect(uses).not.toContain('first');
 });
 it(`rejects ${version} unsupported parameter semantics and dynamic targets`,()=>{
  for(const name of ['RejectRef','RejectParams','RejectReceiver','RejectDynamic']){
   expect(byName(name)).toBeDefined();expect(edges(name)).toEqual([]);
  }
 });
}
