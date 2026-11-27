import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyMonacoConditionals } from '../../vscode/build/lib/monacoConditionals.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const IDE_ROOT = path.resolve(__dirname, '..');
const VSCODE_ROOT = path.resolve(IDE_ROOT, '..', 'vscode');
const OUT_VENDOR = path.join(IDE_ROOT, 'public', 'vendor');
const OUT_GENERATED = path.join(IDE_ROOT, 'public', 'generated');

if (!fs.existsSync(path.join(VSCODE_ROOT, 'src', 'vs', 'editor', 'editor.main.ts'))) {
	throw new Error(`Expected VS Code source folder at ${VSCODE_ROOT}`);
}

fs.mkdirSync(OUT_VENDOR, { recursive: true });
fs.mkdirSync(OUT_GENERATED, { recursive: true });

/**
 * Strip JSONC comments and trailing commas cleanly while respecting string literals.
 */
function parseJsonc(raw) {
	let out = '';
	let inString = false;
	let escaped = false;
	let inLineComment = false;
	let inBlockComment = false;
	for (let i = 0; i < raw.length; i++) {
		const ch = raw[i];
		const next = raw[i + 1];
		if (inLineComment) {
			if (ch === '\n') {
				inLineComment = false;
				out += ch;
			}
			continue;
		}
		if (inBlockComment) {
			if (ch === '*' && next === '/') {
				inBlockComment = false;
				i++;
			}
			continue;
		}
		if (inString) {
			out += ch;
			if (escaped) {
				escaped = false;
			} else if (ch === '\\') {
				escaped = true;
			} else if (ch === '"') {
				inString = false;
			}
			continue;
		}
		if (ch === '"') {
			inString = true;
			out += ch;
			continue;
		}
		if (ch === '/' && next === '/') {
			inLineComment = true;
			i++;
			continue;
		}
		if (ch === '/' && next === '*') {
			inBlockComment = true;
			i++;
			continue;
		}
		out += ch;
	}
	// Remove trailing commas outside strings
	let clean = '';
	inString = false;
	escaped = false;
	for (let i = 0; i < out.length; i++) {
		const ch = out[i];
		if (inString) {
			clean += ch;
			if (escaped) escaped = false;
			else if (ch === '\\') escaped = true;
			else if (ch === '"') inString = false;
			continue;
		}
		if (ch === '"') {
			inString = true;
			clean += ch;
			continue;
		}
		if (ch === ',') {
			let j = i + 1;
			while (j < out.length && /\s/.test(out[j])) j++;
			if (out[j] === '}' || out[j] === ']') continue;
		}
		clean += ch;
	}
	return JSON.parse(clean);
}

/**
 * Load a VS Code theme JSONC file and recursively resolve its "include" chain.
 */
function loadThemeWithIncludes(themeFilePath, visited = new Set()) {
	const resolved = path.resolve(themeFilePath);
	if (visited.has(resolved)) return { colors: {}, tokenColors: [] };
	visited.add(resolved);
	const raw = fs.readFileSync(resolved, 'utf8');
	const parsed = parseJsonc(raw);
	let base = { colors: {}, tokenColors: [] };
	if (parsed.include) {
		base = loadThemeWithIncludes(path.join(path.dirname(resolved), parsed.include), visited);
	}
	return {
		name: parsed.name || base.name,
		type: parsed.type || base.type,
		colors: { ...base.colors, ...(parsed.colors || {}) },
		tokenColors: [...(base.tokenColors || []), ...(parsed.tokenColors || [])],
	};
}

