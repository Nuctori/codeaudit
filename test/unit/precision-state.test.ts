import {expect,it} from 'vitest';
import type {RawChunk,RawFileFacts} from '../../src/lang/pack';
import type {Verdict} from '../../src/core/types';
import {stateClassifier} from '../../src/core/stateScope';
import {confirmedStateCouplingOf,stateCouplingOf,stateDepsOf} from '../../src/core/state';

function raw(name:string, fields:Partial<RawChunk>&{declared?:string[]}={}):RawChunk {
 return {name,line:1,endLine:1,kind:'function',ownerClass:null,nesting:0,normText:'',assigned:[],params:[],stateReads:[],stateWrites:[],calls:[],catches:[],thrownTypes:[],...fields};
}
function file(file:string,chunks:RawChunk[],lang='typescript'):RawFileFacts {
 return {file,chunks,lang,contentHash:'',imports:[],moduleBindings:{},parseError:false,defaultExport:null};
}
function analyze(...files:RawFileFacts[]):Verdict[]{
 const chunks=files.flatMap(f=>{
  const classify=stateClassifier(f);
  return f.chunks.map(c=>({...c,key:f.file+'::'+c.name,file:f.file,stateScopes:classify(c),direct:new Set(c.stateWrites.length?['state']:[])}));
 });
 const deps=stateDepsOf(chunks as unknown as Verdict['chunk'][]);
 return chunks.map(chunk=>({chunk,stateDeps:deps.get(chunk.key)||[],effects:new Set(chunk.direct)})) as unknown as Verdict[];
}

it('checks self shadowing before receiver normalization, and requires language evidence',()=>{
 const local=raw('C.local',{ownerClass:'C',declared:['self'],stateWrites:['self.x']});
 const parent=raw('C.outer',{ownerClass:'C',line:2,endLine:6,params:['self']});
 const nested=raw('C.inner',{ownerClass:'C',line:3,endLine:4,lexicalLocal:true,stateWrites:['self.x']});
 const read=raw('C.read',{ownerClass:'C',line:7,endLine:8,normText:'read ( ) { return this . x ; }',stateReads:['self.x']});
 const unbound=raw('C.unbound',{ownerClass:'C',normText:'unbound ( ) { return self . x ; }',stateReads:['self.x']});
 expect(stateClassifier(file('c.ts',[unbound]))(unbound)['self.x'].kind).toBe('unknown');
 const f=file('a.ts',[local,parent,nested,read]);
 const classify=stateClassifier(f);
 expect(classify(local)['self.x'].kind).toBe('local');
 expect(classify(nested)['self.x'].kind).toBe('closure');
 expect(classify(read)['self.x'].kind).toBe('instance');
 expect(stateClassifier(file('a.go',[read],'go'))(read)['self.x'].kind).toBe('unknown');
 expect(confirmedStateCouplingOf(analyze(f))).toEqual([]);
});
it('does not certify process when an indistinguishable same-line parent may shadow it',()=>{
 for(const nesting of [0,1,3]){
  const outer=raw('outer',{params:['process'],nesting});
  const nested=raw('inner',{nesting:1,stateWrites:['process.exitCode']});
  for(const chunks of [[outer,nested],[nested,outer]]){
   const f=file('a.ts',chunks);
   expect(stateClassifier(f)(nested)['process.exitCode'].kind).toBe('unknown');
   expect(confirmedStateCouplingOf(analyze(f,file('b.ts',[raw('get',{stateReads:['process.exitCode']})])))).toEqual([]);
  }
 }
});
it('separates parameters, locals, closures, module bindings and unresolved roots including link-added writes',()=>{
 const module=raw('<module>',{kind:'module',assigned:['shared','cache']});
 const outer=raw('outer',{line:2,endLine:9,declared:['cache'],params:['ctx']});
 const inner=raw('inner',{line:4,endLine:6,declared:['local'],params:['out'],stateWrites:['out.x','cache.n','ctx.value','local.y','shared.x','unbound','⊤','self.z','d.⊤','constructor']});
 const s=stateClassifier(file('a.ts',[module,outer,inner]))(inner,new Set(['out']));
 expect(Object.fromEntries(Object.entries(s).map(([k,v])=>[k,v.kind]))).toEqual({'out.x':'parameter',out:'parameter','cache.n':'closure','ctx.value':'closure','local.y':'local','shared.x':'module',unbound:'unknown','⊤':'unknown','self.z':'unknown','d.⊤':'unknown',constructor:'unknown'});
});
it('keeps raw candidate deps and state effects but excludes alias guesses, unknown reads and cross-file names',()=>{
 const module=raw('<module>',{kind:'module',assigned:['cfg']});
 const vs=analyze(file('a.ts',[module,raw('set',{params:['p'],stateWrites:['p.x','cfg.user','wild.⊤']}),raw('get',{stateReads:['cfg.user.id','p.x']}),raw('alias',{line:2,endLine:2,params:['cfg'],stateReads:['cfg.user']}),raw('any',{stateReads:['⊤']})]),file('b.ts',[module,raw('get',{stateReads:['cfg.user']})]));
 expect(stateCouplingOf(vs)[0].readers).toBe(4);
 expect(confirmedStateCouplingOf(vs)).toMatchObject([{name:'set',writes:['cfg.user'],readers:1,readerKeys:['a.ts::get']}]);
 expect(vs[1].effects.has('state')).toBe(true);
 expect(vs[1].chunk.stateWrites).toHaveLength(3);
});
it('binds self fields to the defining class and file, not arbitrary same-name receivers',()=>{
 const get=raw('A.get',{ownerClass:'A',params:['self'],line:2,endLine:2,stateReads:['self.value']});
 const vs=analyze(file('a.py',[raw('A.put',{ownerClass:'A',params:['self'],stateWrites:['self.value']}),get,raw('B.get',{ownerClass:'B',stateReads:['self.value']})],'python'),file('b.py',[get],'python'));
 expect(confirmedStateCouplingOf(vs)).toMatchObject([{name:'A.put',readerKeys:['a.py::A.get']}]);
});
it('permits explicit runtime globals across files, but not shadowed parameters or legacy missing evidence',()=>{
 const vs=analyze(file('a.ts',[raw('set',{stateWrites:['process.exitCode']})]),file('b.ts',[raw('read',{stateReads:['process.exitCode']}),raw('param',{line:2,endLine:2,params:['process'],stateReads:['process.exitCode']})]));
 expect(confirmedStateCouplingOf(vs)).toMatchObject([{readerKeys:['b.ts::read']}]);
 expect(confirmedStateCouplingOf(vs.map(v=>({...v,chunk:{...v.chunk,stateScopes:undefined}})))).toEqual([]);
});
