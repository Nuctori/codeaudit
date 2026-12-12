import type Parser from "web-tree-sitter";
import type { LangPack, RawImport, SyntaxNode } from "./pack";

/** 预编译后的语言语法索引：将 LangPack 的字符串数组转为 O(1) Set，并缓存 Tree-sitter Query。 */
export interface CompiledSyntax {
	readonly pack: LangPack;
	readonly lang: Parser.Language;
	// 核心节点集（O(1) 查表，替代热循环中的 Array.includes）
	readonly chunkNodes: ReadonlySet<string>;
	readonly classNodes: ReadonlySet<string>;
	readonly callNodes: ReadonlySet<string>;
	readonly nestingNodes: ReadonlySet<string>;
	readonly selfNames: ReadonlySet<string>;
	readonly assignmentTargets: ReadonlySet<string>;
	readonly propertyReadNodes: ReadonlySet<string>;
	readonly propertyReadSkipMorphs: ReadonlySet<string>;
	readonly propertyReadSkipParents: ReadonlySet<string>;
	readonly bareArgReadSkipParents: ReadonlySet<string>;
	// astShapes 投影集
	readonly writeStmts: ReadonlySet<string>;
	readonly writeAssigns: ReadonlySet<string>;
	readonly writeUpdates: ReadonlySet<string>;
	readonly writeUnary: ReadonlySet<string>;
	readonly memberNodes: ReadonlySet<string>;
	readonly memberWrapNodes: ReadonlySet<string>;
	readonly callShapes: ReadonlySet<string>;
	readonly ctorCallNodes: ReadonlySet<string>;
	readonly paramNodes: ReadonlySet<string>;
	readonly throwNodes: ReadonlySet<string>;
	readonly catchNodes: ReadonlySet<string>;
	readonly heritageNodes: ReadonlySet<string>;
	readonly thisNodes: ReadonlySet<string>;
	readonly methodNodes: ReadonlySet<string>;
	readonly unwrapNodes: ReadonlySet<string>;
	readonly stmtWrapNodes: ReadonlySet<string>;
	readonly bindAssigns: ReadonlySet<string>;
	readonly declNodes: ReadonlySet<string>;
	readonly initializerParentNodes: ReadonlySet<string>;
	readonly exportStmtNodes: ReadonlySet<string>;
	// 扩展语义集
	readonly staticModifiers: ReadonlySet<string>;
	readonly compileTimeOps: ReadonlySet<string>;
	readonly requireFnNames: ReadonlySet<string>;
	readonly ctorMarkNodes: ReadonlySet<string>;
	readonly typeOfNodes: ReadonlySet<string>;
	readonly virtualModifiers: ReadonlySet<string>;
	readonly sealedModifiers: ReadonlySet<string>;
	readonly heritageSkipNodes: ReadonlySet<string>;
	readonly heritageCtorBaseNodes: ReadonlySet<string>;
	readonly heritageWrapNodes: ReadonlySet<string>;
	readonly complexityNodes: ReadonlySet<string>;
	readonly complexityOps: ReadonlySet<string>;
	readonly eventFieldNodes: ReadonlySet<string>;
	readonly eventSubscribeOps: ReadonlySet<string>;
	readonly classMemberBodyNodes: ReadonlySet<string>;
	readonly classMemberBodyStopNodes: ReadonlySet<string>;
	readonly foreachNodes: ReadonlySet<string>;
	readonly typeNameNodes: ReadonlySet<string>;
	readonly typeWrapNodes: ReadonlySet<string>;
	readonly bytesPrefixTypes: ReadonlySet<string>;
	readonly patternNameNodes: ReadonlySet<string>;
	readonly fnLiteralNodes: ReadonlySet<string>;
	readonly lambdaNodes: ReadonlySet<string>;
	readonly lambdaAssignNodes: ReadonlySet<string>;
	readonly exportStmtTokens: ReadonlySet<string>;
	readonly paramListNodeTypes: ReadonlySet<string>;
	readonly nestedFnBoundaryNodes: ReadonlySet<string>;
	readonly moduleAssignBoundary: ReadonlySet<string>;
	readonly argWrapNodes: ReadonlySet<string>;
	readonly keywordArgNodes: ReadonlySet<string>;
	readonly catchDeclNodes: ReadonlySet<string>;
	readonly catchMultiTypeNodes: ReadonlySet<string>;
	readonly cjsExportObjNames: ReadonlySet<string>;
	readonly interfaceNodes: ReadonlySet<string>;
	readonly valueWrapNodes: ReadonlySet<string>;
	readonly incDecTokens: ReadonlySet<string>;
	readonly memberNameNodes: ReadonlySet<string>;
	readonly objectLiteralTypeNodes: ReadonlySet<string>;
	// 预编译 Tree-sitter S-expression Queries（由 dispose 统一释放 WASM 句柄）
	readonly importsQuery: Parser.Query | null;
	readonly defaultExportQuery: Parser.Query | null;
	dispose(): void;
}

