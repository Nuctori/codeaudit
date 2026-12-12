# CodeAudit Quality Lab

开发期门禁，不被 scanner、CLI 或运行时库加载。先用已有工具链构建 `dist`，运行此处脚本不会重建它。要求 Node、TypeScript、项目依赖和 .NET SDK 8+；不下载索引器，不执行样本代码。

```sh
node scripts/lab/quality.cjs
node scripts/lab/quality.cjs --strict
```

每次 stdout 只返回一个 JSON 对象。`ok` 是回归与实验设施均正确，`admitted` 是满足严格留出条件。无参数仅在 `ok` 时退出 0。`--strict` 额外要求 `admitted`；没有真实样本时即使所有夹具通过也拒绝准入。任何 FP/FN、先验不变量违反、配置/依赖/哈希异常会使普通回归失败；用 `checks.filter(c => !c.ok)` 定位。严格目标是下界检查，不是统计置信度证明。

## 证据分层

- generated：六种语言，两颗固定种子，按图先生成真值、再生成程序与坐标；不从被测扫描器抽取标签。不同语言的程序共享相同模板，不能合并为独立样本。按开发、留出分开；两组都是公开合成样本。直接调用按调用方→被调用方唯一对计；另算包含 UTF-16 精确位置的调用点。比较显式 IO 和含传递的 IO；独立 Floyd–Warshall 互达性计算 SCC 与分量间最短效应链。TS、JS、TSX 再用 TypeScript TypeChecker 对生成程序做调用点对照。
- compiler：复用 `scripts/precision-check.cjs --json`。两组真实 SCIP 夹具分别对照 TypeScript 和 Roslyn；它们可能共用前端，不能证明所有运行时行为。
- manual：六种语言的显式字段读、写源码对照，含 Go 指针接收者。静态状态位置并不证明同一实例。
- 负例：无索引、索引过期、同位置冲突引用、仅传参或赋值的函数、重复文档、无版本证据、局部 ID 跨文件隔离、部分重叠调用坐标。变形：改名、CRLF 与非 ASCII 注释、声明顺序、文档排列、未索引同名文件。变异：七种评分端关系集破坏和十二次被分析输入程序变异（须只新增预期边且使效应传播）；不是对产品源码的 Mutation Score。
- real：只使用配置提供的独立人工审查结果，不从现有仓库自动生成伪真值。每个语言和类型在不同项目中分层累加。开发与留出不可共用项目名或相同字节文件，不允许重复 SHA-256。严格门槛须先完成文末双人签名审核，再按 `policy`，每语言×类型需要至少 3 个有正样本的真实留出项目、3,000 个真实正例；只考察 definition、directCall、directIO、stateRead、stateWrite。公开模板、编译器夹具和人工微样本不计入。独立性、标注质量与代表性仍须人工复核。

`metrics` 按来源、语言、类型和分组返回 `tp,fp,fn,precision,recall,f1,samples,coverage,abstained,abstention`；零分母为 null。`samples=TP+FN`。`coverage` 是标注正例中有匹配预测锚点的比例；`abstention` 是没有预测锚点的比例，不会把弃判从 FN 扣除。callSite 的锚点为调用者+精确区间，报错目标仍算有作答且同时产生 FP 与 FN。未提供独立位置的集合任务用完整标签作锚点，其覆盖率等于召回率；编译器对照出现遗漏时无法区分弃判与错判，覆盖率记 null。`fnr=FN/(TP+FN)`，含弃判。`negatives` 是明确标注的阴性候选数，不推测所有可能负例或直接拿预测集大小当分母。`negativeFp` 只统计阴性候选被错误预测的项，`tn=negatives-negativeFp`、`fpr=negativeFp/negatives`。不在阴性候选中的多余预测仍计入总 `fp` 并降低精确率、导致回归失败；不会污染该候选面板的 FPR。未提供阴性、分母为零时 `tn` 和 `fpr` 为 null。只在相同来源、语言、任务、拆分、代码来源和准入资格内按计数聚合，禁止平均各样本比率。内置直接 IO 和状态夹具明确列出阴性，其余内置任务不伪造 TN。

## 引入真实留出样本

设置 `CODEAUDIT_LAB_CONFIG` 为本地 UTF-8 JSON 的路径。以下模板的路径及哈希需要替换后才能使用。相对 `root` 从配置所在目录解析。仅复制指定并核验的文件至临时目录。仅当提供 `calls` 时必须给出可核验的 SCIP，其余任务可省略索引。不得提供命令、源码加载器或生成真值脚本。

```json
{
  "samples": [{
    "project": "stable-project-id",
    "language": "typescript",
    "split": "holdout",
    "family": "stable-upstream-id",
    "origin": "production",
    "reviewId": "<人工复核记录编号>",
    "negatives": {
      "calls": ["src/a.ts:5:log -> src/a.ts:1:start"],
      "io": ["src/a.ts:1:start"]
    },
    "root": "reviewed-project",
    "files": {"src/a.ts": "<SHA-256 lowercase hex>"},
    "index": {"path":"index.scip","sha256":"<sha256>","manifestSha256":"<sha256 of index.scip.sha256.json>"},
    "definitions": ["src/a.ts:1:start", "src/a.ts:5:log"],
    "calls": ["src/a.ts:1:start -> src/a.ts:5:log"],
    "io": ["src/a.ts:5:log"],
    "reads": [],
    "writes": []
  }]
}
```

