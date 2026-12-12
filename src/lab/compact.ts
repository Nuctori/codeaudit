import {gzipSync} from 'node:zlib';

const MIN_BYTES=512*1024;

/** Return inert data + trusted code. No project content is interpolated into executable JS. */
export function modelScripts(json:string,client:string){
 const bytes=Buffer.byteLength(json,'utf8');
 if(bytes>=MIN_BYTES){
  const compressed=gzipSync(json,{level:6}).toString('base64');
  if(compressed.length+4096<bytes){
   return `<p id="loading" role="status" style="position:fixed;inset:10% 5% auto;background:white;padding:20px;z-index:10;border:1px solid #248a83;box-shadow:0 4px 20px #1233">正在本地解压报告，请稍候。若长时间未完成，请使用支持 DecompressionStream 的浏览器并启用 JavaScript。</p>
<script type="application/json" id="model" data-encoding="gzip-base64">${compressed}</script><script>${bootstrap(bytes,client)}</script>`;
  }
 }
 return `<script type="application/json" id="model">${json.replace(/</g,'\\u003c')}</script><script>${client}</script>`;
}

// Decode in multiples of four characters. Maintain UTF-8 state across gzip output chunks;
// do not build a second full-size binary string, or trust a broken gzip header's size.
function bootstrap(expected:number,client:string){
 return `(async function(){
 'use strict';
 const model=document.getElementById('model'),status=document.getElementById('loading');
 function fail(message){status.setAttribute('role','alert');status.textContent=message;status.hidden=false}
 if(typeof DecompressionStream!=='function'||typeof ReadableStream!=='function'||typeof TextDecoder!=='function'){
  fail('此浏览器无法解压报告，请使用支持 DecompressionStream 的新版浏览器离线打开。');return;
 }
 try{
  let data=model.textContent,offset=0;
  model.textContent='';
  const stream=new ReadableStream({pull(controller){
   if(offset>=data.length){data='';controller.close();return}
   const part=atob(data.slice(offset,offset+65536));offset+=65536;
   const buffer=new Uint8Array(part.length);
   for(let i=0;i<part.length;i++)buffer[i]=part.charCodeAt(i);
   controller.enqueue(buffer);
  }});
  const reader=stream.pipeThrough(new DecompressionStream('gzip')).getReader();
  const decoder=new TextDecoder('utf-8',{fatal:true}),parts=[];
  let size=0;
  while(true){
   const {done,value}=await reader.read();if(done)break;
   size+=value.byteLength;
   if(size>${expected}){await reader.cancel();throw Error('size')}
   parts.push(decoder.decode(value,{stream:true}));
  }
  if(size!==${expected})throw Error('size');
  parts.push(decoder.decode());model.textContent=parts.join('');parts.length=0;
 }catch{
  fail('无法解压完整报告。请检查文件是否损坏或被截断，重新生成后再打开。');return;
 }
 try{
  (function(){${client}\n})();
  status.hidden=true;
 }catch{fail('无法显示报告。请检查浏览器可用内存和报告完整性，或重新生成报告。')}
})();`;
}
