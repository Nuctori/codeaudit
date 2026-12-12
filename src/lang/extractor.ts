import {extensionReceiver} from './modern';
import { createHash } from "node:crypto";
import {parseOriginal} from '../loader';
import type Parser from "web-tree-sitter";
import type {
	FileEventInfo,
	LangPack,
	RawCall,
	RawChunk,
	RawFileFacts,
	SyntaxNode,
} from "./pack";
import { UNRESOLVED_TARGET } from "./pack";
import { declarationRange, invocationRange } from './ranges';
import {
	type CompiledSyntax,
	collectErrorLines,
	compileSyntax,
	computeChunkMetrics,
	ctorTypeName,
	extractImportsByQuery,
	findDefaultExportByQuery,
	flattenCallTarget,
	isIdent,
	isRequireDeclarator,
	literalReceiverType,
	memberParts,
	normalizeCode,
	resolveParamName,
} from "./ts-query";

/**
 * 通用提取器：由预编译的 Tree-sitter Query 与 TreeCursor 驱动。
 *
 * 公理1（边的守恒）：每个调用点归属最近的 chunk；不归属具名 chunk 的调用进 "<module>"。
 * 资源安全：extract() 通过 try/finally 立即释放 WASM TSTree；dispose() 释放 Query 与 Parser。
 */
export class Extractor {
	private readonly parser: Parser;
	private readonly syn: CompiledSyntax;

	constructor(
		ParserCtor: typeof Parser,
		private readonly pack: LangPack,
		language: Parser.Language,
	) {
		this.parser = new ParserCtor();
		this.parser.setLanguage(language);
		this.syn = compileSyntax(pack, language);
	}

	/** 释放预编译 Tree-sitter Query 与 WASM Parser 句柄。 */
	dispose(): void {
		this.syn.dispose();
		this.parser.delete();
	}

	extract(
		source: string,
		file: string,
		precomputedHash?: string,
	): RawFileFacts {
		const {tree, language} = parseOriginal(this.parser, source, file);

		try {
			const root = tree.rootNode;

			const chunks: RawChunk[] = [];
			let lineCount = 1;
			for (let i = 0; i < source.length; i++)
				if (source.charCodeAt(i) === 10) lineCount++;
			const moduleChunk = fresh("<module>", 1, lineCount, "", null, "module");
			const stack: MutableChunk[] = [moduleChunk];

			const visit = (node: SyntaxNode): void => {
				// static 字段/构造器子树归独立 "<static-init>" 合成 chunk
				if (
					this.syn.staticModifiers.size > 0 &&
					(node.type === "field_declaration" ||
						node.type === "constructor_declaration") &&
					node.children.some((c) => this.syn.staticModifiers.has(c.text))
				)
					return;

				// 编译期操作符（typeof/default/nameof）无运行时求值，跳过子树
				if (
					this.syn.compileTimeOps.size > 0 &&
					node.type === "invocation_expression"
				) {
					const fn = node.childForFieldName("function") ?? node.children[0];
					if (fn && fn.type === "identifier" && this.syn.compileTimeOps.has(fn.text))
						return;
				}

				const cjsName = this.cjsExportName(node);
				const isChunk = this.syn.chunkNodes.has(node.type) || cjsName !== null;
				let pushed = false;
				if (isChunk) {
					const name = cjsName ?? this.chunkName(node);
					if (name !== null) {
						const metrics = computeChunkMetrics(node, this.syn);
						const mc = fresh(
							name,
							node.startPosition.row + 1,
							node.endPosition.row + 1,
							normalizeCode(node),
							this.ownerClass(node),
							this.syn.classNodes.has(node.type) ? "class" : "function",
						);
						const nameRange = declarationRange(node, name);
						if (nameRange) Object.assign(mc, { nameRange });
						mc.nesting = metrics.nesting;
						mc.complexity = metrics.complexity;
						mc.params = this.paramNames(node);
						mc.paramTypes = this.paramTypesOf(node);
						const locals = this.chunkLocalsOf(node, mc.params);
						mc.assigned = locals.assigned;
						mc.declared = locals.declared;
						mc.localBindings = locals.localBindings;
						chunks.push(mc as RawChunk);
						stack.push(mc);
						pushed = true;
					}
				}

				const top = stack[stack.length - 1]!;
				if (this.syn.callNodes.has(node.type)) {
					top.calls.push(this.callOf(node, top.localBindings));
				}

				if (
					this.syn.propertyReadNodes.has(node.type) &&
					this.isPropertyRead(node) &&
					!(node.type === "identifier" && top.params.includes(node.text))
				) {
					top.calls.push(this.propertyReadOf(node));
				}

				if (cjsName === null) {
					for (const w of this.stateWritePos(node, top)) {
						if (!top.stateWrites.includes(w)) top.stateWrites.push(w);
					}
				}
				for (const r of this.stateReadPos(node, top)) {
					if (!top.stateReads.includes(r)) top.stateReads.push(r);
				}

				const thrown = this.thrownTypeOf(node);
				if (thrown !== null && !top.thrownTypes.includes(thrown)) {
					top.thrownTypes.push(thrown);
				}
				const caught = this.catchTypeOf(node);
				if (caught !== null && !top.catches.includes(caught)) {
					top.catches.push(caught);
				}

				for (const child of node.children) visit(child);
				if (pushed) stack.pop();
			};

			visit(root);
			moduleChunk.assigned = this.moduleAssignedNames(root);
			chunks.unshift(moduleChunk as RawChunk);

			// 单趟收集全文件类元数据（继承、虚方法、类字段、事件表、静态初始化器）
			const cf = this.collectClassFacts(root);
			if (cf.staticInit.length > 0) chunks.push(...cf.staticInit);

			const errorLines = root.hasError ? collectErrorLines(tree) : undefined;
			return {
				file,
				lang: this.pack.name,
				contentHash:
					precomputedHash ??
					createHash("sha256").update(source, "utf8").digest("hex"),
				chunks,
				imports: language ? modernAliases(root) : extractImportsByQuery(root, this.syn),
				defaultExport: language ? null : findDefaultExportByQuery(root, this.syn),
				moduleBindings: this.moduleBindingsOf(root),
				classExtends: cf.classExtends,
				hasDynamicExtends: cf.hasDynamicExtends || undefined,
				virtualMembers: cf.virtualMembers,
				events: cf.events,
				memberNames: cf.memberNames,
				parseError: root.hasError,
				errorLines,
			};
		} finally {
			tree.delete();
		}
	}