function createVscodeSourcePlugin() {
	const codiconTtfPath = path.join(IDE_ROOT, 'node_modules', '@vscode', 'codicons', 'dist', 'codicon.ttf');
	const nodeModulesRoot = path.join(IDE_ROOT, 'node_modules');

	return {
		name: 'vscode-source-plugin',
		setup(build) {
			// Redirect codicon.ttf missing in raw vscode/src to installed @vscode/codicons asset
			build.onResolve({ filter: /codicon\.ttf$/ }, () => ({ path: codiconTtfPath }));

			// Stub optional @vscode/tree-sitter-wasm if any value import occurs
			build.onResolve({ filter: /^@vscode\/tree-sitter-wasm$/ }, () => ({
				path: '@vscode/tree-sitter-wasm',
				namespace: 'stub-tree-sitter',
			}));
			build.onLoad({ filter: /.*/, namespace: 'stub-tree-sitter' }, () => ({
				contents: 'export const Parser = undefined; export const Language = undefined; export const Query = undefined;',
				loader: 'js',
			}));

			// Resolve bare packages from ide/node_modules when imported inside ../vscode/src
			build.onResolve({ filter: /^[^./]/ }, args => {
				if (args.importer && args.importer.startsWith(VSCODE_ROOT)) {
					const pkgParts = args.path.startsWith('@') ? args.path.split('/').slice(0, 2).join('/') : args.path.split('/')[0];
					const candidateDir = path.join(nodeModulesRoot, pkgParts);
					if (fs.existsSync(candidateDir)) {
						return build.resolve(args.path, {
							resolveDir: IDE_ROOT,
							kind: args.kind,
						});
					}
				}
				return null;
			});

			// Resolve ESM .js relative imports in vscode/src to .ts when .ts exists
			build.onResolve({ filter: /\.js$/ }, args => {
				if (!args.path.startsWith('.')) return null;
				const absJs = path.resolve(args.resolveDir, args.path);
				if (fs.existsSync(absJs)) return null;
				const absTs = absJs.replace(/\.js$/, '.ts');
				if (fs.existsSync(absTs)) {
					return { path: absTs };
				}
				return null;
			});

			// Apply VS Code's #if MONACO conditionals on TypeScript files from vscode/src
			build.onLoad({ filter: /\.ts$/ }, async args => {
				if (!args.path.startsWith(VSCODE_ROOT)) return null;
				const raw = await fs.promises.readFile(args.path, 'utf8');
				const transformed = applyMonacoConditionals(raw, args.path);
				return {
					contents: transformed,
					loader: 'ts',
				};
			});
		},
	};
}

async function bundleEditor() {
	console.log('[1/4] Bundling VS Code editor core from:', path.join(VSCODE_ROOT, 'src/vs/editor/editor.main.ts'));
	await esbuild.build({
		entryPoints: {
			'vscode-editor': path.join(VSCODE_ROOT, 'src', 'vs', 'editor', 'editor.main.ts'),
			'vscode-editor.worker': path.join(VSCODE_ROOT, 'src', 'vs', 'editor', 'common', 'services', 'editorWebWorkerMain.ts'),
		},
		outdir: OUT_VENDOR,
		bundle: true,
		format: 'esm',
		splitting: false,
		platform: 'browser',
		target: ['es2022'],
		tsconfigRaw: {
			compilerOptions: {
				experimentalDecorators: true,
				useDefineForClassFields: false,
				target: 'ES2022',
			},
		},
		minify: true,
		sourcemap: false,
		loader: {
			'.ttf': 'file',
			'.png': 'file',
			'.svg': 'file',
			'.woff2': 'file',
		},
		assetNames: 'assets/[name]-[hash]',
		plugins: [createVscodeSourcePlugin()],
		define: {
			'process.env.NODE_ENV': '"production"',
		},
		logLevel: 'info',
	});
}

async function bundleLanguageServices() {
	console.log('[2/4] Bundling VS Code HTML/CSS language services & Emmet helper...');
	await esbuild.build({
		entryPoints: {
			'vscode-lang-services': path.join(IDE_ROOT, 'src-build', 'lang-services-entry.mjs'),
		},
		outdir: OUT_VENDOR,
		bundle: true,
		format: 'esm',
		platform: 'browser',
		target: ['es2022'],
		tsconfigRaw: {
			compilerOptions: {
				experimentalDecorators: true,
				useDefineForClassFields: false,
				target: 'ES2022',
			},
		},
		minify: true,
		define: {
			'process.env.NODE_ENV': '"production"',
		},
		alias: {
			path: path.join(IDE_ROOT, 'src-build', 'path-shim.mjs'),
			util: path.join(IDE_ROOT, 'src-build', 'util-shim.mjs'),
		},
		logLevel: 'info',
	});
}

