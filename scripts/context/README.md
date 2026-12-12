# 静态编译上下文（仅本地）

需已安装依赖并编译 CodeAudit 本身。**不**执行目标工程，不还原 NuGet，不加载项目脚本、插件、分析器或生成器，不访问网络。只用 `discoverFiles` 返回的候选；源码范围与 `scripts/roslyn/index.cjs` 一致（`.cs`、≤10 MiB、过滤相同目录）。

```sh
node scripts/context/index.cjs ./snapshot ./context.json ./context-gaps.json --mode csproj
node scripts/context/index.cjs --verify ./snapshot ./context.json ./context-gaps.json
node scripts/roslyn/index.cjs ./snapshot ./result.scip ./context.json
node dist/cli.js study ./snapshot --scip ./result.scip --roslyn-config ./context.json --limit 0 --html ./report.html
```

两个输出都须为根目录外的未使用 `.json` 文件，父目录需已存在并支持硬链接。混合项目需传 `--mode csproj` 或 `--mode unity`，否则自动选择。成功生成候选配置退出 0；无法唯一、安全地分配所有文件时只发布缺口报告，退出 1；用法或发布错误退出 2。报告含 `sourceFingerprint`、`projectFingerprint`（按相对路径排序的 SHA-256 映射摘要）、`metadataFiles`、`configSha256`、`assemblies`、`gaps`、`limits`。生成时前后核对输入，后续改动仍须重新提取、复核和索引。路径和名称可能敏感，配置含本地 DLL 绝对路径，请保留在本机。

`--verify` 只读重采样，要求显式指定原始配置和配套缺口报告（本地普通文件，各 ≤16 MiB）。按照上次选择的模式重新扫描并生成投影，不从外部配置或报告读取任何依赖路径。复核有效源码集合和内容、工程及已选 DLL 指纹、程序集、缺口以及两个生成物的原始字节；重排 JSON、手工修改配置也会拒绝。发现漂移或读取失败退出 1，参数用法错误退出 2；成功退出 0，仅打印不含文件路径的计数和指纹。要复核，请保留原始生成物；手工补充环境配置属于另一份证据，不能沿用此证明。验证只覆盖采样时刻，不锁定后续构建输入；完整替换一组自洽的配置、报告和工程并不构成身份认证。

- SDK 工程按项目目录递归纳入源码。支持显式 `Compile Include/Remove`（字面路径、`*.cs`、`**/*.cs`、分号列表），`EnableDefaultCompileItems/EnableDefaultItems`、`AssemblyName`、字面 `DefineConstants`、直接 `ProjectReference`、根内普通 DLL `HintPath`。传统非 SDK 工程需明确列出源码。条件所有权、实体声明、未支持的通配符、重复归属、缺少项目引用、环和未归属源码阻断。仅有 Remove 而没有其他工程接管的文件须先在受控源码副本中剔除；不会将其补入假程序集。
- Unity 以最近的 `.asmdef` 或 `.asmref` 为边界，支持名称和 `.asmdef.meta` 的 GUID，预编译 DLL 仅按扫描树内唯一文件名匹配。不会创建猜测的默认程序集、推断平台符号或自动加载 UnityEngine。未提供的程序集依赖需先补全副本。平台、版本和导入规则不作求值。
- 不执行完整 MSBuild 或 Unity 编译模型。`ok=true` 只说明当前支持的投影生成成功，不表示 SDK、条件编译、目标框架、包或自定义构建规则与真实构建等价。先人工检查缺口，再显式运行索引器。仅在用户信任的本地固定副本中运行；严禁将未复核生成物当严格精度真值。
