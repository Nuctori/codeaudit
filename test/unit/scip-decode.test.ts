import {expect,it,vi} from 'vitest';
import * as files from 'node:fs/promises';
vi.mock('node:fs/promises',async importOriginal=>{
 const actual=await importOriginal<typeof files>();
 return {...actual,open:vi.fn(actual.open)};
});
import {create,toBinary} from '@bufbuild/protobuf';
import {createHash} from 'node:crypto';
import {IndexSchema,SymbolRole} from '@scip-code/scip';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {decodeIndex,toUtf16} from '../../src/scip/decode';

async function fixture(body:(path:string,dir:string)=>Promise<void>){
 const dir=mkdtempSync(join(tmpdir(),'scip-test-'));
 const remove=()=>rmSync(dir,{recursive:true,force:true});
 try{await body(join(dir,'index.scip'),dir)}catch(err){
  try{remove()}catch(cleanup){throw new AggregateError([err,cleanup])}
  throw err;
 }
 remove();
}

it('decodes official binary legacy and typed ranges, preferring the typed form',()=>fixture(async path=>{
 const index=create(IndexSchema,{metadata:{toolInfo:{name:'my-tool'}},documents:[
  {relativePath:'lib\\a.ts',text:'中文🌟',positionEncoding:1,occurrences:[
   {symbol:'a',symbolRoles:SymbolRole.Definition|SymbolRole.WriteAccess,range:[0,0,3]},
   {symbol:'b',range:[0,3,0,6]},
   {symbol:'c',range:[4,1,7],typedRange:{case:'singleLineRange',value:{line:0,startCharacter:6,endCharacter:10}}},
   {symbol:'d',typedRange:{case:'multiLineRange',value:{startLine:1,startCharacter:2,endLine:3,endCharacter:4}}},
   {symbol:'e',symbolRoles:SymbolRole.Generated|SymbolRole.Definition,range:[0,0,1]},
   {symbol:'f',symbolRoles:SymbolRole.ForwardDefinition,range:[0,0,1]},
   {symbol:'',range:[0,0,1]}, {symbol:'bad',range:[0,4,1]}, {symbol:'bad',range:[-1,0,1]},
  ]},
  {relativePath:'b.ts',positionEncoding:2},{relativePath:'c.ts',positionEncoding:3},{relativePath:'d.ts'},
  ...['/abs.ts','../x','foo//bar','./bad','foo/../x','C:/x','a\\..\\b',''].map(relativePath=>({relativePath})),
 ]});
 const bytes=toBinary(IndexSchema,index);
 writeFileSync(path,bytes);
 const decoded=await decodeIndex(path);
 expect(decoded.sha256).toBe(createHash('sha256').update(bytes).digest('hex'));
 expect(decoded.tool).toBe('my-tool');
 expect(decoded.documents.map(d=>d.encoding)).toEqual(['utf8','utf16','utf32','unknown']);
 expect(decoded.documents[0]).toEqual({path:'lib/a.ts',text:'中文🌟',encoding:'utf8',occurrences:[
  {symbol:'a',definition:true,range:[0,0,0,3]}, {symbol:'b',definition:false,range:[0,3,0,6]},
  {symbol:'c',definition:false,range:[0,6,0,10]}, {symbol:'d',definition:false,range:[1,2,3,4]},
 ]});
}));

it('preserves a read error when closing the same handle also fails',async()=>{
 const primary=Error('read'),secondary=Error('close');
 const close=vi.fn(async()=>{throw secondary});
 const file={stat:async()=>({isFile:()=>true,size:1}),readFile:async()=>{throw primary},close};
 vi.mocked(files.open).mockResolvedValueOnce(file as unknown as files.FileHandle);
 const error=await decodeIndex('virtual.scip').catch(e=>e);
 expect(error).toBeInstanceOf(AggregateError);
 expect(error.errors[0]).toBe(primary);
 expect(error.errors[1]).toBe(secondary);
 expect(close).toHaveBeenCalledTimes(1);
});

it('rejects malformed binary input, empty files and directories',()=>fixture(async(path,dir)=>{
 await expect(decodeIndex(dir)).rejects.toThrow();
 writeFileSync(path,'');await expect(decodeIndex(path)).rejects.toThrow();
 writeFileSync(path,Buffer.from([18,42,1]));await expect(decodeIndex(path)).rejects.toThrow();
}));

it('converts Unicode offsets in both lines and permits exact empty ranges',()=>{
 const lines=['中🌟B','A🧭文'];
 expect(toUtf16([0,3,7],'utf8',lines)).toEqual([0,1,0,3]);
 expect(toUtf16([0,7,1,5],'utf8',lines)).toEqual([0,3,1,3]);
 expect(toUtf16([0,1,1,2],'utf32',lines)).toEqual([0,1,1,3]);
 expect(toUtf16([0,3,4],'utf16',lines)).toEqual([0,3,0,4]);
 expect(toUtf16([1,3,3],'utf32',lines)).toEqual([1,4,1,4]);
});

it('rejects split Unicode characters, unknown encoding, out-of-bounds and malformed ranges',()=>{
 const lines=['中🌟B',''];
 for(const range of [[0,1,3],[0,3,4],[0,3,9],[0,0,2,0],[0,3,1,1],[-1,0,1],[0,7,3],[1,0,0,1],[0,0],[0,1,2,3,4],[0,0,NaN],[0,0,1.2]])expect(toUtf16(range,'utf8',lines)).toBeUndefined();
 expect(toUtf16([0,2,3],'utf16',lines)).toBeUndefined();
 expect(toUtf16([0,0,4],'utf32',lines)).toBeUndefined();
 expect(toUtf16([0,0,1],'unknown',lines)).toBeUndefined();
});
