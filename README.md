# codeaudit

离线审查工具，将**语法事实、索引确认的静态调用、Git 共同演化**分开呈现。默认分析不会执行目标仓库，不启动编译器、构建进程或语言服务器。无需账号、网络或 AI 服务。

## 离线工作台与外部分析接口

安装依赖并构建后，`codeaudit` 可替换为 `node dist/cli.js`。输出请选尚不存在的路径。打开 HTML 不需要服务器、模型或密钥。

```sh
codeaudit study . --json facts.json --html facts.html
codeaudit study . --limit 100 --include-source --include-diff --json local.json --html local.html
codeaudit query overview --snapshot local.json
codeaudit query symbol --snapshot local.json --scope business --limit 10 --max-bytes 8192
codeaudit knowledge gaps --snapshot local.json --limit 10
codeaudit visualize --snapshot local.json --html local-copy.html
```

默认不附源码和 Git 补丁。**两个 include 选项分别授权将源码和历史内容写入所有指定产物，可能含秘密和已删除的文本。** 从已有快照重绘或导入知识会保留已有私有包；筛选视图不是脱敏。源码与扫描时的内容戳必须一致，按内容去重，最多 20,000 个文件、单个 2 MiB、合计 32 MiB。历史为真实首父文件差异，优先收录有函数变化的文件，最多尝试 128 份、单份 512 KiB、合计 12 MiB；不为根提交伪造父版本。没打包不等于没变化。工作台可从函数、关系位置、历史点打开检查器。代码页是当前工作区快照，变更页是对应提交的文件补丁，两者不一定相同。

默认开发全仓。左上角可切换业务、验证与测试、工具、独立发布，按范围内的边重算关系和效应。旧发布输入缺失符号时只展示文件图，不借用开发符号。发布语法度量可能包含未激活分支；发布图没有独立记录的控制流、状态访问及函数历史不补算。原始记录、调查问答和目录全景保留原来的专用范围，只从全仓进入。没有可核验索引时可以看语法和历史，不推测调用关系。

`query` 支持 `overview modules entrypoints symbol callers callees dependencies cycles effects state impact complexity history diff source`。`--id` 使用完整符号键，`--path` 使用项目相对路径，`diff` 要求 `--commit` 完整提交号，`source` 需要 `--path`。`--scope total|business|verification|editor|runtime`，`--include-evidence` 获取额外位置，`--limit` 默认 50，`--max-bytes` 默认 65536（128 至 1048576）。同一快照、范围和过滤条件下用 `nextCursor` 作为下次 `--cursor`，直到 null。JSON 错误返回非零退出码，不会为查询访问未打包的本地源码。

可选：[初始化 Skill](skills/codeaudit-init/SKILL.md) · [注解协议](schemas/knowledge.schema.json) · [审计质量说明](AUDIT-QUALITY.md)。导入和校验对人类与外部 Agent 使用同一协议。笔记是外部说明，不产生新调用边，也不能覆盖度量。

## C#：可选的本地 Roslyn 方法索引

语法扫描先保留原来能正常解析的语法树，在 C# 语法出错或发现扩展块候选时用 ABI 15 语法对同一原文重试；两次失败仍报告异常。此过程不需要 .NET。跨文件调用仍只消费 SCIP，不按名称猜测。

需要直接方法调用时，先完成 npm ci 和 npm run build，再使用本机 .NET SDK 8+ 对单一编译单元或显式程序集图生成索引（较新 C# 需要匹配的 SDK）：

~~~sh
node scripts/roslyn/index.cjs ./single-assembly ./methods.scip
node dist/cli.js study ./single-assembly --scip ./methods.scip --limit 0 --html ./methods.html
~~~

可选第三个参数为本地配置 JSON，例如 {"defines":["DEBUG"],"references":[]}；references 只接受可信本机 DLL 绝对路径。不会读取目标工程、还原其包、加载其生成器或执行其代码。显式运行本工具时，仅在临时目录编译索引器自身。默认引用当前运行时 DLL，非完整 MSBuild 语义；多工程可通过 assemblies 显式指定归属，按需提供预处理符号和引用。查看 stderr 中的错误文件数。索引目标是源内方法、显式构造与局部函数，不替代通用索引的全部实体关系，不支持动态、隐式构造或运行时分派。源码集合或内容改变会整体停用此索引；SDK、引用或预处理符号变化需主动重建。索引和同名哈希清单必须一起保留，输出目录需支持硬链接。使用其他提供器的索引不会自动修正其绑定错误。

