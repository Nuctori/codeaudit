import type {Study} from './study';
import {explainStyle} from './explain';
import {atlasStyle} from './atlas';
import {studioStyle,studioMobile} from './studio';
import {takeoverStyle} from './takeover';
import {qualityStyle} from './quality-view';
import {client} from './client';
import {modelScripts} from './compact';
import {workbenchStyle} from './workbench';

export function renderStudy(data:Study){
 const scripts=modelScripts(JSON.stringify(data),client);
 return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'"><title>CodeAudit · 项目架构全景</title>
<style>${workbenchStyle}${atlasStyle}${explainStyle}${qualityStyle}${takeoverStyle}${studioStyle}${studioMobile}</style><body class="atlasMode" data-screen="studio">
<header><div class="bar"><a class="brand" href="#top" aria-label="CodeAudit 工作台"><svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="9" fill="#0a695b"/><path d="M10 8v16m0-7 12-8m-12 8 12 6" stroke="white" stroke-width="2.2"/><g fill="#fff"><circle cx="10" cy="8" r="2.8"/><circle cx="10" cy="24" r="2.8"/><circle cx="22" cy="9" r="2.8"/></g><circle cx="22" cy="23" r="3" fill="#b7ef8c"/></svg>CodeAudit</a><button id="atlasHome">← 接手项目</button><button id="hintMode" aria-pressed="false">点读解释</button><button id="toDesk">打开审计工作台 →</button><nav id="tabs" role="tablist" aria-label="审计视图"></nav><span class="offline">本地快照</span></div></header>
<main id="studio"></main><main id="brief"></main><main id="guide"></main><main id="atlas"><div class="atlasHead"><div><h1>项目架构全景</h1><p id="atlasScope"></p></div><div class="atlasSwitch"><button id="depMode">分层依赖图</button><button id="mapMode">模块地图</button></div></div>
<div class="atlasInfo" id="atlasInfo" aria-live="polite"></div><div class="atlasGrid"><section><div id="atlasNav" class="atlasNav"></div><div id="atlasKey" class="atlasKey"></div><div id="atlasArt"></div><div id="atlasDirectory"></div><div class="atlasFoot">按目录分组，最多显示 12 组，合并项可逐层展开。图中数字是源码里的调用位置数，不是运行次数。调出与调入相差不超过两者总和的四分之一时归入中间列。分层描述当前依赖，不代表设计意图。</div></section><section id="atlasDetail" aria-label="模块关系"></section></div></main>
<main id="top"><div class="headline"><h1 id="title"></h1><span id="scope"></span><button id="return" hidden>← 返回上一步</button></div>
<div id="stats"></div><div id="grid"><section><div class="row tools"><select id="group" aria-label="证据类别"></select><input id="query" type="search" placeholder="筛选文件、符号或关系  /" aria-label="筛选"><button id="clear">重置</button></div><p class="muted" id="note"></p><div id="plot"></div><div id="list"></div><div class="row pager"><button id="back">上一页</button><small id="count"></small><button id="next">下一页</button></div></section>
<aside id="inspector" aria-label="证据详情"><div class="inspectorTitle"><span>证据详情</span><span id="kind"></span><button id="collapse">收起 ↓</button></div><div id="proof" aria-live="polite"></div></aside></div>
<footer>CodeAudit · 离线审计工作台　/　复杂度和修改次数不代表缺陷。— 表示不可用。路径、标识符与提交号可能敏感，请仅在授权范围内分享。</footer></main>
${scripts}</html>`;
}
