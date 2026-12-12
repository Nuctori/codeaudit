import {
	mkdirSync,
	readdirSync,
	readFileSync,
	renameSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { join, relative, normalize, extname, sep } from "node:path";
import type Parser from "web-tree-sitter";
import type { LangPack, RawFileFacts, TreeSitterLanguage } from "../lang/pack";
import { validatePackConsistency } from "../lang/pack";
import {
	applyEffectOverrides,
	validateEffectOverride,
} from "../lang/effectOverride";
import { Extractor } from "../lang/extractor";
import { syntaxChunks } from './syntax';
import { bindings } from '../scip/bindings';
import { analyze } from "../core/analyze";
import { compareCodepoints } from "../core/determinism";
import {
	Purity,
	type ScanReport,
	UNKNOWN_TARGET,
	type Effect,
} from "../core/types";

const SKIP_DIRS = new Set([
	"node_modules",
	".git",
	"dist",
	"build",
	"out",
	".venv",
	"venv",
	"__pycache__",
	".mypy_cache",
	".pytest_cache",
	"vendor",
	"target",
	".next",
	".nuxt",
	"coverage",
	".codeaudit",
	// Unity 工程再生成目录（项目 .gitignore 同款语义——Library 包缓存/Logs 日志/Temp 临时
	// 产物/HybridCLRData 生成数据/UserSettings 编辑器配置：非源码，扫入会污染模块 top-N）
	"Library",
	"Logs",
	"Temp",
	"HybridCLRData",
	"UserSettings",
	"obj",
	"bin",
]);

export interface ScanOptions {
	readonly scip?: string;
	readonly root: string;
	readonly cacheDir?: string | undefined;
	readonly useCache?: boolean;
	readonly packs: readonly LangPack[];
	readonly loadLanguage: (pack: LangPack) => Promise<TreeSitterLanguage>;
	readonly ParserCtor: typeof Parser;
	/** 人工/AI 标注回读：chunk.id → 判定。PURE 移除该 chunk 自身 `?`；IMPURE 加直接 io 效应。 */
	readonly annotations?: ReadonlyMap<string, "PURE" | "IMPURE">;
	/** 效应表注入（F16，迭代28）：按语言名索引的链接侧表 override（impureBuiltins 等 10 表）。
	 *  键只增不删、标量覆盖、数组并集、builtinTypeEffects 两层深合并；提取侧表白名单拒绝。
	 *  无 override / 空对象 → 零行为变化（短路原 pack 引用）。 */
	readonly effectOverrides?: Readonly<
		Record<string, Partial<import("../lang/effectOverride").EffectTables>>
	>;
}

const CACHE_VERSION = 11; // Modern C# grammar retry. // UTF-16 syntax ranges. // v7: lexical bindings and import metadata. // v6：stateWrites 布尔→数组 + stateReads 新增（旧 v5 缓存拒 → 全量重扫） // v5：schema 通道；提取行为变更走自动指纹（computeFingerprint），不再手动 bump

/** 目录递归深度上限（8000 层目录会栈溢出；超限跳过）。 */
const MAX_DEPTH = 512;
/** 单文件大小上限（10MB：超限跳过，防 OOM）。 */
const MAX_FILE_SIZE = 10 * 1024 * 1024;

/**
 * 行为指纹：哈希一切能改变 RawFileFacts 的输入——提取器源码（lang/ 含 extractor 模块级函数
 * 与 extractImports 行为）+ 语法包版本（wasm 升级改变解析）。link 期效应表（impureModules 等）
 * 不缓存、每次扫描重跑，故不参与指纹（加表不应失效缓存）。哈希失败降级为常量（与现状同级安全）。
 */
function computeFingerprint(): string {
	const h = createHash("sha256");
	try {
		const base = join(__dirname, "..", "lang");
		const files: string[] = [];
		for (const f of readdirSync(base))
			if (f.endsWith(".js") || f.endsWith(".ts")) files.push(f);
		for (const f of readdirSync(join(base, "packs")))
			if (f.endsWith(".js") || f.endsWith(".ts")) files.push("packs/" + f);
		files.sort();
		for (const f of files) h.update(f).update(readFileSync(join(base, f)));
		try {
			h.update(readFileSync("node_modules/tree-sitter-wasms/package.json"));
		} catch {
			/* 语法包缺失 → 不参与 */
		}
	} catch {
		return "const:" + CACHE_VERSION;
	}
	return h.digest("hex");
}

interface CacheFile {
	version: typeof CACHE_VERSION;
	fingerprint: string;
	files: Record<string, { contentHash: string; facts: RawFileFacts }>;
}

/** 投毒防护：facts 形状下探到 chunk/import 字段（chunks:[{}] 可穿透仅数组校验）。 */
const MAX_CACHE_CHUNKS = 50_000; // 单文件 50k 函数（10MB 上限内实际不可达，纯预算护栏）
const MAX_CACHE_CALLS = 200_000;
const MAX_CACHE_FILE_BYTES = 64 * 1024 * 1024; // cache.json 大小上限：parse 前检查（防 OOM DoS）
const MAX_CACHE_NORMTEXT = 1024 * 1024; // 单 chunk normText 字节上限（数量预算之外的字节预算）
function validFacts(f: RawFileFacts | undefined): f is RawFileFacts {
	if (
		!f ||
		typeof f.lang !== "string" ||
		!Array.isArray(f.chunks) ||
		!Array.isArray(f.imports)
	)
		return false;
	if (
		f.moduleBindings !== undefined &&
		(typeof f.moduleBindings !== "object" || f.moduleBindings === null)
	)
		return false;
	if (f.chunks.length > MAX_CACHE_CHUNKS) return false; // 超预算整包拒绝 → 全量重扫（防 316MB 缓存放大 DoS）
	// 迭代38 规则8：classExtends/hasDynamicExtends 可选字段形状校验（畸形缓存 → 全量重扫）
	if (
		f.classExtends !== undefined &&
		(typeof f.classExtends !== "object" ||
			f.classExtends === null ||
			Object.entries(f.classExtends).some(
				([k, v]) =>
					typeof k !== "string" ||
					!Array.isArray(v) ||
					v.some((b) => typeof b !== "string"),
			))
	)
		return false;
	if (
		f.hasDynamicExtends !== undefined &&
		typeof f.hasDynamicExtends !== "boolean"
	)
		return false;
	// 迭代39 B7：virtualMembers 可选字段形状校验（畸形缓存 → 全量重扫）
	if (
		f.virtualMembers !== undefined &&
		(typeof f.virtualMembers !== "object" ||
			f.virtualMembers === null ||
			Object.entries(f.virtualMembers).some(
				([k, v]) =>
					typeof k !== "string" ||
					!Array.isArray(v) ||
					v.some((m) => typeof m !== "string"),
			))
	)
		return false;
	if (!f.chunks.some((c) => c?.name === "<module>")) return false; // 真文件必有 <module> 伪块：chunks:[] 空包穿透防护
	let totalCalls = 0;
	for (const c of f.chunks) {
		if (
			!c ||
			typeof c.name !== "string" ||
			typeof c.normText !== "string" ||
			typeof c.line !== "number" ||
			!Array.isArray(c.calls) ||
			!Array.isArray(c.assigned)
		)
			return false;
		if (c.normText.length > MAX_CACHE_NORMTEXT) return false; // 巨型 normText 被哈希+常驻内存（字节预算）
		// v6 形状：stateWrites/stateReads 数组（v5 boolean stateWrites 拒 → 防静默漏报 state 效应）
		if (!Array.isArray(c.stateWrites) || !Array.isArray(c.stateReads))
			return false;
		totalCalls += c.calls.length;
		if (totalCalls > MAX_CACHE_CALLS) return false;
	}
	for (const i of f.imports) {
		if (!i || typeof i.local !== "string" || typeof i.module !== "string")
			return false;
	}
	const validRange = (r: unknown) => r===undefined || Array.isArray(r)&&r.length===4&&r.every(n=>Number.isSafeInteger(n)&&n>=0);
	for (const c of f.chunks) {
		if (!validRange(c.nameRange)) return false;
		if (c.declared !== undefined && (!Array.isArray(c.declared) || c.declared.some(s=>typeof s!=='string'))) return false;
		if (![c.params,c.stateReads,c.stateWrites].every(a=>Array.isArray(a)&&a.every(s=>typeof s==='string'))) return false;
		for (const call of c.calls) {
			if (!validRange(call?.callRange)) return false;
			if (
				!call ||
				typeof call.attr !== "string" ||
				(call.obj !== null && typeof call.obj !== "string") ||
				(call.receiver !== null && typeof call.receiver !== "string")
			)
				return false;
		}
	}
	return true;
}

/** 递归发现源文件（稳定排序保证确定性；路径统一 / 分隔——跨平台一致）。 */
export function discoverFiles(
	root: string,
	packs: readonly LangPack[],
): Map<string, LangPack> {
	const byExt = new Map<string, LangPack>();
	for (const p of packs) for (const e of p.extensions) byExt.set(e, p);
	const found = new Map<string, LangPack>();

	const walk = (dir: string, depth: number): void => {
		if (depth > MAX_DEPTH) return; // 深度上限：防栈溢出
		let entries;
		try {
			entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
				compareCodepoints(a.name, b.name),
			);
		} catch (err) {
			if (depth === 0) throw err; // 根目录不存在/不可读 → 报错退出 2（main().catch）
			return; // 子目录不可读（EACCES）：跳过，不中断扫描
		}
		for (const ent of entries) {
			const full = join(dir, ent.name);
			if (ent.isDirectory()) {
				if (!SKIP_DIRS.has(ent.name)) walk(full, depth + 1);
			} else if (ent.isFile()) {
				const pack = byExt.get(extname(ent.name));
				if (pack) found.set(relative(root, full).split(sep).join("/"), pack);
			}
		}
	};
	walk(root, 0);
	return found;
}

