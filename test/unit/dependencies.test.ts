import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {it,expect} from 'vitest';

type Item={to:string;kind:string;line:number;column:number;targetLine:number};
type Document={file:string;dependencies:{items:Item[];truncated:boolean}};
function analyze(files:Record<string,string>){
 const dir=mkdtempSync(join(tmpdir(),'ca-dependencies-'));
 const failures:unknown[]=[];
 try{
  const index=join(dir,'proof.scip');
  for(const [file,text] of Object.entries(files))writeFileSync(join(dir,file),text);
  execFileSync(process.execPath,['scripts/roslyn/index.cjs',dir,index,'--native'],{stdio:'inherit',timeout:80000});
  const {documents}:{documents:Document[]}=JSON.parse(readFileSync(index+'.native.json','utf8'));
  return Object.fromEntries(documents.map(d=>[d.file,d.dependencies]));
 }catch(error){failures.push(error);throw error}
 finally{
  try{rmSync(dir,{recursive:true,force:true})}
  catch(cleanup){
   if(failures.length)throw new AggregateError([...failures,cleanup],'原生索引生成或解析失败，临时目录清理也失败');
   throw cleanup;
  }
 }
}

it('emits unique 1-based non-call dependencies with compiler-selected declarations',()=>{
 const docs=analyze({
  'Types.cs':`using System;
interface IView {}
class Parent {}
static class BattleCameraConstants {
 public const int Zoom=3;
 public static int Field;
 public static int Value {get;set;}
 public static event Action Changed;
 public static void Handler(){}
}`,
  'CameraCrew.cs':`using static BattleCameraConstants;
class CameraCrew : Parent, IView {
 IView view;
 void Apply(){
  Field = BattleCameraConstants.Zoom;
  Value += Field;
  Field++;
  Changed += Handler;
  Changed -= Handler;
  System.Action callback = BattleCameraConstants.Handler;
  BattleCameraConstants.Handler();
  var label = nameof(Value);
  var text = "PRIVATE_SECRET";
  Missing.Unknown();
 }
}`
 });
 const {items,truncated}=docs['CameraCrew.cs']!;
 expect(truncated).toBe(false);
 expect(items).toContainEqual({to:'Types.cs',line:5,column:33,targetLine:5,kind:'READ_CONSTANT'});
 expect(new Set(items.map(i=>JSON.stringify(i))).size).toBe(items.length);
 expect(items.every(i=>i.to==='Types.cs'&&i.column>0&&i.targetLine>0)).toBe(true);
 expect(JSON.stringify(items)).not.toContain('PRIVATE_SECRET');
 const kinds=(line:number)=>items.filter(i=>i.line===line).map(i=>i.kind).sort();
 expect(kinds(2)).toEqual(['IMPLEMENTS','INHERITS']);
 expect(kinds(3)).toEqual(['TYPE']);
 expect(kinds(5)).toEqual(['READ_CONSTANT','TYPE','WRITE_FIELD']);
 expect(kinds(6)).toEqual(['READ_FIELD','READ_PROPERTY','WRITE_PROPERTY']);
 expect(kinds(7)).toEqual(['READ_FIELD','WRITE_FIELD']);
 expect(kinds(8)).toEqual(['DELEGATE','SUBSCRIBE']);
 expect(kinds(9)).toEqual(['DELEGATE','UNSUBSCRIBE']);
 expect(kinds(10)).toEqual(['DELEGATE','TYPE']);
 expect(kinds(11)).toEqual(['TYPE']);
 expect(kinds(12)).toEqual([]);
 expect(kinds(14)).toEqual([]);
 expect(docs['Types.cs']!.items).toEqual([]);
},90000);

it('distinguishes inferred var from a directly visible source type named var',()=>{
 const docs=analyze({
  'Named.cs':'namespace N { public class var {} }',
  'Inferred.cs':'class A { void Run() { var x = new N.var(); } }',
  'Visible.cs':'using N; class B { void Run() { var x = new N.var(); } }'
 });
 const types=(file:string)=>docs[file]!.items.filter(x=>x.kind==='TYPE').map(x=>x.column);
 expect(types('Inferred.cs')).toEqual([38]);
 expect(types('Visible.cs')).toEqual([33,47]);
},90000);

it('rejects ambiguous or invalid uses and indicates per-document truncation',()=>{
 const docs=analyze({
  'A.cs':'partial class Split {} static class A {public const int X=1; public static int F;}',
  'B.cs':'partial class Split {} static class B {public const int X=2;}',
  'Client.cs':`using static A;using static B;
class Client {
 Split split;
 int Bad()=>X;
 void Invalid(){ A.X = 7; }
 int Fine()=>A.X;
}`,
  'Cap.cs':'class Cap { int[] Values=new int[]{'+('A.X,'.repeat(4200))+'}; }'
 });
 const rows=docs['Client.cs']!.items;
 expect(rows.filter(x=>x.line===3||x.line===4)).toEqual([]);
 expect(rows.filter(x=>x.line===5&&x.kind!=='TYPE')).toEqual([]);
 expect(rows.some(x=>x.line===6&&x.kind==='READ_CONSTANT'&&x.to==='A.cs')).toBe(true);
 expect(docs['Cap.cs']!.truncated).toBe(true);
 expect(docs['Cap.cs']!.items).toHaveLength(8192);
},90000);
