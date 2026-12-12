import type {SyntaxNode as Node} from '../../lang/pack';
import type {Step} from './cfg';

const boundaries=new Set(['function_declaration','function_definition','local_function_statement','method_definition','function_expression','function','arrow_function','generator_function','generator_function_declaration','lambda','lambda_expression','anonymous_method_expression','class_declaration','class_definition']);
const types=new Set(['type_annotation','type_arguments','type_parameter','type_parameters','predefined_type','type_identifier','comment','string','string_literal']);
const assignment=new Set(['assignment','assignment_expression','assignment_statement','short_var_declaration','augmented_assignment','augmented_assignment_expression']);
const literals=new Set(['number','integer','float','integer_literal','int_literal','true','false','null','none','nil','string','string_literal']);
export type Transfer={defs:string[],uses:string[],literal?:string,copy?:string};
const named=(n:Node)=>n.namedChildren.filter(c=>c.type!=='comment');
function single(n:Node|null){
 while(n&&['expression_statement','expression_list','parenthesized_expression','equals_value_clause','arrow_expression_clause'].includes(n.type)&&named(n).length===1)n=named(n)[0]!;
 return n;
}
export function transferOf(step:Step,fn:Node,notes:Set<string>,declared:Set<string>):Transfer{
 const defs=new Set<string>(),uses=new Set<string>();
 const put=(key:string,decl:boolean)=>{
  if(decl&&declared.has(key))notes.add('shadowing: name-level variable facts');
  if(decl)declared.add(key);defs.add(key);
 };
 if(step.kind==='entry'){
  if(step.implicitValue)put('value',true);
  const params=fn.childForFieldName('parameters');
  const single=fn.childForFieldName('parameter');
  for(const p of params?named(params):single?[single]:[]){
   const id=p.type==='identifier'?p:p.childForFieldName('pattern')??p.childForFieldName('name')??p.firstNamedChild;
   if(id?.type==='identifier')put(id.text,true);else notes.add('unsupported parameter pattern');
   if(p.childForFieldName('value'))notes.add('parameter default');
  }
  return {defs:[...defs],uses:[]};
 }
 let count=0;
 function read(n:Node|null){
  if(!n||types.has(n.type))return;
  if(++count>2048)throw new RangeError('expression budget');
  if(boundaries.has(n.type)){notes.add('nested scope excluded');return}
  if(n.type==='identifier'||n.type==='shorthand_property_identifier'){
   const p=n.parent;
   // A C# argument label names the destination parameter, not a caller variable.
   if((p?.type==='name_colon'&&p.parent?.type==='argument')||
      (p?.type==='argument'&&p.childForFieldName('name')?.id===n.id))return;
   if(p&&['member_access_expression','attribute','selector_expression'].includes(p.type)&&p.lastNamedChild?.id===n.id)return;
   uses.add(n.text);return;
  }
  if(assignment.has(n.type)||n.type==='update_expression')notes.add('nested assignment');
  if(['conditional_expression','ternary_expression','boolean_operator','await_expression','yield_expression'].includes(n.type))notes.add('expression-level control');
  for(const c of n.namedChildren)read(c);
 }
 const root=single(step.syntax);
 let rhs:Node|null=null;
 function write(left:Node|null,right:Node|null,declaration:boolean,compound=false){
  const id=single(left);
  if(id?.type==='identifier'){
   put(id.text,declaration);
   if(compound)uses.add(id.text);
   else rhs=single(right);
  }else {notes.add('indirect or destructured write');read(left)}
  read(right);
 }
 if(root){
  if(['lexical_declaration','variable_declaration','local_declaration_statement','var_declaration','variable_declarator'].includes(root.type)){
   const group=root.type==='local_declaration_statement'?root.firstNamedChild:root;
   const declarations=group?.type==='variable_declarator'?[group]:group?.namedChildren.filter(c=>['variable_declarator','var_spec'].includes(c.type))??[];
   if(declarations.length!==1)notes.add('multiple/unsupported declarations');
   for(const d of declarations)write(d.childForFieldName('name')??d.firstNamedChild,d.childForFieldName('value')??d.namedChildren.find(c=>c.type==='equals_value_clause')??null,true);
  }else if(assignment.has(root.type)){
   const op=root.children.find(c=>!c.isNamed&&c.type.includes('='));
   write(root.childForFieldName('left'),root.childForFieldName('right'),root.type==='short_var_declaration',root.type.startsWith('augmented')||!!op&&!['=',':='].includes(op.type));
  }else if(['update_expression','inc_statement','dec_statement','postfix_unary_expression','prefix_unary_expression'].includes(root.type)&&root.children.some(c=>c.type==='++'||c.type==='--')){
   write(root.childForFieldName('argument')??root.firstNamedChild,null,false,true);
  }else read(root);
 }
 const out:Transfer={defs:[...defs],uses:[...uses]};
 // Literal identity is solver-private. No expression text or literal value leaves this module's consumer.
 const value=rhs as Node|null;
 if(defs.size===1&&value){
  if(value.type==='identifier')out.copy=value.text;
  else if(literals.has(value.type)&&value.endIndex-value.startIndex<=256&&!value.namedChildren.some(c=>c.type.includes('interpolation')))out.literal=value.type+':'+value.text;
 }
 return out;
}