	// ---- 模块级与局部绑定 ----

	private moduleBindingsOf(root: SyntaxNode): Record<string, string> {
		const bindings: Record<string, string> = {};
		for (const stmt0 of root.children) {
			let stmt = stmt0;
			if (
				this.syn.stmtWrapNodes.has(stmt.type) &&
				this.syn.exportStmtNodes.has(stmt.type)
			) {
				const decl = stmt.children.find((c) => this.syn.declNodes.has(c.type));
				if (decl)
					stmt = decl.children.find((c) => this.syn.declNodes.has(c.type)) ?? stmt;
			} else if (this.syn.stmtWrapNodes.has(stmt.type)) {
				const inner = stmt.children[0];
				if (inner && this.syn.bindAssigns.has(inner.type)) stmt = inner;
			}
			if (this.syn.bindAssigns.has(stmt.type) || this.syn.declNodes.has(stmt.type)) {
				const left =
					stmt.childForFieldName("left") ?? stmt.childForFieldName("name");
				const value =
					stmt.childForFieldName("right") ?? stmt.childForFieldName("value");
				if (left && isIdent(left) && value) {
					const cls = this.ctorClsOf(value);
					if (cls !== null) bindings[left.text] = cls;
					else delete bindings[left.text];
				}
			} else if (this.syn.chunkNodes.has(stmt.type)) {
				const nameNode = stmt.childForFieldName("name");
				if (nameNode) delete bindings[nameNode.text];
			}
		}
		return bindings;
	}

	/** 合并收集 chunk 内的 assigned / declared / localBindings，消除三次重复子树遍历。 */
	private chunkLocalsOf(
		root: SyntaxNode,
		params: readonly string[],
	): {
		assigned: string[];
		declared: string[];
		localBindings: Record<string, string> | undefined;
	} {
		const assigned: string[] = [];
		const declared: string[] = [];
		const bindCounts: Record<string, { count: number; cls: string }> = {};
		const paramSet = new Set(params);

		const collectPattern = (n: SyntaxNode): void => {
			if (
				n.type === "shorthand_property_identifier_pattern" ||
				isIdent(n)
			) {
				declared.push(n.text);
			} else {
				for (const c of n.children) collectPattern(c);
			}
		};

		const walk = (n: SyntaxNode, inNested: boolean): void => {
			const entersNested =
				n !== root && this.syn.nestedFnBoundaryNodes.has(n.type);
			const nested = inNested || entersNested;

			// 1. declaredNames（含解构绑定）
			if (n.type === "variable_declarator") {
				const left = n.childForFieldName("name") ?? n.children[0];
				if (left) {
					if (isIdent(left)) declared.push(left.text);
					else collectPattern(left);
				}
			}

			// 2. localBindings（仅当前作用域，不跨嵌套函数边界）
			if (
				!nested &&
				(this.syn.declNodes.has(n.type) || this.syn.bindAssigns.has(n.type))
			) {
				const left =
					n.childForFieldName("left") ??
					n.childForFieldName("name") ??
					n.children[0] ??
					null;
				let value =
					n.childForFieldName("right") ??
					n.childForFieldName("value") ??
					n.children[n.children.length - 1] ??
					null;
				if (value && this.syn.valueWrapNodes.has(value.type)) {
					value =
						value.childForFieldName("value") ??
						value.children[value.children.length - 1] ??
						null;
				}
				if (left && isIdent(left) && value && !paramSet.has(left.text)) {
					const cls = this.ctorClsOf(value);
					const b = bindCounts[left.text] ?? { count: 0, cls: "" };
					b.count++;
					if (cls !== null) b.cls = cls;
					bindCounts[left.text] = b;
				}
			}

			// 3. assignedNames（流不敏感遮蔽守卫，仅对 root 后代收集）
			if (n !== root) {
				if (this.syn.assignmentTargets.has(n.type)) {
					if (!isRequireDeclarator(n, this.syn)) {
						const left =
							n.childForFieldName("left") ??
							n.childForFieldName("name") ??
							n.children[0] ??
							null;
						if (left && isIdent(left)) assigned.push(left.text);
					}
				} else if (this.syn.paramListNodeTypes.has(n.type)) {
					for (const c of n.children) {
						const pn = resolveParamName(c, this.pack);
						if (pn) assigned.push(pn.text);
					}
				} else if (this.syn.foreachNodes.has(n.type)) {
					const kids = n.children;
					const inIdx = kids.findIndex(
						(c) => c.type === this.pack.foreachInToken,
					);
					for (let i = 0; i < kids.length && (inIdx < 0 || i < inIdx); i++) {
						if (isIdent(kids[i])) {
							assigned.push(kids[i]!.text);
							break;
						}
					}
				} else if (this.syn.catchNodes.has(n.type)) {
					const id = n.children.find(isIdent);
					if (id) assigned.push(id.text);
				}
			}

			for (const c of n.children) walk(c, nested);
		};

		walk(root, false);

		const lb: Record<string, string> = {};
		for (const [name, b] of Object.entries(bindCounts)) {
			if (b.count === 1 && b.cls !== "") lb[name] = b.cls;
		}
		return {
			assigned,
			declared,
			localBindings: Object.keys(lb).length > 0 ? lb : undefined,
		};
	}