### 多程序集、读写与来源口径

配置示例（路径相对同一个源码根，每个扫描到的 C# 文件只属于一个程序集）：

~~~json
{"defines":["DEBUG"],"assemblies":[{"name":"Core","files":["Core/A.cs"]},{"name":"App","files":["App/B.cs"],"projectReferences":["Core"]}]}
~~~

~~~sh
node scripts/roslyn/index.cjs ./snapshot ./assemblies.scip ./assemblies.json
node dist/cli.js study ./snapshot --scip ./assemblies.scip --roslyn-config ./assemblies.json --flow-cache ./trusted-cache --flow-files 3000 --flow-functions 30000 --flow-blocks 300000 --html result.html
~~~

--roslyn-config 只接收你信任的配置；复核配置原始字节和显式 DLL 内容，拒绝漂移。不执行 SDK 探测；生成时 SDK 版本不证明本机仍匹配。未传时仅展示生产器记录，不能证明当前依赖未变。程序集引用和实际观测跨程序集调用分别列出。编译器字段/属性读写保留 SCIP 来源，与语法状态候选分开；不推断对象别名。受限 C# 14 扩展块使用原文范围投影，检查接收者和成员边界，不证明全部 C# 语义。

来源根据路径和文件首部特征分成业务、框架、生成物、第三方、测试、验证、工具、历史和未分类，不替代人工标注。全局结构度数不随筛选重算，分层前沿独立计算；历史路径未必仍有源码。程序流只从分母中去除已证实无体的声明。--flow-offset 与 --flow-batch 按原始函数顺序选择批次；批次外和预算外保留为未知，不能对批次覆盖率直接求平均。缓存只用于可信本地目录，128 MiB 默认写入预算；校验和防损坏而非防恶意改写。大型单页使用内嵌 gzip，需支持 DecompressionStream 的现代浏览器，仍需一次性解压整个模型。

## 原生 CFG、候选派发与跨过程分析

~~~sh
node scripts/context/index.cjs ./snapshot ./units.json ./gaps.json --mode unity
# 先核对工程缺口。若需手工改写配置，另存并省略两处 --context，不冒充自动复核。
node scripts/context/index.cjs --verify ./snapshot ./units.json ./gaps.json
node scripts/roslyn/index.cjs ./snapshot ./calls.scip ./units.json --native --context ./gaps.json
node dist/cli.js study ./snapshot --scip ./calls.scip --roslyn-config ./units.json --native ./calls.scip.native.json --context ./gaps.json --conditional --inter-deep --flow-files 3000 --flow-functions 30000 --flow-blocks 300000 --html ./review.html
~~~

### 用独立发布输入复核架构

为发布配置准备独立源码目录（保留相同相对路径和原始字节，仅放实际纳入编译的文件），显式配置对应程序集、引用及条件符号，不能传 DEBUG、TOOLS。工具不执行目标工程，不替你求值 MSBuild 或证明最终二进制。先用同版生产器重新生成全仓与发布索引，旁路与旧版不兼容。输出路径应位于扫描目录外。

~~~sh
node scripts/roslyn/index.cjs ./snapshot ./full.scip ./dev.json --native
node scripts/roslyn/index.cjs ./release-input ./release.scip ./release.json --native
node dist/cli.js study ./snapshot --scip ./full.scip --native ./full.scip.native.json --roslyn-config ./dev.json --release-root ./release-input --release-scip ./release.scip --release-config ./release.json --limit 100 --html ./review.html
~~~

- `release` 是独立的发布配置静态代理。校验源码子集、SDK 记录、索引、引用及生产器。发布输入是否完整仍由调用方保证。未提供时不伪造发布结果，业务候选仅取两端均为 production 的开发图；没有业务文件则回到全仓。验证（含测试）及编辑器按来源投影、保留目标。`scopes.metrics` 按外部文件去重，`isolationFanIn` 仅指根目录 `isolated_verification/`，不等于所有验证和测试。排名在业务文件中按入度并列。非调用引用不进入方法扇入，候选派发也不建确定边。
- `quality.recovery` 按当前优先图的有向文件对恢复候选模块、调用和全关系强连通分量；同改只作对照。`quality.findings` 列出仍高出可比起点 5 点复杂度或 2 层嵌套、跨文件调用环组、至少 8 个方法且至少 2 个方法群、复杂度至少 15 且嵌套至少 3 层的记录。均为人工审查线索，不是评分。`quality.regress` 同时保留更小的变化，按开发快照路径与 Git 连续后缀对比，回退后的数值不再归给原提交。没有历史独立编译证据时，不把行的出现等同于环的引入。
- 共享实例状态和类内调用只给出单文件内聚代理，不补猜部分类型；整函数规范化指纹相同不证明语义相同。未观察到内部引用不是删除建议。工作台保留全仓口径。

