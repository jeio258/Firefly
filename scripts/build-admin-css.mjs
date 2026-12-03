#!/usr/bin/env node
/**
 * 构建后台样式产物 admin.css。
 *
 * admin.css 是生成物，源文件是 styles/input.css；直接改 admin.css 会在下次构建被覆盖。
 * Tailwind v4 未安装 @tailwindcss/cli，这里用已安装的 tailwindcss 编译 API，
 * 并自行从后台源码提取候选类名（compile().build() 只接受候选列表，不扫描文件）。
 */
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import process from "node:process";

const require = createRequire(`${process.cwd()}/`);
const { compile } = require("tailwindcss");

const ROOT = process.cwd();
const ADMIN_DIR = path.join(ROOT, "public/admin");
const INPUT = path.join(ADMIN_DIR, "styles/input.css");
const OUTPUT = path.join(ADMIN_DIR, "styles/admin.css");

// 候选来源分两类，避免把 Array.prototype.filter 这类裸标识符误当成类名：
// 1) 类名语境（class=/className=/classList.*）——高置信，全部收录；
// 2) 字符串字面量里形如工具类的词——覆盖 TONE 映射这类「类名存在字符串里」的写法。
const CLASS_ATTR = /class(?:Name)?\s*=\s*(["'`])([\s\S]*?)\1/g;
const CLASSLIST_CALL = /classList\.(?:add|remove|toggle|replace)\(([^)]*)\)/g;
// 全文件按「词边界 + 非方法调用」扫描：`.filter(` 这类前导点会被排除，
// 而 'text-amber-600' 这种字符串实参仍能命中。
const WORD = /(?<![.\w-])([a-z][a-z0-9:_\-[\]()/%.&,#]*)/gi;
const TOKEN = /^[A-Za-z0-9!_:[\]()/%.&,#+-]+$/;

const UTILITY_PREFIX =
	/^(?:flex$|grid$|hidden$|block$|inline|absolute|relative|sticky$|fixed$|inset-|items-|justify-|self-|gap-|space-|p[xytblr]?-|m[xytblr]?-|w-|h-|min-|max-|size-|text-|font-|leading-|tracking-|rounded|border|bg-|shadow|backdrop-|transition|duration-|ease-|opacity-|overflow-|z-|top-|bottom-|left-|right-|order-|col-|row-|divide-|ring-|aspect-|object-|cursor-|select-|whitespace-|truncate$|break-|list-|uppercase$|lowercase$|capitalize$|italic$|underline$|line-|align-|table$|pointer-events-|touch-|will-change-|transform$|scale-|rotate-|translate-|origin-|mix-blend-|blur$|saturate$|grayscale$|invert$|sr-only$|not-sr-only$|group$|peer$|hover:|focus:|focus-visible:|active:|disabled:|sm:|md:|lg:|xl:|2xl:|dark:|motion-|print:)/;

function listSources(dir) {
	const files = [];
	for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
		const full = path.join(dir, entry.name);
		if (entry.isDirectory()) {
			if (entry.name === "styles") continue;
			files.push(...listSources(full));
		} else if (/\.(html|js)$/.test(entry.name)) {
			files.push(full);
		}
	}
	return files;
}

function splitTokens(value) {
	return value.split(/\s+/);
}

// 模板串里的 ${...} 是表达式，其中的字符串字面量仍可能是类名，因此分离处理
function tokensFromClassValue(value) {
	const literals = [...value.matchAll(/["'`]([^"'`]*)["'`]/g)].map((m) => m[1]);
	const bare = value.replace(/\$\{[^}]*\}/g, " ");
	return `${bare} ${literals.join(" ")}`.split(/\s+/);
}

function collectCandidates(files) {
	const candidates = new Set();
	const push = (token, requirePrefix) => {
		const t = token.trim();
		if (!t || t.length > 120) return;
		if (!/[A-Za-z]/.test(t)) return;
		if (!TOKEN.test(t)) return;
		if (/^[$?./*+&|!]/.test(t)) return;
		if (requirePrefix && !UTILITY_PREFIX.test(t)) return;
		candidates.add(t);
	};

	for (const file of files) {
		const src = fs.readFileSync(file, "utf8");
		for (const m of src.matchAll(CLASS_ATTR)) {
			for (const token of tokensFromClassValue(m[2])) push(token, false);
		}
		for (const m of src.matchAll(CLASSLIST_CALL)) {
			for (const token of tokensFromClassValue(m[1])) push(token, false);
		}
		// 词级别扫描：只收像工具类的词，且排除 .filter( 这类成员访问
		for (const m of src.matchAll(WORD)) push(m[1], true);
	}
	return [...candidates];
}

const compiler = await compile(fs.readFileSync(INPUT, "utf8"), {
	base: path.dirname(INPUT),
	loadStylesheet: async (id, base) => {
		const resolved =
			id === "tailwindcss"
				? require.resolve("tailwindcss/index.css")
				: path.resolve(base, id);
		return {
			path: resolved,
			base: path.dirname(resolved),
			content: fs.readFileSync(resolved, "utf8"),
		};
	},
});

const candidates = collectCandidates(listSources(ADMIN_DIR));
const css = compiler.build(candidates);
fs.writeFileSync(OUTPUT, css);
console.log(
	`[admin-css] ${candidates.length} candidates -> ${path.relative(ROOT, OUTPUT)} (${(css.length / 1024).toFixed(1)} KB)`,
);