每个数组均为该任务全量标注；省略表示不计量，空数组表示已确认没有该类正例。文件相对目录采用 `/`；标识 `文件:一基开始行:限定函数名`，不支持同文件同一行同名重载。`calls` 是样本内函数到函数直接边；`io` 为函数的直接 `io` 原子，不是全部副作用或传播结果。`reads/writes` 格式 `src/a.ts:3:Account.read @ self.total`。语言取 `typescript`、`javascript`、`tsx`、`python`、`go`、`csharp`，每份样本单语言、标准后缀。配置与源码不随结果上传；失败示例可能含文件路径和符号名，结果应按本地开发资料保管。

### 口径与复核

- `origin` 为单个样本的人工分类：`production / framework / generated / vendor / test / verification / tooling / legacy / unknown`。混合来源应拆开或归入 unknown。路径和头注释复用分析器来源分类；人工标为 production 却检测到明确非生产来源时拒绝。旧配置仍计量，但缺少人工分类不会自动提升到生产。非生产来源不计入业务准入样本或项目数，其回归错误仍然报错。
- `split` 允许 development、calibration、holdout。已用于调参的项目应标记为 calibration 或 development。只有显式 production + holdout + 非空 `reviewId` + 该任务至少一条明确阴性才有 `eligible:true`（旧配置统计口径，不等同于已双审；`reviewed:true` 才可通过严格门禁）。每个任务的 `negatives` 数组沿用对应正例键名和标签格式；不可重复、与正例重叠或脱离固定文件。例中只为 calls 和 io 提供阴性，其他任务只计量。一个阴性只证明分母非空，不证明 FPR 统计置信度。须独立审核候选范围、代表性和标注质量。
- `family` 默认项目编号。同一上游、分支或衍生项目使用同一编号，只计一个项目。项目和家族按 NFKC 与小写归一；拒绝跨集共用项目、家族、解析后的根目录、索引或去 BOM/统一换行后的相同源码。原始 SHA-256 重复仍拒绝。公开生成程序、状态夹具和编译器源码样本不得冒充真实留出。重命名、语义等价改写、时间上已参与开发的样本仍须人工排查；不同运行之间不保存项目历史，请在同一配置内列明各分组。
- `checks` 中 manifest 记录原始配置文件 SHA-256；按 `samples` 下标匹配 snapshot，逐项复核项目、家族、审查编号、文件及原始/归一化哈希、检测来源、索引及清单哈希。`truthSha256` 对固定顺序 definitions/calls/io/reads/writes 中实际提供的 `{key,positive,negative}` 数组做紧凑 JSON UTF-8 SHA-256，保留输入标签顺序。truth 检查分别列明计数、错误与阴性命中示例。输出不回显源码、绝对根路径或全部标签。

### 独立人工留出：离线盲审与双签

以下仅说明协议，不随仓库提供真实样本、审阅意见或私钥。协调人和两名审阅人须分别保管私有材料，全部留在可信本地目录。脚本不导入被测扫描器来选候选、不读取预测来预填答案。严禁把开发、校准项目重新命名成未见过的留出项目。

1. 协调人先固定独立来源、任务和两个审阅人的 **Ed25519 SPKI 公钥 PEM**，置于私有配置顶层 `trustedReviewers` 二元素数组。配置沿用上面的 `samples`，每个 `split:holdout` 且 `origin:production` 的样本保留 project、family、root、language、files、可选 index，并设置 `tasks`，取 `definitions`, `calls`, `io`, `reads`, `writes` 的非空子集。`calls` 必须带固定索引。无需预填答案；若沿用旧正负面板，则双审还须逐项与它们相符。所有其他样本仍须能按原格式计量。
2. `node scripts/lab/holdout.cjs export private.json blind.json`。盲包只列顺序别名、语言、行数、空面板和整体配置承诺。文件别名按样本内相对路径 JS 默认字典序，从 `f1` 开始；样本别名仅按上述生产留出顺序从 `s1` 开始。协调人在隔离环境为两人分别提供 **同一份只读源码的别名映射**，不要提供扫描输出、旧标签或另一人意见。盲包不会复制源码、私有路径、项目名或预测。候选是整份冻结样本中的文件与任务，而非只从工具已识别的符号中选取。
3. 审阅人逐人填写各自面板：`positive` 为穷尽的正例数组（可明确为空），`negative` 为明确核验的非空阴性候选数组，拒绝 null、重复、冲突、越界、缺失任务。标识规则沿用上文，但路径改为 `f1` 等别名，如 `f1:12:Type.Run -> f2:8:Type.Read`。`node scripts/lab/holdout.cjs sign filled.json private-key.pem signed.json`。私钥只由审阅人在本机使用；填好的文件与签名包可能包含私有符号名，禁止公开或入库。输出只新建，不覆盖。
4. `node scripts/lab/holdout.cjs verify private.json signed-a.json signed-b.json`。仅在两个不同预授权公钥的签名有效、配置承诺与文件指纹一致、两人全部正负面板集合完全相同时返回 0；分歧必须人工复核并重新签名，不能自动取交集或任选一人。verify 不是质量准入，不判断程序集可用性、来源独立性或预测正确性。配置、源码或索引变化后须重新导出与审核。
5. 设置 `CODEAUDIT_LAB_CONFIG`、`CODEAUDIT_LAB_REVIEW_A`、`CODEAUDIT_LAB_REVIEW_B` 分别指向固定私有配置和两份签名包，再运行 `node scripts/lab/quality.cjs --strict`。质量门禁在计分前重新核验签名与材料，沿用分组、来源、泄漏及阈值检查。仅有旧 `reviewId` 时保留旧计量，不可准入。双签模式不输出真实文件路径、标签差异或项目标识；缺一份、分歧或材料漂移均不准入。两名签名人是基于受信任配置的两把独立密钥，不证明实际身份、无串通、标注正确性或样本代表性；公钥列表及材料来源仍须由人独立管控。
