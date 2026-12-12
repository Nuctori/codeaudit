type Point={path:string,touches:number|null,complexity:number|null};
/** Exact two-dimensional maxima, O(n log n). Ties share rank. Absence is never zero. */
export function frontier(points:readonly Point[]):Set<string>{
 const sorted=points.filter((p):p is Point&{touches:number,complexity:number}=>Number.isFinite(p.touches)&&Number.isFinite(p.complexity))
  .sort((a,b)=>b.touches-a.touches||b.complexity-a.complexity);
 const paths=new Set<string>();let max=-Infinity;
 for(let i=0;i<sorted.length;){
  const first=sorted[i]!;let j=i;
  while(j<sorted.length&&sorted[j]!.touches===first.touches){
   const p=sorted[j++]!;
   if(p.complexity===first.complexity&&p.complexity>max)paths.add(p.path);
  }
  max=Math.max(max,first.complexity);i=j;
 }
 return paths;
}
const pair=(a:string,b:string)=>JSON.stringify(a<b?[a,b]:[b,a]);
/** A missing direct edge means not observed in THIS snapshot, never independence. */
export function compareLayers<T extends {a:string,b:string}>(pairs:readonly T[],edges:readonly {from:string,to:string}[],verified:ReadonlySet<string>){
 const observed=new Set(edges.map(e=>pair(e.from,e.to)));
 return pairs.map(p=>({...p,observed:verified.has(p.a)&&verified.has(p.b)?observed.has(pair(p.a,p.b)):null}));
}
