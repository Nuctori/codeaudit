# 性能与确定性门禁

需要已有的 `dist`、项目运行时依赖和 Git。只运行本机生成的 TypeScript、SCIP 和 Git 夹具，无目标仓库参数，不编译、下载或执行目标项目。每次使用系统临时目录；成功和失败后均清理。stdout 是一份 JSON。

```sh
node scripts/bench/run.cjs
node scripts/bench/run.cjs --lines 10000 --nodes 10000 --samples 5 > baseline.json
node scripts/bench/run.cjs --lines 10000 --nodes 10000 --samples 5 --baseline baseline.json --tolerance 0.25
```

- 默认 1,000 行（每文件至多 100 行），独立的 10,000 节点图，3 次采样。`--lines` 范围 10–1,000,000，`--nodes` 范围 3–1,000,000，`--samples` 范围 2–100。上限是输入约束，不代表已验证容量；大规模请逐级增加并预留内存。当前 API 对超大 SCIP 文件等仍有独立上限。
- `timings` 含每次原始毫秒与最近秩 P50/P95；少于 20 次时 P95 为样本最大值，适合冒烟检查而非严肃的尾延迟推断。冷=新的工具缓存，热=缓存全命中，增量=只改一个文件；不清 OS 缓存，不含进程启动和造数据。检查热与冷判定相同、增量和禁用缓存全扫相同、编辑确实改变结果。`scipDecode` 为独立解码，`scipScan` 是包含解码及绑定在内的扫描，不要把二者相加。`graph` 为已绑定调用图，`largeGraph` 为独立双邻边环图；`git` 为临时仓库四次首父对比及演化分析；`html` 为单帧 dashboard 构造，另记 UTF-8 字节数。
- `memory.peakRssBytes` 为 Node 进程全程 `resourceUsage().maxRSS * 1024`，包含解析器、造数据、测量和各阶段开销，不含 Git 子进程；`endHeapBytes` 为末尾堆占用。没有测量浏览器渲染、外部索引器耗时或真实项目精度。合成 SCIP 按固定规则生成，不是独立精度真值。
- 基线为相同 `lines/nodes/samples` 的成功报告，检查各项 P50/P95、HTML 字节和峰值 RSS；默认允许增长 25%，结果指纹必须一致。跨平台、不同构建或报告模板变动时先复核指纹差异，再考虑换基线。可只指定某些指标的绝对上限，如 `{"limits":{"timings.warm.p95Ms":800,"html.bytes":4000000}}`，此时不附加容差。无基线时仍验证重复性和工作量不变量，但不声称性能达标。
- 退出码 0 表示通过，1 表示超过预算、指纹不一致或工作量不满足，2 表示参数、基线或运行错误。不要把失败输出录入新基线。
