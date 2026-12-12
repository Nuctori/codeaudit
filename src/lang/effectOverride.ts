import { readFileSync } from "node:fs";
import type { Effect } from "../core/types";
import type { LangPack } from "./pack";

export interface EffectTables {
	readonly impureBuiltins: Readonly<Record<string, Effect>>;
	readonly pureBuiltins: ReadonlySet<string>;
	readonly impureModules: Readonly<Record<string, Effect | readonly string[]>>;
	readonly pureModules: ReadonlySet<string>;
	readonly impureGlobals: Readonly<Record<string, Effect | readonly string[]>>;
	readonly pureGlobals: ReadonlySet<string>;
	readonly frameworkIo: Readonly<Record<string, readonly string[]>>;
	readonly builtinTypeEffects: Readonly<
		Record<string, Readonly<Record<string, "pure" | "hof">>>
	>;
	readonly hofCallsArgs: ReadonlySet<string>;
	readonly hofAlwaysArgs: ReadonlySet<string>;
	readonly frameworkPure?: Readonly<
		Record<
			string,
			Readonly<
				Record<
					string,
					"pure" | "hof" | Readonly<Record<string, "pure" | "hof">>
				>
			>
		>
	>;
	readonly pureCtor?: ReadonlySet<string>;
}

type TableShape =
	| "record-effect"
	| "record-array"
	| "record-prefix"
	| "nested-pure-hof"
	| "ns-nested-pure-hof"
	| "set";

const TABLE_SHAPES: Readonly<Record<keyof EffectTables, TableShape>> = {
	impureBuiltins: "record-effect",
	pureBuiltins: "set",
	impureModules: "record-array",
	pureModules: "set",
	impureGlobals: "record-array",
	pureGlobals: "set",
	frameworkIo: "record-prefix",
	builtinTypeEffects: "nested-pure-hof",
	hofCallsArgs: "set",
	hofAlwaysArgs: "set",
	frameworkPure: "ns-nested-pure-hof",
	pureCtor: "set",
};

const EFFECTS = new Set(["io", "net", "fs", "db", "random", "clock", "state"]);
const EFFECT_TAGS = new Set([...EFFECTS, "p"]);
const PURE_HOF = new Set(["pure", "hof"]);
const DANGEROUS_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const EXTRACT_SIDE_TABLES = new Set([
	"literalReceivers", "builtinMethodReturns", "chunkNodes", "classNodes",
	"callNodes", "nestingNodes", "selfNames", "assignmentTargets",
	"propertyReadNodes", "propertyReadSkipMorphs", "propertyReadSkipParents",
	"propertyReadNameSlots", "propMissIsPure", "eventFieldNodes", "eventSubscribeOps",
]);

const isPlainObj = (v: unknown): v is Record<string, unknown> =>
	v !== null && typeof v === "object" && !Array.isArray(v);

function checkPureHofRecord(
	obj: Record<string, unknown>,
	path: string,
	errors: string[],
): void {
	for (const [k, v] of Object.entries(obj)) {
		if (DANGEROUS_KEYS.has(k)) {
			errors.push(`表 "${path}" 的键 "${k}" 是危险键，拒绝`);
		} else if (typeof v !== "string" || !PURE_HOF.has(v)) {
			errors.push(`表 "${path}.${k}" 必须是 "pure" 或 "hof"（得 "${String(v)}"）`);
		}
	}
}

