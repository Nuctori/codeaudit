import type {recover} from './recovery';
import type {regressions} from './decay';
import type {responsibility} from './responsibility';

type SymbolInfo={key:string;kind:string;file:string;parseError:boolean;nesting:number;complexity:number|null};
/** Evidence references are local to this study. No additive risk score or implicit causal attribution. */
export function findings(files:readonly string[],symbols:readonly SymbolInfo[],growth:ReturnType<typeof regressions>,
 recovery:ReturnType<typeof recover>|null,roles:ReturnType<typeof responsibility>){
 const allowed=new Set(files),keep=(p:string)=>!recovery||allowed.has(p);
 const current=new Map(symbols.filter(x=>!x.parseError&&x.kind==='function'&&keep(x.file)).map(x=>[x.key,x]));
 const changes=growth.filter(x=>current.has(x.id)&&(x.growth>=5||x.depth>=2))
  .map(x=>({kind:'retained-growth' as const,key:x.id,file:current.get(x.id)!.file,points:x.growth,levels:x.depth,changes:x.retained}));
 const cycles=(recovery?.cycles.calls??[]).map((c,index)=>({kind:'call-scc' as const,index,files:c.size,edges:c.internal}));
 const separated=roles.classes.flatMap((c,index)=>keep(c.file)&&c.lcom4!==null&&c.lcom4>=2&&c.methods>=8?
  [{kind:'method-groups' as const,index,file:c.file,methods:c.methods,groups:c.lcom4}]:[]).sort((a,b)=>b.methods-a.methods);
 const complex=[...current.values()].flatMap(x=>x.complexity!==null&&x.complexity>=15&&x.nesting>=3?
  [{kind:'nested-branches' as const,key:x.key,file:x.file,complexity:x.complexity,nesting:x.nesting}]:[]).sort((a,b)=>b.complexity-a.complexity);
 return [...changes,...cycles,...separated,...complex];
}