function extractThemes() {
	console.log('[3/4] Extracting VS Code official themes from extensions/theme-defaults...');
	const themesDir = path.join(VSCODE_ROOT, 'extensions', 'theme-defaults', 'themes');
	const themeSpecs = [
		{ id: 'dark-modern', file: 'dark_modern.json', base: 'vs-dark', label: 'Dark Modern (VS Code)' },
		{ id: 'dark-plus', file: 'dark_plus.json', base: 'vs-dark', label: 'Dark+ (VS Code)' },
		{ id: 'light-modern', file: 'light_modern.json', base: 'vs', label: 'Light Modern (VS Code)' },
		{ id: 'light-plus', file: 'light_plus.json', base: 'vs', label: 'Light+ (VS Code)' },
	];

	const extracted = {};
	for (const spec of themeSpecs) {
		const loaded = loadThemeWithIncludes(path.join(themesDir, spec.file));
		extracted[spec.id] = {
			id: spec.id,
			label: spec.label,
			base: spec.base,
			colors: loaded.colors,
			tokenColors: loaded.tokenColors,
		};
	}

	fs.writeFileSync(
		path.join(OUT_GENERATED, 'vscode-themes.json'),
		JSON.stringify(extracted, null, 2),
		'utf8'
	);
}

function extractLangAssets() {
	console.log('[4/4] Extracting HTML & CSS configs/snippets/syntaxes from vscode/extensions...');
	const htmlConfig = parseJsonc(
		fs.readFileSync(path.join(VSCODE_ROOT, 'extensions', 'html', 'language-configuration.json'), 'utf8')
	);
	const cssConfig = parseJsonc(
		fs.readFileSync(path.join(VSCODE_ROOT, 'extensions', 'css', 'language-configuration.json'), 'utf8')
	);
	const htmlSnippets = parseJsonc(
		fs.readFileSync(path.join(VSCODE_ROOT, 'extensions', 'html', 'snippets', 'html.code-snippets'), 'utf8')
	);
	const cssGrammar = parseJsonc(
		fs.readFileSync(path.join(VSCODE_ROOT, 'extensions', 'css', 'syntaxes', 'css.tmLanguage.json'), 'utf8')
	);
	const htmlGrammar = parseJsonc(
		fs.readFileSync(path.join(VSCODE_ROOT, 'extensions', 'html', 'syntaxes', 'html.tmLanguage.json'), 'utf8')
	);
	const packageJson = JSON.parse(
		fs.readFileSync(path.join(VSCODE_ROOT, 'package.json'), 'utf8')
	);

	const out = {
		sourceVscodeVersion: packageJson.version,
		htmlLanguageConfiguration: htmlConfig,
		cssLanguageConfiguration: cssConfig,
		htmlSnippets,
		grammarMeta: {
			htmlScopeName: htmlGrammar.scopeName,
			cssScopeName: cssGrammar.scopeName,
		},
	};

	fs.writeFileSync(
		path.join(OUT_GENERATED, 'vscode-lang-assets.json'),
		JSON.stringify(out, null, 2),
		'utf8'
	);
}

// Ensure minimal browser path shim exists for @vscode/emmet-helper if needed
const pathShimPath = path.join(IDE_ROOT, 'src-build', 'path-shim.mjs');
if (!fs.existsSync(pathShimPath)) {
	fs.writeFileSync(
		pathShimPath,
		`export function dirname(p = '') { const i = p.lastIndexOf('/'); return i <= 0 ? '.' : p.slice(0, i); }
export function basename(p = '') { const i = p.lastIndexOf('/'); return i < 0 ? p : p.slice(i + 1); }
export function extname(p = '') { const b = basename(p); const i = b.lastIndexOf('.'); return i <= 0 ? '' : b.slice(i); }
export function join(...parts) { return parts.filter(Boolean).join('/').replace(/\\/+/g, '/'); }
export function resolve(...parts) { return join(...parts); }
export function normalize(p = '') { return p.replace(/\\\\/g, '/'); }
export const posix = { dirname, basename, extname, join, resolve, normalize };
export default { dirname, basename, extname, join, resolve, normalize, posix };
`,
		'utf8'
	);
}

await bundleEditor();
await bundleLanguageServices();
extractThemes();
extractLangAssets();
console.log('Done! Extracted & compiled VS Code assets into public/vendor and public/generated.');