- [工程提取](scripts/context/README.md)：仅静态解析支持的 csproj 和 Unity asmdef/asmref 子集；两个输出位于扫描根外。文件归属、循环或项目引用无法证明时只出缺口清单。不能替代 Unity、MSBuild 条件求值、NuGet 或源生成器。
- 索引器 --native 额外输出 Roslyn CFG 与当前程序集及显式直接源码引用内的虚方法/接口候选。study 仅从显式 --native 路径读取；须同时传同次索引、生成时使用的配置。核对源、程序集、索引、旁路、生产器版本，SDK 为生成记录。文件漂移或换版本请重新生成。哈希验证一致性，不证明发布者可信。
- --context 针对自动生成的配置和缺口报告。索引生成及 study 均复核工程和源码快照，任一漂移需重新提取、生成并核对。复核通过不代表缺口为零。
- --conditional 需显式提供 --scip、--native 和 --roslyn-config。仅对默认前端解析失败且 Roslyn 无语法错误的 C# 文件重试；以空格遮蔽条件指令和非活动区间，保留 UTF-16 坐标和换行。报告 conditional.files 列出按指定配置恢复的文件。其他文件不改写，Git 历史仍按原文分析。不同配置结论不得混用，缺少可信编译环境时不要指定该开关。
- 原生执行体包括方法、访问器、表达式属性、非 const 初始化器、局部函数与匿名函数；受父体诊断和预算影响，不与通用声明覆盖分母互换。
- 编译器图按独立执行体计，块号与通用语句图不共用；候选派发不增加 CALLS 或效应，未观测到实现不代表不存在。含错误诊断、超预算或不支持的执行体会被排除或截断；非完整异常展开、实例化分析或动态追踪。
- study 默认分别呈现属性初始化器和 get/set/init；效应摘要是整个声明的结果。部分 C# 条件写入由双语法核验，通用图不推断必然写入。原始 programFlow API 通过 accessors:true 选择多体。缓存 flow-v3 与旧缓存隔离。
- --inter 仅投影已核验并可匹配 CFG 的参数或返回值。Roslyn 的 C# 绑定支持简单命名、混合和可选实参，缺省值不建立调用方传参边，复杂表达式、动态调用和引用别名仍可能弃判；不添加调用。--inter-deep 扩大到 4096 文件、128 MiB、10 万站点、10 万关系和 4096 个切片种子；切片仍为有限上下文的可能依赖，不能据此证明堆别名或所有路径。
- [独立留出](scripts/lab/README.md)：使用 holdout.cjs export / sign / verify；两把预授权 Ed25519 公钥和一致标签才能计入严格准入。盲包不含源码，审核人须另外获准访问固定材料。没有独立标注时不得以校准结果代替。

## 研究入口 · codeaudit.study/1

建议先运行 npm ci、npm run build。所有报告都在本地生成；study 要求未使用的输出路径。默认窗口为 30 次，0 表示不读取 Git，最大 500。没有索引或 Git 也可以单独分析。研究入口是显式的多遍分析，不改变常规扫描启动成本。

~~~sh
node dist/cli.js study . --limit 30 --html study.html --json study.json
node dist/cli.js study scripts/precision-check/ts --scip scripts/precision-check/ts/index.scip --limit 0 --html example.html
npm run quality
npm run quality:strict
npm run bench -- --lines 10000 --samples 5
~~~

