import {expect,it} from 'vitest';
import {runInNewContext} from 'node:vm';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {renderStudy} from '../../src/lab/view';
import {client} from '../../src/lab/client';
import type {Study} from '../../src/lab/study';

const trap='</script><script>globalThis.injected=true</script><!--测试🌸\r\n\u2028';
// Entropy keeps the encoded payload above a base64 read boundary.
const fixture={trap,rows:Array.from({length:6500},(_,i)=>[i,trap,createHash('sha256').update(String(i)).digest('hex')])};
const page=(value:unknown)=>renderStudy(value as Study);
function parts(html:string){
 const match=/<script type="application\/json" id="model" data-encoding="gzip-base64">([a-zA-Z0-9+/=]+)<\/script><script>([\s\S]+)<\/script><\/html>$/.exec(html);
 if(!match)throw Error('missing compressed report');
 return {payload:match[1]!,script:match[2]!};
}
async function boot(payload:string,script:string,decoder:typeof DecompressionStream|undefined){
 const model={textContent:payload},loading={textContent:'',hidden:false,setAttribute(){}};
 const document={getElementById:(key:string)=>key==='model'?model:loading};
 const context={document,atob,ReadableStream,TextDecoder,DecompressionStream:decoder,injected:false,started:false};
 expect(script).toContain(client);
 const code=script.replace(client,"globalThis.started = true; globalThis.result = JSON.parse(document.getElementById('model').textContent)");
 await runInNewContext(code,context);
 return {...context,result:(context as {result?:unknown}).result,loading,model};
}
it('retains original small report format and escapes markup',()=>{
 const html=page({trap});
 expect(html).toContain('<script type="application/json" id="model">'+JSON.stringify({trap}).replace(/</g,'\\u003c')+'</script><script>'+client+'</script>');
 expect(html).not.toContain('</script><script>globalThis.injected');
});
it('compresses large reports deterministically and restores the full UTF-8 model before starting the client',async()=>{
 const html=page(fixture),json=JSON.stringify(fixture),{payload,script}=parts(html);
 expect(page(fixture)).toEqual(html);expect(html).not.toContain('globalThis.injected');
 expect(payload.length).toBeGreaterThan(65536);expect(Buffer.byteLength(html)).toBeLessThan(Buffer.byteLength(json));
 expect(gunzipSync(Buffer.from(payload,'base64')).toString('utf8')).toEqual(json);
 const state=await boot(payload,script,DecompressionStream);
 expect(state.injected).toBe(false);expect(state.started).toBe(true);expect(state.loading.hidden).toBe(true);
 expect(state.model.textContent).toBe(json);expect(JSON.stringify(state.result)).toBe(json);
});
it('shows a visible loading error without executing the client for unsupported browsers or damaged data',async()=>{
 const {payload,script}=parts(page(fixture));
 for(const state of [await boot(payload,script,undefined),await boot(payload.slice(0,-8),script,DecompressionStream),await boot('!'+payload,script,DecompressionStream)]){
  expect(state.started).toBe(false);expect(state.loading.hidden).toBe(false);expect(state.loading.textContent).toContain('无法');
 }
});