	private moduleAssignedNames(root: SyntaxNode): string[] {
		const out: string[] = [];
		const walk = (n: SyntaxNode): void => {
			if (n !== root && this.syn.moduleAssignBoundary.has(n.type)) return;
			if (
				this.syn.assignmentTargets.has(n.type) &&
				!isRequireDeclarator(n, this.syn)
			) {
				const left =
					n.childForFieldName("left") ??
					n.childForFieldName("name") ??
					n.children[0] ??
					null;
				if (left && isIdent(left)) out.push(left.text);
			}
			for (const c of n.children) walk(c);
		};
		for (const c of root.children) walk(c);
		return out;
	}

	private ctorClsOf(value: SyntaxNode): string | null {
		const typeField = this.pack.ctorTypeFields?.[value.type];
		if (this.syn.ctorCallNodes.has(value.type) && typeField !== undefined) {
			if (this.pack.trustedCtor === false) return null;
			const ctor = value.childForFieldName(typeField) ?? value.children[1] ?? null;
			return ctor ? ctorTypeName(ctor, this.syn) : null;
		}
		if (this.syn.callShapes.has(value.type)) {
			const fn = value.childForFieldName("function") ?? value.children[0];
			if (fn && isIdent(fn) && !this.syn.requireFnNames.has(fn.text)) return fn.text;
		}
		return null;
	}

	// ---- 单趟类元数据收集（合并原 5 次全树遍历为 1 次） ----

