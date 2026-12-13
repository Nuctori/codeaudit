import {expect,it} from 'vitest';
import {recover} from '../../src/lab/recovery';

const edge=(from:string,to:string)=>({from,to});
const ring=(...paths:string[])=>paths.map((a,i)=>edge(a,paths[(i+1)%paths.length]!));
const files=['a/1','b/2','b/3','a/4','a/5','a/6','unused'];
const calls=[...ring('a/1','b/2','b/3'),...ring('a/4','a/5','a/6'),edge('b/3','a/4')];

it('recovers connected groups across folders, with separate static and historical observations',()=>{
 const pairs=[{a:'a/1',b:'b/2',together:5},{a:'a/1',b:'unused',together:2}];
 const r=recover(files,calls,[],pairs);
 expect(r.modules.map(m=>m.files)).toEqual([['a/1','b/2','b/3'],['a/4','a/5','a/6'],['unused']]);
 const [a,b,c]=r.modules;
 expect(a).toMatchObject({directories:[{path:'b',files:2},{path:'a',files:1}],cochanges:5,crossChanges:2,internal:3,crossDirectory:2,incoming:0,outgoing:1});
 expect(b).toMatchObject({incoming:1,outgoing:0,internal:3});
 expect(c).toMatchObject({crossChanges:2,internal:0});
 expect(r.links).toEqual([{from:a!.id,to:b!.id,edges:1}]);
 expect(r.cochangeLinks).toEqual([{a:a!.id,b:c!.id,together:2}]);
 expect(r.splitDirectories).toEqual([{path:'a',modules:[a!.id,b!.id]}]);
 expect(recover(files,calls,[],[]).modules.map(m=>m.files)).toEqual(r.modules.map(m=>m.files));
});

it('separates call-only SCCs from mixed evidence, counts unique internal arcs, and gives an actual directed witness',()=>{
 const directed=[...ring('a','b','c'),edge('c','d'),edge('a','b')];
 const deps=[{from:'b',to:'a',kind:'extends'},{from:'b',to:'a',kind:'import'},{from:'a',to:'b',kind:'read'},{from:'d',to:'c',kind:'type'}];
 const r=recover(['a','b','c','d'],directed,deps,[]);
 expect(r.cycles.calls).toMatchObject([{files:['a','b','c'],size:3,internal:3,path:['a','b','c','a']}]);
 expect(r.cycles.all).toEqual([{files:['a','b','c','d'],size:4,internal:6,path:['a','b','a'],steps:[{from:'a',to:'b',kinds:['CALLS','read']},{from:'b',to:'a',kinds:['extends','import']}]}]);
 expect(r.cycles.calls[0]?.steps.every(x=>x.kinds.join()==='CALLS')).toBe(true);
});

it('preserves scope, order invariance and singleton identity even for special file names',()=>{
 const names=['__proto__','a:b','🌊','x/y','a:b'];
 const edges=[...ring('__proto__','a:b','🌊'),edge('🌊','🌊'),edge('x/y','outside')];
 const deps=[{from:'outside',to:'x/y',kind:'type'},{from:'🌊',to:'__proto__',kind:'type'}];
 const pairs=[{a:'a:b',b:'x/y',together:3},{a:'x/y',b:'a:b',together:3},{a:'x/y',b:'x/y',together:10},{a:'outside',b:'x/y',together:2}];
 const r=recover(names,edges,deps,pairs);
 expect(r).toEqual(recover(names.reverse(),edges.reverse(),deps.reverse(),pairs.reverse()));
 expect(r.modules.flatMap(m=>m.files).sort()).toEqual([...new Set(names)].sort());
 expect(r.cochangeLinks.map(p=>p.together)).toEqual([3]);
 expect(r.cycles.all[0]?.size).toBe(3);
 expect(r.links).toHaveLength(0);
});

it('does not turn folder membership or co-change into a dependency or file self-call into a cycle',()=>{
 const x=recover(['x/a','x/b'],[edge('x/a','x/a')],[],[{a:'x/a',b:'x/b',together:8}]);
 expect(x.modules).toHaveLength(2);expect(x.links).toHaveLength(0);expect(x.cycles).toEqual({calls:[],all:[]});
 expect(recover([],[],[],[]).modules).toEqual([]);
});

it('finds type-only cycles without creating call cycles and omits conflicting co-change counts',()=>{
 const deps=ring('r/a','s/b').map(e=>({...e,kind:'type'}));
 const pairs=[{a:'r/a',b:'s/b',together:4},{a:'s/b',b:'r/a',together:6},{a:'r/a',b:'s/b',together:4}];
 const r=recover(['r/a','s/b'],[],deps,pairs);
 expect(r.cycles.calls).toHaveLength(0);expect(r.cycles.all[0]?.path).toEqual(['r/a','s/b','r/a']);
 expect(r.modules[0]).toMatchObject({internal:2,cochanges:0,crossDirectory:2});
 expect(r.limitations.join('')).toContain('冲突');
 expect(r).toEqual(recover(['s/b','r/a'],[],deps.reverse(),pairs.reverse()));
});

it('keeps one witness per disjoint SCC on large sparse inputs without recursion',()=>{
 const names=Array.from({length:12000},(_,i)=>String(i).padStart(5,'0'));
 const r=recover(names,ring(...names),[],[]);
 expect(r.cycles.calls[0]?.path).toHaveLength(names.length+1);
 expect(r.cycles.all[0]?.internal).toBe(names.length);
 expect(r.modules.reduce((n,m)=>n+m.internal+m.outgoing,0)).toBe(names.length);
},15000);
