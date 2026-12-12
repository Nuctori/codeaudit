import {expect,it} from 'vitest';
import {Extractor} from '../../src/lang/extractor';
import {initParser,loadLanguage} from '../../src/loader';
import {defaultPacks} from '../../src/index';

async function extract(ext:string,source:string){
 const pack=defaultPacks.find(p=>p.extensions.includes('.'+ext))!;
 const extractor=new Extractor(await initParser(),pack,await loadLanguage(pack));
 try{return extractor.extract(source,'fixture.'+ext).chunks}finally{extractor.dispose()}
}
function token(source:string,text:string,occurrence=0){
 const lines=source.split(text).slice(0,occurrence+1).join(text).split('\n');
 const row=lines.length-1,col=lines[row]!.length;
 return [row,col,row,col+text.length];
}
for(const ext of ['ts','js','tsx'])it(`${ext}: UTF-16 declaration and callee tokens, never reads or computed targets`,async()=>{
 const source=`/*汉😀*/ function hello(){return 1}\r\nconst run = () => { /*🎉*/ hello(); obj.child.go(); obj?.save?.(); const a=obj.read; obj[key](); factory()(); (ok ? yes : no)(); };\nclass Box { perform(){ this.work() } }`;
 const chunks=await extract(ext,source);
 for(const name of ['hello','run','Box','perform'])expect(chunks.find(c=>c.name===name)?.nameRange,name).toEqual(token(source,name));
 const calls=chunks.flatMap(c=>c.calls);
 expect(calls.filter(c=>c.callRange).map(c=>c.callRange)).toEqual([token(source,'hello',1),...['go','save','factory','work'].map(n=>token(source,n))]);
 expect(calls.filter(c=>c.prop).every(c=>!c.callRange)).toBe(true);
 expect(chunks.find(c=>c.kind==='module')?.nameRange).toBeUndefined();
});
it.each([
 ['cs','class Box { void Run(){ Plain(); obj.Send<int>(1); var x = obj.Read; } }'],
 ['py','def Run():\n    Plain()\n    obj.Send(1)\n    x = obj.Read\n'],
 ['go','package p\nfunc Run(){ Plain(); obj.Send(1); _ = obj.Read }\n'],
])('%s: uses declaration names and terminal member identifiers',async(ext,source)=>{
 const run=(await extract(ext,source)).find(c=>c.name==='Run')!;
 expect(run.nameRange).toEqual(token(source,'Run'));
 expect(run.calls.flatMap(c=>c.callRange?[c.callRange]:[])).toEqual(['Plain','Send'].map(name=>token(source,name)));
});
