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
    await page.waitForSelector('#atlas[data-ready="true"], body:not(.atlasMode) #tabs button', {timeout: 90000});
    const result = await page.evaluate(async () => {
      const q = id => document.getElementById(id);
      const errors = window.__codeAuditReportErrors;
      if (!Array.isArray(errors)) throw Error('Missing navigation error collector');
      if (q('atlas')) {
        if (q('atlas').dataset.ready !== 'true') throw Error('Atlas failed to initialize');
        for (const id of ['depMode', 'mapMode']) {
          q(id).click();
          if (!q('atlasArt').querySelector('[data-module]')) throw Error('Missing architecture: ' + id);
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