	private collectClassFacts(root: SyntaxNode): {
		classExtends: Record<string, readonly string[]>;
		hasDynamicExtends: boolean;
		virtualMembers: Record<string, readonly string[]> | undefined;
		memberNames: Record<string, readonly string[]> | undefined;
		events: Record<string, Readonly<Record<string, FileEventInfo>>> | undefined;
		staticInit: RawChunk[];
	} {
		const classExtends: Record<string, string[]> = {};
		let hasDynamicExtends = false;
		const virtualMembers: Record<string, string[]> = {};
		const memberNames: Record<string, string[]> = {};
		const events: Record<string, Record<string, FileEventInfo>> = {};
		const staticInit: RawChunk[] = [];

		const hasVirtualLogic =
			this.syn.methodNodes.size > 0 &&
			(this.syn.virtualModifiers.size > 0 ||
				this.syn.interfaceNodes.size > 0 ||
				this.pack.interfaceHeuristicMinBases !== undefined);
		const hasMemberLogic = this.syn.memberNameNodes.size > 0;
		const hasEventLogic =
			this.syn.eventFieldNodes.size > 0 && this.syn.eventSubscribeOps.size > 0;
		const hasStaticLogic = this.syn.staticModifiers.size > 0;

		const collectStaticCalls = (node: SyntaxNode, chunk: MutableChunk): void => {
			if (this.syn.callNodes.has(node.type)) {
				chunk.calls.push(this.callOf(node, undefined));
			} else if (
				this.syn.propertyReadNodes.has(node.type) &&
				this.isPropertyRead(node)
			) {
				chunk.calls.push(this.propertyReadOf(node));
			}
			for (const c of node.children) collectStaticCalls(c, chunk);
		};

		const visitClass = (n: SyntaxNode): void => {
			if (!this.syn.classNodes.has(n.type)) {
				for (const c of n.children) visitClass(c);
				return;
			}
			const nameNode = n.childForFieldName("name");
			if (!nameNode) {
				for (const c of n.children) visitClass(c);
				return;
			}
			const clsName = nameNode.text;

			// 1. 继承边
			const bases: string[] = [];
			const pushBase = (c: SyntaxNode): void => {
				if (this.syn.heritageSkipNodes.has(c.type) || c.type === "ERROR") return;
				if (isIdent(c) || c.type === "type_identifier") {
					bases.push(c.text);
				} else if (this.syn.heritageWrapNodes.has(c.type)) {
					for (const k of c.children) if (k.isNamed) pushBase(k);
				} else if (
					this.syn.typeNameNodes.has(c.type) &&
					(c.type === "generic_name" || c.type === "qualified_name")
				) {
					const t = ctorTypeName(c, this.syn);
					if (t !== null) bases.push(t);
					else hasDynamicExtends = true;
				} else if (c.type === "alias_qualified_name") {
					const inner =
						c.children.find((k) => k.isNamed && k.type !== "identifier") ??
						c.children.filter((k) => k.isNamed).at(-1);
					if (inner) pushBase(inner);
					else hasDynamicExtends = true;
				} else if (this.syn.heritageCtorBaseNodes.has(c.type)) {
					const typeChild = c.children
						.filter((k) => k.isNamed && k.type !== "argument_list")
						.at(-1);
					if (typeChild) pushBase(typeChild);
					else hasDynamicExtends = true;
				} else {
					hasDynamicExtends = true;
				}
			};

			const heritageField = this.pack.heritageFields?.[n.type];
			const heritageContainer =
				heritageField !== undefined
					? n.childForFieldName(heritageField)
					: (n.childForFieldName("base_list") ??
						n.children.find((c) => this.syn.heritageNodes.has(c.type)) ??
						null);
			if (heritageContainer) {
				for (const c of heritageContainer.children) if (c.isNamed) pushBase(c);
			}
			if (bases.length > 0) classExtends[clsName] = bases;

			// 2. 类体单趟扫描：virtualMembers / memberNames / events / staticInit + 嵌套类递归
			const namedBases = heritageContainer
				? heritageContainer.children.filter((c) => c.isNamed).length
				: 0;
			const allVirtual =
				namedBases >= (this.pack.interfaceHeuristicMinBases ?? Infinity);
			const isInterface = this.syn.interfaceNodes.has(n.type);
			const isPartial =
				hasEventLogic && n.children.some((c) => c.text === "partial");
			const clsEvents: Record<string, FileEventInfo> = {};
			const sic = hasStaticLogic
				? fresh(
						"<static-init>",
						n.startPosition.row + 1,
						n.endPosition.row + 1,
						"",
						clsName,
						"function",
					)
				: null;
			const sicParts: string[] = [];

			const walkBody = (node: SyntaxNode): void => {
				if (node !== n && this.syn.classNodes.has(node.type)) {
					visitClass(node); // 嵌套类独立归属
					return;
				}

				if (hasVirtualLogic && this.syn.methodNodes.has(node.type)) {
					const mn = node.childForFieldName("name");
					if (mn) {
						const sealed = node.children.some((x) =>
							this.syn.sealedModifiers.has(x.text),
						);
						const virtual = node.children.some((x) =>
							this.syn.virtualModifiers.has(x.text),
						);
						if (!sealed && (allVirtual || virtual || isInterface)) {
							(virtualMembers[clsName] ??= []).push(mn.text);
						}
					}
				}

				if (hasMemberLogic && this.syn.memberNameNodes.has(node.type)) {
					const nm = node.children.find(isIdent);
					if (nm) (memberNames[clsName] ??= []).push(nm.text);
					return;
				}

				if (hasEventLogic && this.syn.eventFieldNodes.has(node.type)) {
					const vdecl = node.children.find(
						(c) => c.type === "variable_declaration",
					);
					const vd = vdecl?.children.find(
						(c) => c.type === "variable_declarator",
					);
					const en = vd?.childForFieldName("name") ?? vd?.children[0];
					if (en) {
						const info: FileEventInfo = {
							private: node.children.some((x) => x.text === "private"),
							handlers: [],
							incomplete: isPartial,
						};
						const rhs = vd?.children.find(
							(c) => c.type === "equals_value_clause",
						)?.namedChildren[0];
						if (rhs && rhs.type === "identifier") info.handlers.push(rhs.text);
						clsEvents[en.text] = info;
					}
					return;
				}

				if (
					hasEventLogic &&
					node.type === "assignment_expression" &&
					node.children.some(
						(c) =>
							c.type === "assignment_operator" &&
							this.syn.eventSubscribeOps.has(c.text),
					)
				) {
					const left = node.childForFieldName("left") ?? node.children[0];
					const right = node.childForFieldName("right") ?? node.namedChildren[1];
					if (left && right) {
						if (left.type === "identifier") {
							const ev = clsEvents[left.text];
							if (ev) {
								if (right.type === "identifier") ev.handlers.push(right.text);
								else ev.incomplete = true;
							}
						} else if (left.type === "member_access_expression") {
							const prop = left.childForFieldName("property");
							const ev = prop && clsEvents[prop.text];
							if (ev) ev.incomplete = true;
						}
					}
				}

				if (
					sic &&
					(node.type === "field_declaration" ||
						node.type === "constructor_declaration") &&
					node.children.some((c) => this.syn.staticModifiers.has(c.text))
				) {
					let target: SyntaxNode | null = null;
					if (node.type === "field_declaration") {
						const vdecl = node.children.find(
							(c) => c.type === "variable_declaration",
						);
						const vd = vdecl?.children.find(
							(c) => c.type === "variable_declarator",
						);
						target =
							vd?.children.find((c) => c.type === "equals_value_clause") ?? null;
					} else {
						target =
							node.childForFieldName("body") ??
							node.children[node.children.length - 1] ??
							null;
					}
					if (target) {
						collectStaticCalls(target, sic);
						sicParts.push(normalizeCode(node));
					}
					return;
				}

				for (const c of node.children) walkBody(c);
			};

			for (const c of n.children) walkBody(c);

			if (Object.keys(clsEvents).length > 0) events[clsName] = clsEvents;
			if (sic && sicParts.length > 0) {
				sic.normText = sicParts.join(" ");
				staticInit.push(sic as RawChunk);
			}
		};

		visitClass(root);
		return {
			classExtends,
			hasDynamicExtends,
			virtualMembers:
				Object.keys(virtualMembers).length > 0 ? virtualMembers : undefined,
			memberNames: Object.keys(memberNames).length > 0 ? memberNames : undefined,
			events: Object.keys(events).length > 0 ? events : undefined,
			staticInit,
		};
	}

