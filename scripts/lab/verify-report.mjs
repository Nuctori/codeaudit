// Run inside ego-browser with a dedicated page. Install before navigating, not after hydration.
export async function verifyReport(page, url, {expectedDispatchCount} = {}) {
  const {identifier} = await page.cdp('Page.addScriptToEvaluateOnNewDocument', {
    source: `(() => {
      const errors = [];
      Object.defineProperty(window, '__codeAuditReportErrors', {value: errors});
      window.addEventListener('error', event => errors.push(event.message || 'page error'), true);
      window.addEventListener('unhandledrejection', event => {
        let reason = 'unhandled rejection';
        try { reason += ': ' + String(event.reason); } finally { errors.push(reason); }
      });
    })();`
  });
  try {
    await page.goto(url);
    await page.waitForSelector('#studio[data-ready="true"]', {timeout: 90000});
    const result = await page.evaluate(async expectedDispatchCount => {
      const q = id => document.getElementById(id);
      const errors = window.__codeAuditReportErrors;
      if (!Array.isArray(errors)) throw Error('Missing navigation error collector');
      const hintMode = q('hintMode');
      if (!hintMode || hintMode.tagName !== 'BUTTON' || hintMode.disabled) throw Error('Missing or disabled point-to-read button: #hintMode');
      const charts=q('rail').querySelectorAll('[data-chart]');
      if(charts.length!==11||new Set([...charts].map(b=>b.dataset.chart)).size!==11||['brief','atlas','guide','top'].some(id=>q(id).offsetHeight))throw Error('Stacked or missing visual workspace');
      if(innerWidth>820&&innerHeight>=660)for(const item of charts){
        const rect=item.getBoundingClientRect();
        if(rect.height<25||rect.height>55||rect.top<0||rect.bottom>innerHeight||!item.contains(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2)))throw Error('Unreachable chart: '+item.textContent);
      }
      const open=label=>{
        [...q('rail').querySelectorAll('button')].find(x=>x.textContent===label).click();
      };
      for(const b of charts){
        b.click();
        if(q('studio').dataset.chart!==b.dataset.chart||!q('surface').querySelector('svg')||!q('selection').textContent||/undefined|NaN/.test(q('selection').textContent))throw Error('Invalid visual: '+b.textContent);
        if(!q('surface').querySelector('[data-pick]')&&!q('surface').querySelector('.emptyStudio'))throw Error('No interactive chart: '+b.textContent);
        const picks=q('surface').querySelectorAll('[data-pick]');
        if(picks.length&&[...picks].filter(n=>n.tabIndex===0).length!==1)throw Error('Expected one chart Tab stop: '+b.textContent);
        if(b.dataset.chart==='2'&&picks.length){
          const center=q('surface').querySelector('[data-pick=source]');
          if(!center?.dataset.symbol||center.dataset.symbol!==q('selection').dataset.symbol)throw Error('Call focus lost');
        }
        if(b.dataset.chart==='9'&&picks.length){
          const node=q('surface').querySelector('[aria-pressed=true]');
          if(!node?.dataset.pick||node.dataset.pick!==q('selection').dataset.symbol)throw Error('Effect identity mismatch');
        }
        if(b.dataset.chart==='0'){
          const priority=q('selection').querySelector('[data-priority]');
          if(priority){
            const id=priority.dataset.priority;
            priority.click();
            if(q('studio').dataset.chart!=='4'||q('board').querySelector('select')?.value!==id)throw Error('Priority lost symbol identity');
            b.click();
          }
        }
        if(b.dataset.chart==='3')for(const point of picks){
          if(point.querySelector('circle')?.getAttribute('fill')!=='#cb5b2d')continue;
          const symbol=point.dataset.pick;
          point.dispatchEvent(new MouseEvent('click',{bubbles:true}));
          if(!symbol||q('selection').dataset.symbol!==symbol||!/^true$/.test(point.getAttribute('aria-pressed'))||!/复杂度净变化\s+[1-9]/.test(q('selection').innerText))throw Error('Growth bubble selected an unrelated function');
        }
        if(b.dataset.chart==='5'&&picks.length){
          const selectedSha=()=>q('surface').querySelector('[data-pick][aria-pressed=true]')?.dataset.sha;
          const targets=[...picks].map(bar=>({index:bar.dataset.pick,sha:bar.dataset.sha,count:Number(bar.dataset.functions)}));
          for(const {index,sha,count} of targets){
            if(!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(sha)||!Number.isSafeInteger(count)||count<0)throw Error('Invalid commit identity or count');
            if(!count)continue;
            const bar=[...q('surface').querySelectorAll('[data-pick]')].find(n=>n.dataset.pick===index);
            bar.dispatchEvent(new MouseEvent('click',{bubbles:true}));
            const fn=q('selection').querySelector('button[data-symbol]'),symbol=fn?.dataset.symbol;
            if(!symbol||selectedSha()!==sha||q('selection').dataset.sha!==sha)throw Error('Incorrect commit selection');
            fn.click();
            if(q('studio').dataset.chart!=='4'||selectedSha()!==sha||q('selection').dataset.sha!==sha||q('selection').dataset.symbol!==symbol)throw Error('Revision changed during navigation');
            q('selection').querySelector('.primary').click();
            if(q('studio').dataset.chart!=='5'||selectedSha()!==sha||q('selection').dataset.sha!==sha)throw Error('Revision changed on return');
          }
        }
      }
      const help=q('board').querySelector('.studioHead button');
      help.click();
      if(q('board').querySelector('.readingHint')?.hidden!==false)throw Error('Missing plain-language explanation');
      help.click();
      const switchRange=value=>{
        const menu=q('analysisRange');menu.value=value;menu.dispatchEvent(new Event('change'));
        if(q('studio').dataset.range!==value||q('analysisRange').value!==value||q('analysisRange')===menu)throw Error('Scope not remounted: '+value);
      };
      const chart=id=>[...q('rail').querySelectorAll('[data-chart]')].find(b=>b.dataset.chart===id).click();
      chart('3');
      const inspect=q('selection').querySelector('.inspect');
      if(inspect){
        const key=inspect.dataset.symbol,path=inspect.dataset.file;
        inspect.click();const lens=q('codeLens');
        if(!lens?.open||!key||lens.dataset.symbol!==key||lens.dataset.file!==path)throw Error('Wrong inspector identity');
        if(lens.dataset.tab==='源码'&&!lens.querySelector('.here'))throw Error('No source focus');
        lens.close();await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
        if(q('selection').dataset.symbol!==key)throw Error('Lost selection on close');
      }
      for(const option of [...q('analysisRange').options])if(!option.disabled&&option.value!=='total'){
        switchRange(option.value);chart('2');chart('9');
        if(q('studio').dataset.chart!=='9'||!q('surface').querySelector('svg'))throw Error('Broken scoped graph');
      }
      switchRange('total');
      open('接手问答');
      const questions = q('brief')?.querySelectorAll('[data-question]');
      if (questions?.length !== 14 || q('brief').dataset.ready !== 'true') throw Error('Missing takeover questions');
      for (const question of questions) {
        question.click();
        const answer = q('directAnswer');
        if (!answer.querySelector('p')?.textContent || answer.querySelector('h2')?.textContent !== question.querySelector('b').textContent || /undefined|NaN/.test(answer.textContent)) throw Error('Missing direct answer: '+question.textContent);
      }
      q('atlasHome').click();open('目录全景');
      if (q('atlas')) {
        if (q('atlas').dataset.ready !== 'true') throw Error('Atlas failed to initialize');
        if (q('guide')) {
          if(q('guide').dataset.ready!=='true')throw Error('Guide not ready');
          for(const tab of q('guide').querySelectorAll('.qNav button')){
            tab.click();
            if(!q('qEvidence').textContent||/undefined|NaN/.test(q('qEvidence').textContent))throw Error('Invalid finding: '+tab.textContent);
          }
          q('atlasGraph').value='total';q('atlasGraph').dispatchEvent(new Event('change'));
        }
        for (const id of ['depMode', 'mapMode']) {
          q(id).click();
          const node = q('atlasArt').querySelector('[data-module]');
          if (!node) throw Error('Missing architecture: ' + id);
          hintMode.click();
          if (!hintMode.isConnected || hintMode.getAttribute('aria-pressed') !== 'true') throw Error('Point-to-read mode not activated: ' + id);
          node.dispatchEvent(new MouseEvent('click', {bubbles:true, cancelable:true}));
          if (q('meaning').hidden || !q('meaning').innerText.includes('个文件') || !node.isConnected)
            throw Error('Point-to-read mode lost selection: ' + id);
          document.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape'}));
          if (!q('meaning').hidden || hintMode.getAttribute('aria-pressed') !== 'false') throw Error('Explanation did not close');
        }
        q('toDesk').click();
      }
      let checked = 0, filters = 0;
      const extra = [];
      for (const tab of q('tabs').children) {
        tab.click();
        const group = q('group');
        for (let i = 0; i < group.options.length; i++) {
          const check = () => {
            if (q('proof').innerText.includes('undefined')) errors.push(tab.textContent + ' / ' + group.options[i].text + ': undefined');
          };
          group.value = String(i);
          group.dispatchEvent(new Event('change'));
          checked++;
          if (!hintMode.isConnected || hintMode.disabled) throw Error('Point-to-read button unavailable: #hintMode');
          const help = q('note').querySelector('.why');
          if (!help) throw Error('Missing explanation: ' + group.options[i].text);
          help.click();
          if (q('meaning').hidden || !q('meaning').querySelector('p')?.textContent || q('meaning').innerText.includes('undefined'))
            throw Error('Empty explanation: ' + group.options[i].text);
          help.click();
          check();
          if (tab.textContent === '程序流' && i >= 2) {
            extra.push([group.options[i].text, q('count').innerText]);
            if (group.options[i].text==='可能派发' && expectedDispatchCount===0) {
              if(q('list').querySelector('button')||q('count').innerText!=='没有符合条件的证据')errors.push('unexpected dispatch candidates');
            } else if (!q('list').querySelector('button')) errors.push('missing evidence: ' + group.options[i].text);
          }
          if (!q('origin').hidden) {
            q('origin').selectedIndex = 1;
            q('origin').dispatchEvent(new Event('change'));
            filters++;
            check();
          }
          if (!q('next').disabled) { q('next').click(); check(); }
        }
      }
      await new Promise(resolve => setTimeout(resolve, 0));
      return {checked, filters, extra, errors};
    },expectedDispatchCount??null);
    if (result.errors.length || result.checked !== 34 || result.filters !== 23 || result.extra.length !== 4)
      throw Error('Browser verification failed: ' + JSON.stringify(result));
    return result;
  } finally {
    await page.cdp('Page.removeScriptToEvaluateOnNewDocument', {identifier});
  }
}
