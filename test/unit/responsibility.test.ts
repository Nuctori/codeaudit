import {it,expect,afterEach} from 'vitest';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {create,toBinary} from '@bufbuild/protobuf';
import {scanProject} from '../../src';
import {buildIR} from '../../src/lab/ir';
import {responsibility} from '../../src/lab/responsibility';

const roots:string[]=[];
function fixture(files:Record<string,string>){
 const root=mkdtempSync(join(tmpdir(),'ca-responsibility-'));roots.push(root);
 for(const [name,text] of Object.entries(files))writeFileSync(join(root,name),text);
 return root;
}
afterEach(()=>{for(const dir of roots.splice(0))rmSync(dir,{recursive:true,force:true})});

it('counts shared instance fields once per pair and never links parameter or homonymous class slots',async()=>{
 const text='class A {\n write(){this.x++;this.y++;}\n read(){return this.x+this.y;}\n other(p){return p.x;}\n another(p){return p.x;}\n}';
 const root=fixture({'a.ts':text,'b.ts':text}),report=await scanProject(root),ir=await buildIR(root,report);
 const result=responsibility(report,ir);
 expect(result.classes.map(c=>[c.file,c.methods,c.lcom4,c.tcc])).toEqual([['a.ts',4,3,1/6],['b.ts',4,3,1/6]]);
 expect(result.classes[0]!.groups.map(x=>x.length)).toEqual([2,1,1]);
 expect(result.unreferenced).toEqual([]);
 expect(responsibility({...report,verdicts:[...report.verdicts].reverse()},ir)).toEqual(result);
});

it('uses normalized function fingerprints without disclosing literals or merging languages',async()=>{
 const text='function same(){return "PRIVATE_LITERAL_47";}';
 const root=fixture({'a.ts':text,'b.ts':'function same(){ /* secret */ return "PRIVATE_LITERAL_47"; }','c.js':text,'d.ts':'function same(){return "different";}'});
 const report=await scanProject(root),result=responsibility(report,await buildIR(root,report));
 expect(result.duplicates.map(d=>d.members.map(m=>m.file))).toEqual([['a.ts','b.ts']]);
 expect(JSON.stringify(result)).not.toContain('PRIVATE_LITERAL_47');
 expect(JSON.stringify(result)).not.toContain(root);
});

it('requires verified definitions, suppresses non-call references and separates callback hints',async()=>{
 const lines=['class T {',' run(){this.sink();}',' sink(){}',' spare(){}',' referenced(){}','}','function main(){}','let x=T.prototype.referenced;'];
 const text=lines.join('\n'),root=fixture({'a.ts':text}),scip=join(root,'index.scip');
 const {IndexSchema,SymbolRole:R,SymbolInformation_Kind:K}=await import('@scip-code/scip');
 const names=['run','sink','spare','referenced','main'];
 function occurrence(symbol:string,line:number,definition=false){
  const col=lines[line]!.indexOf(symbol);return {symbol,range:[line,col,col+symbol.length],symbolRoles:definition?R.Definition:0};
 }
 const index=create(IndexSchema,{documents:[{relativePath:'a.ts',text,positionEncoding:2,
  symbols:names.map(symbol=>({symbol,kind:symbol==='main'?K.Function:K.Method,displayName:symbol})),
  occurrences:[...names.map((n,i)=>occurrence(n,[1,2,3,4,6][i]!,true)),occurrence('sink',1),occurrence('referenced',7)]}]});
 writeFileSync(scip,toBinary(IndexSchema,index));
 const report=await scanProject(root,{scip}),ir=await buildIR(root,report,scip),result=responsibility(report,ir);
 expect(result.classes[0]).toMatchObject({name:'T',methods:4,lcom4:3,tcc:null});
 expect(result.unreferenced.map(x=>[x.name,x.reachability])).toEqual([['T.run','unknown'],['T.spare','unknown'],['main','external']]);
 expect(responsibility(report,await buildIR(root,report)).unreferenced).toEqual([]);
 expect(responsibility(structuredClone(report),ir).unreferenced).toEqual([]);
 writeFileSync(join(root,'a.ts'),text+'\n');
 expect(responsibility(report,await buildIR(root,report,scip)).unreferenced).toEqual([]);
});

it('abstains on ambiguous owners, parser failures and classes with insufficient evidence',async()=>{
 const root=fixture({'a.ts':'class A { one(){return 0;} }\nclass A { two(){return 1;} }','b.ts':'class B { f(){} g(){} }','e.ts':'class Broken { f() {'});
 const report=await scanProject(root),r=responsibility(report,await buildIR(root,report));
 expect(r.classes).toMatchObject([{name:'B',lcom4:null,tcc:null,groups:[]}]);
 expect(r.unreferenced).toEqual([]);
});