const toSet = (xs?: readonly string[]): ReadonlySet<string> =>
	xs && xs.length > 0 ? new Set(xs) : EMPTY_SET;

const EMPTY_SET: ReadonlySet<string> = new Set();

/** 按语言名提供的声明式 Tree-sitter 导入查询（S-expression）。 */
const IMPORT_SCM: Readonly<Record<string, string>> = {
	python: `
		(import_statement
			name: (dotted_name) @py.imp.mod)
		(import_statement
			name: (aliased_import
				name: (dotted_name) @py.imp.mod
				alias: (identifier) @py.imp.alias))
		(import_from_statement) @py.from.stmt
	`,
	go: `
		(import_spec
			name: (package_identifier)? @go.alias
			path: (_) @go.path) @go.spec
	`,
	csharp: `
		(using_directive
			(name_equals) @cs.alias_eq) @cs.using
	`,
	typescript: `
		(import_statement
			source: (string) @esm.src) @esm.imp
		(export_statement) @esm.reexp
		(call_expression function: (member_expression object: (parenthesized_expression (await_expression))) @esm.member)
		(variable_declarator
			name: [(identifier) (object_pattern)] @cjs.name
			value: (call_expression
				function: (identifier) @cjs.fn
				arguments: (arguments (string) @cjs.src)
				(#eq? @cjs.fn "require")))
	`,
};

const DEFAULT_EXPORT_SCM = `
	(export_statement) @export.stmt
`;

function tryCompileQuery(
	lang: Parser.Language,
	scm: string | undefined,
): Parser.Query | null {
	if (!scm) return null;
	try {
		return lang.query(scm);
	} catch {
		return null;
	}
}