function validateTableValue(
	shape: TableShape,
	value: unknown,
	path: string,
	errors: string[],
): void {
	if (value === null || typeof value !== "object") {
		errors.push(`表 "${path}" 必须是对象`);
		return;
	}
	if (shape === "set") {
		if (Array.isArray(value)) {
			for (const x of value)
				if (typeof x !== "string") errors.push(`表 "${path}" 的成员必须是字符串`);
		} else {
			for (const k of Object.keys(value))
				if (DANGEROUS_KEYS.has(k)) errors.push(`表 "${path}" 的键 "${k}" 是危险键，拒绝`);
		}
		return;
	}
	if (!isPlainObj(value)) {
		errors.push(`表 "${path}" 必须是对象`);
		return;
	}
	for (const [key, v] of Object.entries(value)) {
		if (DANGEROUS_KEYS.has(key)) {
			errors.push(`表 "${path}" 的键 "${key}" 是危险键，拒绝`);
			continue;
		}
		const kp = `${path}.${key}`;
		if (shape === "nested-pure-hof") {
			if (!isPlainObj(v)) errors.push(`表 "${kp}" 必须是对象`);
			else checkPureHofRecord(v, kp, errors);
		} else if (shape === "ns-nested-pure-hof") {
			if (!isPlainObj(v)) {
				errors.push(`表 "${kp}" 必须是对象`);
				continue;
			}
			for (const [t, tv] of Object.entries(v)) {
				if (DANGEROUS_KEYS.has(t)) {
					errors.push(`表 "${kp}" 的类型键 "${t}" 是危险键，拒绝`);
				} else if (typeof tv === "string") {
					if (!PURE_HOF.has(tv))
						errors.push(`表 "${kp}.${t}" 必须是 "pure" 或 "hof"（得 "${tv}"）`);
				} else if (isPlainObj(tv)) {
					checkPureHofRecord(tv, `${kp}.${t}`, errors);
				} else {
					errors.push(`表 "${kp}.${t}" 必须是 "pure"/"hof" 字符串或成员表对象`);
				}
			}
		} else if (shape === "record-effect") {
			if (typeof v !== "string" || !EFFECTS.has(v))
				errors.push(`表 "${kp}" 必须是效应类之一（得 "${String(v)}"）`);
		} else if (shape === "record-array") {
			if (typeof v === "string") {
				if (!EFFECTS.has(v)) errors.push(`表 "${kp}" 的标量值必须是效应类之一（得 "${v}"）`);
			} else if (Array.isArray(v)) {
				for (const item of v) {
					if (typeof item !== "string") {
						errors.push(`表 "${kp}" 的数组元素必须是字符串`);
						continue;
					}
					const colon = item.indexOf(":");
					if (colon >= 0 && !EFFECT_TAGS.has(item.slice(colon + 1))) {
						errors.push(`表 "${kp}" 的成员 "${item}" 标签非法`);
					}
				}
			} else {
				errors.push(`表 "${kp}" 必须是效应类字符串或字符串数组`);
			}
		} else if (shape === "record-prefix") {
			if (!Array.isArray(v)) {
				errors.push(`表 "${kp}" 必须是字符串数组`);
			} else {
				for (const item of v) {
					if (typeof item !== "string") errors.push(`表 "${kp}" 的数组元素必须是字符串`);
					else if (item.includes(":")) errors.push(`表 "${kp}" 的前缀 "${item}" 含 ":"，永不命中`);
				}
			}
		}
	}
}

export function validateEffectOverride(
	overrides: Readonly<Record<string, unknown>>,
	packs: readonly LangPack[],
): string[] {
	const errors: string[] = [];
	const byName = new Set(packs.map((p) => p.name));
	for (const [lang, tables] of Object.entries(overrides)) {
		if (!byName.has(lang)) {
			errors.push(`未知语言 "${lang}"（可用：${[...byName].join("/")}）`);
			continue;
		}
		if (!isPlainObj(tables)) {
			errors.push(`语言 "${lang}" 的 override 必须是对象`);
			continue;
		}
		for (const [table, value] of Object.entries(tables)) {
			if (EXTRACT_SIDE_TABLES.has(table)) {
				errors.push(`表 "${table}" 是提取侧表（参与缓存，注入会静默失效）`);
				continue;
			}
			const shape = TABLE_SHAPES[table as keyof EffectTables];
			if (!shape) {
				errors.push(`未知表名 "${table}"（可用：${Object.keys(TABLE_SHAPES).join("/")}）`);
				continue;
			}
			validateTableValue(shape, value, `${lang}.${table}`, errors);
		}
	}
	return errors;
}

function mergeRecord<K extends string, T>(
	base: Readonly<Record<K, T>>,
	override: Readonly<Record<K, T>> | undefined,
): Readonly<Record<K, T>> {
	if (!override) return base;
	const out: Record<string, unknown> = { ...base };
	for (const [k, v] of Object.entries(override)) {
		if (DANGEROUS_KEYS.has(k)) continue;
		const b = (base as Record<string, unknown>)[k];
		out[k] = Array.isArray(b) && Array.isArray(v) ? [...new Set([...b, ...v])] : v;
	}
	return out as Readonly<Record<K, T>>;
}