export async function scan(opts: ScanOptions): Promise<ScanReport> {
	// 正斜杠统一（与 chunk.file/discoverFiles 一致）：Windows 上 root 不混用反斜杠
	const root = normalize(opts.root).split(sep).join("/");
	const scannedAt = new Date().toISOString().slice(0, 19); // 报告头部元数据：扫描时间（非生成时间）
	const fingerprint = opts.useCache ? computeFingerprint() : "";
	const fileMap = discoverFiles(root, opts.packs);

	let cache: CacheFile = { version: CACHE_VERSION, fingerprint, files: {} };
	const cachePath = opts.cacheDir ? join(opts.cacheDir, "cache.json") : null;
	if (opts.useCache && cachePath) {
		try {
			// parse 前大小上限：恶意仓库自带 GB 级 cache.json → JSON.parse OOM（V8 堆耗尽不可捕获）
			if (statSync(cachePath).size > MAX_CACHE_FILE_BYTES)
				throw new Error("cache too large");
			const parsed = JSON.parse(readFileSync(cachePath, "utf8")) as CacheFile;
			// 版本 + 行为指纹 + 结构三重校验（陈旧/畸形/投毒缓存 → 全量重扫）
			if (
				parsed &&
				parsed.version === CACHE_VERSION &&
				parsed.fingerprint === fingerprint &&
				parsed.files &&
				typeof parsed.files === "object"
			) {
				cache = parsed;
			}
		} catch {
			cache = { version: CACHE_VERSION, fingerprint, files: {} };
		}
	}
	const nextCache: CacheFile = {
		version: CACHE_VERSION,
		fingerprint,
		files: {},
	};
	let cachedFiles = 0;
	let skippedFiles = 0;

	const extractors = new Map<string, Extractor>();
	const facts: RawFileFacts[] = [];
	const sources = new Map<string,string>();
	const parseErrFiles = new Map<string, number>(); // 文件 → 最小 ERROR 行号（迭代55：行粒度降级）

	const sortedFiles = [...fileMap.entries()].sort((a, b) =>
		compareCodepoints(a[0], b[0]),
	);
	try {
	for (const [file, pack] of sortedFiles) {
		// 超限文件跳过（防 OOM）
		try {
			if (statSync(join(root, file)).size > MAX_FILE_SIZE) {
				skippedFiles++;
				continue;
			}
		} catch {
			skippedFiles++;
			continue;
		}
		let source: string;
		try {
			source = readFileSync(join(root, file), "utf8");
		} catch {
			skippedFiles++; // 读取失败（权限/竞态删除）：跳过并计数，用户知情
			continue;
		}
		const contentHash = createHash("sha256")
			.update(source, "utf8")
			.digest("hex");

		if(opts.scip)sources.set(file,source);
		const hit = cache.files[file];
		// 缓存命中需内容 + 字段级结构双重校验（投毒防护：facts 形状必须完整）
		if (
			opts.useCache && !opts.scip &&
			hit &&
			hit.contentHash === contentHash &&
			validFacts(hit.facts) &&
			hit.facts.file === file && // 键即身份：缓存条目不得伪造 facts.file 指向兄弟文件
			opts.packs.some((p) => p.name === hit.facts!.lang)
		) {
			facts.push(hit.facts);
			nextCache.files[file] = hit;
			cachedFiles++;
			continue;
		}

		let ex = extractors.get(pack.name);
		if (!ex) {
			const lang = await opts.loadLanguage(pack);
			ex = new Extractor(opts.ParserCtor, pack, lang);
			extractors.set(pack.name, ex);
		}
		// 单文件失败（病态代码/深递归/语法损毁）不得中断整体扫描
		let f: RawFileFacts;
		try {
			f = ex.extract(source, file, contentHash); // 透传已算的 contentHash：免双 sha256（M2 性能）
		} catch {
			f = {
				file,
				lang: pack.name,
				contentHash,
				chunks: [],
				imports: [],
				defaultExport: null,
				moduleBindings: {},
				parseError: true,
			};
		}
		facts.push(f);
		// parseError 占位不写缓存（瞬时失败不得永久化——下次扫描重试）
		// 迭代55-r2（iter54-r6 审计实证）：errorLines 可能为空——static 字段/构造器语法错误时
		// visit 的 static 跳过分支提前 return，子树内 ERROR 节点漏收集 → Math.min(...[]) = Infinity
		// → errLineOf = Infinity → 全文件不降级 = H1 守卫失效假纯（zz-errlines-probe 实证 C.Pure=0）。
		// 兜底：空数组视为 [1]（errLine=1 → 全降级，方向安全——与 extract 异常占位同路径）
		// iter54-r7（reviewer 4fdc1bd7 发现）：Math.min(...errorLines) spread 超 ~125k 参数 →
		// RangeError——病态文件（10MB 上限内 ~600k ERROR 节点，如 8MB 重复语法错误行）→ 全扫崩溃
		// （此语句在 extract 的 try/catch 外，"单文件失败不得中断整体扫描"不变量被破坏）。reduce 无参数上限。
		if (f.parseError) {
			const lines = f.errorLines && f.errorLines.length > 0 ? f.errorLines : [1];
			let minLine = Infinity;
			for (const l of lines) if (l < minLine) minLine = l;
			parseErrFiles.set(file, minLine);
		} else nextCache.files[file] = { contentHash, facts: f };
	}
	} finally {
		for (const ex of extractors.values()) ex.dispose();
	}

	if (opts.useCache && cachePath && opts.cacheDir) {
		try {
			mkdirSync(opts.cacheDir, { recursive: true });
			// iter54-r8（reviewer L3）：tmp 名加随机后缀——并发扫描同项目时固定名 tmp 交错
			// 写+rename 可能把半写文件落盘（自愈但性能损失）；随机名消除竞态窗口
			const tmp = cachePath + ".tmp-" + Math.random().toString(36).slice(2, 10);
			writeFileSync(tmp, JSON.stringify(nextCache));
			renameSync(tmp, cachePath); // 原子替换：防半写/符号链接劫持
		} catch (e) {
			// 缓存写失败不影响扫描结果，但必须可见——会话实证（InitDeity 重构 18:34/19:03）：
			// Assets/.codeaudit 存在但 cache.json 缺失（写失败被静默吞掉），agent 误判"无缓存"
			// → 每次小改后全量重扫 10min（用户"重构太慢了"根因之一）
			console.error(
				`codeaudit: ⚠ 缓存写失败（${(e as Error).message}）——下次扫描将全量重扫`,
			);
		}
	}

	// 直接效应表注入；不影响 SCIP 的定义身份。
	// 提取/缓存/指纹不受影响（合并只发生在 link 前；链接侧表不缓存每次扫描重跑）。
	const packsByName = new Map(opts.packs.map((p) => [p.name, p]));
	if (opts.effectOverrides) {
		const errs = validateEffectOverride(opts.effectOverrides, opts.packs);
		if (errs.length > 0)
			throw new Error("effectOverrides 非法：\n  " + errs.join("\n  "));
		for (const [lang, ov] of Object.entries(opts.effectOverrides)) {
			const pack = packsByName.get(lang);
			if (pack) {
				packsByName.set(lang, applyEffectOverrides(pack, ov));
				// 迭代41：override 合并后一致性 warn（用户数据可制造 M1/M3s/M5 死条目——探针实证
				// pureCtor:["Debug"] 合并后 M5 红；与 validateEffectOverride 同级信任边界）
				const inconsistent = validatePackConsistency(packsByName.get(lang)!);
				for (const msg of inconsistent)
					console.warn(`[effectOverrides] ${lang} 合并后不一致：${msg}`);
			}
		}
	}
	const {semantic,bind} = await bindings(opts.scip,facts,sources);
	const { chunks, effectTableUsage } = syntaxChunks(facts, packsByName, bind);
	if(semantic.mode==='scip' && semantic.bound < semantic.calls) semantic.warnings.push('仅展示有精确 SCIP 证据的调用，不代表完整运行时调用图。');
	// H1：parseError 文件（hasError 或 extract 异常）chunk 内容不可信——tree-sitter 错误恢复可能吞掉
	// 真实调用（未闭合字符串把后续 import/调用吸进字符串节点）→ 降级 UNKNOWN（"?" 经 eff 集传导给调用者）
	// 迭代55：行粒度降级——流解析器错误恢复只影响 ERROR 节点之后的解析；ERROR 之前的 chunk 解析可靠，
	// 不再整文件降级（InitDeity QuestProgressionManager 中文标识符 ERROR 曾致 90 chunk 误降级）。
	const errLineOf = (file: string) => parseErrFiles.get(file) ?? 1;
	// 迭代55 语义修正（iter54-r5 审计）：`c.line >= errLine` 漏掉"chunk 覆盖 ERROR"的形态——
	// 函数从 ERROR 前一行的 def/声明开始、body 含 ERROR（如未闭合字符串）→ 内容被错误恢复吞边，
	// 不降级 = 假纯回归（迭代2 H1 修复的洞复活，lang-features parsedeck 实证）。
	// 正确判据：chunk **完全在**最小 ERROR 行之前（endLine < errLine）才保留；覆盖 ERROR 或在其后 → 降级。
	const errLineAfter = (c: { file: string; line?: number; endLine?: number }) =>
		parseErrFiles.has(c.file) &&
		!((c.endLine ?? c.line ?? 1) < errLineOf(c.file));
	const chunks2 =
		parseErrFiles.size === 0
			? chunks
			: chunks.map((c) =>
					errLineAfter(c)
						? !c.calls.has(UNKNOWN_TARGET)
							? {
									...c,
									parseError: true,
									calls: new Set([...c.calls, UNKNOWN_TARGET]),
								}
							: { ...c, parseError: true }
						: c,
				);
	// 标注回读：证据注入源头（公理3 闭环）。PURE → 移除该 chunk 自己的 `?`；
	// IMPURE → 加直接 io 效应。id 不匹配（内容已变）的条目静默忽略。
	const ann = opts.annotations;
	// 证明台账基线：标注前 UNKNOWN 集合——标注后仍 PURE 且非标注目标 = 因上游标注移除 `?`
	// 而释放（derived，证明链依赖 annotated 上游，非独立证明）。仅带标注时计算（无标注零额外成本）。
	const baselineUnknown =
		ann && ann.size > 0
			? new Set(
					analyze(chunks2)
						.verdicts.filter((v) => v.purity === Purity.UNKNOWN)
						.map((v) => v.chunk.key),
				)
			: null;
	const annotatedKeys = new Set<string>(); // PURE 标注生效的 chunk key（证明台账：annotated）
	let impureApplied = 0; // 迭代44-r3（台账痛点）：IMPURE 标注生效计数——此前台账只数 PURE
	//（annotated）——IMPURE 标注（加 io）的判定变化不可见，标注者无法验证 ~1500 条 IMPURE 标注的实效。
	//（annotated）——IMPURE 标注（加 io）的判定变化不可见，标注者无法验证 ~1500 条 IMPURE 标注的实效。
	// 迭代44-r3（标注运营痛点1）：id 未匹配回显——标注条目在 chunks 中无对应（内容已变/工具修复后
	// chunk 消失/拼写错误）此前静默忽略——标注者不知道白做了。三类回显：生效（台账）/ 被拒
	//（annotationRejected）/ 未匹配（本统计）。
	const annotationUnmatched: { id: string; file?: string }[] = [];
	if (ann && ann.size > 0) {
		const ids = new Set<string>();
		const fileIds = new Set<string>();
		for (const c of chunks2) {
			ids.add(c.id);
			fileIds.add(`${c.file}\u0000${c.id}`);
		}
		for (const k of ann.keys()) {
			const sep = k.indexOf("\u0000");
			const file = sep >= 0 ? k.slice(0, sep) : undefined;
			const id = sep >= 0 ? k.slice(sep + 1) : k;
			const matched =
				file !== undefined ? fileIds.has(k) || ids.has(id) : ids.has(id);
			// 审计边界修正（D-157）：file 锚定键 miss 但裸 id 在其他文件存在时，标注可能经
			// 回读 fallback（ann.get(c.id)）在别处生效——不算 unmatched（避免同标注既生效又报告矛盾）。
			if (!matched) annotationUnmatched.push({ id, file });
		}
	}
	const analyzedChunks =
		ann && ann.size > 0
			? chunks2.map((c) => {
					// 标注匹配：优先 (file, id) 实例锚定（显式实例覆写胜过内容寻址）；无 file 锚定则裸 id（迭代3 #4）
					const v = ann.get(`${c.file}\u0000${c.id}`) ?? ann.get(c.id);
					if (v === undefined) return c;
					if (v === "IMPURE") {
						if (c.direct.has("io")) return c;
						impureApplied++; // 标注 IMPURE 且 chunk 原本无 io——加 io 生效
						return { ...c, direct: new Set([...c.direct, "io" as Effect]) };
					}
					// H1 守卫（迭代3 #1，迭代4 F2 放宽）：parseError chunk 的 `?` 是内容信任标记（body 可能被
					// 错误恢复吞边），标注协议以函数体为准——而 body 本身不可信 → PURE 标注不可撤销降级；
					// IMPURE 标注是保守方向（只增 io）→ 仍放行
					if (errLineAfter(c)) return c;
					if (!c.calls.has(UNKNOWN_TARGET)) return c;
					const calls = new Set(c.calls);
					calls.delete(UNKNOWN_TARGET);
					// 迭代18（标注工作流驱动）：移除 ? 必须同步减 unknownSites——否则 graphMetrics.unknownEdges /
					// evidence.missingSiteRate 在标注后失真（真实项目实测：标注后 unknownEdges 不变）。
					// 迭代21 数学解（交叉审计 A）：一条 PURE 标注 = **全部**调用点确证（suggested_prompt 契约）——
					// 多站点（unknownSites=2）只减 1 会让判定翻 PURE 但记账不自洽（calls 无 ? 而 sites>0）；
					// 置 0 修复记账不变量 calls.has("?") === (unknownSites > 0)
					annotatedKeys.add(c.key);
					return { ...c, calls, unknownSites: 0 };
				})
			: chunks2;
	const { verdicts, cycleCount, staleEdges, invariantViolations } =
		analyze(analyzedChunks);
	// provenance 打标（证明义务台账）：PURE 判定来源 = 标注生效 / 标注释放 / 机器证明；非 PURE 不打标
	const verdicts2 =
		ann && ann.size > 0
			? verdicts.map((v) => {
					if (v.purity !== Purity.PURE) return v;
					if (annotatedKeys.has(v.chunk.key))
						return { ...v, provenance: "annotated" as const };
					if (baselineUnknown!.has(v.chunk.key))
						return { ...v, provenance: "derived" as const };
					return v;
				})
			: verdicts;

	const impure = verdicts2.filter((v) => v.purity === Purity.IMPURE).length;
	const unknown = verdicts2.filter((v) => v.purity === Purity.UNKNOWN).length;
	const uncertain = verdicts2.filter((v) => !v.chainCertain).length;
	const annotated = verdicts2.filter(
		(v) => v.provenance === "annotated",
	).length;
	const derived = verdicts2.filter((v) => v.provenance === "derived").length;

	// 标注一致性校验（迭代21 数学解 A）：PURE 标注的 chunk 在 analyze 后必须判 PURE——
	// 否则标注未生效（stale-edge/parseError/传播型/矛盾）→ 逐实例报告（防静默 no-op + 语料污染）
	const pureAnnIds = new Set<string>();
	if (ann && ann.size > 0) {
		for (const [k, v] of ann)
			if (v === "PURE") pureAnnIds.add(k.split("\u0000")[1] ?? k);
	}
	const annotationRejected =
		pureAnnIds.size > 0
			? verdicts2
					.filter((v) => v.purity !== Purity.PURE && pureAnnIds.has(v.chunk.id))
					.map((v) => ({
						id: v.chunk.id,
						file: v.chunk.file,
						reason: v.chunk.parseError
							? "parseError（H1 守卫：内容不可信，PURE 不可撤销降级）"
							: v.purity === Purity.IMPURE
								? "判定矛盾（标注 PURE 但效应闭包非空）"
								: "未生效（stale-edge/传播型 UNKNOWN——应标调用链上游的 ? 源）",
					}))
			: [];

	return {
		root,
		mode: "audit",
		verdicts: verdicts2,
		stats: {
			semantic, files: facts.length,
			skippedFiles,
			parseErrors: facts.filter((f) => f.parseError).length,
			chunks: verdicts2.length,
			pure: verdicts2.length - impure - unknown,
			impure,
			unknown,
			annotationRejected,
			annotationUnmatched,
			effectTableUsage,
			unknownRate: verdicts2.length === 0 ? 0 : uncertain / verdicts2.length,
			cycles: semantic.mode==='syntax'?null:cycleCount,
			cachedFiles,
			staleEdges,
			scannedAt,
			invariantViolations,
			provenance: { annotated, derived },
			impureApplied,
		},
	};
}
