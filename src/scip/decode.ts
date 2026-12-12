import {createHash} from 'node:crypto';
import {constants} from 'node:fs';
import {open} from 'node:fs/promises';
import {fromBinary} from '@bufbuild/protobuf';
import type * as SCIP from '@scip-code/scip' with { 'resolution-mode': 'import' };

type Encoding = 'utf8'|'utf16'|'utf32'|'unknown';
type Range = [number,number,number,number];
export type Document = {
 path:string; text:string; encoding:Encoding;
 occurrences:{range:number[];symbol:string;definition:boolean}[];
};
export type Index = {documents:Document[];tool:string;sha256:string};
type Information = Pick<SCIP.SymbolInformation,'symbol'|'displayName'|'enclosingSymbol'|'kind'|'relationships'>;
export type ExtendedDocument = Omit<Document,'occurrences'> & {
 symbols:Information[];
 occurrences:(Document['occurrences'][number] & {roles:number})[];
};
type ExtendedIndex = Omit<Index,'documents'> & {documents:ExtendedDocument[];externalSymbols:Information[];rejectedPaths:number};
const information=({symbol,displayName,enclosingSymbol,kind,relationships}:SCIP.SymbolInformation):Information=>({symbol,displayName,enclosingSymbol,kind,relationships});

function normalized(range:readonly number[]):Range|undefined {
 if(range.length!==3 && range.length!==4)return;
 const line=range[0]!,start=range[1]!,endLine=range.length===3?line:range[2]!,end=range[range.length-1]!;
 if(![line,start,endLine,end].every(n=>Number.isSafeInteger(n)&&n>=0))return;
 if(line>endLine || (line===endLine && start>end))return;
 return [line,start,endLine,end];
}

function occurrenceRange(occ:SCIP.Occurrence):Range|undefined {
 const typed=occ.typedRange;
 if(typed.case==='singleLineRange'){
  const {line,startCharacter,endCharacter}=typed.value;
  return normalized([line,startCharacter,endCharacter]);
 }
 if(typed.case==='multiLineRange'){
  const {startLine,startCharacter,endLine,endCharacter}=typed.value;
  return normalized([startLine,startCharacter,endLine,endCharacter]);
 }
 return normalized(occ.range);
}

/** Only the explicit index is opened. Document paths are opaque, canonical relative IDs. */
export function decodeIndex(path:string):Promise<Index>;
export function decodeIndex(path:string,extended:true):Promise<ExtendedIndex>;
export async function decodeIndex(path:string,extended=false):Promise<Index | ExtendedIndex> {
 const file=await open(path,constants.O_RDONLY|(constants.O_NONBLOCK??0));
 let bytes:Buffer;
 try {
  const stat=await file.stat();
  if(!stat.isFile() || stat.size===0)throw Error('SCIP 索引必须是非空普通文件');
  if(stat.size>128*1024*1024)throw Error('SCIP 索引超过 128 MiB，请分项目生成');
  bytes=await file.readFile();
  if(bytes.length!==stat.size)throw Error('SCIP 索引读取期间大小变化');
 } catch(primary) {
  try {await file.close()}
  catch(secondary){throw new AggregateError([primary,secondary],'SCIP 索引读取及文件关闭均失败')}
  throw primary;
 }
 await file.close();
 // Node16 preserves native import() even for CommonJS output; the schema is ESM-only.
 const {IndexSchema,PositionEncoding,SymbolRole}=await import('@scip-code/scip');
 const index=fromBinary(IndexSchema,bytes,{readUnknownFields:false});
 const documents:Document[]=[];
 for(const doc of index.documents){
  const path=doc.relativePath.replaceAll('\\','/');
  if(/[\\:\0]/.test(path)||path.split('/').some(part=>!part||part==='.'||part==='..'))continue;
  const encoding:Encoding=doc.positionEncoding===PositionEncoding.UTF8CodeUnitOffsetFromLineStart?'utf8':
   doc.positionEncoding===PositionEncoding.UTF16CodeUnitOffsetFromLineStart?'utf16':
   doc.positionEncoding===PositionEncoding.UTF32CodeUnitOffsetFromLineStart?'utf32':'unknown';
  const occurrences:Document['occurrences']=[];
  for(const occ of doc.occurrences){
   if(!occ.symbol.trim()||(occ.symbolRoles&(SymbolRole.Generated|SymbolRole.ForwardDefinition)))continue;
   const range=occurrenceRange(occ);
   if(range)occurrences.push({range,symbol:occ.symbol,definition:!!(occ.symbolRoles&SymbolRole.Definition),...(extended?{roles:occ.symbolRoles}:{})});
  }
  documents.push({path,text:doc.text,encoding,occurrences,...(extended?{symbols:doc.symbols.map(information)}:{})});
 }
 const result={documents,tool:index.metadata?.toolInfo?.name??'',sha256:createHash('sha256').update(bytes).digest('hex')};
  if(!extended)return result;
  return {...result,documents:documents as ExtendedDocument[],externalSymbols:index.externalSymbols.map(information),rejectedPaths:index.documents.length-documents.length};
}

function column(line:string,offset:number,encoding:Encoding):number|undefined {
 if(encoding==='utf16'){
  if(offset>line.length)return;
  const c=line.charCodeAt(offset);
  if(c>=0xdc00 && c<=0xdfff)return;
  return offset;
 }
 if(encoding!=='utf8'&&encoding!=='utf32')return;
 let units=0;
 for(let pos=0;pos<line.length;){
  if(units===offset)return pos;
  const cp=line.codePointAt(pos)!;
  if(cp>=0xd800 && cp<=0xdfff)return;
  units+=encoding==='utf32'||cp<0x80?1:cp<0x800?2:cp<0x10000?3:4;
  if(units>offset)return;
  pos+=cp>0xffff?2:1;
 }
 return units===offset?line.length:undefined;
}

/** Convert half-open SCIP coordinates to zero-based UTF-16, rejecting split characters. */
export function toUtf16(range:readonly number[],encoding:Encoding,lines:readonly string[]):number[]|undefined {
 const valid=normalized(range);
 if(!valid)return;
 const [line,start,endLine,end]=valid;
 if(endLine>=lines.length)return;
 const a=column(lines[line]!,start,encoding),b=column(lines[endLine]!,end,encoding);
 if(a===undefined||b===undefined)return;
 return [line,a,endLine,b];
}
