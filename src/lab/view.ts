import type {Study} from './study';
import {client} from './client';
import {modelScripts} from './compact';
import {workbenchStyle} from './workbench';

export function renderStudy(data:Study){
 const scripts=modelScripts(JSON.stringify(data),client);
 return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'"><title>CodeAudit · 审计工作台</title>
<style>${workbenchStyle}</style>
<header><div class="bar"><a class="brand" href="#top" aria-label="CodeAudit 工作台"><svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="9" fill="#0a695b"/><path d="M10 8v16m0-7 12-8m-12 8 12 6" stroke="white" stroke-width="2.2"/><g fill="#fff"><circle cx="10" cy="8" r="2.8"/><circle cx="10" cy="24" r="2.8"/><circle cx="22" cy="9" r="2.8"/></g><circle cx="22" cy="23" r="3" fill="#b7ef8c"/></svg>CodeAudit</a><nav id="tabs" role="tablist" aria-label="审计视图"></nav><span class="offline">本地快照</span></div></header>
<main id="top"><div class="headline"><h1 id="title"></h1><span id="scope"></span><button id="return" hidden>← 返回上一步</button></div>
<div id="stats"></div><div id="grid"><section><div class="row tools"><select id="group" aria-label="证据类别"></select><input id="query" type="search" placeholder="筛选文件、符号或关系  /" aria-label="筛选"><button id="clear">重置</button></div><p class="muted" id="note"></p><div id="plot"></div><div id="list"></div><div class="row pager"><button id="back">上一页</button><small id="count"></small><button id="next">下一页</button></div></section>
<aside id="inspector" aria-label="证据详情"><div class="inspectorTitle"><span>证据详情</span><span id="kind"></span><button id="collapse">收起 ↓</button></div><div id="proof" aria-live="polite"></div></aside></div>
<footer>CodeAudit · 离线审计工作台　/　复杂度和修改次数不代表缺陷。— 表示不可用。路径、标识符与提交号可能敏感，请仅在授权范围内分享。</footer></main>
${scripts}</html>`;
}