export function compileSyntax(
	pack: LangPack,
	lang: Parser.Language,
): CompiledSyntax {
	const s = pack.astShapes;
	const importKey =
		pack.name === "tsx" || pack.name === "javascript"
			? "typescript"
			: pack.name;
	const importsQuery = tryCompileQuery(lang, IMPORT_SCM[importKey]);
	const defaultExportQuery =
		(s?.exportStmtNodes?.length ?? 0) > 0
			? tryCompileQuery(lang, DEFAULT_EXPORT_SCM)
			: null;

	const chunkNodes = toSet(pack.chunkNodes);
	const fnLiteralNodes = toSet(pack.fnLiteralNodes);
	const nestedFnBoundaryNodes = new Set([
		...pack.chunkNodes,
		...(pack.nestedFnBoundaryNodes ?? []),
	]);
	const moduleAssignBoundary = new Set([
		...pack.chunkNodes.filter((t) => t !== "variable_declarator"),
		...(pack.fnLiteralNodes ?? []),
	]);

	return {
		pack,
		lang,
		chunkNodes,
		classNodes: toSet(pack.classNodes),
		callNodes: toSet(pack.callNodes),
		nestingNodes: toSet(pack.nestingNodes),
		selfNames: toSet(pack.selfNames),
		assignmentTargets: toSet(pack.assignmentTargets),
		propertyReadNodes: toSet(pack.propertyReadNodes),
		propertyReadSkipMorphs: toSet(pack.propertyReadSkipMorphs),
		propertyReadSkipParents: toSet(pack.propertyReadSkipParents),
		bareArgReadSkipParents: toSet(pack.bareArgReadSkipParents),
		writeStmts: toSet(s?.writeStmts),
		writeAssigns: toSet(s?.writeAssigns),
		writeUpdates: toSet(s?.writeUpdates),
		writeUnary: toSet(s?.writeUnary),
		memberNodes: toSet(s?.memberNodes),
		memberWrapNodes: toSet(s?.memberWrapNodes),
		callShapes: toSet(s?.callShapes),
		ctorCallNodes: toSet(s?.ctorCallNodes),
		paramNodes: toSet(s?.paramNodes),
		throwNodes: toSet(s?.throwNodes),
		catchNodes: toSet(s?.catchNodes),
		heritageNodes: toSet(s?.heritageNodes),
		thisNodes: toSet(s?.thisNodes),
		methodNodes: toSet(s?.methodNodes),
		unwrapNodes: toSet(s?.unwrapNodes),
		stmtWrapNodes: toSet(s?.stmtWrapNodes),
		bindAssigns: toSet(s?.bindAssigns),
		declNodes: toSet(s?.declNodes),
		initializerParentNodes: toSet(s?.initializerParentNodes),
		exportStmtNodes: toSet(s?.exportStmtNodes),
		staticModifiers: toSet(pack.staticModifiers),
		compileTimeOps: toSet(pack.compileTimeOps),
		requireFnNames: toSet(pack.requireFnNames),
		ctorMarkNodes: toSet(pack.ctorMarkNodes),
		typeOfNodes: toSet(pack.typeOfNodes),
		virtualModifiers: toSet(pack.virtualModifiers),
		sealedModifiers: toSet(pack.sealedModifiers),
		heritageSkipNodes: toSet(pack.heritageSkipNodes),
		heritageCtorBaseNodes: toSet(pack.heritageCtorBaseNodes),
		heritageWrapNodes: toSet(pack.heritageWrapNodes),
		complexityNodes: toSet(pack.complexityNodes),
		complexityOps: toSet(pack.complexityOps),
		eventFieldNodes: toSet(pack.eventFieldNodes),
		eventSubscribeOps: toSet(pack.eventSubscribeOps),
		classMemberBodyNodes: toSet(pack.classMemberBodyNodes),
		classMemberBodyStopNodes: toSet(pack.classMemberBodyStopNodes),
		foreachNodes: toSet(pack.foreachNodes),
		typeNameNodes: toSet(pack.typeNameNodes),
		typeWrapNodes: toSet(pack.typeWrapNodes),
		bytesPrefixTypes: toSet(pack.bytesPrefixTypes),
		patternNameNodes: toSet(pack.patternNameNodes),
		fnLiteralNodes,
		lambdaNodes: toSet(pack.lambdaNodes),
		lambdaAssignNodes: toSet(pack.lambdaAssignNodes),
		exportStmtTokens: toSet(pack.exportStmtTokens),
		paramListNodeTypes: toSet(pack.paramListNodeTypes),
		nestedFnBoundaryNodes,
		moduleAssignBoundary,
		argWrapNodes: toSet(pack.argWrapNodes),
		keywordArgNodes: toSet(pack.keywordArgNodes),
		catchDeclNodes: toSet(pack.catchDeclNodes),
		catchMultiTypeNodes: toSet(pack.catchMultiTypeNodes),
		cjsExportObjNames: toSet(pack.cjsExportObjNames),
		interfaceNodes: toSet(pack.interfaceNodes),
		valueWrapNodes: toSet(pack.valueWrapNodes),
		incDecTokens: toSet(pack.incDecTokens),
		memberNameNodes: toSet(pack.memberNameNodes),
		objectLiteralTypeNodes: toSet(pack.objectLiteralTypeNodes),
		importsQuery,
		defaultExportQuery,
		dispose() {
			importsQuery?.delete();
			defaultExportQuery?.delete();
		},
	};
}

// ---- TreeCursor 零分配遍历原语 ----

