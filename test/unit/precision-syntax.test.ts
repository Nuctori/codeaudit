import {it,expect,beforeAll} from 'vitest';
import {initParser,loadLanguage,parseOriginal} from '../../src/loader';
import {defaultPacks} from '../../src';
import {Extractor} from '../../src/lang/extractor';
const pack=defaultPacks.find(p=>p.name==='csharp')!;
let P:Awaited<ReturnType<typeof initParser>>,language:Awaited<ReturnType<typeof loadLanguage>>;
beforeAll(async()=>{P=await initParser();language=await loadLanguage(pack)});
it('recognizes extension scopes while preserving original UTF-16 positions and receivers',()=>{
 const source='static class A {\r\n extension(Token? arg) { public bool Empty => arg == null;\r\n /*🌱*/ public void Go(){ arg.Send(); } }\r\n extension(Token other){public int X()=>1;} public void After(){} }';
 const parser=new P();parser.setLanguage(language);
 const parsed=parseOriginal(parser,source);
 try{
  expect(parsed.tree.rootNode.hasError).toBe(false);
  expect(parsed.mode).toBe('csharp-extension');
  expect(parsed.tree.rootNode.text).toBe(source);
 }finally{parsed.tree.delete();parser.delete()}
 const ex=new Extractor(P,pack,language);
 try{
  const r=ex.extract(source,'a.cs');expect(r.parseError).toBe(false);
  const go=r.chunks.find(x=>x.name==='Go')!,line=source.split('\r\n')[2]!;
  expect(go.params).toContain('arg');expect(go.nameRange).toEqual([2,line.indexOf('Go'),2,line.indexOf('Go')+2]);
  expect(go.calls.find(x=>x.attr==='Send')?.callRange).toEqual([2,line.indexOf('Send'),2,line.indexOf('Send')+4]);
  expect(r.chunks.find(x=>x.name==='After')?.params).toEqual([]);
  expect(r.chunks.find(x=>x.name==='X')?.params).toEqual(['other']);
  expect(r.chunks.some(x=>x.name==='extension')).toBe(false);
 }finally{ex.dispose()}
});
it('rejects a silent constructor misparse, without changing genuine constructors named extension',()=>{
 const parser=new P();parser.setLanguage(language);
 try{
  expect(()=>parseOriginal(parser,'static class A { extension(T a, T b){public int F()=>1;} }')).toThrow('Unsupported C# extension');
  for(const text of ['class extension { public extension(int a){} }','static class A {extension(T){ public static int F()=>1; }}']){
   const {tree}=parseOriginal(parser,text);
   try{expect(tree.rootNode.hasError).toBe(false)}finally{tree.delete()}
  }
 }finally{parser.delete()}
});
it('extracts static receivers without synthesizing instance parameters or method names',()=>{
 const ex=new Extractor(P,pack,language);
 try{
  for(const type of ['Task','Vector2']){
   const src=`public static class ${type}Extensions { extension(${type}) {\n /// static factory\n public static ${type} Create(int n) => default;\n public static ${type} Create() => default; } }`;
   const facts=ex.extract(src,'Factories.cs');expect(facts.parseError).toBe(false);
   expect(facts.chunks.filter(x=>x.name==='Create').map(x=>x.params)).toEqual([['n'],[]]);
   expect(facts.chunks.some(x=>x.name==='extension')).toBe(false);
  }
 }finally{ex.dispose()}
});
it('does not interpret ordinary methods, invocations, strings or comments as extension blocks',()=>{
 const parser=new P();parser.setLanguage(language);
 try{
  const src='static class Plain { /* extension(T x) { */ public static void extension(){} public static void Run(){ string s="extension(T x)"; extension(); } }';
  const parsed=parseOriginal(parser,src);
  try{expect(parsed.tree.rootNode.hasError).toBe(false);expect(parsed.mode).not.toBe('csharp-extension')}finally{parsed.tree.delete()}
 }finally{parser.delete()}
});
it('refuses malformed receivers, invalid members and errors outside an extension',()=>{
 const parser=new P();parser.setLanguage(language);
 try{for(const body of ['extension(T arg, U y){ public bool Ok=>true; }','extension(T arg){public int V=>;}', 'extension(T arg){public int V=>0; int field;}','extension(T arg){public int V=>0;} int x = ;','extension(T arg){public int V=>0;','extension(T arg = null){public int V=>0;}']){
  const parsed=parseOriginal(parser,'static class A{'+body+'}');
  try{expect(parsed.tree.rootNode.hasError,body).toBe(true)}finally{parsed.tree.delete()}
 }}finally{parser.delete()}
});
