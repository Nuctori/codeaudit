/**
 * 核心数据模型 —— 五条设计公理的载体。
 *
 * 公理1（边的守恒）：每个调用点恰归属一个 chunk（含文件级伪 chunk）。
 * 公理2（先凝聚后计算）：一切传播在 SCC 凝聚后的 DAG 上进行。
 * 公理3（纯度三值，未知不猜）：PURE / UNKNOWN / IMPURE，audit 开关决定未知倒向。
 * 公理4（身份即内容）：chunk.id = hash(规范化源码文本)，搬家改名不漂移。
 * 公理5（排序不混合量纲）：报告排序只用字典序。
 */
import type { EffectTableUsage } from "./effectUsage";

/** 图中表示"存在未解析调用"的哨兵目标。 */
export const UNKNOWN_TARGET = "?";

export enum Purity {
	PURE = 0,
	UNKNOWN = 1,
	IMPURE = 2,
}

/** 链接完成后的图节点（不可变）。 */
/**
 * 效应原子集（A7：Σ 有限效应原子集，LangPack 表声明；`?` 是知识标记非效应）。
 * 判定安全序不变：任何效应（含 state）→ IMPURE。
 * io = 未细分（console/process/环境/子进程…）；net = 网络；fs = 文件系统；db = 数据库；
 * random = 随机/熵；clock = 时钟读取；state = 状态写（self.x=/global/nonlocal，用户需求 2026-08-11）。
 */
export type Effect = "io" | "net" | "fs" | "db" | "random" | "clock" | "state";

/**
 * PURE 判定的证明来源（证明义务台账；只对 PURE 有意义，非 PURE 恒 "static"）：
 * - "static"：链路无未知依赖，分析器机器证明（A6-inner 证书）
 * - "annotated"：标注生效且一致性验证通过（人工/AI 证明，scan.ts 打标）
 * - "derived"：因上游标注移除 `?` 而释放为 PURE（证明链依赖 annotated 上游，非独立证明）
 */
export type Provenance = "static" | "annotated" | "derived";
export interface ScipEdge {
 readonly target:string;
 readonly symbol:string;
 /** Exact zero-based, half-open UTF-16 callee identifier. */
 readonly range:readonly number[];
}
export interface SemanticStatus {
 mode:'syntax'|'scip'; tool?:string; documents:number; matched:number;
 stale:number; unverified:number; calls:number; verifiedCalls?:number; bound:number; warnings:string[];
}
export interface Chunk {
 readonly scipEdges?: readonly ScipEdge[];
	/** 内容寻址身份：规范化源码文本的哈希。公理4。 */
	readonly id: string;
	/** 图内唯一键：file::id（同文件重复内容时追加 #n）。 */
	readonly key: string;
	/** 展示名，文件内限定名，如 "Svc.save"、"handle"。 */
	readonly name: string;
	readonly file: string;
	readonly line: number;
	readonly endLine: number;
	/** 最大嵌套深度（空函数 = 0）。 */
	readonly nesting: number;
	/** 圈复杂度（迭代44-r4：MCCabe 近似——控制流分支 + 1 基准；重构复杂函数识别）。
	 *  类 chunk 的值为 Σ 方法复杂度（尺寸代理，非函数级语义——聚合消费排除 kind=class）。 */
	readonly complexity?: number;
	/** chunk 类别（class/function/module——迭代44-r4：--complexity 排除类级噪音）。 */
	readonly kind?: "class" | "function" | "module";
	/** 自身直接效应（Effect 原子集）；空集 = 无直接效应。 */
	readonly direct: ReadonlySet<Effect>;
	/** 已解析 callee 的 key 集合；含 UNKNOWN_TARGET 表示存在未解析调用。 */
	readonly calls: ReadonlySet<string>;
	/** 未解析调用点数（calls 中 `?` 是集合去重后的单哨兵；此处保留多重性，标注需全部确证）。 */
	readonly unknownSites: number;
	/** 未解析调用点的站点明细（标注语料：attr/obj + 接收者根类别）。 */
	readonly unknownCalls: ReadonlyArray<{
		readonly attr: string;
		readonly origin?: 'standard'|'external'|'project'|'dynamic'|'local'|'unclassified';
		readonly obj: string | null;
		readonly root: string;
	}>;
	/** 文件解析失败（tree-sitter 错误恢复可能吞边）——内容不可信，PURE 标注被拒、不计入语料（迭代4 F1）。 */
	readonly parseError?: boolean;
	/** 直接抛出的异常类型（raise ValueError / throw new Error() → "ValueError"/"Error"；裸 raise/throw → "*"）。 */
	readonly thrownTypes: readonly string[];
	/** 捕获的异常类型（catch {} / except X → "*"/类型名）。 */
	readonly catches: readonly string[];
	/** 状态写位置（self.x / user.status / global 名）；非空 → state 效应。 */
	readonly stateWrites: readonly string[];
	readonly stateScopes?: Readonly<Record<string,import('./stateScope').StateScope>>;
	/** 读侧状态位置（self.x / user.status / ⊤）——stateDeps 传播原料（迭代8 视角2）。 */
	readonly stateReads: readonly string[];
}