- **概览与证据**：库 API study(root,{scip,limit})。IR 实体和带位置、来源及确定性的关系可在 JSON 中复核。调用边、引用、读写和历史关联不混算。索引与图投影不一致时停止生成。仅支持单一索引，不能推断所有运行时派发。研究快照含路径、符号、状态名与提交号，不含源文件全文，仍应按内部数据管理。
- **架构**：文件、目录、类和符号投影；稀疏 DSM 单元可下钻到调用点。上游可达、调和中心性、类 WMC/CBO/RFC 仅为观测代理；目录与社区不一致不是缺陷。超过工作量上限的指标不可用。
- **程序流**：按函数分析有界语句级控制流、支配、活跃性、到达定义、常量与复制候选、控制和数据依赖及双向切片。含不透明结构时查看限制说明。非全路径、非跨过程指针分析，不证明运行时值或必然效应。
- **热点与演化**：将当前文件中有效函数最高复杂度和历史修改次数做二维非支配排序；另一演化字段 complexity 是文件内函数总复杂度。缺失不计零。历史同改的双向分母均排除批量提交，展示 Lift、PMI、Jaccard、分窗稳定性和衰减；只描述历史，不作预测。函数身份无法延续时停止追踪。变更页不包含提交主题。
- **质量门禁**：[独立实验室](scripts/lab/README.md) 依赖本地 .NET SDK 和 TypeScript。ok 是回归，admitted 才是准入。默认生成样本和受控对照不替代真实留出集。strict 缺证据时应失败，不能用普通回归通过替代。CI 运行回归和小规模稳定性基准；完整准入请另行提供评审样本。性能基线参见[基准说明](scripts/bench/README.md)。

## 选择入口

| 问题 | 命令（构建后也可用 node dist/cli.js 代替 codeaudit） | 证据边界 |
|---|---|---|
| 任意仓库里，哪些文件经常一起改？ | codeaudit evolution . --limit 100 --html evolution.html | 仅 Git，不需要解析器或索引。 |
| 有哪些定义、直接效应和复杂函数？ | codeaudit scan . --html local.html | Tree-sitter；不猜跨符号调用。 |
| 谁调用了谁？ | codeaudit scan . --scip index.scip --topology --html calls.html | 只接收来源和位置均核验的项目内调用。 |
| 最近几次提交改变了什么？ | codeaudit history . --limit 30 --html history.html | 语法快照与独立演化视图；不把现在的索引套用到过去。 |

### 文件演化（借鉴 CodeScene）

按第一父链选取 1–500 次相邻对比，默认 100；首个快照仅作基线，不含未提交内容。每个路径在一次对比中最多计一次，支持源码、文档、配置、自定义后缀和二进制文件。增删量缺失记为 —；换名按删除与新增计。趋势为最近半窗与最早半窗的次数差，奇数时跳过中间一次，少于两次不计算。

共同变化至少需要两次同改。超过 30 个路径的提交仍计入文件频率与增删量，但从配对及两个方向的分母同时排除。A → B = 同改次数 / A 的合格修改次数。只有一条有效证据时不作为关联展示；两条提示小样本。点击记录查看提交 SHA、日期与主题。不是执行依赖，不评价个人，也不把活跃度当作缺陷。路径和提交主题可能敏感，请在本地保管报告。

### SCIP 迁移（破坏性变更）

旧自研 Linker 及裸名、导入、继承、回调猜边已移除。通过官方 @scip-code/scip 与 @bufbuild/protobuf 读取二进制索引。每条边必须同时具备语法上的调用目标、同位置唯一引用、唯一声明与可核验文档。普通引用、传参、动态属性和歧义不会产生调用。缺编码时仅接受 UTF-8、16、32 三种列坐标换算一致的位置。索引应与扫描根对齐，单个文件上限 128 MiB。没有哪些边，不等于这些调用不存在。

索引含 Document.text 时逐文档比较；否则需要同一生成批次的 index.scip.sha256.json（版本 1、索引 SHA-256 和相对路径至文件 SHA-256 的映射）。下面只在**信任项目和索引器**时手动运行，辅助脚本会启动你明确指定的程序，校验生成前后源文件快照相同，要求全新输出路径。工具本身不下载或自动执行索引器。不要为旧索引事后补签。

~~~sh
node scripts/index-scip.cjs . index.scip scip-typescript index --output '{index}'
node dist/cli.js scan . --scip index.scip --json report.json --html report.html
~~~

Windows 的 .cmd 包装器可换成 node 加索引器 JS 入口的绝对路径；.NET 示例为 scip-dotnet index Project.csproj --output '{index}'。为便于离线验证，源码包内附带去掉本机根路径的两套小型真实索引。运行 node scripts/precision-check.cjs 对照 TypeScript 和 Roslyn。哈希清单提供版本匹配而非签名认证，必须信任提供者和工具链，无法保证运行时派发或构建配置不变。

库入口 scanProject(root,{scip:'index.scip'})。先读 stats.semantic.mode；syntax 没有调用图，stats.cycles 及请求的 topology 为 null，--gate 缺图拒绝放行。scip 只表示有可验证的索引文档；matched/documents 是索引文档匹配比例，不是仓库覆盖率。bound/verifiedCalls 是核验文档内项目调用绑定占比，分母含外部调用，不是准确率。chunk.scipEdges 保留目标、符号与 UTF-16 零基半开位置。旧 JSON 可回放但不升级为新证据。

