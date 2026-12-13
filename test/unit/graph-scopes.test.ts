import {expect,it} from 'vitest';
import {scopes} from '../../src/lab/scopes';

const file=(path:string,origin='production')=>({path,origin});
const edge=(from:string,to:string)=>({from,to});
const dep=(from:string,to:string,kind:string)=>({from,to,kind});
const pair=(a:string,b:string)=>({a,b});
const inputs=[file('A'),file('B'),file('C'),file('V','verification'),file('T','test'),file('E','tooling'),file('F','framework'),file('U')];
const verified=inputs.slice(0,-1).map(f=>f.path);
it('projects method calls by source or both endpoints independently of the release graph',()=>{
 const calls=[edge('V','A'),edge('V','A'),edge('T','A'),edge('E','A'),edge('F','A'),edge('B','A'),edge('A','A'),edge('A','F')];
 const release={files:['A','C','R'],calls:[edge('A','C'),edge('R','A'),edge('B','A')],dependencies:[dep('A','C','inherits')]};
 const result=scopes(inputs,calls,[],release,[],[],verified);
 const lookup=(p:string)=>result.metrics.find(x=>x.path===p)!;
 expect(lookup('A')).toMatchObject({totalFanIn:5,totalFanOut:1,businessFanIn:1,businessFanOut:0,
  verificationFanIn:2,verificationOnlyFanIn:1,testFanIn:1,editorFanIn:1,withoutVerificationFanIn:3,
  runtimeFanIn:1,runtimeFanOut:1,runtimeDependencyFanOut:1});
 expect(lookup('V').verificationFanOut).toBe(1);
 expect(lookup('B').runtimeFanIn).toBeNull();
 expect(lookup('R').runtimeFanOut).toBe(1);
 expect(lookup('U').totalFanIn).toBeNull();
 expect(lookup('F').businessFanIn).toBeNull();
 expect(lookup('V').totalRank).toBeNull();
});
it('keeps kinds distinct, counts an external neighbor once, and classifies in input order',()=>{
 const calls=[edge('A','B')],deps=[dep('B','A','write'),dep('C','A','read'),dep('C','A','read'),dep('C','A','write'),dep('A','A','read')];
 const pairs=[pair('B','A'),pair('A','C'),pair('A','E'),pair('C','B'),pair('U','C'),pair('B','A')];
 const possible=[edge('B','A'),edge('C','A'),edge('E','A')];
 const release={files:['A','B','C','E'],calls:[edge('C','A')],dependencies:[dep('B','C','import')]};
 const r=scopes(inputs,calls,deps,release,pairs,possible,verified);
 expect(r.pairEvidence.map(p=>p.kind)).toEqual(['call','dependency','possible','history','insufficient','call']);
 expect(r.pairEvidence[1]?.kinds).toEqual(['read','write']);
 expect(r.pairEvidence[0]?.kinds).toEqual(['write']);
 expect(r.pairEvidence.map(p=>p.runtime?.kind)).toEqual(['history','call','history','dependency','insufficient','history']);
 expect(r.metrics.find(x=>x.path==='A')).toMatchObject({totalFanIn:0,totalDependencyFanIn:2,totalDependencyByKind:{read:{fanIn:1,fanOut:0},write:{fanIn:2,fanOut:0}}});
 const noRelease=scopes(inputs,calls,deps,null,pairs,possible,verified);
 expect(noRelease.rankings.runtime).toBeNull();
 expect(noRelease.metrics.every(x=>x.runtimeFanIn===null&&x.runtimeDependencyByKind===null)).toBe(true);
 expect(noRelease.pairEvidence.every(x=>x.runtime===null)).toBe(true);
});
it('reproduces SceneBattle isolation counts and shared competition ranks without subtracting rankings',()=>{
 const battle='script/Core/SceneBattle.cs';
 const production=Array.from({length:74},(_,i)=>file('script/P'+i));
 const isolated=Array.from({length:61},(_,i)=>file('isolated_verification/'+i,'verification'));
 const files=[file(battle),...production,...isolated,file('T','test'),file('E','tooling'),file('O','unknown')];
 const calls=files.slice(75).concat(production.slice(0,6)).map(f=>edge(f.path,battle));
 for(const [i,f] of production.entries()){
  const count=i<5?71:i<72?10:9;
  for(let j=0;j<count;j++)calls.push(edge(production[(i+j+1)%74]!.path,f.path));
 }
 const rows=scopes(files,calls,[],null,[],[],files.map(f=>f.path)).metrics;
 expect(rows.find(x=>x.path===battle)).toMatchObject({totalFanIn:70,isolationFanIn:61,businessFanIn:6,withoutIsolationFanIn:9,withoutVerificationFanIn:8,totalRank:6,withoutIsolationRank:73});
 expect(rows.find(x=>x.path==='script/P73')?.withoutIsolationRank).toBe(73);
});
it('preserves an empty dependency kind in the full and release graphs',()=>{
 const deps=[dep('A','B',''),dep('A','B','')];
 const result=scopes(inputs,[],deps,{files:['A','B'],calls:[],dependencies:deps},[pair('B','A')],[],verified);
 const evidence={kind:'dependency',kinds:['']};
 expect(result.pairEvidence[0]).toEqual({a:'B',b:'A',...evidence,runtime:evidence});
 const a=result.metrics.find(x=>x.path==='A')!,b=result.metrics.find(x=>x.path==='B')!;
 expect([a.totalDependencyFanOut,b.totalDependencyFanIn,a.runtimeDependencyFanOut,b.runtimeDependencyFanIn]).toEqual([1,1,1,1]);
 expect(a.totalDependencyByKind?.['']).toEqual({fanIn:0,fanOut:1});
 expect(b.runtimeDependencyByKind?.['']).toEqual({fanIn:1,fanOut:0});
});
it('never interprets unverified absence as historical-only evidence',()=>{
 const result=scopes(inputs,[edge('A','B')],[dep('A','B','read')],null,[pair('A','B')],[edge('A','B')],[]);
 expect(result.pairEvidence[0]?.kind).toBe('insufficient');
 expect(result.metrics.every(x=>x.totalFanIn===null&&x.totalFanOut===null)).toBe(true);
});
