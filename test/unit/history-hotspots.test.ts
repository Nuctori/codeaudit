import {existsSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {expect,it} from 'vitest';

const nodes=[
 {id:'one',label:'<small>',total:2,hot:2,complex:1,cycle:0,coupled:2,untested:0,unknown:1,fanIn:3},
 {id:'two',label:'Core',total:100,hot:15,complex:20,cycle:5,coupled:10,untested:35,unknown:1,fanIn:29},
 {id:'three',label:'Tools',total:20,hot:8,complex:6,cycle:3,coupled:5,untested:8,unknown:3,fanIn:8},
 {id:'zero',label:'Empty',total:0,hot:0,complex:0,cycle:0,coupled:0,untested:0,unknown:0,fanIn:0}
];
async function setup(width:number,rows=nodes){
 expect(existsSync('src/history/hotspots.ts'),'offline risk hotspot renderer').toBe(true);
 const {hotspotsCss,hotspotsRuntime}=await import('../../src/history/hotspots');
 const draw=runInNewContext(hotspotsRuntime+'\ndrawHotspots');
 const ids:string[]=[];
 const host={clientWidth:width,innerHTML:'',onclick:null as any,onkeydown:null as any};
 const click=(key:string,value:string,keyboard=false)=>{
  const target={closest:()=>({dataset:{[key]:value}})};
  if(keyboard)host.onkeydown({key:'Enter',target,preventDefault(){}});else host.onclick({target});
 };
 draw(host,{nodes:rows,esc:(s:string)=>s.replace(/</g,'&lt;').replace(/>/g,'&gt;'),onGroup:(id:string)=>ids.push(id)});
 return {host,click,ids,hotspotsCss};
}
it('orders by count then density, keeps small samples distinct and maps sorted indices to IDs',async()=>{
 const {host,click,ids}=await setup(880);
 const order=()=>Array.from(host.innerHTML.matchAll(/data-hs-group="(\d+)"/g),m=>m[1]);
 expect(order()).toEqual(['1','2','0','3']);
 expect(host.innerHTML).toContain('小样本');expect(host.innerHTML).toContain('20%');
 expect(host.innerHTML).toContain('&lt;small&gt;');expect(host.innerHTML).not.toContain('<small>');
 click('hsSort','density');expect(order()).toEqual(['2','1','0','3']);
 click('hsGroup','2');expect(ids).toEqual(['three']);expect(nodes[0].id).toBe('one');
});
it.each([330,880])('plots only defined densities at %i px and permits keyboard drilldown',async width=>{
 const {host,click,ids,hotspotsCss}=await setup(width);
 click('hsMode','plot');expect(host.innerHTML).toContain('<svg');expect(host.innerHTML).toContain('跨组入边');
 expect(host.innerHTML.match(/<circle /g)).toHaveLength(3);
 expect(host.innerHTML).not.toMatch(/NaN|Infinity|<small>/);expect(hotspotsCss).toContain('.ca-hotspots');
 click('hsGroup','1',true);expect(ids).toEqual(['two']);
 click('hsMode','table');expect(host.innerHTML).toContain('<table');
});
it('handles absent records and equal coordinates without inventing ratios',async()=>{
 const {host}=await setup(330,[]);expect(host.innerHTML).toContain('暂无');
 const view=await setup(330,[nodes[3]]);expect(view.host.innerHTML).toContain('—');
 view.click('hsMode','plot');expect(view.host.innerHTML).not.toMatch(/NaN|Infinity|<circle /);
 const same=await setup(330,[nodes[1],{...nodes[1],id:'second'}]);same.click('hsMode','plot');
 expect(same.host.innerHTML).toContain('data-hs-group="1"');expect(same.host.innerHTML).not.toMatch(/NaN|Infinity/);
});