## 安装

```bash
# 从源码
npm install
npm run build
node dist/cli.js --version

# 或全局安装（使用 bin: codeaudit）
npm install -g .
codeaudit --version
```

运行时要求 Node ≥ 18；开发（跑测试）需 Node ≥ 20。`--html` 报告的内嵌脚本需 ES2022 浏览器（Chrome 93+/Firefox 92+/Safari 15.4+，2021 年后版本）。

## 快速开始

```bash
codeaudit scan ./src --top 20                 # 无索引：局部效应和未知
codeaudit scan ./src --sources                # 效应源清单（chain=0 的直接副作用源头）
codeaudit scan . --scip index.scip --topology
codeaudit scan ./src --state                  # 状态耦合图（写方按读者数排序）
codeaudit scan ./src --strict                 # 存在 IMPURE 时 exit 1（CI 门禁）
codeaudit scan . --scip index.scip --changed lib/db.ts --gate
codeaudit scan ./src --html report.html       # 技术债 HTML 可视化（自包含单文件）
codeaudit scan ./src --json out.json          # 导出完整 JSON（供 recheck/compare 复用）
codeaudit recheck out.json --topology --html r.html  # 秒级重算，免重扫
```

## CLI 参考

图相关的选项要求有效索引；无索引时只有局部指标。

```
codeaudit scan [目录] [选项]
codeaudit recheck <json> [选项]     # 加载 --json 输出，重算全部视图（改工具后免重扫）
```

| 选项 | 说明 |
| --- | --- |
| `--format text\|json` | 输出格式（默认 text） |
| `--json [file]` | JSON 输出；带 file 写文件，无参输出 stdout |
| `--top N` | 治理清单只显示前 N 条 |
| `--topology` | 拓扑健康度：密度/环/深度/自环/纠缠环/桥/割点 + 解读 |
| `--sources` | 效应源清单：chain=0 IMPURE，按调用点数排序 |
| `--state` | 状态耦合图：写方按读者数排序 |
| `--dups` | 重复代码：同内容哈希多实例（复制粘贴） |
| `--test-coverage` | 测试盲区：未被 Tests/ 引用的生产 chunk，按调用者数排序 |
| `--dead` | 疑似死代码：零调用者（排除 Unity 生命周期/反射入口误报） |
| `--first-party` | 以上治理视图仅看第一方代码（排除 LocalPackages/Plugins/生成代码） |
| `--complexity` | 圈复杂度 top（重构复杂函数识别） |
| `--modules` | 模块级视图 |
| `--deps <file>` | 文件依赖：入/出边文件清单（拆分决策） |
| `--compare <before.json>` | 重构前后报告对比 |
| `--table-usage` | 效应表补表候选（missSlots top 15） |
| `--unknowns <file>` | 导出未解析符号清单（按影响面排序，含 id 锚点，供 AI 标注） |
| `--annotations <file>` | 回读标注 `[{id, verdict:"PURE" | "IMPURE"}]` |
| `--effect-table <json>` | 效应表注入 `{ 语言: { 表名: 值 } }`（不改库代码；读/校验失败 exit 2） |
| `--corpus <file>` | 标注语料（默认 `.codeaudit/corpus.json`），累积先验供 `suggested_prompt` |
| `--changed <files>` | 回归风险分析：改动文件（逗号分隔） |
| `--gate` | 与 `--changed` 联用：grade ≥ HIGH → exit 1（无效路径也不放行） |
| `--strict` | 存在 IMPURE chunk → exit 1 |
| `--html <file>` | 技术债 HTML 报告（健康度/拓扑/模块图与纠缠环/治理/复杂度/未知/效应源/证明完整度/测试盲区/重复/死代码/状态耦合） |
| `--no-cache` | 禁用增量缓存 |
| `-h, --help` / `-v, --version` | 帮助 / 版本 |

退出码：`0` 成功；`1` 门禁触发（`--strict`/`--gate`）；`2` 参数或文件错误。

## 库 API