	// ---- 状态读写与异常 ----

	private stateWritePos(node: SyntaxNode, chunk: MutableChunk): string[] {
		if (this.syn.writeStmts.has(node.type)) {
			return node.children
				.filter((c) => c.type === "identifier")
				.map((c) => c.text);
		}
		if (this.syn.writeAssigns.has(node.type)) {
			if (this.syn.initializerParentNodes.has(node.parent?.type ?? "")) return [];
			const left = node.childForFieldName("left") ?? node.children[0];
			if (left?.type === "expression_list") {
				return left.namedChildren.flatMap(item => {
					const pos = this.externalWritePos(item, chunk);
					return pos === null ? [] : [pos];
				});
			}
			const pos = this.externalWritePos(left, chunk);
			return pos !== null ? [pos] : [];
		}
		if (this.syn.writeUpdates.has(node.type)) {
			const pos = this.externalWritePos(
				node.childForFieldName("argument") ?? node.children[0],
				chunk,
			);
			return pos !== null ? [pos] : [];
		}
		if (this.syn.writeUnary.has(node.type)) {
			if (!node.children.some((c) => this.syn.incDecTokens.has(c.text)))
				return [];
			const pos = this.externalWritePos(
				node.children.find((c) => c.isNamed) ?? null,
				chunk,
			);
			return pos !== null ? [pos] : [];
		}
		return [];
	}

	private stateReadPos(node: SyntaxNode, chunk: MutableChunk): string[] {
		if (node.type === "identifier") {
			const p = node.parent;
			if (p && (this.syn.memberNodes.has(p.type) || this.syn.memberWrapNodes.has(p.type)))
				return [];
			if (p && p.childForFieldName("name")?.id === node.id) return [];
			if (p && this.syn.declNodes.has(p.type) && p.children[0]?.id === node.id)
				return [];
			const pp = p?.parent;
			if (
				pp &&
				this.syn.declNodes.has(pp.type) &&
				pp.children[0]?.id === p?.id &&
				this.syn.patternNameNodes.has(p?.type ?? "")
			)
				return [];
			if (p && this.syn.foreachNodes.has(p.type)) {
				const kids = p.children;
				const inIdx = kids.findIndex((c) => c.type === this.pack.foreachInToken);
				if (inIdx >= 0 && kids.some((c, i) => c.id === node.id && i < inIdx))
					return [];
			}
			if (
				p &&
				(this.syn.catchNodes.has(p.type) || this.syn.patternNameNodes.has(p.type))
			)
				return [];
			return !chunk.params.includes(node.text) &&
				!chunk.assigned.includes(node.text)
				? [node.text]
				: [];
		}
		if (!this.syn.memberNodes.has(node.type)) return [];

		const parent = node.parent;
		if (this.pack.name === "go" && parent?.type === "expression_list") {
			const stmt = parent.parent;
			if (stmt?.childForFieldName("left")?.id === parent.id &&
				stmt.children.some(c => c.type === "=" || c.type === ":=")) return [];
		}
		if (
			parent && this.pack.name !== "go" &&
			(this.syn.writeAssigns.has(parent.type) ||
				this.syn.writeUpdates.has(parent.type))
		) {
			const left = parent.childForFieldName("left") ?? parent.children[0] ?? null;
			if (left && left.id === node.id) return [];
		}
		if (
			parent &&
			(this.syn.callShapes.has(parent.type) ||
				this.syn.ctorCallNodes.has(parent.type))
		) {
			const fn =
				parent.childForFieldName("function") ??
				parent.childForFieldName("constructor") ??
				parent.children[0] ??
				null;
			if (fn && fn.id === node.id) return [];
		}
		if (
			parent &&
			parent.type === "conditional_access_expression" &&
			this.syn.memberNodes.has(parent.type)
		) {
			const gp = parent.parent;
			if (
				gp &&
				(this.syn.callShapes.has(gp.type) || this.syn.ctorCallNodes.has(gp.type))
			) {
				const fn = gp.childForFieldName("function") ?? gp.children[0] ?? null;
				if (fn && fn.id === parent.id) return [];
			}
		}

		const { obj, attr: attrNode } = memberParts(node, this.syn);
		if (!obj || !attrNode) return [];
		if (this.syn.selfNames.has(obj.text)) return [`self.${attrNode.text}`];
		if (obj.type === "identifier") {
			return chunk.params.includes(obj.text) || !chunk.assigned.includes(obj.text)
				? [`${obj.text}.${attrNode.text}`]
				: [];
		}
		const root = this.subscriptRoot(obj);
		return root !== null ? [`${root}.⊤`] : ["⊤"];
	}

	private subscriptRoot(node: SyntaxNode): string | null {
		let n: SyntaxNode | null = node;
		for (let i = 0; i < 8 && n !== null; i++) {
			if (n.type === "identifier") return n.text;
			n =
				n.childForFieldName("value") ??
				n.childForFieldName("object") ??
				n.childForFieldName("function") ??
				n.children[0] ??
				null;
		}
		return null;
	}

