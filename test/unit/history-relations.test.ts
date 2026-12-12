import { it, expect } from 'vitest';
import { runInNewContext } from 'node:vm';
import { existsSync } from 'node:fs';

async function fixture(mode:string,width=880){
 expect(existsSync('src/history/relations.ts'),'offline relation renderer').toBe(true);
 const {relationsRuntime,relationsCss}=await import('../../src/history/relations');
 const draw=runInNewContext(relationsRuntime+'\ndrawRelations');
 const events:any[]=[];
 const nodes=Array.from({length:125},(_,i)=>({id:'id'+i,label:i?'folder/module'+i:'<danger>',total:55,hot:i+1}));
 const links=nodes.slice(1).map((n,i)=>({from:n.id,to:'id0',count:i+1}));
 links.push({from:'id0',to:'id124',count:900});
 const ctx={nodes,links,mode,esc:(s:string)=>s.replaceAll('<','&lt;').replaceAll('>','&gt;'),onGroup:(id:string)=>events.push(id),onEdge:(l:any)=>events.push(l)};
 const host:any={clientWidth:width,clientHeight:420,innerHTML:''};
 const click=(key:string,index:number)=>host.onclick({target:{closest:()=>({dataset:{[key]:String(index)}})}});
 draw(host,ctx);
 return {host,ctx,events,click,draw,relationsCss};
}

it.each([330,880])('ranks directional lanes and keeps every link accessible at %i px',async width=>{
 const {host,click,ctx,events}=await fixture('flow',width);
 expect(host.innerHTML).toContain('/ 125');
 expect(host.innerHTML).not.toContain('<danger>');
 expect(host.innerHTML).toContain('&lt;danger&gt;');
 expect(host.innerHTML).toContain('→');
 expect(host.innerHTML).toContain('问题 1');
 expect(host.innerHTML.match(/data-edge="(\d+)"/)[1]).toBe('124');
 click('edge',124);click('group',0);
 expect(events[0]).toBe(ctx.links[124]);expect(events[1]).toBe('id0');
 click('next',1);expect(host.innerHTML).not.toContain('data-edge="124"');
 host.onchange({target:{value:'1'}});expect(host.innerHTML).toContain('/ 1');expect(host.innerHTML).toContain('data-edge="0"');
 host.onchange({target:{value:''}});expect(host.innerHTML).toContain('/ 125');
});

it('renders a bounded directional matrix with mutual pairs and accessible evidence',async()=>{
 const {host,click,ctx,events,relationsCss}=await fixture('matrix',330);
 expect(host.innerHTML).toContain('行调用列');expect(host.innerHTML).toContain('双向');
 expect(host.innerHTML.match(/data-mutual="true"/g)).toHaveLength(2);
 expect(host.innerHTML.match(/<td/g)!.length).toBeLessThanOrEqual(32*32);
 expect(relationsCss).toContain('position:sticky');
 click('edge',124);expect(events[0]).toBe(ctx.links[124]);
 click('cols',1);expect(host.innerHTML).not.toContain('data-edge="124"');
 host.onchange({target:{value:'1'}});expect(host.innerHTML).toContain('data-edge="0"');
});

it('handles disconnected graphs, missing groups and non-finite weights',async()=>{
 const {draw,host,ctx}=await fixture('flow');
 draw(host,{...ctx,links:[{from:'id0',to:'unknown',count:3},{from:'id1',to:'id0',count:NaN}]});
 expect(host.innerHTML).toContain('无调用关系');expect(host.innerHTML).not.toContain('NaN');
 draw(host,{...ctx,nodes:[],links:[],mode:'matrix'});expect(host.innerHTML).toContain('无调用关系');
});