```ts
import { scanProject, analyzeChange } from "codeaudit";

// 扫描（纯度判定 + 传染链）
const report = await scanProject("./src", { useCache: true });
for (const v of report.verdicts) {
  if (v.purity !== 0) console.log(v.chunk.name, v.chain, v.effects);
}

// diff 影响面：改动哪些文件，直接/传递影响哪些调用者
const impact = await analyzeChange("./src", ["lib/db.ts", "api/route.ts"]);
console.log(impact.summary); // { changedFiles, unmatchedFiles, changedChunks, affectedChunks, maxDepth }

// 效应表注入：扩展效应表不改库代码（键只增不删、数组并集）
const injected = await scanProject("./src", {
  effectOverrides: {
    csharp: { impureGlobals: { MySdk: "net" } },
    python: { frameworkIo: { client: ["post", "get"] } },
  },
});
```

导出函数：`scanProject` / `analyzeChange` / `changedImpact` / `riskOfChange` / `forwardClosure` / `gradeOf` / `gateExit` / `fitBaseRate` / `priorFor` / `emptyCorpus` / `updateCorpus` / `mergeCorpus` / `summarize` / `siteShapeInfo` / `isCorpus` / `graphMetrics` / `dependencySkeleton` / `bridgesOf` / `renderTechdebtHtml` / `proofCompleteness` / `annotationBudget` / `annotationCurve` / `influenceAnalysis` / `compareReports` / `applyEffectOverrides` / `validateEffectOverride` / `loadEffectOverrides` + `defaultPacks`，以及类型 `Verdict` / `Chunk` / `ScanReport` / `ScanStats` / `LangPack` / `Purity` / `EffectTables` / `CorpusFile` / `ChangeImpact` / `ChangeRisk` 等。

完整示例见 [examples/api-demo.js](examples/api-demo.js)（扫描 + 影响面 + 回归风险 + 证明完整度 + 拓扑）。

## 工作原理

工具的正确性归结为五条可检验的不变式（形式化与审计见 [docs/axioms.md](docs/axioms.md)）：

1. **边的守恒**：每个调用点恰好归属一个 chunk（含文件级伪 chunk `<module>`）。
2. **先凝聚，后计算**：一切传播都在 Tarjan SCC 凝聚后的 DAG 上进行，终止性由构造保证——相互递归、回调环不会让分析发散。
3. PURE / UNKNOWN / IMPURE 是已建模效应及已观测调用下的结果，不是对任意程序的纯度证明。
4. 内容哈希用于匹配语法块，不能代替索引中的符号身份。
5. **排序不混合量纲**：每个输出视图用单一量纲排序（治理=直接调用者数、复杂度=圈复杂度、效应源=调用点、未知=影响面），平手才用确定性 tiebreak。

### 输出解读

```
codeaudit 0.3.1 — 20 chunks, 7 files, unknown-rate 5.0%, cycles 1

IMPURE
  chain=   4  {io}       handle_request               api.py:5
  chain=   3  {io}       batch_create                 service.py:13
  ...
UNKNOWN (audit 假设为不纯)
  chain=   0?→-  {?}        engage                       worker.py:5
```

- **chain = 0**：直接效应源（调了 `sqlite3`、`fs.writeFileSync`、`console.log`……）。
- **chain = N**：距最近的效应源隔了 N 层调用。数值越大，副作用越隐蔽、越难 mock、重构越危险——排序越靠前。
- **chain 带 `?`**：结论依赖未解析符号，标注后可能翻案；`0?→4` 表示标注后最坏藏 4 层（audit 悲观值 → dev 乐观值区间），`-` 表示 dev 视为纯。JSON 对应字段 `chain` / `chainDev`。
- **effects**：传播后的真实效应集；`{?}` 表示只有未知来源。

### 回归风险（`--changed`）

基于现有关注点（纯度/链长/SCC/影响面/未知迷雾）的内生风险模型，零外部数据：

```
codeaudit scan src --changed src/engine/scan.ts
# 回归风险 4.0/100 [LOW]  （影响 0.08 纯度 1.00 环 0.00 深度 0.00 迷雾 0.16 状态 0.00）
#   改动 6 chunk / 受影响调用者 10 / L=1.00 C=0.04
#   ➜ 低风险（<15）可合入——非零风险，留意影响面内调用者
```

- **六因子**（全部从扫描推导）：`impact`（反向可达闭包 ∪ 状态读者占比）、`purity`（纯度退化）、`cycle`（SCC 环内修改）、`depth`（效应链深）、`fog`（影响面内 UNKNOWN 占比）、`state`（状态耦合读者占比）。
- **聚合**：`L = 1-(1-purity)(1-fog)(1-state)`，`C = 0.5·impact+0.3·cycle+0.2·depth`，`Risk = 100·L·C`。阈值按真实语料分布重标定：<15 LOW / <35 MEDIUM / <60 HIGH / ≥60 CRITICAL。路径不匹配 → `invalid`（不可评估，不静默放行）。
- **门禁**：`--gate` 下 `grade ≥ HIGH`（≥35）→ exit 1，CI 阻止高危改动合入；LOW/MEDIUM → 0；`invalid` → 1。