	private catchTypeOf(node: SyntaxNode): string | null {
		if (!this.syn.catchNodes.has(node.type)) return null;
		const decl = node.children.find((c) => this.syn.catchDeclNodes.has(c.type));
		if (decl) {
			const typ = decl.childForFieldName("type") ?? null;
			return typ ? (ctorTypeName(typ, this.syn) ?? "*") : "*";
		}
		const typ = node.children.find(
			(c) =>
				c.type === "identifier" ||
				this.syn.memberNodes.has(c.type) ||
				this.syn.catchMultiTypeNodes.has(c.type),
		);
		if (!typ || this.syn.catchMultiTypeNodes.has(typ.type)) return "*";
		return typ.text;
	}

	private thrownTypeOf(node: SyntaxNode): string | null {
		if (!this.syn.throwNodes.has(node.type)) return null;
		const argField = this.pack.throwArgFields?.[node.type];
		if (argField === undefined) {
			const exc = node.children.find(
				(c) => c.type === "call" || c.type === "identifier" || c.type === "attribute",
			);
			if (!exc) return "*";
			const target =
				exc.type === "call"
					? (exc.childForFieldName("function") ?? exc.children[0])
					: exc;
			const flat = target ? flattenCallTarget(target, this.syn) : null;
			return flat !== null ? flat.split(".").pop()! : "*";
		}
		const arg =
			node.childForFieldName(argField) ??
			node.children.find((c) => c.type !== "throw");
		if (!arg) return "*";
		if (arg.type === "new_expression") {
			const typeField = this.pack.ctorTypeFields?.[arg.type];
			const ctor =
				typeField !== undefined
					? (arg.childForFieldName(typeField) ?? arg.children[1])
					: null;
			return ctor && ctor.type === "identifier" ? ctor.text : "*";
		}
		return arg.type === "identifier" ? arg.text : "*";
	}

	private externalWritePos(
		left: SyntaxNode | null | undefined,
		chunk: MutableChunk,
	): string | null {
		if (!left) return null;
		if (isIdent(left)) {
			if (chunk.kind === "module" || this.pack.assignmentScopesLocals) return null;
			if (chunk.declared.includes(left.text) || chunk.params.includes(left.text))
				return null;
			if (this.pack.bareNameMeansThisInMethod && this.inClassMemberBody(left))
				return `self.${left.text}`;
			return left.text;
		}
		if (
			this.syn.memberNodes.has(left.type) &&
			left.type !== "conditional_access_expression"
		) {
			const { obj, attr } = memberParts(left, this.syn);
			if (obj && attr) {
				if (this.syn.selfNames.has(obj.text)) return `self.${attr.text}`;
				if (
					obj.type === "identifier" &&
					(chunk.params.includes(obj.text) || !chunk.assigned.includes(obj.text))
				) {
					return `${obj.text}.${attr.text}`;
				}
			}
			const root =
				obj && !isIdent(obj) ? this.subscriptRoot(obj) : null;
			return root !== null ? `${root}.⊤` : null;
		}
		if (
			left.type === "subscript" ||
			left.type === "subscript_expression" ||
			left.type === "element_access_expression"
		) {
			const obj =
				left.childForFieldName("object") ??
				left.childForFieldName("expression") ??
				left.children[0] ??
				null;
			if (!obj) return null;
			if (isIdent(obj)) {
				if (chunk.kind === "module") return null;
				if (chunk.params.includes(obj.text)) return obj.text;
				if (this.pack.bareNameMeansThisInMethod && this.inClassMemberBody(obj)) {
					return chunk.declared.includes(obj.text) ? null : `self.${obj.text}`;
				}
				if (
					chunk.declared.includes(obj.text) ||
					chunk.assigned.includes(obj.text)
				)
					return null;
				return obj.text;
			}
			if (
				obj.type === "member_expression" ||
				obj.type === "member_access_expression" ||
				obj.type === "attribute"
			) {
				return this.externalWritePos(obj, chunk);
			}
		}
		return null;
	}

	private inClassMemberBody(node: SyntaxNode | null | undefined): boolean {
		let p = node?.parent;
		while (p) {
			if (this.syn.classMemberBodyNodes.has(p.type)) return true;
			if (this.syn.classMemberBodyStopNodes.has(p.type)) return false;
			p = p.parent;
		}
		return false;
	}

	// ---- 参数、Chunk 命名与归属 ----

	private paramNames(root: SyntaxNode): string[] {
		const params = root.childForFieldName(
			this.pack.paramListField ?? "parameters",
		);
		if (!params) return [];
		const out: string[] = [];
		const receiverName = extensionReceiver(root);
		if (receiverName) out.push(receiverName);
		// A pointer receiver is an implicit parameter; a value receiver is a local copy.
		if (this.pack.name === "go") {
			const receiver = root.childForFieldName("receiver")?.firstNamedChild;
			const name = receiver?.childForFieldName("name");
			if (name && receiver?.childForFieldName("type")?.type === "pointer_type") out.push(name.text);
		}
		for (const c of params.children) {
			if (this.syn.paramNodes.has(c.type)) {
				const named = c.childForFieldName("name");
				if (named && isIdent(named)) {
					out.push(named.text);
					continue;
				}
			}
			const pn = resolveParamName(c, this.pack);
			if (pn) out.push(pn.text);
		}
		return out;
	}

