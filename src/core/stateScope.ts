import type { RawChunk, RawFileFacts } from '../lang/pack';

/** Ownership of a syntactic access, not an alias or runtime object identity proof. */
export interface StateScope {
 readonly kind: 'parameter' | 'closure' | 'instance' | 'external' | 'local' | 'module' | 'unknown';
 /** File-local class, or explicit runtime global. File identity is checked separately. */
 readonly owner?: string;
}

// The extractor stores declared on MutableChunk. Some old cache entries lack it.
type LexicalChunk = RawChunk & { readonly declared?: readonly string[] };
const runtimeRoots = new Set(['process', 'globalThis', 'window', 'document', 'global']);
const jsFamily = new Set(['typescript', 'tsx', 'javascript']);
const unknown: StateScope = {kind:'unknown'};

/**
 * Build once per file. Strictly enclosing function spans are the only available
 * capture evidence; sibling chunks never confer ownership. Assignments alone
 * are not declarations (especially for JS and Python nonlocal writes).
 */
export function stateClassifier(file:RawFileFacts) {
 const moduleNames = new Set(Object.keys(file.moduleBindings ?? {}));
 const imported = new Set(file.imports.map(i=>i.local));
 const parent = new Map<RawChunk,RawChunk>();
 const locals = new Map<RawChunk,Set<string>>();
 // RawChunk.nesting describes control flow inside a body, not lexical depth.
 // Equal spans are ambiguous even when nesting differs. Index possible masks
 // for the whole span so ordering and sibling traversal cannot expose a global.
 const spanBindings=new Map<string,{count:number;names:Set<string>}>();
 const span=(c:RawChunk)=>`${c.line}:${c.endLine}`;
 const ambiguous=(c:RawChunk,name:string)=>{
  const group=spanBindings.get(span(c));
  return !!group && group.count>1 && group.names.has(name);
 };
 const stack:RawChunk[]=[];
 const functions:LexicalChunk[]=[];
 for(const c of file.chunks) {
  if(c.kind==='module') {
   for(const n of c.assigned)moduleNames.add(n);
  } else if(c.kind==='function')functions.push(c);
 }
 for(const c of functions.sort((a,b)=>a.line-b.line || b.endLine-a.endLine)) {
  const declared=new Set([...(c.declared??[]),...Object.keys(c.localBindings??{})]);
  locals.set(c,declared);
  const key=span(c);
  const group=spanBindings.get(key)??{count:0,names:new Set<string>()};
  group.count++;
  for(const name of [...declared,...c.params,...c.assigned])group.names.add(name);
  spanBindings.set(key,group);
  while(stack.length) {
   const outer=stack[stack.length-1]!;
   if(outer.endLine>=c.endLine && (outer.line<c.line || outer.endLine>c.endLine)) {
    parent.set(c,outer);
    break;
   }
   stack.pop();
  }
  stack.push(c);
 }
 function classify(c:RawChunk, location:string):StateScope {
  if(!location || location.includes('⊤'))return unknown;
  const root=location.split('.',1)[0]!;
  const receiver=root==='self'||root==='this';
  const pythonSelf=file.lang==='python'&&root==='self'&&c.ownerClass&&c.params[0]==='self'&&!parent.has(c);
  if(c.params.includes(root)&&!pythonSelf)return {kind:'parameter'};
  if(locals.get(c)?.has(root))return {kind:'local'};
  if(!pythonSelf&&ambiguous(c,root))return unknown;
  for(let outer=parent.get(c);outer;outer=parent.get(outer)) {
   if(ambiguous(outer,root))return unknown;
   if(outer.params.includes(root)||locals.get(outer)?.has(root))return {kind:'closure'};
   if(outer.assigned.includes(root))return unknown;
  }
  if(imported.has(root))return unknown;
  if(receiver){
   // Extractor canonicalizes this/base and self/cls to self.<field>.
   if(!c.ownerClass||location===root||parent.has(c)||moduleNames.has(root))return unknown;
   if(c.assigned.includes(root)&&!pythonSelf)return unknown;
   const field=location.split('.')[1];
   if(!field)return unknown;
   const text=' '+c.normText+' ';
   const explicitThis=text.includes(` this . ${field} `)||text.includes(` this ?. ${field} `);
   const hasReceiver=pythonSelf||root==='this'&&(jsFamily.has(file.lang)||file.lang==='csharp')||
    jsFamily.has(file.lang)&&explicitThis&&!text.includes(` self . ${field} `)||
    file.lang==='csharp'&&(explicitThis||text.includes(` base . ${field} `)||!text.includes(' self '));
   if(hasReceiver)return {kind:'instance',owner:c.ownerClass};
   return unknown;
  }
  if(moduleNames.has(root))return {kind:'module'};
  // Do not merge arbitrary globals or unknown identifier roots across files.
  if(jsFamily.has(file.lang) && runtimeRoots.has(root) && location!==root && !c.assigned.includes(root))
   return {kind:'external',owner:root};
  return unknown;
 }
 return (chunk:RawChunk,extraWrites:Iterable<string>=[]):Readonly<Record<string,StateScope>>=>{
  const result:Record<string,StateScope>=Object.create(null);
  for(const locations of [chunk.stateReads,chunk.stateWrites,extraWrites]) {
   for(const location of locations)result[location]??=classify(chunk,location);
  }
  return result;
 };
}
