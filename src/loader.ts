import {projectionFor} from './scip/projection';
import {extensionTree} from './lang/modern';
import {extraCSharpTree} from './lang/directives';
import Parser from "web-tree-sitter";
import type { LangPack, TreeSitterLanguage } from "./lang/pack";

/** 初始化 web-tree-sitter 运行时（进程内一次）。 */
export async function initParser(): Promise<typeof Parser> {
  await Parser.init();
  return Parser;
}

/** 从 tree-sitter-wasms 加载指定语言的 wasm 语法。 */
export async function loadLanguage(pack: LangPack): Promise<TreeSitterLanguage> {
  const wasmPath = require.resolve(`tree-sitter-wasms/out/${pack.wasm}`);
  const language=await Parser.Language.load(wasmPath);
  if(pack.name==='csharp'){
    retry??=loadModern();
    alternatives.set(language,await retry);
  }
  return language;
}

// ABI 15 uses a separate runtime. Never run an ABI 14 query on an ABI 15 node.
async function loadModern(){
  // The aliased package declares its upstream module name, not the npm alias.
  const runtime=require('web-tree-sitter-modern') as {
    Parser: {init():Promise<void>;new():Pick<Parser,'setLanguage'|'parse'|'delete'>};
    Language: {load(path:string):Promise<Parser.Language>};
  };
  await runtime.Parser.init();
  const lang=await runtime.Language.load(require.resolve('tree-sitter-wasm/c_sharp/tree-sitter-c_sharp.wasm'));
  return {runtime,lang};
}
let retry:ReturnType<typeof loadModern>|undefined;
const alternatives=new WeakMap<Parser.Language,Awaited<ReturnType<typeof loadModern>>>();
export function parseOriginal(parser:Parser,source:string,file?:string){
  const raw=parseSyntax(parser,source);
  if(!file||!raw.tree.rootNode.hasError||!alternatives.has(parser.getLanguage()))return raw;
  try{
    const projection=projectionFor(file,source);
    if(!projection)return raw;
    const retry=parseSyntax(parser,projection.text);
    if(retry.tree.rootNode.hasError){retry.tree.delete();return raw}
    raw.tree.delete();projection.accept();return retry;
  }catch(error){raw.tree.delete();throw error}
}
function parseSyntax(parser:Parser,source:string){
  const primary=parser.parse(source);
  const extension=/\bextension\s*\(/.test(source);
  if(!primary.rootNode.hasError&&!extension)return {tree:primary,mode:'original'};
  const alt=alternatives.get(parser.getLanguage());
  if(!alt)return {tree:primary};
  const modern=new alt.runtime.Parser();
  try{
    modern.setLanguage(alt.lang);
    const tree=modern.parse(source);
    if(tree&&extension){
      let projected:Parser.Tree|undefined;
      try{projected=extensionTree(modern,tree,source)}catch(e){tree.delete();throw e}
      if(projected){
        tree.delete();primary.delete();
        return {tree:projected,language:alt.lang,mode:'csharp-extension'};
      }
    }
    if(primary.rootNode.hasError&&tree?.rootNode.hasError&&!extension){
      let result:ReturnType<typeof extraCSharpTree>;
      try{result=extraCSharpTree(modern,primary,tree,source)}finally{tree.delete()}
      if(!result)return {tree:primary};
      primary.delete();return {...result,language:alt.lang};
    }
    if(!primary.rootNode.hasError||!tree||tree.rootNode.hasError){tree?.delete();return {tree:primary}}
    primary.delete();
    // Only the common read-only node surface is used by the extractors.
    return {tree:tree as unknown as Parser.Tree,language:alt.lang,mode:'modern'};
  }catch(e){primary.delete();throw e}
  finally{modern.delete()}
}