	private paramTypesOf(root: SyntaxNode): Record<string, string> {
		const out: Record<string, string> = {};
		const params = root.childForFieldName(
			this.pack.paramListField ?? "parameters",
		);
		if (!params) return out;
		for (const c of params.children) {
			if (!this.syn.paramNodes.has(c.type)) continue;
			const name = resolveParamName(c, this.pack);
			let ty = c.childForFieldName(this.pack.paramTypeField ?? "type");
			while (ty && this.syn.typeWrapNodes.has(ty.type)) {
				ty = ty.children.find((x) => x.isNamed) ?? null;
			}
			if (!name || !ty) continue;
			const t = ctorTypeName(ty, this.syn);
			if (t !== null) out[name.text] = t;
			else if (this.syn.objectLiteralTypeNodes.has(ty.type)) {
				out[name.text] = "__objectLiteral";
			}
		}
		return out;
	}

	private cjsExportName(node: SyntaxNode): string | null {
		if (!this.syn.writeAssigns.has(node.type)) return null;
		const left = node.childForFieldName("left") ?? node.children[0] ?? null;
		if (!left || !this.syn.memberNodes.has(left.type)) return null;
		const { obj, attr } = memberParts(left, this.syn);
		if (
			!obj ||
			!attr ||
			attr.type !== "property_identifier" ||
			!this.syn.cjsExportObjNames.has(obj.text)
		)
			return null;
		const value =
			node.childForFieldName("right") ??
			node.children[node.children.length - 1] ??
			null;
		return value && this.syn.fnLiteralNodes.has(value.type) ? attr.text : null;
	}

	private chunkName(node: SyntaxNode): string | null {
		if (this.syn.lambdaNodes.has(node.type)) {
			let p = node.parent;
			while (p && p.type === "parenthesized_expression") p = p.parent;
			if (p && this.syn.lambdaAssignNodes.has(p.type)) {
				const left = p.childForFieldName("left") ?? p.children[0] ?? null;
				if (left && left.type === "identifier") return left.text;
			}
			return null;
		}
		if (node.type === "variable_declarator") {
			const value = node.childForFieldName("value");
			if (!value || !this.syn.fnLiteralNodes.has(value.type)) return null;
			const nameNode = node.childForFieldName("name") ?? node.children[0];
			return nameNode ? nameNode.text : null;
		}
		const nameNode = node.childForFieldName("name");
		return nameNode ? nameNode.text : null;
	}

	private ownerClass(node: SyntaxNode): string | null {
		let p = node.parent;
		while (p) {
			if (this.syn.classNodes.has(p.type)) {
				const n = p.childForFieldName("name");
				return n ? n.text : null;
			}
			p = p.parent;
		}
		return null;
	}

	// ---- 调用点、属性读取与接收者类型 ----

	private callOf(node: SyntaxNode, localBindings: Record<string, string> | undefined): RawCall {
		const call = this.rawCallOf(node, localBindings);
		const callRange = invocationRange(node);
		return callRange ? { ...call, callRange } : call;
	}

	private rawCallOf(
		node: SyntaxNode,
		localBindings: Record<string, string> | undefined,
	): RawCall {
		const argFns = this.argFnsOf(node);
		const unresolved = (): RawCall => ({
			target: UNRESOLVED_TARGET,
			obj: null,
			attr: UNRESOLVED_TARGET,
			receiver: null,
			argFns,
		});

		if (
			this.syn.ctorCallNodes.has(node.type) &&
			this.syn.ctorMarkNodes.has(node.type)
		) {
			const typeNode =
				node.childForFieldName(this.pack.ctorTypeFields?.[node.type] ?? "") ??
				null;
			const name = typeNode ? ctorTypeName(typeNode, this.syn) : null;
			return name !== null
				? {
						target: `new ${name}`,
						obj: null,
						attr: UNRESOLVED_TARGET,
						receiver: null,
						argFns,
						ctor: name,
					}
				: unresolved();
		}

		const ctorField = this.pack.ctorTypeFields?.[node.type];
		const fn =
			this.syn.ctorCallNodes.has(node.type) && ctorField !== undefined
				? (node.childForFieldName(ctorField) ?? node.children[0])
				: (node.childForFieldName("function") ?? node.children[0]);
		if (!fn) return unresolved();

		const flat = flattenCallTarget(fn, this.syn);
		if (flat === null) {
			if (this.syn.memberNodes.has(fn.type)) {
				const obj = fn.childForFieldName("object") ?? fn.children[0];
				const attr =
					fn.childForFieldName("attribute") ??
					fn.childForFieldName("property") ??
					fn.children[fn.children.length - 1];
				if (obj && attr && isIdent(attr)) {
					const r = this.receiverTypeOf(obj, localBindings);
					if (r !== null) {
						return {
							target: UNRESOLVED_TARGET,
							obj: obj.type === "identifier" ? obj.text : null,
							attr: attr.text,
							receiver: r,
							argFns,
						};
					}
				}
			}
			return unresolved();
		}

		const dot = flat.indexOf(".");
		return dot === -1
			? { target: flat, obj: null, attr: flat, receiver: null, argFns }
			: {
					target: flat,
					obj: flat.slice(0, dot),
					attr: flat.slice(dot + 1),
					receiver: null,
					argFns,
				};
	}

