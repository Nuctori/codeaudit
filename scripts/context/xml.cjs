'use strict';
// Intentionally not an MSBuild evaluator. Only simple XML, no entities other than
// numeric and the five predefined XML references. Never follow a URI or import.
function check(condition){if(!condition)throw Error('unsupported-xml')}
function decode(text){
 const entities={lt:'<',gt:'>',amp:'&',quot:'"',apos:"'"};
 check(!/&(?!(?:lt|gt|amp|quot|apos|#\d+|#x[0-9a-fA-F]+);)/.test(text));
 return text.replace(/&([^;]+);/g,(_,name)=>{
  if(name[0]!=='#')return entities[name];
  const cp=Number(name.slice(1).replace(/^x/,'0x'));
  check(cp>0&&cp<=0x10ffff&&!(cp>=0xd800&&cp<=0xdfff));return String.fromCodePoint(cp);
 });
}
function parseXML(text){
 let pos=0;
 const stack=[{children:[],text:''}];
 function take(pattern){pattern.lastIndex=pos;const m=pattern.exec(text);check(m);pos=pattern.lastIndex;return m[0]}
 function whitespace(){take(/\s*/y)}
 function name(){return take(/[a-zA-Z_][\w.-]*/y).toLowerCase()}
 if(text.startsWith('<?xml '))take(/<\?xml [^?]*\?>/y);
 while(pos<text.length){
  const parent=stack.at(-1);
  if(text.startsWith('<!--',pos)){
   const end=text.indexOf('--',pos+4);check(end!==-1&&text[end+2]==='>');pos=end+3;continue;
  }
  if(text[pos]!=='<'){parent.text+=decode(take(/[^<]+/y));continue}
  pos++;
  if(text[pos]==='/'){
   pos++;check(stack.length>1&&name()===parent.name);whitespace();check(text[pos++]==='>');stack.pop();continue;
  }
  const node={name:name(),text:'',attrs:Object.create(null),children:[]};
  parent.children.push(node);
  while(true){
   const start=pos;whitespace();
   if(text[pos]==='>'||text[pos]==='/')break;
   check(start!==pos);const key=name();check(!Object.hasOwn(node.attrs,key));whitespace();check(text[pos++]==='=');whitespace();
   const value=take(/(?:"[^"<]*"|'[^'<]*')/y);node.attrs[key]=decode(value.slice(1,-1));
  }
  if(text[pos]==='/')pos++;
  else {check(stack.length<100);stack.push(node)}
  check(text[pos++]==='>');
 }
 check(stack.length===1&&!stack[0].text.trim()&&stack[0].children.length===1);
 const root=stack[0].children[0];check(root.name==='project'&&!root.text.trim());return root;
}
module.exports={parseXML};