export interface Verdict {
	readonly chunk: Chunk;
	readonly purity: Purity;
	/** 传播后的真实效应集（不含 "?"）。 */
	readonly effects: ReadonlySet<string>;
	/**
	 * 到效应源的最短距离；Infinity = 纯。
	 * audit 模式下的悲观值（未知视为不纯时算得）。
	 */
	readonly chain: number;
	/** 链区间上界：dev（乐观）模式链（未知视为纯时算得）。区间 [chain, chainDev] 即未知翻案后的可能范围。 */
	readonly chainDev: number;
	/** 到效应源的最短路径（chunk key 数组，源在前；PURE 为空；audit 模式）——可解释性（用户需求 2026-08-11）。 */
	readonly chainPath: readonly string[];
	/** 本 chunk 或其调用链可能抛出的异常类型（保守传播，含自身直接抛的；盲区1）。 */
	readonly throwsTypes: readonly string[];
	/** 读且被项目内其他 chunk 写的状态位置（纯元数据；不进 purity/effects/chain，公理3；盲区3）。 */
	readonly stateDeps: readonly string[];
	/**
	 * chain 是否确定：dev（乐观）与 audit（悲观）两遍结果一致时为 true。
	 * false 表示结论依赖未知符号，需要标注。
	 */
	readonly chainCertain: boolean;
	/** PURE 判定的证明来源（见 Provenance；非 PURE 恒 "static"，无意义）。 */
	readonly provenance: Provenance;
}

export interface ScanStats {
 readonly semantic?: SemanticStatus;
	readonly files: number;
	/** 因大小超限/读取失败而跳过的文件数（用户知情，防静默欠报）。 */
	readonly skippedFiles: number;
	readonly parseErrors: number;
	readonly chunks: number;
	readonly pure: number;
	readonly impure: number;
	readonly unknown: number;
	/** 被拒标注（迭代21 数学解 A）：PURE 标注但 analyze 后判定非 PURE（未生效/矛盾）——逐实例报告防静默。 */
	readonly annotationRejected: readonly {
		id: string;
		file: string;
		reason: string;
	}[];
	/** 未匹配标注（迭代44-r3 标注运营痛点1）：id 在 chunks 中无对应（内容已变/工具修复后 chunk
	 *  消失/拼写错误）——此前静默忽略，标注者不知道白做了。 */
	readonly annotationUnmatched: readonly {
		id: string;
		file?: string;
	}[];
	/** IMPURE 标注生效数（迭代44-r3 台账痛点）：标注 IMPURE 且 chunk 原本无 io → 加 io 生效。
	 *  此前台账只数 PURE（annotated）——IMPURE 标注的判定变化不可见。 */
	readonly impureApplied: number;
	/** 效应表使用率（迭代21 数学解 B——additive，旧消费者忽略）。 */
	readonly effectTableUsage?: readonly EffectTableUsage[];
	/** chain 不确定的 chunk 占比（0..1），工具对代码库的"无知程度"。 */
	readonly unknownRate: number;
	/** 强连通分量中大小 > 1 的个数（调用环数）。 */
	readonly cycles: number | null;
	readonly cachedFiles: number;
	/** 扫描开始时间（ISO；报告头部元数据用——分辨多份报告哪次扫描）。 */
	readonly scannedAt: string;
	/** 指向图中不存在目标的陈旧调用数（缓存漂移可致；>0 时图不完整）。 */
	readonly staleEdges: number;
	/** 传播不变量违规数（边单调性 purity(caller)≥purity(callee)、链三角）；0 = 不变量全部成立。 */
	readonly invariantViolations: number;
	/** 证明台账（PURE 判定来源）：annotated = 标注生效且判 PURE；derived = 因上游标注释放；
	 *  static 可推导 = pure − annotated − derived（机器证明，A6-inner）。 */
	readonly provenance: { readonly annotated: number; readonly derived: number };
}

export interface ScanReport {
	readonly root: string;
	readonly mode: "audit" | "dev";
	readonly verdicts: Verdict[];
	readonly stats: ScanStats;
}
