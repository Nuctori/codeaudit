export const workbenchStyle=String.raw`
:root{--ink:#192f42;--soft:#536779;--edge:#dbe3e9;--green:#09695a;--tint:#edf8f4;--blue:#2165c3;--mono:ui-monospace,Consolas,monospace}

*{box-sizing:border-box}
body{margin:0;background:#f3f6f8;color:var(--ink);font:14px/1.55 system-ui,'Microsoft YaHei',sans-serif;font-variant-numeric:tabular-nums}
button,input,select{font:inherit;font-size:13px;max-width:100%;min-width:0;border:1px solid #cdd9e1;background:white;color:inherit;padding:7px 11px;border-radius:7px}
button,summary,select{cursor:pointer}
button:hover:not(:disabled){background:var(--tint);color:var(--green);border-color:#8ac7b8}
button:disabled{cursor:default;opacity:.5}
button:focus-visible,select:focus-visible,input:focus-visible,summary:focus-visible{outline:3px solid #67a8ee;outline-offset:1px}
[hidden]{display:none!important}
header{background:white;border-bottom:1px solid var(--edge)}
.bar,main{max-width:1730px;padding:0 clamp(14px,3vw,52px);margin:auto}
.bar,.headline,nav,.brand,.row,.inspectorTitle,.legend{display:flex;align-items:center;gap:10px}
.bar{height:64px;gap:4vw}
.brand{font-size:20px;font-weight:720;letter-spacing:-.7px;color:var(--ink);text-decoration:none}
nav{height:100%;gap:4px;overflow:auto;scrollbar-width:thin}
nav button{white-space:nowrap;background:none;border:0;border-radius:0;height:100%;padding:0 clamp(10px,1.4vw,23px);font-size:14px;color:var(--soft);border-bottom:3px solid transparent}
nav button[aria-selected=true]{color:var(--green);border-color:var(--green);font-weight:700}
.offline{margin-left:auto;white-space:nowrap;background:var(--tint);color:var(--green);padding:4px 10px;border-radius:20px;font-size:12px}
.offline:before,.inspectorTitle>span:first-child:before{content:'';display:inline-block;width:7px;height:7px;border-radius:100%;margin-right:7px;background:#149170}
.headline{margin:21px 0 15px;flex-wrap:wrap;gap:6px 16px}
h1,h2,h3,p{margin:0}
h1{font-size:23px;letter-spacing:-.4px}
h2{font-size:18px;line-height:1.45}
h3{font-size:14px;margin:16px 0 7px}
.muted,small,#scope,#kind,footer,.hint,.legend{color:var(--soft);font-size:12px}
#scope{font-family:var(--mono)}
#return{margin-left:auto}
.row{flex-wrap:wrap;gap:7px}
#stats{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:12px;margin-bottom:16px}
.stat,section,aside,.panel{border:1px solid var(--edge);background:white;border-radius:11px;min-width:0}
.stat{padding:13px 17px;color:var(--soft);text-align:left;position:relative}
.stat:after{content:'↗';position:absolute;right:14px;top:12px;color:#758da0}
.stat strong{display:block;color:var(--ink);font-size:clamp(20px,2vw,28px);font-weight:650;line-height:1.3;margin-top:5px;letter-spacing:-.6px}
.stat[data-current=true]{border-color:#6bb4a2;background:var(--tint)}
#grid{display:grid;grid-template-columns:minmax(0,1.65fr) minmax(360px,1fr);align-items:start;gap:16px}
main[data-tab='2'] #grid{grid-template-columns:minmax(0,1fr) minmax(400px,1.15fr)}
section{overflow:hidden}
.tools{padding:16px 18px 8px}
#query{flex:1;min-width:130px;background:#f7f9fb}
#group{font-weight:650}
#note{padding:2px 19px 13px}
#plot:empty{display:none}
#plot{padding:0 18px 14px}
.panel{padding:16px 17px;background:#f9fbfc}
.panel h3{margin:0 0 12px}
.barRow{display:grid;grid-template-columns:minmax(88px,1fr) 2fr minmax(95px,1fr) 64px;align-items:center;gap:12px;width:100%;text-align:left;border:0;background:none;padding:8px 0}
.barRow b,.barRow small{text-align:right}
.track{background:#e4ecf1;border-radius:3px;height:9px;overflow:hidden}
.track i{height:100%;display:block;background:var(--green);border-radius:inherit}
.track i.blue{background:#4079ca}
.track i.gold{background:#ba7620}
.barRow:last-child .track i{background:#586c99}
.ticks{display:flex;gap:2px;align-items:flex-end;height:65px;border-bottom:1px solid var(--edge);margin:8px 0}
.ticks button{background:#72afaa;flex:1;border:0;border-radius:2px 2px 0 0;padding:0;min-width:0}
.ticks button:hover:not(:disabled),.ticks button:focus{background:#074f44}
.legend{justify-content:space-between;flex-wrap:wrap}
.legend strong{font-size:14px;color:var(--ink)}
.legend button{background:transparent;padding:2px 6px;color:var(--green);border:none;font-size:12px}
.timeline{padding:18px 3px 0}
#list{border-top:1px solid var(--edge)}
#list button{display:block;text-align:left;width:100%;padding:11px 35px 11px 19px;position:relative;overflow-wrap:anywhere;border:0;border-left:3px solid transparent;border-bottom:1px solid #e8edf1;border-radius:0;font-size:14px;font-weight:600}
#list button:after{content:'›';position:absolute;right:17px;top:calc(50% - 13px);color:#8599a7;font:21px system-ui}
#list button[aria-pressed=true],#list button:hover:not(:disabled){background:var(--tint);border-left-color:var(--green);color:var(--green)}
#list span{display:block;font-size:12px;color:var(--soft);font-weight:400;margin-top:3px}
#list p,.pager{padding:16px 18px}
.pager{justify-content:space-between}
.pager:has(#back:disabled):has(#next:disabled) button{visibility:hidden}
aside{position:sticky;top:12px;max-height:calc(100vh - 24px);overflow:auto;overflow-wrap:anywhere;scrollbar-width:thin}
.inspectorTitle{position:sticky;top:0;background:white;padding:13px 18px;z-index:2;border-bottom:1px solid var(--edge);font-weight:650}
#kind{margin-left:auto;font-weight:400}
#collapse{display:none}
#proof{padding:17px 19px}
#proof p{margin:5px 0 10px}
#proof button{margin:3px 5px 3px 0;overflow-wrap:anywhere;text-align:left;color:var(--green)}
#proof button.primary{background:var(--green);color:white;border-color:var(--green)}
.facts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:1px;background:var(--edge);border:1px solid var(--edge);border-radius:8px;overflow:hidden;margin:14px 0}
.facts div{background:#f8fafb;padding:10px 12px}
.facts strong{display:block;font-size:18px}
.facts small{display:block}
.sourceRow{display:grid;grid-template-columns:54px 1fr 65px;gap:8px;align-items:center;width:100%;border:0;padding:5px;background:none}
.sourceRow span:last-child{text-align:right;color:var(--ink)}
.accent{color:var(--green)}
.hint{padding:8px 10px;background:#fff7e8;color:#795326;border-radius:6px}
article{font:12px/1.6 var(--mono);padding:8px 0;border-bottom:1px solid var(--edge)}
details{margin:12px 0}
summary{font-size:13px;color:var(--green);font-weight:600}
pre{background:#f3f6f8;border-radius:7px;padding:10px;font:12px/1.6 var(--mono);white-space:pre-wrap;overflow-wrap:anywhere;max-height:46vh;overflow:auto}
#proof .blocks{max-height:115px;overflow:auto;margin:8px 0}
#proof .blocks button{font:12px var(--mono);padding:6px 8px}
#proof .blocks [aria-pressed=true]{background:var(--green);color:white}
.plotWrap{position:relative}
canvas{display:block;width:100%;cursor:crosshair}
.tip{position:absolute;pointer-events:none;max-width:78%;background:#183346;color:white;font-size:12px;padding:7px 11px;white-space:pre-line;overflow-wrap:anywhere;border-radius:6px;box-shadow:0 4px 12px #14334326}
footer{padding:23px 0 32px}

@media(max-width:1050px){.bar{gap:15px}
.offline{display:none}
#stats{gap:7px}
.stat{padding:11px}
#grid,main[data-tab='2'] #grid{grid-template-columns:minmax(0,1.3fr) minmax(320px,1fr);gap:10px}
.barRow{grid-template-columns:85px 1fr 60px;gap:6px}
.barRow small{display:none}
}

@media(max-width:800px){.bar{flex-wrap:wrap;height:auto;gap:3px;padding-top:10px}
.brand{font-size:18px}
.brand svg{width:26px;height:26px}
.offline{display:block}
nav{order:3;width:100%;height:43px;gap:0}
nav button{flex:1;padding:0 10px;font-size:13px}
.headline{margin:14px 0 11px}
h1{font-size:20px}
#stats{grid-template-columns:repeat(3,1fr);margin-bottom:11px}
.stat{font-size:12px;padding:8px 10px}
.stat strong{font-size:19px}
.stat:after{right:8px;top:7px}
#grid,main[data-tab='2'] #grid{display:block}
#inspector{position:relative;top:auto;margin-top:12px;max-height:none}
#inspector.open{position:fixed;inset:auto 0 0;max-height:78dvh;border-radius:16px 16px 0 0;box-shadow:0 -10px 40px #172c3e38;z-index:5;margin:0;overscroll-behavior:contain}
#inspector.open #collapse{display:block}
.tools{padding:12px 12px 6px}
#note{padding:4px 12px 10px}
#plot{padding:0 10px 12px}
.panel{padding:12px}
#query{flex-basis:100%;order:-1}
.tools select{flex:1}
.ticks{gap:1px}
#proof{padding:14px}
#scope{font-size:11px}
.barRow{grid-template-columns:82px 1fr 59px}
.barRow small{display:none}
.barRow b{font-size:12px}
#list button{padding-left:12px}
.headline #return{padding:4px 8px}
#top{padding:0 10px}
}

`;
