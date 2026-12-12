import { type ScanOptions, scan } from "./engine/scan";
import { pythonPack } from "./lang/packs/python";
import { typescriptPack, tsxPack } from "./lang/packs/typescript";
import { javascriptPack } from "./lang/packs/javascript";
import { csharpPack } from "./lang/packs/csharp";
import { goPack } from "./lang/packs/go";
import { initParser, loadLanguage } from "./loader";
import { changedImpact, type ChangeImpact } from "./core/influence";
import type { ScanReport } from "./core/types";
import type { EffectTables } from "./lang/effectOverride";

export const defaultPacks = [
	pythonPack,
	typescriptPack,
	tsxPack,
	javascriptPack,
	csharpPack,
	goPack,
];

/** 编程式 API：一行扫描。 */
export async function scanProject(
	root: string,
	opts?: {
		scip?: string;
		useCache?: boolean;
		cacheDir?: string;
		/** 标注回读：chunk.id → PURE/IMPURE（AI 标注闭环的注入端）。 */
		annotations?: ReadonlyMap<string, "PURE" | "IMPURE">;
		/** 效应表注入（F16，迭代28）：按语言名索引的链接侧表 override。键只增不删、数组并集。 */
		effectOverrides?: Readonly<Record<string, Partial<EffectTables>>>;
	},
): Promise<ScanReport> {
	const ParserCtor = await initParser();
	const options: ScanOptions = {
		root,
		scip: opts?.scip,
		useCache: opts?.useCache ?? false,
		cacheDir: opts?.cacheDir,
		packs: defaultPacks,
		loadLanguage,
		ParserCtor,
		annotations: opts?.annotations,
		effectOverrides: opts?.effectOverrides,
	};
	return scan(options);
}

/**
 * diff 影响面（库 API）：扫描项目并返回改动文件集的反向可达闭包——
 * 改动 N 个文件/函数，直接与传递影响哪些调用者（含影响路径首跳 via）。
 * 供 AI/CI 直接分析变更影响范围；等价于 scanProject + changedImpact(verdicts, changedFiles)。
 */
export async function analyzeChange(
	root: string,
	changedFiles: readonly string[],
	opts?: { useCache?: boolean; cacheDir?: string },
): Promise<ChangeImpact> {
	const report = await scanProject(root, opts);
	return changedImpact(report.verdicts, new Set(changedFiles));
}

export { Purity, UNKNOWN_TARGET } from "./core/types";
export type { Chunk, Verdict, ScanReport, ScanStats } from "./core/types";
export type {
	LangPack,
	RawFileFacts,
	RawChunk,
	RawCall,
	RawImport,
} from "./lang/pack";
export { pythonPack, typescriptPack, tsxPack, javascriptPack, csharpPack };
export type { EffectTables } from "./lang/effectOverride";
export {
	applyEffectOverrides,
	validateEffectOverride,
	loadEffectOverrides,
} from "./lang/effectOverride";
export {
	changedImpact,
	annotationBudget,
	annotationCurve,
	influenceAnalysis,
	compareReports,
} from "./core/influence";
export type {
	ChangeImpact,
	ImpactedChunk,
	AnnotationBudget,
	VerdictDelta,
} from "./core/influence";
export { riskOfChange, forwardClosure, gradeOf, gateExit } from "./core/risk";
export type { ChangeRisk } from "./core/risk";
export {
	fitBaseRate,
	priorFor,
	emptyCorpus,
	updateCorpus,
	mergeCorpus,
	summarize,
	siteShapeInfo,
	isCorpus,
} from "./core/corpus";
export type {
	BaseRateModel,
	CorpusFile,
	CorpusSite,
	Prior,
} from "./core/corpus";
export { graphMetrics } from "./core/topology";
export type { GraphMetrics } from "./core/topology";
export { renderTechdebtHtml } from "./core/htmlreport";
export { dependencySkeleton, bridgesOf } from "./core/skeleton";
export type { SkeletonEdge, BridgeResult } from "./core/skeleton";
export { proofCompleteness } from "./core/proof";
export type { ProofCompleteness } from "./core/proof";
export {
	duplicateGroups,
	testCoverage,
	deadChunks,
	isTestFile,
	isFirstParty,
} from "./core/gov";
export type { DupGroup, TestCoverageView, DeadChunk } from "./core/gov";

export {evolution,readWindow,type Evolution} from './history/evolution';
export type {ScipEdge,SemanticStatus} from './core/types';

export type {Study,StudyOptions} from './lab/study';
/** Opt-in multi-pass analysis; never executed by scanProject. */
export async function study(root:string,options?:import('./lab/study').StudyOptions){
 return (await import('./lab/study.js')).study(root,options);
}