## 支持范围

Tree-sitter：Python、TypeScript、TSX、JavaScript、C#、Go。实际调用覆盖还取决于索引器能否给出匹配的定义和引用。没有语言包的仓库（例如 Lua）可以直接使用 evolution 查看文件演化，不能据此声称已解析函数或框架消息。
## 可选的外部标注回读

工具不内置 LLM（零密钥、零网络）。闭环三环：

1. **导出**：`--unknowns out.json` 按影响面排序导出未知符号清单——每条含内容寻址 `id`、`symbol`、`file/line`、影响面、调用点明细、形态与语料先验 `suggested_prompt`（「形态历史 ≈8 成被标 PURE (n=37)」——建议置信度，非判定）。
2. **回读**：`--annotations ann.json`（`[{id, verdict}]`，按 chunk.id 匹配；可选 `file` 字段做 `(file, id)` 实例锚定，防同内容跨文件误放行）——PURE 移除该 chunk 的 `?`（下游随之翻案），IMPURE 加直接 io 效应。`--corpus` 把标注幂等累积为语料先验。
3. **预算**：CLI 输出标注曲线——「标 0 条→428 (53.6%) | 标 102 条→306 | 标 204 条→204 (25.6%) | 标 408 条→0」，直接回答「标多少个到 X%」。

## 已知限制

无索引的语法模式只保留直接效应表与状态线索。属性读取不等于 getter 调用；传入回调不代表已执行；静态初始化、反射、消息分发、跨进程或跨语言调用可能未覆盖。局部结果不能作为全程序纯度证明。
## 离线项目体检与提交回放

### 全局架构与私有定义审查

普通报告不带定义。以下显式私有命令会将问题或改动符号的源码（可能含敏感数据、完整类体及注释）写入本地 HTML，**不要上传、提交或转发**。仅分析可信的本地仓库，输出到项目外的私有目录。

```bash
node dist/cli.js review /path/to/source --private-source --limit 120 --html /private/location/local-review.html
```

- 顶部首项是「频改且叠加」。同时具备反复内容修改和至少一项结构风险的符号排在前面。圈复杂度 >10、直接出边 ≥10（高入边仅在反复修改时计入）、共享状态写入、调用环、至少两次修改按独立线索计数；解析不完整的符号单列，不能当作已确认缺陷。下方全库卡的 >5 是更宽松的候选指标。
- 选择一级、二级、三级路径聚合或按服务型文件名分组。架构流向展示已解析的跨组调用量，矩阵按行调用列，双向关系并不必然是函数级循环。服务视角是静态代理，不推断部署、反射、网络或依赖注入。热点热力表和气泡图分别看多项占比和调用入边，点组或边核查两端。静态测试未触达不等于运行时缺少测试。
- 快照取当前工作目录的普通源码镜像，排除链接、构建和依赖目录；未保存文件不可见。按 AST 类型、行区间和内容哈希匹配方法与类，无法确认则不嵌入。文件有错误时即使局部定义可读，调用和性质仍需复核。当前目录之外的依赖不可见。
- 修改次数取独立的 Git HEAD 第一父链窗口（默认 30），只计同路径、唯一限定名、同类符号在相邻版本间归一化哈希的改变，排除新增、删除、未提交编辑和同文件其他方法变化。类的改动包含成员变动。改名、重载、解析失败会低估次数。普通 history 报告按快照同名序号匹配，重载换序可能误计；无 Git 对照显示为不可用。频繁修改本身不表示设计错误。

### 三种常规入口，同一个离线界面

```bash
npm ci
npm run build
node dist/cli.js scan src --no-cache --html current.html --json current.json
node dist/cli.js recheck current.json --html replay.html
node dist/cli.js history . --limit 30 --html history.html
```

前两条分析命令不要求 Git，单快照不推断历史变化。源码包没有 `.git`，回放时请将 `.` 改为实际仓库目录。报告先写入同目录的独占临时文件，再原子替换。浏览器打开后：