	private isPropertyRead(node: SyntaxNode): boolean {
		const p = node.parent;
		if (!p) return false;
		if (this.syn.propertyReadSkipMorphs.has(p.type)) {
			if (!this.syn.writeAssigns.has(p.type)) return false;
			const left = p.childForFieldName("left") ?? p.children[0] ?? null;
			if (left && left.id === node.id) return false;
		}
		if (this.syn.propertyReadSkipParents.has(p.type)) return false;
		if (
			node.type === "identifier" &&
			this.syn.bareArgReadSkipParents.has(p.type)
		)
			return false;
		const slots = this.pack.propertyReadNameSlots?.[p.type];
		if (slots) {
			for (const slot of slots) {
				const target =
					slot === "__child0"
						? (p.children[0] ?? null)
						: p.childForFieldName(slot);
				if (
					target &&
					target.startIndex === node.startIndex &&
					target.endIndex === node.endIndex
				) {
					return false;
				}
			}
		}
		return true;
	}

	private propertyReadOf(node: SyntaxNode): RawCall {
		const flat = flattenCallTarget(node, this.syn);
		if (flat === null) {
			return {
				target: UNRESOLVED_TARGET,
				obj: null,
				attr: UNRESOLVED_TARGET,
				receiver: null,
				argFns: [],
				prop: true,
			};
		}
		const dot = flat.indexOf(".");
		return dot === -1
			? {
					target: flat,
					obj: null,
					attr: flat,
					receiver: null,
					argFns: [],
					prop: true,
				}
			: {
					target: flat,
					obj: flat.slice(0, dot),
					attr: flat.slice(dot + 1),
					receiver: null,
					argFns: [],
					prop: true,
				};
	}

	private receiverTypeOf(
		obj: SyntaxNode,
		localBindings: Record<string, string> | undefined,
	): string | null {
		const lit = literalReceiverType(obj, this.syn);
		if (lit !== null) return lit;
		if (obj.type === "identifier" && localBindings?.[obj.text] !== undefined) {
			return localBindings[obj.text]!;
		}
		if (this.syn.typeOfNodes.has(obj.type)) return "Type";
		if (this.syn.ctorCallNodes.has(obj.type)) {
			const typeField = this.pack.ctorTypeFields?.[obj.type];
			const ctor =
				typeField !== undefined
					? (obj.childForFieldName(typeField) ?? obj.children[1])
					: null;
			const name = ctor ? ctorTypeName(ctor, this.syn) : null;
			return name !== null ? `class:${name}` : null;
		}
		if (this.syn.callShapes.has(obj.type)) {
			const fn = obj.childForFieldName("function") ?? obj.children[0];
			if (fn && this.syn.memberNodes.has(fn.type)) {
				const innerObj = fn.childForFieldName("object") ?? fn.children[0];
				const innerAttr =
					fn.childForFieldName("attribute") ??
					fn.childForFieldName("property") ??
					fn.children[fn.children.length - 1];
				if (innerObj && innerAttr && isIdent(innerAttr)) {
					const recv = this.receiverTypeOf(innerObj, localBindings);
					if (recv !== null && !recv.startsWith("class:")) {
						return this.pack.builtinMethodReturns[recv]?.[innerAttr.text] ?? null;
					}
				}
			}
		}
		return null;
	}

	private argFnsOf(node: SyntaxNode): string[] {
		const args =
			node.childForFieldName("arguments") ??
			node.children.find((c) => c.type === "argument_list") ??
			null;
		if (!args) return [];
		const out: string[] = [];
		const pushArg = (n: SyntaxNode): void => {
			if (isIdent(n)) {
				out.push(n.text);
			} else if (this.syn.memberNodes.has(n.type)) {
				const flat = flattenCallTarget(n, this.syn);
				if (flat !== null) out.push(flat);
			}
		};
		for (const c of args.children) {
			if (this.syn.keywordArgNodes.has(c.type)) {
				const v = c.childForFieldName("value");
				if (v) pushArg(v);
			} else if (c.isNamed) {
				pushArg(
					this.syn.argWrapNodes.has(c.type)
						? (c.children.find((x) => x.isNamed) ?? c)
						: c,
				);
			}
		}
		return out;
	}
}

interface MutableChunk {
	name: string;
	line: number;
	endLine: number;
	nesting: number;
	complexity?: number;
	normText: string;
	kind: "class" | "function" | "module";
	calls: RawCall[];
	assigned: string[];
	params: string[];
	paramTypes: Record<string, string>;
	localBindings?: Record<string, string>;
	stateWrites: string[];
	stateReads: string[];
	declared: string[];
	thrownTypes: string[];
	catches: string[];
	ownerClass: string | null;
}

function fresh(
	name: string,
	line: number,
	endLine: number,
	normText: string,
	ownerClass: string | null = null,
	kind: "class" | "function" | "module" = "function",
): MutableChunk {
	return {
		name,
		line,
		endLine,
		nesting: 0,
		normText,
		kind,
		calls: [],
		assigned: [],
		params: [],
		paramTypes: {},
		stateWrites: [],
		stateReads: [],
		declared: [],
		thrownTypes: [],
		catches: [],
		ownerClass,
	};
}

// C# ABI 15 uses a direct name field instead of name_equals. Avoid cross-runtime queries.
function modernAliases(root: SyntaxNode) {
	const imports = [];
	for (const node of root.descendantsOfType('using_directive')) {
		const alias = node.childForFieldName('name');
		const target = node.namedChildren.filter(n => n.type !== 'comment').at(-1);
		if (alias && target && alias.id !== target.id && node.children.some(n => n.type === '='))
			imports.push({local: alias.text, module: target.text, imported: null});
	}
	return imports;
}
