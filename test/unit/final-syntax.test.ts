import {beforeAll,expect,it} from 'vitest';
import {defaultPacks} from '../../src';
import {Extractor} from '../../src/lang/extractor';
import {initParser,loadLanguage,parseOriginal} from '../../src/loader';

const pack=defaultPacks.find(x=>x.name==='csharp')!;
let P:Awaited<ReturnType<typeof initParser>>,lang:Awaited<ReturnType<typeof loadLanguage>>;
beforeAll(async()=>{P=await initParser();lang=await loadLanguage(pack)});
function check(text:string,valid:boolean,mode?:string){
 const parser=new P();parser.setLanguage(lang);
 try{
  const parsed=parseOriginal(parser,text);
  try{
   const root=parsed.tree.rootNode;
   expect(!root.hasError,text).toBe(valid);
   if(valid){expect(parsed.mode).toBe(mode);expect(root.text).toBe(text);expect(root.endIndex).toBe(text.length)}
  }finally{parsed.tree.delete()}
 }finally{parser.delete()}
}
it('accepts warning pragmas ending at EOF without extending any source range',()=>{
 check('class 毛 {void M(){}}\r\n#pragma warning restore CS0618 // 注释',true,'csharp-pragma-eof');
 check('class 毛 {void M( {}}\n#pragma warning restore CS0618',false);
 check('class 毛 {}\n#pragma warning restore CS0618 ,',false);
});
it('cross-checks C# conditional assignments alongside collection expressions and retains UTF-16 positions',()=>{
 const line=' void M(){/*🌱*/ obj?.Value = Compute(1); obj?.Flag = false; }';
 const text=`class A { int[] data=[];\r\n${line}\r\n void Active()=>obj?.Flag = true; }`;
 check(text,true,'csharp-conditional-write');
 const ex=new Extractor(P,pack,lang);
 try{
  const facts=ex.extract(text,'A.cs');
  const calls=facts.chunks.find(c=>c.name==='M')!.calls.filter(c=>!c.prop);
  const col=line.indexOf('Compute');
  expect(calls.map(c=>c.callRange)).toEqual([[1,col,1,col+7]]);
 }finally{ex.dispose()}
});
it('does not hide invalid targets, unrelated errors or unknown conditional branches',()=>{
 for(const body of ['obj?.Value = ;','obj?.Value = 1; bad(;','obj?. = 1;','obj?.Value = 1;\n#if UNKNOWN\ninvalid(;\n#endif\n','obj?.Value = 1;\n#if UNKNOWN\nif (enabled) F(); else\n#endif\n G();']){
  check(`class A { int[] data=[]; void M(){${body}} }`,false);
 }
});
