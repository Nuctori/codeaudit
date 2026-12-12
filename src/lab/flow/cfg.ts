import type {SyntaxNode as Node} from '../../lang/pack';

export const MAX_BLOCKS=192;
export type Role='function'|'get'|'set'|'init'|'initializer';
export type Step={id:number,kind:string,line:number,endLine:number,syntax:Node|null,implicitValue?:boolean};
export type Edge={from:number,to:number,kind:string};
type Loop={stop:number,resume:number};
const suites=new Set(['statement_block','block','statement_list']);
const abrupt=new Map([['return_statement','return'],['throw_statement','throw'],['raise_statement','throw'],['break_statement','break'],['continue_statement','continue']]);
const opaque=new Set(['try_statement','try_with_resources_statement','switch_statement','expression_switch_statement','type_switch_statement','select_statement','match_statement','with_statement','using_statement','labeled_statement','goto_statement','lock_statement','for_in_statement','foreach_statement','for_each_statement']);
const comments=(n:Node)=>n.type!=='comment';

/** Build backwards from the normal continuation. Only syntactically explicit transfers
 * are modeled; tails after return/throw stay in the graph, but receive no flow. */
export function control(fn:Node,body:Node,language:string,notes:Set<string>,role:Role='function'){
 const steps:Step[]=[],edges:Edge[]=[];
 const add=(kind:string,node:Node,syntax:Node|null=node)=>{
  if(steps.length>=MAX_BLOCKS)throw new RangeError('CFG block budget');
  const id=steps.length;
  steps.push({id,kind,line:node.startPosition.row+1,endLine:node.endPosition.row+1,syntax});return id;
 };
 const entry=add('entry',fn,null),exit=add('exit',body,null);
 steps[exit]!.line=steps[exit]!.endLine;
 if(role==='set'||role==='init')steps[entry]!.implicitValue=true;
 const link=(from:number,to:number,kind='next')=>edges.push({from,to,kind});
 // Python/JS/C# boolean literals cannot be rebound. Exclude Go predeclared names.
 function literal(condition:Node|null){
  let n=condition;
  while(n&&['parenthesized_expression','expression_statement'].includes(n.type))n=n.firstNamedChild;
  return language==='go'?undefined:n?.type==='true'?true:n?.type==='false'?false:undefined;
 }
 function build(n:Node|null,next:number,loop?:Loop,depth=0):number {
  if(!n)return next;
  if(depth>80)throw new RangeError('CFG depth budget');
  const sub=(child:Node|null,to=next,ctx=loop)=>build(child,to,ctx,depth+1);
  const field=(key:string)=>n.childForFieldName(key);
  if(suites.has(n.type))return n.namedChildren.filter(comments).reduceRight((to,child)=>sub(child,to),next);
  if(n.type==='else_clause')return sub(field('body')??n.namedChildren.find(comments)??null);
  const terminal=abrupt.get(n.type);
  if(terminal){
   const id=add(terminal,n);
   if(terminal==='break'||terminal==='continue'){
    if(!loop||n.namedChildren.some(comments)){notes.add('labelled/unresolved transfer');link(id,exit,'unknown')}
    else link(id,terminal==='break'?loop.stop:loop.resume,terminal);
   }else link(id,exit,terminal);
   return id;
  }
  if(n.type==='if_statement'||n.type==='elif_clause'){
   // Python has a *list* of alternatives. A successful elif falls through to
   // the outer continuation, not to the next elif's false alternative.
   const arms=n.namedChildren.filter(c=>c.type==='else_clause'||c.type==='elif_clause');
   let otherwise=arms.length?next:sub(field('alternative'));
   for(const arm of [n,...arms].reverse()){
    if(arm.type==='else_clause'){otherwise=sub(arm);continue}
    const cond=arm.childForFieldName('condition');
    const id=add('branch',cond??arm,cond),yes=sub(arm.childForFieldName('consequence'));
    const value=literal(cond);
    if(value!==false)link(id,yes,'true');
    if(value!==true)link(id,otherwise,'false');
    otherwise=id;
   }
   if(field('initializer'))notes.add('if initializer');
   return otherwise;
  }
  if(['while_statement','for_statement','do_statement'].includes(n.type)){
   const isFor=n.type==='for_statement',isDo=n.type==='do_statement';
   const clause=n.namedChildren.find(c=>c.type==='for_clause');
   const part=(k:string)=>clause?.childForFieldName(k)??field(k);
   let cond=part('condition');
   if(language==='go'&&isFor&&!clause)cond=n.namedChildren.find(c=>c.type!=='block'&&comments(c))??null;
   const iterator=language==='python'&&isFor||cond?.type==='range_clause';
   if(iterator){notes.add('iterator binding');cond=field('right')??cond}
   if(cond?.type==='empty_statement')cond=null;
   const test=add('loop',cond??n,cond);
   const inc=part('increment')??part('update');
   const resume=inc?add('update',inc):test;
   if(inc)link(resume,test,'back');
   const start=sub(field('body'),resume,{stop:next,resume});
   const value=literal(cond),done=sub(field('alternative'));
   if(value!==false)link(test,start,'true');
   if((cond||iterator)&&value!==true)link(test,done,'false');
   if(isDo)return start;
   const init=part('initializer');
   return init&&init.type!=='empty_statement'?sub(init,test):test;
  }
  if(opaque.has(n.type)){
   notes.add(n.type+' opaque');const id=add('opaque',n,null);link(id,next,'unknown');link(id,exit,'unknown');return id;
  }
  if(n.type==='empty_statement')return next;
  const implicit=(role==='get'||role==='function')&&n.id===body.id&&!suites.has(n.type);
  const id=add(implicit?'return':'statement',n);
  link(id,next,implicit?'return':'next');return id;
 }
 link(entry,build(body,exit));
 return {steps,edges,entry,exit};
}
export type Graph=ReturnType<typeof control>;