1. 在「全景地图」选目录 → 文件 → 函数、类或模块级符号，面包屑逐层返回。面积固定为历史窗口内该分组的峰值符号数，颜色使用当前图层与筛选的比例，灰色为无当前值。蓝框含内容或分析性质变化。目录即文件所在目录，不推断业务模块。
2. 「调用依赖」按调用方 → 被调用方展示选区内不同组之间的已解析调用，优先展示变化边，聚焦下拉框可缩小范围。点击边查看符号对及版本行号；单符号右栏可导航上下游。全库拓扑、地图与环证据仅折叠同文件同限定名的重载，跨文件同名调用保留。
3. 「性质分布」按当前符号计算纯度、效应、复杂度、测试可达、调用环和状态写入。点条形筛选，点标签 × 取消。搜索、下钻、仅变化和性质筛选在四视图、各提交共享；全库卡片和时间轴保留全局参照。
4. 「提交差异」查看所选范围发出的调用及符号变化。删除按父提交定位。按文件、限定名和同名序号匹配，内容用归一化哈希；仅行号移动不算内容变化。更名、移动或重载换序可能表现为增删。调用记录定位于包含调用的符号行区间，而非调用语句精确行号。
5. 点下方全库指标卡片，查看对应快照的统计依据、路径及行号。聚合数可能按组、符号或站点计数；无符号的跳过文件仅给出统计与限制。地图颜色不代表综合质量评分。


构建后在 Git 项目中执行 `node dist/cli.js history . --html CodeAudit.html --limit 30`（扫描其他项目时将 `.` 替换为目标路径）。直接用浏览器打开 HTML，无需服务器。报告包含提交标题、路径和符号，请按项目保密级别分享。

- 基于 HEAD 第一父链的 30 次变化和一个起始快照，不包含未提交修改。浅克隆按实际可用范围展示；合并提交按第一父差分。扫描子目录时仍保留仓库提交时间轴。
- 使用当前分析器读取历史普通源码文件，不运行旧代码。按根路径和提交 SHA 在 Git 目录的 `codeaudit/history/v9` 缓存，扫描语义改变时需更新缓存版本。大项目可先缩短 `--limit`，内存随窗口增长。
- 点时间柱切换提交，点卡片查看指标定义与走势。目录条可按总量、密度或规模排序。关注列表优先显示新增定位记录最多的文件。消失不等同于已修复：重命名、同名重载顺序和解析异常都会改变匹配。信号数按定位条目计数，未知调用按符号合并，因此不同于站点数。调用影响取改动文件在前后快照的反向调用闭包，非实际运行次数。
- 右上角深度报告仅展示最新快照。测试可达率是静态代理指标，不是运行时覆盖率。解析错误、过大文件、符号链接或不支持的语言可能使扫描不完整。

## 精度检查与解释边界

- 历史回放与私有定义审查默认为语法模式。有关调用、拓扑、传播的说明只适用于已索引快照或有旧图的历史 JSON；用户标注不能生成调用。
- 无已解析调用者只标为候选，不能据此删除代码。没有测试入口的扫描，CLI 和报告不显示 0% 或列出全部盲区。testCoverage API 请先看 status；partial 表示存在解析问题或未知站点，静态可达只代表当前调用图。
- --state 的 JSON 保留 stateCoupling 同名候选，同时新增 scopedStateCoupling 作为作用域可核对的子集；热点使用后者。实例槽位不保证是同一运行对象，参数和闭包写入仍保留效应。旧快照缺失作用域时请重新扫描。
- 未解析站点按来源证据区分标准库候选、外部包、项目、局部接收者、动态及未分类，来源不是目标类型的证明，不改变纯度。扫描事实缓存 v11，历史快照缓存 v9。
- 原误报样本独立验证：node scripts/precision-check.cjs dead53 <修复前的源码副本> <同一副本的索引路径>。检查 42 条编译器确认的边，独立于报告是否显示死代码。

## 开发

```bash
npm install
npm run build
npm test    # 888 个测试：单元 + 多语言 E2E + 合成大库 + 自扫描 + 交叉审计 + 范畴律对抗（十轮）
```

测试分五层：单元（tarjan/analyze/hash 契约）、多语言 E2E（pyshop/tsapp/jsapp）、边界 E2E（空目录/损毁文件/再导出环）、合成大库（300 文件 2400+ chunks，确定性验证）、交叉审计（随机图对照朴素参考实现 + 对抗性输入，32 维，见 [AUDIT.md](AUDIT.md)）。

## 文档

- [docs/axioms.md](docs/axioms.md) — 公理系统的充分性审计与健全性契约形式化
- [AUDIT.md](AUDIT.md) — 交叉审计报告
- [CHANGELOG.md](CHANGELOG.md) — 变更记录

## License

MITNC-1.0