function mergeNested(
	base: EffectTables["builtinTypeEffects"],
	override: EffectTables["builtinTypeEffects"] | undefined,
): EffectTables["builtinTypeEffects"] {
	if (!override) return base;
	const out: Record<string, Record<string, "pure" | "hof">> = {};
	for (const [t, m] of Object.entries(base)) out[t] = { ...m };
	for (const [t, m] of Object.entries(override)) {
		if (!DANGEROUS_KEYS.has(t)) out[t] = { ...(out[t] ?? {}), ...m };
	}
	return out;
}

function mergeSet(
	base: ReadonlySet<string>,
	override:
		| ReadonlySet<string>
		| readonly string[]
		| Readonly<Record<string, unknown>>
		| undefined,
): ReadonlySet<string> {
	if (!override) return base;
	const items =
		override instanceof Set
			? [...override]
			: Array.isArray(override)
				? [...override]
				: Object.keys(override).filter((k) => !DANGEROUS_KEYS.has(k));
	return items.length === 0 ? base : new Set([...base, ...items]);
}

function mergeFrameworkPure(
	base: EffectTables["frameworkPure"],
	override: EffectTables["frameworkPure"],
): EffectTables["frameworkPure"] {
	if (!override) return base;
	type TypeVal = "pure" | "hof" | Readonly<Record<string, "pure" | "hof">>;
	const out: Record<string, Record<string, TypeVal>> = {};
	for (const [ns, types] of Object.entries(base ?? {})) out[ns] = { ...types };
	for (const [ns, types] of Object.entries(override)) {
		if (DANGEROUS_KEYS.has(ns)) continue;
		const existing = out[ns] ?? {};
		const merged: Record<string, TypeVal> = { ...existing };
		for (const [t, v] of Object.entries(types)) {
			if (DANGEROUS_KEYS.has(t)) continue;
			const ev = existing[t];
			merged[t] =
				isPlainObj(ev) && isPlainObj(v)
					? ({ ...ev, ...v } as Record<string, "pure" | "hof">)
					: (v as TypeVal);
		}
		out[ns] = merged;
	}
	return out;
}

export function applyEffectOverrides(
	pack: LangPack,
	override: Readonly<Partial<EffectTables>> | undefined,
): LangPack {
	if (!override || Object.keys(override).length === 0) return pack;
	return {
		...pack,
		impureBuiltins: mergeRecord(pack.impureBuiltins, override.impureBuiltins as never),
		pureBuiltins: mergeSet(pack.pureBuiltins, override.pureBuiltins as never),
		impureModules: mergeRecord(pack.impureModules, override.impureModules as never),
		pureModules: mergeSet(pack.pureModules, override.pureModules as never),
		impureGlobals: mergeRecord(pack.impureGlobals, override.impureGlobals as never),
		pureGlobals: mergeSet(pack.pureGlobals, override.pureGlobals as never),
		frameworkIo: mergeRecord(pack.frameworkIo, override.frameworkIo as never),
		builtinTypeEffects: mergeNested(pack.builtinTypeEffects, override.builtinTypeEffects),
		hofCallsArgs: mergeSet(pack.hofCallsArgs, override.hofCallsArgs as never),
		hofAlwaysArgs: mergeSet(pack.hofAlwaysArgs, override.hofAlwaysArgs as never),
		frameworkPure: mergeFrameworkPure(pack.frameworkPure, override.frameworkPure),
		pureCtor: mergeSet(pack.pureCtor ?? new Set<string>(), override.pureCtor as never),
	};
}

export function loadEffectOverrides(
	path: string,
): Readonly<Record<string, unknown>> {
	let raw: string;
	try {
		raw = readFileSync(path, "utf8");
	} catch (e) {
		throw new Error(`无法读取 effect table override 文件 ${path}: ${(e as Error).message}`);
	}
	let parsed: unknown;
	try {
		parsed = JSON.parse(raw);
	} catch (e) {
		throw new Error(`effect table override JSON 解析失败（${path}）: ${(e as Error).message}`);
	}
	if (!isPlainObj(parsed)) {
		throw new Error("effect table override 必须是对象（{ 语言名: { 表名: 值 } }）");
	}
	return parsed;
}
