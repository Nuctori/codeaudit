import { posix } from "../../core/path";
import { makeQueryImportExtractor } from "../ts-query";
import type { SyntaxNode } from "../pack";
import type { LangPack, RawImport } from "../pack";
import type { Effect } from "../../core/types";
import { dirname, join, normalize } from "node:path";

/** TS/JS 共享的 import 提取行为（含再导出与 require）。 */
export const extractEsmImports = makeQueryImportExtractor("typescript");

/** TS/JS 共享的相对模块解析。 */
export function resolveEsmModule(
	module: string,
	fromFile: string,
	projectFiles: ReadonlySet<string>,
	extensions: readonly string[],
): string | null {
	if (!module.startsWith(".")) return null; // 外部包
	const base = posix(normalize(join(dirname(fromFile), module)));
	const candidates: string[] = [base]; // 优先保留真实 .js 文件。
	if (/\.js$/.test(base) && /\.tsx?$/.test(fromFile)) {
		// NodeNext projects often spell the emitted extension even in source barrels.
		candidates.push(base.slice(0, -3) + '.ts', base.slice(0, -3) + '.tsx');
	}
	for (const ext of extensions) candidates.push(base + ext);
	for (const ext of extensions)
		candidates.push(posix(normalize(join(base, "index" + ext))));
	for (const c of candidates) {
		if (projectFiles.has(c)) return c;
	}
	return null;
}

const impureBuiltins: Record<string, Effect> = {
	fetch: "net",
	eval: "io",
	require: "io",
	alert: "io",
	prompt: "io",
	XMLHttpRequest: "net",
	// 调度/定时（与 Python time.sleep 判 io 同源——阻塞/调度可观测）；queueMicrotask 同上
	setTimeout: "io",
	setInterval: "io",
	clearTimeout: "io",
	clearInterval: "io",
	queueMicrotask: "io",
};

const pureBuiltins = new Set([
	"parseInt",
	"parseFloat",
	"isNaN",
	"isFinite",
	"encodeURIComponent",
	"decodeURIComponent",
	"encodeURI",
	"decodeURI",
	"String",
	"Number",
	"Boolean",
	"Array",
	"Object",
	"Symbol",
	"BigInt",
	"Error",
	"TypeError",
	"RangeError",
	"Promise",
	"Set",
	"Map",
	"WeakMap",
	"WeakSet",
	"Proxy",
	"Reflect",
	"RegExp",
	// Date 已移出：裸 Date() 与 new Date() 是时钟读取（判 io 的 now 同源）→ 落 UNKNOWN；
	// Date.parse/UTC 等静态纯方法经 pureGlobals（obj=Date）仍判纯
]);

const impureModules: Record<string, Effect | readonly string[]> = {
	fs: "fs",
	"fs/promises": "fs",
	"fs-extra": "fs",
	http: "net",
	https: "net",
	net: "net",
	dgram: "net",
	dns: "net",
	axios: "net",
	got: "net",
	undici: "net",
	"node-fetch": "net",
	superagent: "net",
	nodemailer: "net",
	ws: "net",
	"socket.io": "net",
	multer: "io",
	pg: "db",
	mysql: "db",
	mysql2: "db",
	redis: "db",
	ioredis: "db",
	mongodb: "db",
	mongoose: "db",
	typeorm: "db",
	sequelize: "db",
	knex: "db",
	"@prisma/client": "db",
	child_process: "io",
	cluster: "io",
	readline: "io",
	winston: "io",
	pino: "io",
	bunyan: "io",
	// 熵读取（random 类）：crypto.randomBytes 等同步阻塞读系统熵；纯计算成员 :p 保持
	crypto: [
		"randomBytes:random",
		"randomFill:random",
		"randomFillSync:random",
		"randomInt:random",
		"generateKey:random",
		"generateKeySync:random",
		"generateKeyPair:random",
		"generateKeyPairSync:random",
		"getRandomValues:random",
		"webcrypto:random",
		"createHash:p",
		"createHmac:p",
		"createCipheriv:p",
		"createDecipheriv:p",
		"createSign:p",
		"createVerify:p",
		"hash:p",
		"timingSafeEqual:p",
		"pbkdf2:p",
		"pbkdf2Sync:p",
	],
	// uuid.v4/v1 底层调 randomBytes（random 类）；parse/stringify/validate 为纯转换
	uuid: [
		"v4:random",
		"v1:random",
		"v7:random",
		"parse:p",
		"stringify:p",
		"validate:p",
	],
};

