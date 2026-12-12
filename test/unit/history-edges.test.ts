import {runInNewContext} from 'node:vm';
import {expect, it, vi} from 'vitest';
import {edgesRuntime} from '../../src/history/edges';

async function render(edges: any[], width = 850) {
 const host: any = {clientWidth: width, innerHTML: '', querySelector: () => null};
 const select=vi.fn(), inspectEdge=vi.fn();
 const groups=Array.from({length:20},(_,i)=>({id:String(i),label:`<node${i}>`,size:3,total:4,changed:0,score:2}));
 const ctx={groups,edges,select,inspectEdge,esc:(s:string)=>s.replace(/</g,'&lt;').replace(/>/g,'&gt;')};
 runInNewContext(edgesRuntime+';drawEdges(host,ctx)',{host,ctx});
 return {host,select,inspectEdge};
}
const edge = (from:string,to:string,count=1,added=0,removed=0)=>({from,to,count,added,removed});
it('limits visual noise and prioritizes changed and vanished calls over volume',async()=>{
 const stable=Array.from({length:16},(_,i)=>edge(String(i),'0',500)).slice(1);
 const {host,inspectEdge,select}=await render([...stable,edge('18','19',0,0,3),edge('17','18',1,1)],330);
 expect(host.innerHTML).toContain('viewBox="0 0 330 ');
 expect(host.innerHTML).toContain('marker-end');
 expect(host.innerHTML).toContain('stroke-dasharray');
 expect(host.innerHTML).toContain('&lt;node19&gt;');
 expect(host.innerHTML).not.toContain('<node');
 expect(host.innerHTML.match(/data-edge="/g)!.length).toBeLessThan(13);
 host.onclick({target:{closest:()=>({dataset:{edge:'0'}})}});
 expect(inspectEdge).toHaveBeenCalledWith(expect.objectContaining({removed:3}));
 host.onclick({target:{closest:()=>({dataset:{node:'18'}})}});
 expect(select).toHaveBeenCalledWith('18');
});
it('filters to the inbound and outbound neighborhood and supports resetting',async()=>{
 const {host}=await render([edge('1','2'),edge('3','1'),edge('4','5')]);
 const count=()=>host.innerHTML.match(/data-edge="/g)?.length;
 expect(count()).toBe(3);
 host.onchange({target:{value:'1'}});
 expect(count()).toBe(2);
 host.onchange({target:{value:''}});
 expect(count()).toBe(3);
});
it('does not draw dangling calls when no peer is visible',async()=>{
 const {host}=await render([edge('1','unknown')]);
 expect(host.innerHTML).toContain('暂无');
 expect(host.innerHTML).not.toContain('data-edge=');
});
