import {it,expect} from 'vitest';
import {frontier,compareLayers} from '../../src/lab/cross';

it('keeps tied maxima, skips unavailable axes and never awards missing coverage a zero',()=>{
 const rows=[{path:'a',touches:4,complexity:15},{path:'b',touches:4,complexity:14},{path:'c',touches:5,complexity:1},{path:'d',touches:4,complexity:15},{path:'e',touches:6,complexity:null}];
 expect([...frontier(rows)].sort()).toEqual(['a','c','d']);
});
it('agrees with independently enumerated Pareto domination, including tied axes',()=>{
 const xs=Array.from({length:200},(_,i)=>({path:String(i),touches:(17*i)%23,complexity:(7*i)%31}));
 const truth=xs.filter(x=>!xs.some(y=>y.touches>=x.touches&&y.complexity>=x.complexity&&(y.touches>x.touches||y.complexity>x.complexity)));
 expect(frontier(xs)).toEqual(new Set(truth.map(x=>x.path)));
});
it('separates source and temporal evidence, tolerates path delimiters and missing snapshots',()=>{
 const pairs=[{a:'a|b',b:'c',together:3,lift:3},{a:'a',b:'b|c',together:3,lift:2}];
 const coverage=new Set(['a|b','c','a','b|c']);
 const r=compareLayers(pairs,[{from:'c',to:'a|b'}],coverage);
 expect(r.map(x=>x.observed)).toEqual([true,false]);
 expect(compareLayers(pairs,[],new Set()).every(x=>x.observed===null)).toBe(true);
});