const pureModules = new Set([
	"path",
	"url",
	"querystring",
	"util",
	"events",
	"buffer",
	"stream",
	"assert",
	"lodash",
	"lodash-es",
	"ramda",
	"date-fns",
	"dayjs",
	"moment",
	"zod",
	"yup",
	"joi",
	"immutable",
	"rxjs",
	"reselect",
	"classnames",
	"prop-types",
	// 已移出（熵读取/io 成员）：crypto/uuid → impureModules 成员表
]);

const impureGlobals: Record<string, Effect | readonly string[]> = {
	console: "io",
	process: "io",
	localStorage: "io",
	sessionStorage: "io",
	document: "io",
	window: "io",
	navigator: "io",
	// 时钟读取（clock 类）：Date.now / performance.now
	Date: ["now:clock"],
	performance: ["now:clock"],
	// PRNG（random 类）：Math.random 结果可观测且种子不可控
	Math: ["random:random"],
};

const pureGlobals = new Set([
	"Math",
	"JSON",
	"Object",
	"Array",
	"Number",
	"String",
	"Boolean",
	"Reflect",
	"Promise",
	"Intl",
	"URL",
	"URLSearchParams",
	"TextEncoder",
	"TextDecoder",
	"structuredClone",
	"queueMicrotask",
	"Date",
]);

const builtinTypeEffects = {
	string: {
		trim: "pure",
		trimStart: "pure",
		trimEnd: "pure",
		toLowerCase: "pure",
		toUpperCase: "pure",
		toString: "pure",
		valueOf: "pure",
		charCodeAt: "pure",
		charAt: "pure",
		codePointAt: "pure",
		startsWith: "pure",
		endsWith: "pure",
		includes: "pure",
		indexOf: "pure",
		lastIndexOf: "pure",
		replace: "pure",
		split: "pure",
		substring: "pure",
		slice: "pure",
		padStart: "pure",
		padEnd: "pure",
	},
	array: {
		push: "pure",
		pop: "pure",
		shift: "pure",
		unshift: "pure",
		reverse: "pure",
		indexOf: "pure",
		includes: "pure",
		slice: "pure",
		concat: "pure",
		join: "pure",
		map: "hof",
		filter: "hof",
		forEach: "hof",
		reduce: "hof",
		reduceRight: "hof",
		some: "hof",
		every: "hof",
		find: "hof",
		findIndex: "hof",
		sort: "hof",
		flatMap: "hof",
	},
	number: {
		toString: "pure",
		toFixed: "pure",
		toPrecision: "pure",
		toExponential: "pure",
	},
	boolean: { toString: "pure", valueOf: "pure" },
	regex: { test: "pure", exec: "pure" },
	bigint: { toString: "pure", valueOf: "pure" },
} as const satisfies Record<string, Record<string, "pure" | "hof">>;
// 内建方法返回类型（链式接收者解析）：只放非空固定返回（语言事实）；返回可变/动态 → 链断
const builtinMethodReturns = {
	string: {
		trim: "string",
		trimStart: "string",
		trimEnd: "string",
		toLowerCase: "string",
		toUpperCase: "string",
		toString: "string",
		valueOf: "string",
	},
	array: {
		reverse: "array",
		slice: "array",
		concat: "array",
		map: "array",
		filter: "array",
		flatMap: "array",
	},
	number: {
		toString: "string",
		toFixed: "string",
		toPrecision: "string",
		toExponential: "string",
	},
	boolean: { toString: "string", valueOf: "boolean" },
	regex: {},
	bigint: { toString: "string", valueOf: "bigint" },
} as const satisfies Record<string, Record<string, string>>;

