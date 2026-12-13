// Run inside ego-browser with a dedicated page. Install before navigating, not after hydration.
export async function verifyReport(page, url) {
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
    const result = await page.evaluate(async () => {
      const q = id => document.getElementById(id);
      const errors = window.__codeAuditReportErrors;
      if (!Array.isArray(errors)) throw Error('Missing navigation error collector');
      const hintMode = q('hintMode');
      if (!hintMode || hintMode.tagName !== 'BUTTON' || hintMode.disabled) throw Error('Missing or disabled point-to-read button: #hintMode');
      const charts=q('rail').querySelectorAll('[data-chart]');
      if(charts.length!==7||['brief','atlas','guide','top'].some(id=>q(id).offsetHeight))throw Error('Stacked or missing visual workspace');
      const open=label=>{
        [...q('rail').querySelectorAll('button')].find(x=>x.textContent===label).click();
      };
      for(const b of charts){
        b.click();
        if(q('studio').dataset.chart!==b.dataset.chart||!q('surface').querySelector('svg')||!q('selection').textContent||/undefined|NaN/.test(q('selection').textContent))throw Error('Invalid visual: '+b.textContent);
        if(!q('surface').querySelector('[data-pick]')&&!q('surface').querySelector('.emptyStudio'))throw Error('No interactive chart: '+b.textContent);
      }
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
            if (!q('list').querySelector('button')) errors.push('missing evidence: ' + group.options[i].text);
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
    });
    if (result.errors.length || result.checked !== 34 || result.filters !== 23 || result.extra.length !== 4)
      throw Error('Browser verification failed: ' + JSON.stringify(result));
    return result;
  } finally {
    await page.cdp('Page.removeScriptToEvaluateOnNewDocument', {identifier});
  }
}