/**
 * 令牌级规范化（公理4 单射）：基于 TreeCursor 非递归遍历，跳过 comment 节点，
 * 叶子令牌文本单空格拼接，避免 node.children 批量 JS 对象分配与深递归栈溢出。
 */
export function normalizeCode(node: SyntaxNode): string {
	const parts: string[] = [];
	const cursor = node.walk();
	try {
		if (!cursor.gotoFirstChild()) return "";
		const rootId = node.id;
		let done = false;
		while (!done) {
			if (cursor.nodeType !== "comment") {
				if (cursor.gotoFirstChild()) continue;
				parts.push(cursor.nodeText);
			}
			while (!cursor.gotoNextSibling()) {
				if (!cursor.gotoParent() || cursor.nodeId === rootId) {
					done = true;
					break;
				}
			}
		}
	} finally {
		cursor.delete();
	}
	return parts.join(" ");
}

/**
 * 单趟 TreeCursor 同时计算 chunk 的最大嵌套深度（nesting）与圈复杂度（complexity）。
 * 将原本两次独立递归遍历合并为一次无分配游标遍历。
 */
export function computeChunkMetrics(
	node: SyntaxNode,
	syn: CompiledSyntax,
): { nesting: number; complexity: number } {
	let maxNesting = 0;
	let complexity = 1;
	const nestingBody =
		node.type === "variable_declarator"
			? (node.childForFieldName("value") ?? node.children[0] ?? node)
			: node;
	const nestingBodyId = nestingBody.id;

	const cursor = node.walk();
	try {
		const rootId = node.id;
		let depth = 0;
		let inNestingScope = node.id === nestingBodyId;
		const incStack: boolean[] = [];

		let done = false;
		while (!done) {
			const isSelf = cursor.nodeId === rootId;
			const type = cursor.nodeType;

			if (syn.complexityNodes.has(type)) {
				complexity++;
			} else if (
				!cursor.nodeIsNamed &&
				syn.complexityOps.size > 0 &&
				syn.complexityOps.has(cursor.nodeText)
			) {
				complexity++;
			}

			let enteredNesting = false;
			if (!isSelf && inNestingScope && syn.nestingNodes.has(type)) {
				depth++;
				if (depth > maxNesting) maxNesting = depth;
				enteredNesting = true;
			}
			const enteredBody = !inNestingScope && cursor.nodeId === nestingBodyId;
			if (enteredBody) inNestingScope = true;
			incStack.push(enteredNesting);

			if (cursor.gotoFirstChild()) continue;

			while (true) {
				if (incStack.pop()) depth--;
				if (cursor.nodeId === nestingBodyId && node.id !== nestingBodyId) {
					inNestingScope = false;
				}
				if (cursor.nodeId === rootId) {
					done = true;
					break;
				}
				if (cursor.gotoNextSibling()) break;
				if (!cursor.gotoParent()) {
					done = true;
					break;
				}
			}
		}
	} finally {
		cursor.delete();
	}
	return { nesting: maxNesting, complexity };
}

/**
 * 基于 TreeCursor 收集全树 ERROR / MISSING 节点行号（仅在 root.hasError 时调用）。
 * 相比在主 visit 中顺带收集，永不因 static 子树提前 return 漏掉 ERROR 节点。
 */
export function collectErrorLines(tree: Parser.Tree): number[] {
	const lines: number[] = [];
	const cursor = tree.walk();
	try {
		let done = false;
		while (!done) {
			if (cursor.nodeType === "ERROR" || cursor.nodeIsMissing) {
				lines.push(cursor.startPosition.row + 1);
			}
			if (cursor.gotoFirstChild()) continue;
			while (!cursor.gotoNextSibling()) {
				if (!cursor.gotoParent()) {
					done = true;
					break;
				}
			}
		}
	} finally {
		cursor.delete();
	}
	return lines;
}

// ---- Tree-sitter Query 驱动的导入与默认导出提取 ----

