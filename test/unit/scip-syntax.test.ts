import {Extractor} from '../../src/lang/extractor';
import {initParser,loadLanguage} from '../../src/loader';
import {expect,it} from 'vitest';
import {chunkId} from '../../src/core/hash';
import type {RawCall,RawChunk,RawFileFacts} from '../../src/lang/pack';
import {typescriptPack} from '../../src/lang/packs/typescript';
import {pythonPack} from '../../src/lang/packs/python';
import {csharpPack} from '../../src/lang/packs/csharp';

import {chunkKeys,syntaxChunks} from '../../src/engine/syntax';

it('retains real extracted imports and framework boundaries even on a parameter, never guessing calls from local names',async()=>{
 const parser=new Extractor(await initParser(),typescriptPack,await loadLanguage(typescriptPack));
 try {
  const f=parser.extract(`import {readFileSync as read} from 'node:fs';function work(ctx:any){ctx.service.save();read('a');local()}function local(){}`, 'a.ts');
  const work=syntaxChunks([f],packs).chunks.find(c=>c.name==='work')!;
  expect(work.direct).toEqual(new Set(['io','fs']));
  expect(work.calls).toEqual(new Set(['?']));
  expect(work.unknownCalls.some(c=>c.attr==='local')).toBe(true);
 } finally {parser.dispose()}
});
const packs=new Map([typescriptPack,pythonPack,csharpPack].map(p=>[p.name,p]));
const call=(target:string,opts:Partial<RawCall>={}):RawCall=>{
 const [head,...tail]=target.split('.');
 return {target,obj:tail.length?head!:null,attr:tail.length?tail.join('.'):target,receiver:null,argFns:[],...opts};
};
const raw=(name:string,calls:RawCall[]=[],extra:Partial<RawChunk>={}):RawChunk=>({name,normText:name,line:1,endLine:4,nesting:1,complexity:3,kind:name==='<module>'?'module':'function',calls,assigned:[],stateWrites:[],stateReads:[],thrownTypes:[],catches:[],ownerClass:null,params:[],...extra});
const file=(chunks:RawChunk[],extra:Partial<RawFileFacts>={}):RawFileFacts=>({file:'demo.ts',lang:'typescript',contentHash:'',chunks,imports:[],moduleBindings:{},defaultExport:null,parseError:false,...extra});

it('preserves duplicate identity and order; never infers graph edges from a matching declaration, property, alias or inheritance',async()=>{
 const f=file([raw('<module>'),raw('same'),raw('same'),raw('run',[call('same'),call('same'),call('this.same'),call('other.same',{prop:true})],{ownerClass:'D',thrownTypes:['A'],catches:['B']})],{classExtends:{D:['C']}});
 const result=syntaxChunks([f,file([raw('other')],{file:'another.ts'})],packs);
 const id=chunkId('same');
 expect(chunkKeys(f)).toEqual(['demo.ts::module@demo.ts','demo.ts::'+id,'demo.ts::'+id+'#2','demo.ts::'+chunkId('run')]);
 expect(result.chunks.map(c=>c.name)).toEqual(['<module>','same','same','D.run','other']);
 expect(result.chunks[2]?.id).toBe(id);
 expect(result.chunks[3]).toMatchObject({complexity:3,nesting:1,thrownTypes:['A'],catches:['B'],calls:new Set(['?']),unknownSites:4});
 expect(result.chunks[3]!.unknownCalls).toHaveLength(4);
});
it('keeps real bound sites distinct, never resolves reads, and suppresses same-name builtin guesses',async()=>{
 const f=file([raw('fetch'),raw('caller',[call('fetch'),call('fetch'),call('fetch',{prop:true}),call('later')])]);
 const edge={symbol:'pkg fetch().',range:[0,3,8],target:chunkKeys(f)[0]!};
 const seen:string[]=[];
 const {chunks}=syntaxChunks([f],packs,(path,rc,c)=>{seen.push(path+rc.name+c.target);return c.target==='fetch'?edge:undefined});
 expect(seen).toEqual(['demo.tscallerfetch','demo.tscallerfetch','demo.tscallerlater']);
 expect(chunks[1]).toMatchObject({scipEdges:[edge,edge],calls:new Set([edge.target,'?']),direct:new Set(),unknownSites:2});
});
it('retains explicit effects, alias effects, scope evidence, literal and pure builtins without creating a project call edge',async()=>{
 const f=file([raw('work',[call('read'),call('randomBytes'),call('Date.now'),call('console.log'),call('fetch'),call('parseInt'),call('trim',{receiver:'string'}),call('local')],{stateWrites:['output'],params:['output']})],{imports:[{local:'read',module:'node:fs',imported:'readFileSync'},{local:'randomBytes',module:'crypto',imported:'randomBytes'},{local:'local',module:'./a',imported:'work'}]});
 const {chunks,effectTableUsage}=syntaxChunks([f],packs);
 expect(chunks[0]).toMatchObject({direct:new Set(['fs','random','clock','io','net','state']),unknownSites:1,calls:new Set(['?']),stateScopes:{output:{kind:'parameter'}}});
 expect(effectTableUsage.find(u=>u.pack==='typescript')!.summary.hits).toBeGreaterThan(0);
});
it('does not infer purity for shadowed or dynamic calls, or for unknown callbacks',async()=>{
 const f=file([raw('run',[call('parseInt'),call('Math.abs'),call('missing'),call('map',{receiver:'array',argFns:['cb']})],{params:['parseInt','Math']})]);
 const c=syntaxChunks([f],packs).chunks[0]!;
 expect(c.unknownSites).toBe(4);expect(c.calls).toEqual(new Set(['?']));
});
it('preserves language-specific IO rules without project symbol solving',async()=>{
 const py=file([raw('run',[call('print'),call('len')])],{file:'a.py',lang:'python'});
 const cs=file([raw('Main',[call('Console.WriteLine'),call('File.ReadAllText')])],{file:'a.cs',lang:'csharp'});
 const {chunks}=syntaxChunks([py,cs],packs);
 expect(chunks[0]!.direct).toEqual(new Set(['io']));expect(chunks[0]!.calls.size).toBe(0);
 expect(chunks[1]!.direct).toEqual(new Set(['io','fs']));
});
it('allows pure rules only for exact members, not descendants, while retaining impure prefixes',()=>{
 const f=file([raw('run',[call('crypto.createHash'),call('crypto.createHash.unknown'),call('crypto.randomBytes.deep')])],{imports:[{local:'crypto',module:'node:crypto',imported:null}]});
 const c=syntaxChunks([f],packs).chunks[0]!;
 expect(c.unknownCalls.map(s=>s.attr)).toEqual(['createHash.unknown']);
 expect(c.calls).toEqual(new Set(['?']));
 expect(c.direct).toEqual(new Set(['random']));
});
it('accepts explicit System API aliases but not arbitrary namespaces, and only short-circuits local reads',()=>{
 const f=file([raw('run',[call('IO.ReadAllText'),call('M.Abs'),call('Q.Abs'),call('a',{prop:true}),call('a'),call('V',{prop:true})],{ownerClass:'C',declared:['V','a'],assigned:['V','a']})],{lang:'csharp',file:'c.cs',memberNames:{C:['V']},imports:[{module:'System.IO.File',local:'IO',imported:null},{module:'System.Math',local:'M',imported:null},{module:'App.Math',local:'Q',imported:null}]});
 const c=syntaxChunks([f],packs).chunks[0]!;
 expect(c.direct).toEqual(new Set(['fs']));
 expect(c.unknownCalls.map(s=>s.obj??s.attr)).toEqual(['Q','a','V']);
});
