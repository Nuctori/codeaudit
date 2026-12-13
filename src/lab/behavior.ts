import {createGraphKernel} from './graph-kernel';

// Embed only trusted, compiled code. All report values remain runtime arguments.
const kernelSource = createGraphKernel.toString();
if (/<\/script|<!--/i.test(kernelSource)) throw new Error('Unsafe inline graph kernel');

export const behaviorClient = String.raw`
const { callers, direct, indirect, components, returnPath, effectPath, upstream } = (${kernelSource})(
  sym,
  d.edges,
  byCaller,
);
const flowIndex = new Map(d.flow.functions.map((f) => [f.key, f]));
const effectNames = { state: '状态', fs: '文件系统', clock: '时间', io: '输入输出', random: '随机性' };
const effectName = (k) => effectNames[k] || k;
const listName = (f) => f.name + ' · ' + short(f.file) + ':' + f.line;
const addressable = d.symbols.filter((x) => byCaller.has(x.key) || callers.has(x.key));
const effectKeys = [...new Set(d.symbols.flatMap((f) => direct(f)))].sort();
const stateRefs = new Map();
for (const e of d.ir.relations) {
  if (
    e.provider !== 'scip' ||
    e.certainty !== 'exact' ||
    !['READS', 'WRITES'].includes(e.kind) ||
    !entities.has(e.to)
  )
    continue;
  if (!stateRefs.has(e.to)) stateRefs.set(e.to, { id: e.to, ...entities.get(e.to), reads: [], writes: [] });
  stateRefs.get(e.to)[e.kind === 'READS' ? 'reads' : 'writes'].push(e);
}
const states = [...stateRefs.values()].sort(
  (a, b) => b.writes.length - a.writes.length || b.reads.length - a.reads.length,
);
function subselect(key, items, label) {
  const st = state[active],
    b = el(controls, 'select');
  b.setAttribute('aria-label', label);
  for (const [v, text] of items) el(b, 'option', text).value = v;
  if (items.some((a) => a[0] === st[key])) b.value = st[key];
  st[key] = b.value;
  b.onchange = () => {
    st[key] = b.value;
    reset();
  };
  return b.value;
}
function pickSymbol(items, placeholder, preferred) {
  const filter = search(placeholder);
  const matches = items.filter(
    (f) => !filter || (f.name + ' ' + f.file + ':' + f.line).toLowerCase().includes(filter),
  );
  if (!matches.length) return null;
  const st = state[active];
  if (!st.choice && preferred) st.choice = preferred;
  const key = select(
    matches.map((f) => [f.key ?? f.id, listName(f)]),
    placeholder,
  );
  return matches.find((f) => (f.key ?? f.id) === key);
}
function linksTo(f) {
  if (byCaller.has(f.key) || callers.has(f.key)) action('双向调用 →', () => change(2, f.key));
  if (flowIndex.has(f.key)) action('控制流 →', () => change(8, f.key));
  if (direct(f).length || indirect(f).length)
    action('效应传播 →', () => {
      state[9].kind = '*';
      state[9].mode = 'up';
      change(9, f.key);
    });
  action('打开符号记录', () => symbol(f.key));
}
function arrowRow(x, y, X, Y, color, dashed = false) {
  const bend = (X + x) / 2;
  shape(svg, 'path', {
    d: 'M' + x + ' ' + y + ' C' + bend + ' ' + y + ' ' + bend + ' ' + Y + ' ' + X + ' ' + Y,
    stroke: color,
    'stroke-width': 2,
    fill: 'none',
    'stroke-dasharray': dashed ? '5 4' : 'none',
  });
  shape(svg, 'path', { d: 'M' + X + ' ' + Y + ' l-10 -5 v10 Z', fill: color });
}
function sideNodes(rows, isLeft, describe) {
  const x = isLeft ? 18 : 648;
  rows.forEach((e, i) => {
    const y = 300 + (i - (rows.length - 1) / 2) * 86,
      port = 300 + (i - (rows.length - 1) / 2) * 17;
    const { name, caption, color, onPick, key } = describe(e, i);
    if (isLeft) arrowRow(252, y, 337, port, color);
    else arrowRow(563, port, 648, y, color);
    const g = mark((isLeft ? 'from' : 'to') + i, name + ' · ' + caption, onPick);
    if (key) g.dataset.symbol = key;
    rect(g, x, y - 31, 234, 62, isLeft ? '#e4f0ff' : '#def4ee');
    rect(g, x, y - 27, 5, 54, color, 2);
    txt(g, x + 15, y - 5, cut(name, 25), ink, 14, 'start', 650);
    txt(g, x + 15, y + 17, cut(caption, 29), color, 12);
  });
}
function middle(name, sub, caption, choose) {
  const g = mark('source', name, choose);
  rect(g, 337, 238, 226, 124, '#15394d', 15);
  txt(g, 450, 275, cut(name, 23), 'white', 15, 'middle', 650);
  txt(g, 450, 307, cut(sub, 26), '#d8eafe', 13, 'middle');
  txt(g, 450, 337, caption, '#abebd5', 13, 'middle');
  return g;
}
function labelsLR(a, b) {
  begin(900, 600);
  txt(svg, 22, 39, a, blue, 16, 'start', 650);
  txt(svg, 878, 39, b, teal, 16, 'end', 650);
}
function bothPages(a, b) {
  const st = state[active],
    pages = Math.ceil(Math.max(a.length, b.length) / 6);
  if (st.offset >= pages) st.offset = 0;
  if (pages > 1) {
    const prev = button(controls, '‹', () => {
      st.offset--;
      st.selected = '';
      paint();
    });
    prev.disabled = !st.offset;
    prev.setAttribute('aria-label', '上一页');
    el(controls, 'small', st.offset + 1 + ' / ' + pages);
    const next = button(controls, '›', () => {
      st.offset++;
      st.selected = '';
      paint();
    });
    next.disabled = st.offset + 1 === pages;
    next.setAttribute('aria-label', '下一页');
  }
  return [a, b].map((rows) => rows.slice(st.offset * 6, st.offset * 6 + 6));
}
function symbolDetails(f) {
  detail(f.name, f.file + ':' + f.line);
  pane.dataset.symbol = f.key;
  inspectButton(f.file, f.line, f.key);
}
function bilateral() {
  const f = pickSymbol(addressable, '搜索调用方或被调方', init?.key);
  if (!f) return empty('没有匹配的已核验调用。');
  const a = callers.get(f.key) || [],
    b = byCaller.get(f.key) || [],
    incomingKeys = new Set(a.map((x) => x.caller)),
    outgoingKeys = new Set(b.map((x) => x.callee));
  const loop = returnPath(f.key),
    mutual = (k) => incomingKeys.has(k) && outgoingKeys.has(k);
  const order = (rows, key) => rows.slice().sort((x, y) => Number(mutual(y[key])) - Number(mutual(x[key])));
  const [left, right] = bothPages(order(a, 'caller'), order(b, 'callee'));
  labelsLR('谁调用它 · ' + a.length + ' 处', '它调用谁 · ' + b.length + ' 处');
  for (const isLeft of [true, false])
    sideNodes(isLeft ? left : right, isLeft, (e) => {
      const target = sym.get(isLeft ? e.caller : e.callee),
        back = mutual(target.key);
      return {
        name: target.name,
        caption: (back ? '↔ ' : '') + short(e.from) + ':' + (e.range[0] + 1),
        color: back ? amber : isLeft ? blue : teal,
        key: target.key,
        onPick: () => {
          detail(target.name, target.file + ':' + target.line);
          pane.dataset.symbol = target.key;
          para(nameOf(e.caller) + ' → ' + nameOf(e.callee));
          para(e.from + ':' + (e.range[0] + 1));
          inspectButton(e.from, e.range[0] + 1, e.caller);
          action('打开这条调用证据', () => exact(e), true);
          action('以此函数为中心', () => change(2, target.key));
          if (back) {
            el(pane, 'h3', '反方向调用位置');
            showSites((isLeft ? b : a).filter((t) => (isLeft ? t.callee : t.caller) === target.key));
          }
          linksTo(target);
        },
      };
    });
  middle(
    f.name,
    short(f.file) + ':' + f.line,
    incomingKeys.size + ' 个上游 · ' + outgoingKeys.size + ' 个下游',
    () => {
      symbolDetails(f);
      stat('调用它的位置', a.length);
      stat('它发出的调用', b.length);
      if (loop.length) {
        action(
          '查看这组互相调用的函数',
          () => {
            state[7].component = String(components().group.get(f.key).index);
            change(7, 'dag');
          },
          true,
        );
        el(pane, 'h3', '返回自身的最短路径 · ' + loop.length + ' 跳');
        showSites(loop);
      } else para('没有沿已核验调用回到此符号的路径。');
      linksTo(f);
    },
  ).dataset.symbol = f.key;
  if (loop.length) {
    const g = mark('back', '查看完整回路', () => {
      detail('闭合路径 · ' + loop.length + ' 跳', f.name);
      inspectButton(f.file, f.line, f.key);
      showSites(loop);
    });
    rect(g, 245, 546, 410, 38, '#fff0e1');
    txt(
      g,
      450,
      570,
      '↶ ' +
        cut(
          loop
            .map((e) => nameOf(e.caller).split('.').at(-1))
            .concat(f.name.split('.').at(-1))
            .join(' → '),
          45,
        ),
      amber,
      14,
      'middle',
      650,
    );
  }
  pickDefault('source');
  legend([blue, '调用方'], [teal, '被调方'], [amber, '直接双向或回路'], '按符号身份衔接 · 点击任一跳查原始位置');
}
function dag() {
  tag.textContent = '按函数分组 · ' + scope;
  const { all } = components(),
    term = search('搜索环内函数或文件');
  const st = state[7];
  const rows = all.filter((c) =>
    term
      ? c.members.some((k) => (nameOf(k) + ' ' + sym.get(k)?.file).toLowerCase().includes(term))
      : c.inside.length || String(c.index) === st.component,
  );
  if (!rows.length) return empty('没有匹配的循环调用；输入函数名也可以查看单个函数。');
  const caption = (c) => 'S' + c.index + ' · ' + c.members.length + ' 符号 · ' + nameOf(c.members[0]);
  const id = subselect(
      'component',
      rows.map((c) => [String(c.index), caption(c)]),
      '缩点分量',
    ),
    c = rows.find((x) => String(x.index) === id);
  const sorted = (links) => [...links].sort((a, b) => b[1].length - a[1].length);
  const [a, b] = bothPages(sorted(c.ins), sorted(c.outs));
  labelsLR('上游分量 · ' + c.ins.size, '下游分量 · ' + c.outs.size);
  for (const left of [true, false])
    sideNodes(left ? a : b, left, ([v, sites]) => ({
      name: caption(v),
      caption: sites.length + ' 个调用位置',
      color: left ? blue : teal,
      onPick: () => {
        detail(caption(v), left ? '调用当前分量' : '当前分量调用它');
        action(
          '切换到这个分量',
          () => {
            st.query = '';
            st.component = String(v.index);
            reset();
          },
          true,
        );
        showSites(sites);
      },
    }));
  middle(
    'S' + id + ' · ' + c.members.length + ' 符号',
    c.inside.length + ' 处内部调用',
    c.members.length > 1 ? '互相可达' : c.inside.length ? '自调用' : '单点',
    () => {
      detail('缩点 S' + id, '每个方块代表一组能沿调用互相到达的函数。');
      stat('符号数', c.members.length);
      stat('内部调用位置', c.inside.length);
      const members = el(pane, 'details');
      el(members, 'summary', '全部成员 · 点选看回路');
      members.open = c.members.length <= 10;
      for (const key of c.members) {
        const f = sym.get(key);
        if (f) button(members, listName(f), () => change(2, key));
      }
      if (c.inside.length) {
        el(pane, 'h3', '内部调用');
        showSites(c.inside);
      }
    },
  );
  pickDefault('source');
  legend('按函数调用分组，不按文件分组。每页两侧各显示最多 6 组。');
}
function sccView() {
  const mode = select(
    [
      ['calls', '文件之间互相调用'],
      ['all', '文件之间互相依赖'],
      ['pairs', '直接双向文件对'],
      ['dag', '把互相调用的函数合成一组'],
    ],
    '环组口径',
  );
  if (mode === 'dag') return dag();
  if (!r) return empty('需要已核验的调用关系。');
  if (mode === 'pairs') {
    const term = search('搜索文件对');
    const pairs = q.loops.pairs.filter((x) => (x.a + ' ' + x.b).toLowerCase().includes(term));
    if (!pairs.length) return empty('没有匹配的直接双向调用。');
    const rows = page(pairs, 7);
    begin(900, 560);
    txt(svg, 450, 35, '每个方向分别计数 · 共 ' + pairs.length + ' 对文件', ink, 16, 'middle', 650);
    rows.forEach((p, i) => {
      const y = 80 + i * 68;
      const g = mark(pair(p.a, p.b), p.a + ' ↔ ' + p.b, () => {
        detail('双向调用', p.a + ' ↔ ' + p.b);
        for (const [from, to] of [
          [p.a, p.b],
          [p.b, p.a],
        ]) {
          const a = callset.filter((e) => e.from === from && e.to === to);
          el(pane, 'h3', short(from) + ' → ' + short(to) + ' · ' + a.length);
          showSites(a);
        }
      });
      rect(g, 16, y - 26, 868, 54, '#edf5f7');
      txt(g, 30, y + 5, cut(short(p.a), 33), ink, 14);
      txt(g, 450, y - 3, p.ab + ' →', teal, 14, 'middle', 700);
      txt(g, 450, y + 15, '← ' + p.ba, amber, 14, 'middle', 700);
      txt(g, 868, y + 5, cut(short(p.b), 33), ink, 14, 'end');
    });
    pickDefault();
    legend('按文件聚合。两个方向可以来自不同函数。');
    return;
  }
  cycleMap(r.cycles[mode]);
}
function memberList(c) {
  const files = new Set(c.files);
  const internal = new Map();
  for (const e of state[active].choice === 'all' ? [...callset, ...refs] : callset)
    if (e.from !== e.to && files.has(e.from) && files.has(e.to)) {
      if (!internal.has(e.from)) internal.set(e.from, []);
      internal.get(e.from).push(e);
    }
  const members = () => {
    detail('环组成员', c.size + ' 个文件 · ' + c.internal + ' 对有向连接');
    action('返回闭合路径', paint);
    const filter = el(pane, 'input');
    filter.placeholder = '筛选成员文件';
    filter.setAttribute('aria-label', filter.placeholder);
    const box = el(pane, 'div');
    function draw() {
      box.replaceChildren();
      for (const file of c.files)
        if (file.toLowerCase().includes(filter.value.toLowerCase()))
          button(box, file, () => {
            detail(short(file), file);
            action('← 全部成员', members);
            el(pane, 'h3', '组内调出或引用');
            showSites(internal.get(file) || []);
          });
    }
    filter.oninput = draw;
    draw();
  };
  action('展开全部 ' + c.files.length + ' 个成员', members);
  if (c.steps.length > 10)
    action('按顺序看完整 ' + c.steps.length + ' 跳', () => {
      detail('完整闭合路径', c.steps.length + ' 跳');
      action('返回环图', paint);
      for (const step of c.steps)
        action(step.from + ' → ' + step.to, () => {
          detail(step.from, step.to);
          action('返回环图', paint);
          showSites(internal.get(step.from).filter((x) => x.to === step.to));
        });
    });
}
function effects() {
  if (!d.edges.length) return empty('当前范围没有已核验的调用记录，无法追踪函数间的影响。');
  const kind = subselect('kind', [['*', '全部效应'], ...effectKeys.map((k) => [k, effectName(k)])], '效应类型');
  const mode = subselect(
    'mode',
    [
      ['up', '追到直接来源'],
      ['reverse', '从源反查调用方'],
    ],
    '传播方向',
  );
  const filter = (x) => kind === '*' || x === kind;
  // Keep indirect matches first without scanning effects inside a sort comparator.
  const propagated = [], sources = [];
  for (const candidate of d.symbols) {
    const isSource = direct(candidate).some(filter);
    if (!isSource && mode === 'reverse') continue;
    if (indirect(candidate).some(filter)) propagated.push(candidate);
    else if (isSource) sources.push(candidate);
  }
  const f = pickSymbol(propagated.concat(sources), '搜索有此影响的函数');
  if (!f) return empty('没有匹配的效应记录。');
  const kinds = [...new Set(mode === 'reverse' ? direct(f) : [...indirect(f), ...direct(f)])].filter(filter);
  const k = subselect(
    'effect',
    kinds.map((x) => [x, effectName(x) + (direct(f).includes(x) ? ' · 直接' : ' · 间接')]),
    '当前追踪',
  );
  if (mode === 'reverse') return reverseEffects(f, k);
  const path = effectPath(f.key, k);
  if (!path) return empty('汇总中有这项影响，但当前范围的调用证据不足以还原完整路径。');
  const keys = [f.key, ...path.map((e) => e.callee)],
    shown = page(keys, 5),
    offset = state[9].offset;
  begin(900, 600);
  txt(
    svg,
    450,
    30,
    effectName(k) + ' · ' + (path.length ? '到直接来源的最短调用路径 ' + path.length + ' 跳' : '此处直接产生'),
    ink,
    18,
    'middle',
    650,
  );
  shown.forEach((id, i) => {
    const x = sym.get(id),
      idx = i + offset,
      y = 85 + 105 * i,
      last = idx === keys.length - 1;
    const g = mark(id, listName(x), () => {
      symbolDetails(x);
      stat('直接', direct(x).map(effectName).join('、') || '未观察到');
      stat('间接新增', indirect(x).map(effectName).join('、') || '未观察到');
      stat('未解析位置', fmt(x.unknownSites));
      if (path[idx]) action('查下一跳 · 第 ' + (path[idx].range[0] + 1) + ' 行', () => exact(path[idx]), true);
      if (idx) action('查看上一跳', () => exact(path[idx - 1]));
      if (last) {
        para('直接来源：' + effectName(k), 'noteBox');
        action('从这里反查调用方', () => {
          state[9].kind = k;
          state[9].effect = k;
          state[9].mode = 'reverse';
          change(9, id);
        });
      }
      linksTo(x);
    });
    rect(g, 195, y - 32, 510, 64, last ? '#fde5db' : '#fff2dc', 12);
    txt(g, 215, y - 5, cut(x.name, 46), ink, 15, 'start', 650);
    txt(g, 215, y + 17, cut(short(x.file), 36) + ':' + x.line, muted, 13);
    txt(g, 682, y + 5, last ? '直接源' : '间接', last ? '#a73a24' : '#976009', 14, 'end', 650);
    if (i < shown.length - 1) {
      line(387, y + 32, 387, y + 70, blue, 2);
      txt(svg, 387, y + 72, '▼', blue, 12, 'middle');
      txt(svg, 370, y + 57, '调用 :' + (path[idx].range[0] + 1), blue, 13, 'end');
      line(515, y + 33, 515, y + 72, amber, 2).setAttribute('stroke-dasharray', '4 4');
      txt(svg, 515, y + 43, '▲', amber, 12, 'middle');
      txt(svg, 532, y + 57, '效应向上', amber, 13);
    }
  });
  pickDefault();
  legend([blue, '调用向下'], [amber, '潜在效应向上'], '仅展示一条有调用证据的路径，不代表一定发生。');
}
function reverseEffects(f, k) {
  const { keys, depth, pathToSource } = upstream(f.key, k);
  const rows = page(keys, 6);
  begin(900, 600);
  txt(svg, 450, 38, effectName(k) + ' · ' + keys.length + ' 个函数可能通过调用到达这里', ink, 17, 'middle', 650);
  const source = mark(f.key, listName(f), () => {
    symbolDetails(f);
    stat('直接产生', effectName(k));
    stat('可能受影响的函数', keys.length);
    para('调用方自身也可能产生相同影响，这里不一定是唯一来源。');
    linksTo(f);
  });
  rect(source, 28, 246, 264, 100, '#fde5db');
  txt(source, 160, 285, cut(f.name, 26), ink, 15, 'middle', 650);
  txt(source, 160, 315, '直接来源 · ' + effectName(k), amber, 14, 'middle');
  rows.forEach((key, i) => {
    const v = sym.get(key),
      y = 300 + (i - (rows.length - 1) / 2) * 83;
    arrowRow(292, 295, 505, y, amber, true);
    const g = mark(key, listName(v), () => {
      const steps = pathToSource(key);
      symbolDetails(v);
      stat('到此源的调用跳数', steps.length);
      action('查看双向调用', () => change(2, key));
      el(pane, 'h3', '原始调用顺序 · 调用方到直接源');
      showSites(steps);
    });
    rect(g, 505, y - 31, 370, 62, '#fff2dc');
    txt(g, 520, y - 4, cut(v.name, 40), ink, 14, 'start', 650);
    txt(g, 520, y + 17, depth.get(key) + ' 跳 · ' + cut(short(v.file), 30) + ':' + v.line, muted, 12);
  });
  pickDefault(f.key);
  legend('虚线表示可能受影响，不代表直接调用。点右侧函数查看完整路径。');
}
function control() {
  const f = pickSymbol(d.flow.functions, '搜索函数或方法', init?.key);
  if (!f) return empty('没有匹配的执行路径。');
  const bodies = [f, ...(f.additionalBodies || [])];
  let body = f;
  if (bodies.length > 1) {
    const options = bodies.map((v, i) => [String(i), (v.role || '主体') + ' :' + v.bodyLine]);
    body = bodies[Number(subselect('body', options, '执行体'))];
  }
  const blocks = new Map(body.blocks.map((x) => [x.id, x]));
  if (!blocks.size) return empty('此执行体没有可分析块。');
  const st = state[8];
  if (st.currentBody !== body) {
    st.currentBody = body;
    st.block = undefined;
  }
  const id = blocks.has(st.block) ? st.block : body.blocks[0].id;
  const before = body.edges.filter((e) => e.to === id),
    after = body.edges.filter((e) => e.from === id);
  const [a, b] = bothPages(before, after);
  labelsLR('从哪里来 · ' + before.length, '接下来去哪 · ' + after.length);
  const title = (x) =>
    '#' +
    x.id +
    ' ' +
    ({
      entry: '入口',
      exit: '出口',
      return: '返回',
      branch: '分支',
      statement: '语句',
      loop: '循环',
      throw: '抛出',
    }[x.kind] || x.kind);
  function inspect(x) {
    detail(f.name + ' · #' + x.id, f.file + ':' + x.line);
    inspectButton(f.file, x.line, f.key);
    stat('块类型', x.kind);
    stat('入口可达', x.reachable === false ? '否' : '是');
    para('定义：' + (x.defs || []).join('、'));
    para('使用：' + (x.uses || []).join('、'));
    if (x.id !== id)
      action(
        '展开此块',
        () => {
          st.block = x.id;
          reset();
        },
        true,
      );
    if (body === f) action('完整流程与切片', () => evidence(() => locate(f.key, x.id)));
    else action('查看执行体列表', () => symbol(f.key));
  }
  for (const left of [true, false])
    sideNodes(left ? a : b, left, (e) => {
      const x = blocks.get(left ? e.from : e.to);
      return {
        name: x ? title(x) : '未知目标',
        caption: e.kind + (x ? ' · L' + x.line : ''),
        color: left ? blue : teal,
        onPick: () => (x ? inspect(x) : detail('未知控制目标', e.kind)),
      };
    });
  middle(title(blocks.get(id)), f.name, '共 ' + blocks.size + ' 块', () => inspect(blocks.get(id)));
  pickDefault('source');
  legend('只显示当前代码块的前后一步。点两侧继续展开，详情中可查看完整流程。');
}
function stateGraph() {
  const x = pickSymbol(states, '搜索状态字段或属性');
  if (!x) return empty('没有匹配的已核验读写记录。');
  const [a, b] = bothPages(x.writes, x.reads);
  labelsLR('写入位置 · ' + x.writes.length, '读取位置 · ' + x.reads.length);
  for (const left of [true, false])
    sideNodes(left ? a : b, left, (e) => ({
      name: short(e.file),
      caption: (left ? '写入' : '读取') + ' · L' + e.line,
      color: left ? blue : teal,
      onPick: () => {
        detail(x.name, e.file + ':' + e.line);
        inspectButton(e.file, e.line);
        para((left ? '写入' : '读取') + ' → ' + x.file + ':' + x.line);
        action('打开精确读写证据', () => evidence(() => jump(6, 5, '', { edge: e })), true);
      },
    }));
  middle(x.name, short(x.file) + ':' + x.line, x.scipKind || x.kind, () => {
    detail(x.name, x.file + ':' + x.line);
    inspectButton(x.file, x.line);
    stat('写入位置', x.writes.length);
    stat('读取位置', x.reads.length);
    para('按同一处声明汇总，无法据此判断是否为同一对象或谁先读写。');
  });
  pickDefault('source');
  legend([blue, '写入 → 状态'], [teal, '状态 → 读取'], '箭头为读写方向，不是函数调用');
}
`;