const stripQuotes = (s: string): string => s.replace(/^['"]|['"]$/g, "");

export function extractImportsByQuery(
	root: SyntaxNode,
	syn: CompiledSyntax,
): RawImport[] {
	const q = syn.importsQuery;
	if (!q) return syn.pack.extractImports(root);
	return runImportQuery(q, root, syn.pack.name);
}

/** Site-local synthetic binding: it cannot collide with any ECMAScript identifier. */
function awaitedImport(node: SyntaxNode): RawImport | null {
	if (node.type !== 'member_expression' || node.hasError) return null;
	const object = node.childForFieldName('object');
	if (object?.type !== 'parenthesized_expression') return null;
	const awaited = object.namedChildren.find(c => c.type === 'await_expression');
	const call = awaited?.namedChildren.find(c => c.type === 'call_expression');
	if (!call || call.childForFieldName('function')?.type !== 'import') return null;
	const args = call.childForFieldName('arguments')?.namedChildren.filter(c => c.type !== 'comment');
	const literal = args?.[0];
	const member = node.childForFieldName('property');
	if (!args || args.length !== 1 || literal?.type !== 'string' || literal.text.includes('\\') || member?.type !== 'property_identifier') return null;
	return {local: `@import:${node.startIndex}`, module: stripQuotes(literal.text), imported: member.text};
}

function runImportQuery(
	q: Parser.Query,
	root: SyntaxNode,
	lang: string,
): RawImport[] {
	const out: RawImport[] = [];

	if (lang === "python") {
		for (const m of q.matches(root)) {
			const map = captureMap(m.captures);
			const fromStmt = map.get("py.from.stmt");
			if (fromStmt) {
				extractPythonFromImport(fromStmt, out);
				continue;
			}
			const mod = map.get("py.imp.mod");
			if (!mod) continue;
			const alias = map.get("py.imp.alias");
			out.push({
				local: alias ? alias.text : mod.text.split(".")[0]!,
				module: mod.text,
				imported: null,
			});
		}
		return out;
	}

	if (lang === "go") {
		for (const m of q.matches(root)) {
			const map = captureMap(m.captures);
			const spec = map.get("go.spec");
			const path = map.get("go.path");
			if (!spec || !path) continue;
			// dot (.) 或 blank (_) 导入有非 package_identifier 的 name 字段，不绑定局部名
			const nameNode = spec.childForFieldName("name");
			const module = stripQuotes(path.text);
			if (!nameNode) {
				const local = module.slice(module.lastIndexOf("/") + 1);
				out.push({ local, module, imported: null });
			} else if (nameNode.type === "package_identifier") {
				out.push({ local: nameNode.text, module, imported: null });
			}
		}
		return out;
	}

	if (lang === "csharp") {
		for (const m of q.matches(root)) {
			const map = captureMap(m.captures);
			const u = map.get("cs.using");
			const eq = map.get("cs.alias_eq");
			if (!u || !eq) continue;
			const eqIdx = u.children.findIndex((c) => c.id === eq.id);
			const alias =
				eq.childForFieldName("name") ?? eq.children.find((k) => k.isNamed);
			const target = eqIdx >= 0 ? u.children[eqIdx + 1] : undefined;
			if (alias && target) {
				out.push({ local: alias.text, module: target.text, imported: null });
			}
		}
		return out;
	}

	// TypeScript / TSX / JavaScript (ESM + re-export + CJS require)
	for (const m of q.matches(root)) {
		const map = captureMap(m.captures);
		const imp = map.get("esm.imp");
		const reexp = map.get("esm.reexp");
		const member = map.get('esm.member');
		if (member) {
			const binding = awaitedImport(member);
			if (binding) out.push(binding);
			continue;
		}
		const src = map.get("esm.src") ?? reexp?.childForFieldName('source');
		if ((imp ?? reexp)?.children.some(c => c.type === 'type')) continue;
		if (imp && src) {
			const module = stripQuotes(src.text);
			const clause = imp.children.find((c) => c.type === "import_clause") ?? null;
			readEsmClause(clause, module, out);
			continue;
		}
		if (reexp) {
			const module = src ? stripQuotes(src.text) : '';
			const forwarded: RawImport[] = [];
			const nsexp = reexp.children.find((c) => c.type === "namespace_export");
			if (nsexp) {
				const nsNode = nsexp.children.find(isIdent);
				if (nsNode) forwarded.push({ local: nsNode.text, module, imported: null });
			} else if (reexp.children.some((c) => c.type === "*")) {
				forwarded.push({ local: "*", module, imported: "*" });
			}
			const clause = reexp.children.find(c => c.type === 'export_clause') ?? null;
			readEsmClause(clause, module, forwarded);
			for (const item of forwarded) {
				const entry = {...item, reexport: src ? 'from' : 'local'};
				out.push(entry);
			}
			continue;
		}
		const cjsName = map.get("cjs.name");
		const cjsSrc = map.get("cjs.src");
		if (cjsName && cjsSrc) {
			const module = stripQuotes(cjsSrc.text);
			if (cjsName.type === "identifier") {
				out.push({ local: cjsName.text, module, imported: null });
			} else if (cjsName.type === "object_pattern") {
				for (const prop of cjsName.children) {
					if (prop.type === "shorthand_property_identifier_pattern") {
						out.push({ local: prop.text, module, imported: prop.text });
					} else if (prop.type === "pair_pattern") {
						const key = prop.childForFieldName("key") ?? prop.children[0];
						const val = prop.childForFieldName("value") ?? prop.children[1];
						if (key && val && isIdent(val)) {
							out.push({ local: val.text, module, imported: key.text });
						}
					}
				}
			}
		}
	}
	return out;
}


/** 创建基于 Tree-sitter Query 的独立导入提取器（供语言包直接复用，消除手写递归遍历）。 */
export function makeQueryImportExtractor(
	langKey: "python" | "typescript" | "go" | "csharp",
): (root: SyntaxNode) => RawImport[] {
	return (root: SyntaxNode): RawImport[] => {
		const lang = root.tree.getLanguage();
		const q = tryCompileQuery(lang, IMPORT_SCM[langKey]);
		if (!q) return [];
		try {
			return runImportQuery(q, root, langKey);
		} finally {
			q.delete();
		}
	};
}

export function findDefaultExportByQuery(
	root: SyntaxNode,
	syn: CompiledSyntax,
): string | null {
	const q = syn.defaultExportQuery;
	if (!q) return null;
	for (const { node } of q.captures(root)) {
		if (!node.children.some(c => c.type === 'default' && syn.exportStmtTokens.has(c.text))) continue;
		for (const c of node.children) {
			if (syn.chunkNodes.has(c.type)) {
				const nameNode = c.childForFieldName("name");
				if (nameNode) return nameNode.text;
			} else if (c.type === "identifier" && !syn.exportStmtTokens.has(c.text)) {
				return c.text;
			}
		}
	}
	return null;
}

function captureMap(
	captures: readonly Parser.QueryCapture[],
): Map<string, SyntaxNode> {
	const m = new Map<string, SyntaxNode>();
	for (const c of captures) m.set(c.name, c.node);
	return m;
}

function extractPythonFromImport(n: SyntaxNode, out: RawImport[]): void {
	let seenImportKw = false;
	let module = "";
	for (const c of n.children) {
		if (c.type === "from") continue;
		if (c.type === "import") {
			seenImportKw = true;
			continue;
		}
		if (!seenImportKw) {
			if (c.type === "dotted_name" || c.type === "relative_import")
				module = c.text;
			continue;
		}
		if (c.type === "dotted_name") {
			out.push({ local: c.text, module, imported: c.text });
		} else if (c.type === "aliased_import") {
			const name = c.childForFieldName("name") ?? c.children[0];
			const alias =
				c.childForFieldName("alias") ?? c.children[c.children.length - 1];
			if (name && alias)
				out.push({ local: alias.text, module, imported: name.text });
		} else if (c.type === "wildcard_import" || c.text === "*") {
			out.push({ local: "*", module, imported: "*" });
		}
	}
}

function readEsmClause(
	clause: SyntaxNode | null,
	module: string,
	out: RawImport[],
): void {
	if (!clause) return;
	const pushSpec = (spec: SyntaxNode): void => {
		if (spec.children.some(c => c.type === 'type')) return;
		const ids = spec.children.filter(isIdent);
		if (ids.length === 1) {
			out.push({ local: ids[0]!.text, module, imported: ids[0]!.text });
		} else if (ids.length >= 2) {
			out.push({
				local: ids[ids.length - 1]!.text,
				module,
				imported: ids[0]!.text,
			});
		}
	};
	for (const c of clause.children) {
		if (c.type === "identifier") {
			out.push({ local: c.text, module, imported: "default" });
		} else if (c.type === "namespace_import") {
			const id = c.children[c.children.length - 1];
			if (id && id.type === "identifier")
				out.push({ local: id.text, module, imported: null });
		} else if (c.type === "named_imports" || c.type === "export_clause") {
			for (const spec of c.children) {
				if (spec.type === "import_specifier" || spec.type === "export_specifier")
					pushSpec(spec);
			}
		} else if (c.type === "import_specifier" || c.type === "export_specifier") {
			pushSpec(c);
		}
	}
}

// ---- 跨模块共享 AST 工具函数（消除多处重复逻辑） ----

export function isIdent(n: SyntaxNode | null | undefined): boolean {
	return (
		n !== null &&
		n !== undefined &&
		(n.type === "identifier" || n.type === "property_identifier")
	);
}

/** 统一提取成员访问的 (obj, attr) 子节点（覆盖 Python/TS/JS/C#/Go 与 C# ?.）。 */
export function memberParts(
	node: SyntaxNode,
	syn: CompiledSyntax,
): { obj: SyntaxNode | null; attr: SyntaxNode | null } {
	if (node.type === "conditional_access_expression") {
		const obj = node.children[0] ?? null;
		const mbe = node.children.find((c) => syn.memberWrapNodes.has(c.type));
		const attr = mbe ? (mbe.namedChildren[0] ?? null) : null;
		return { obj, attr };
	}
	const obj =
		node.childForFieldName("object") ??
		node.childForFieldName("expression") ??
		node.children[0] ??
		null;
	const attr =
		node.childForFieldName("attribute") ??
		node.childForFieldName("property") ??
		node.childForFieldName("name") ??
		node.childForFieldName("field") ??
		node.children[node.children.length - 1] ??
		null;
	return { obj, attr };
}

/** 统一按槽位解析参数名（消除 paramNames / paramTypesOf / assignedNames 三处重复）。 */
export function resolveParamName(
	n: SyntaxNode,
	pack: LangPack,
): SyntaxNode | null {
	const slots = pack.paramNameSlots?.[n.type];
	if (slots) {
		for (const slot of slots) {
			if (slot === "__child0") {
				const c0 = n.children[0] ?? null;
				if (isIdent(c0)) return c0;
			} else if (slot === "__firstIdentifier") {
				const id = n.children.find(isIdent);
				if (id) return id;
			} else {
				const named = n.childForFieldName(slot);
				if (isIdent(named)) return named;
			}
		}
	}
	const named =
		n.childForFieldName("name") ?? n.childForFieldName("pattern") ?? null;
	if (isIdent(named)) return named;
	return isIdent(n) ? n : null;
}

/** 判断 variable_declarator 是否为 CJS require 导入声明（非局部变量遮蔽）。 */
export function isRequireDeclarator(
	n: SyntaxNode,
	syn: CompiledSyntax,
): boolean {
	if (n.type !== "variable_declarator" || syn.requireFnNames.size === 0)
		return false;
	const val = n.childForFieldName("value");
	const fn = val ? (val.childForFieldName("function") ?? val.children[0]) : null;
	return !!fn && fn.type === "identifier" && syn.requireFnNames.has(fn.text);
}

/** 字面量接收者判定：解包括号/断言后查 literalReceivers 表；bytes 前缀按文本区分。 */
export function literalReceiverType(
	node: SyntaxNode,
	syn: CompiledSyntax,
): string | null {
	let n = node;
	while (syn.unwrapNodes.has(n.type)) {
		const inner =
			n.childForFieldName("expression") ??
			n.childForFieldName("value") ??
			n.children.find((c) => c.type !== "(" && c.type !== ")");
		if (!inner) return null;
		n = inner;
	}
	const t = syn.pack.literalReceivers[n.type];
	if (t === undefined) return null;
	if (syn.bytesPrefixTypes.has(t) && /^[bB]['"]/.test(n.text)) return "bytes";
	return t;
}

/** 把 member/attribute 链拍平成点连文本；动态部分（下标、调用结果）返回 null。 */
export function flattenCallTarget(
	node: SyntaxNode,
	syn: CompiledSyntax,
): string | null {
	if (
		isIdent(node) ||
		syn.thisNodes.has(node.type) ||
		node.type === "type_identifier" ||
		node.type === "predefined_type"
	) {
		return node.text;
	}
	if (node.type === "base_expression") return "base";
	if (node.type === "postfix_unary_expression") {
		const hasBang = node.children.some((c) => c.type === "!" || c.text === "!");
		return hasBang && node.children.length >= 2
			? flattenCallTarget(node.children[0]!, syn)
			: null;
	}
	if (node.type === "parenthesized_expression") {
		const inner = node.children.find((c) => c.isNamed) ?? null;
		return inner ? flattenCallTarget(inner, syn) : null;
	}
	if (node.type === "generic_name") {
		const id =
			node.childForFieldName("name") ??
			node.children.find((c) => c.type === "identifier");
		return id ? id.text : null;
	}
	if (node.type === "alias_qualified_name") {
		const inner = node.children[1] ?? null;
		return inner ? flattenCallTarget(inner, syn) : null;
	}
	if (syn.memberNodes.has(node.type)) {
		if (node.type === 'member_expression' && node.parent?.type === 'call_expression' &&
			(syn.pack.name === 'typescript' || syn.pack.name === 'javascript' || syn.pack.name === 'tsx')) {
			const binding = awaitedImport(node);
			if (binding) return binding.local;
		}
		if (node.type === "conditional_access_expression") {
			const expr = node.children[0];
			const binding = node.children.find((c) => syn.memberWrapNodes.has(c.type));
			if (!expr || !binding) return null;
			const objText = flattenCallTarget(expr, syn);
			if (objText === null) return null;
			const id = binding.children.find(isIdent);
			return id ? `${objText}.${id.text}` : null;
		}
		const obj = node.childForFieldName("object") ?? node.children[0];
		const attr =
			node.childForFieldName("attribute") ??
			node.childForFieldName("property") ??
			node.childForFieldName("name") ??
			node.childForFieldName("field");
		if (!obj || !attr) return null;
		const objText = flattenCallTarget(obj, syn);
		if (objText === null) return null;
		if (attr.type === "generic_name") {
			const id =
				attr.childForFieldName("name") ??
				attr.children.find((c) => c.type === "identifier");
			return id && isIdent(id) ? `${objText}.${id.text}` : null;
		}
		if (isIdent(attr) || attr.type === "field_identifier") {
			return `${objText}.${attr.text}`;
		}
	}
	return null;
}

/** 构造类型名剥壳：identifier / generic_name / qualified_name / typeWrapNodes。 */
export function ctorTypeName(
	node: SyntaxNode,
	syn: CompiledSyntax,
): string | null {
	if (
		node.type === "identifier" ||
		node.type === "type_identifier" ||
		node.type === "predefined_type"
	) {
		return node.text;
	}
	if (syn.typeWrapNodes.has(node.type)) {
		const inner = node.children.find((c) => c.isNamed);
		return inner ? ctorTypeName(inner, syn) : null;
	}
	if (syn.typeNameNodes.has(node.type) && node.type === "generic_name") {
		const name = node.childForFieldName("name") ?? node.children[0];
		return name && (name.type === "identifier" || name.type === "type_identifier")
			? name.text
			: null;
	}
	if (syn.typeNameNodes.has(node.type) && node.type === "qualified_name") {
		const last = node.children[node.children.length - 1];
		return last ? ctorTypeName(last, syn) : null;
	}
	return null;
}
