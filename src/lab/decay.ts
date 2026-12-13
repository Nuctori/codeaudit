type Step={at:number;before:number;after:number;nestingBefore:number;nestingAfter:number};
type History={id:string;steps:Step[];partial:boolean;complexity:number};

/** Trace only metric thresholds above the earliest comparable baseline that were never crossed back.
 * This attributes a level of complexity, not the identity of a particular branch. */
export function regressions(symbols:readonly History[]){
 const rows=[];
 for(const {id,steps,partial,complexity} of symbols){
  if(!steps.length)continue;
  const first=steps[0]!,last=steps.at(-1)!;
  if(last.after!==complexity||steps.some((v,i)=>i>0&&(steps[i-1]!.at>=v.at||steps[i-1]!.after!==v.before||steps[i-1]!.nestingAfter!==v.nestingBefore)))continue;
  const growth=last.after-first.before,depth=last.nestingAfter-first.nestingBefore;
  if(growth<=0&&depth<=0)continue;
  let floor=last.after,low=last.nestingAfter;
  const retained=[];
  for(let i=steps.length-1;i>=0;i--){
   const v=steps[i]!;
   const points=Math.max(0,floor-Math.max(first.before,v.before));
   const levels=Math.max(0,low-Math.max(first.nestingBefore,v.nestingBefore));
   if(points||levels)retained.push({at:v.at,points,levels});
   floor=Math.min(floor,v.before);low=Math.min(low,v.nestingBefore);
  }
  rows.push({id,growth,depth,partial,retained:retained.reverse()});
 }
 return rows.sort((a,b)=>b.growth-a.growth||b.depth-a.depth||(a.id<b.id?-1:a.id>b.id?1:0));
}