export const typescriptPack: LangPack = {
	name: "typescript",
	extensions: [".ts", ".mts", ".cts"],
	wasm: "tree-sitter-typescript.wasm",
	chunkNodes: [
		"function_declaration",
		"generator_function_declaration",
		"method_definition",
		"class_declaration",
		"variable_declarator",
	],
	classNodes: ["class_declaration"],
	callNodes: ["call_expression", "new_expression"], // new_expression：构造器调用点（S1 TS 侧，迭代3 B1）
	nestingNodes: [
		"if_statement",
		"for_statement",
		"for_in_statement",
		"while_statement",
		"do_statement",
		"try_statement",
		"switch_statement",
		"function_declaration",
		"generator_function_declaration",
		"method_definition",
		"arrow_function",
		"class_declaration",
	],
	selfNames: ["this"],
	ctorChunkNames: ["constructor"], // 迭代40 P0-3 H01：TS/JS 构造器 chunk 名（link 合并构造体效应）
	cjsExportObjNames: ["exports", "module.exports"], // 迭代40 P0-3 B02：CJS 导出对象名（仅 JS 族）
	requireFnNames: ["require"], // 迭代40 P0-3 H12：require 导入声明排除（不是遮蔽/不产构造绑定）
	ctorTypeFields: { new_expression: "constructor" }, // 迭代40 P0-3 H02：new X() 类型名字段
	// 迭代40 P0-3 批3：形状数据化
	fnLiteralNodes: [
		"arrow_function",
		"function_expression",
		"function_declaration",
		"generator_function",
		"generator_function_declaration",
	], // H16：函数字面量（chunkName 判定）
	exportStmtTokens: ["default", "export"], // H17：ESM 导出 token
	throwArgFields: { throw_statement: "argument" }, // H09：throw 实参字段
	paramListNodeTypes: ["formal_parameters"], // H18：参数列表节点类型（assignedNames walk）
	paramListField: "parameters", // H18：参数列表字段名（paramNames/paramTypesOf）
	complexityNodes: [ // 迭代44-r4：MCCabe 分支节点（TS/JS 控制流形态）
		"if_statement",
		"for_statement",
		"for_in_statement",
		"for_of_statement",
		"while_statement",
		"do_statement",
		"switch_statement",
		"case_statement",
		"conditional_expression", // 三元
		"catch_clause",
	],
	complexityOps: ["&&", "||", "??"],
	selfPropReadIsPure: true, // 迭代40 M6：this.attr 非 getter 读取无副作用（JS 语义；getter 已建 chunk）
	objectLiteralTypeNodes: ["object_type"], // 迭代40 M6：`{name?: string}` 参数类型 → 属性读取恒纯
	paramNameSlots: {
		// 迭代40 M6：TS required_parameter 无 name 命名字段（探针实证）——首个 identifier 子节点
		required_parameter: ["__firstIdentifier"],
		optional_parameter: ["__firstIdentifier"],
	},
	typeWrapNodes: ["type_annotation"], // 迭代40 M6：注解包装解包（type 字段值是 type_annotation 节点）
	heritageWrapNodes: ["extends_clause"], // P0-3 漏网：class_heritage 内包 extends 表达式
	patternNameNodes: ["array_pattern"], // H15：解构 pattern 声明名抑制（tuple_pattern 是 C# 形态）
	// 迭代40 M6：TS/JS 属性读取——obj.prop 建 prop 边（getter 已建 chunk）；无 getter 的字段
	// 读取判纯（memberNames 字段清单，JS 语义：读不存在属性 = undefined 无副作用）。
	// propMissIsPure 不设（动态语言——成员 miss 落 ? 诚实，除非 memberNames 命中）
	propertyReadNodes: ["member_expression"],
	propertyReadSkipMorphs: [
		"call_expression", // 调用目标（obj.m() 的 obj.m——callOf 处理）
		"new_expression",
		"member_expression", // 链中段（a.b.c 的 a.b——末段处理）
		"assignment_expression", // 赋值左值（stateWritePos 处理）
		"augmented_assignment_expression",
		"update_expression",
	],
	memberNameNodes: ["public_field_definition", "field_definition"], // 类字段声明（name 提取）——
	// 第五轮审计 law:minimality：tree-sitter-javascript 的类字段是 field_definition（TS 是
	// public_field_definition，探针实证）——只列 TS 节点 → JS 类字段读（C.x）memberNameExists 恒 false
	// → UNKNOWN vs TS PURE 同族分叉；field_definition 补入后 JS/TS 同判（TS grammar 不产该节点，零影响）
	nestedFnBoundaryNodes: [
		"function_declaration",
		"generator_function_declaration",
		"method_definition",
		"arrow_function",
		"class_declaration",
	], // H19
	impureBuiltins,
	pureBuiltins,
	impureModules,
	pureModules,
	impureGlobals,
	pureGlobals,
	hofCallsArgs: new Set([
		"from",
		"Promise", // Array.from(xs, cb) 与 new Promise(executor) 会调用函数实参
		// 迭代41 M6：hofAlwaysArgs 全量并入（子集契约 hofAlwaysArgs ⊆ hofCallsArgs——无条件子集是
		// 文档声明的语义；union 双查点行为不变，单查点命中方向恒保守）
		"map",
		"filter",
		"forEach",
		"reduce",
		"reduceRight",
		"some",
		"every",
		"find",
		"findIndex",
		"flatMap",
		"setTimeout",
		"setInterval",
		"queueMicrotask",
	]),
	// 数组方法中无条件调用实参的子集（Array.from 的 cb 可选 → 不入）；实参未解析时记未知
	hofAlwaysArgs: new Set([
		"map",
		"filter",
		"forEach",
		"reduce",
		"reduceRight",
		"some",
		"every",
		"find",
		"findIndex",
		"flatMap",
		// 定时器/微任务启动点（终裁 Step2 异步边 P1）：setTimeout(cb) 触发时无条件调用 cb——未解析回调记 ?（S4）
		"setTimeout",
		"setInterval",
		"queueMicrotask",
	]),
	assignmentTargets: [
		"variable_declarator",
		"assignment_expression",
		"for_in_statement",
		"for_of_statement",
	],
	// 迭代39 P2-1：AST 形状投影（π 数据侧——extractor 节点类型判定走此表；javascript 经 spread 继承）
	astShapes: {
		writeStmts: [],
		writeAssigns: ["assignment_expression", "augmented_assignment_expression"],
		writeUpdates: ["update_expression"],
		writeUnary: [],
		memberNodes: ["member_expression"],
		memberWrapNodes: [],
		callShapes: ["call_expression", "new_expression"],
		ctorCallNodes: ["new_expression"],
		paramNodes: ["required_parameter", "optional_parameter"], // 迭代40 M6：A1 参数类型绑定对 TS 的预存盲区（此前空表 → paramTypes 永不提取）
		throwNodes: ["throw_statement"],
		catchNodes: ["catch_clause"],
		heritageNodes: ["class_heritage"],
		thisNodes: ["this"],
		methodNodes: [],
		unwrapNodes: [
			"parenthesized_expression",
			"as_expression",
			"satisfies_expression",
			"non_null_expression",
		],
		stmtWrapNodes: ["export_statement", "expression_statement"],
		bindAssigns: ["assignment_expression"],
		declNodes: [
			"variable_declaration",
			"lexical_declaration",
			"variable_declarator",
		],
		initializerParentNodes: [],
		exportStmtNodes: ["export_statement"],
	},
	// 字面量接收者：string/template（值恒为 string，插值副作用独立捕获）/number/bool/regex/array/bigint
	literalReceivers: {
		string: "string",
		template_string: "string",
		number: "number",
		true: "boolean",
		false: "boolean",
		regex: "regex",
		array: "array",
		bigint: "bigint",
	},
	// 硬纯：无参数协议分派。JS 带参方法做 ToPrimitive/ToString 强制（Symbol.toPrimitive）→ 表外；
	// array indexOf/includes 走 ===（无用户钩子）安全；array map/filter/... 为 hof（addArgEdges）
	builtinTypeEffects,
	builtinMethodReturns,

	// egg.js 惯例：ctx.model（sequelize DB）/ ctx.service（业务层）/ ctx.app —— 均为 io 边界
	implicitThis: false,
	assignmentScopesLocals: false,
	bareNameMeansThisInMethod: false,
	trustedCtor: false, // JS/TS 构造器可 return 任意对象 → 不产 trusted 绑定（迭代38 规则7，B2 假纯洞）
	fileScopedClasses: true, // 轮9：TS 类模块私有 → 同名类解析按文件作用域（函子性闭合）
	stripModulePrefixes: ["node:"], // 迭代39：node:fs ≡ fs（运行时同模块）——引擎零语言常量完整态
	frameworkIo: { ctx: ["model", "service", "app"] },
	extractImports: extractEsmImports,
	resolveModule: (module, fromFile, projectFiles) =>
		resolveEsmModule(module, fromFile, projectFiles, [
			".ts",
			".tsx",
			".js",
			".jsx",
		]),
};

/** TSX 语言包：与 TS 共享全部数据与行为，仅语法文件不同（JSX 支持）。 */
export const tsxPack: LangPack = {
	...typescriptPack,
	name: "tsx",
	extensions: [".tsx"],
	wasm: "tree-sitter-tsx.wasm",
};
