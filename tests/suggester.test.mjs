import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
	analyzeFileName,
	computeContinuousSuggestion,
	extractHtmlSymbols,
	findPartnerFile,
	getArchetypeCatalog,
} from '../public/src/filename-suggester.js';
import { createWorkspaceStore, buildTreeFromMap } from '../public/src/workspace-store.js';
import {
	computeCrc32,
	buildStoredZip,
	downloadSingleCodeFile,
	downloadAllCodeFilesZip,
	saveFileWithPickerOrDownload,
} from '../public/src/file-export.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const IDE_ROOT = path.resolve(__dirname, '..');

test('VS Code extraction artifacts exist and match vscode/package.json version', () => {
	const editorJs = path.join(IDE_ROOT, 'public', 'vendor', 'vscode-editor.js');
	const editorCss = path.join(IDE_ROOT, 'public', 'vendor', 'vscode-editor.css');
	const themesJson = path.join(IDE_ROOT, 'public', 'generated', 'vscode-themes.json');
	const langJson = path.join(IDE_ROOT, 'public', 'generated', 'vscode-lang-assets.json');

	assert.equal(fs.existsSync(editorJs), true);
	assert.equal(fs.existsSync(editorCss), true);
	assert.equal(fs.existsSync(themesJson), true);
	assert.equal(fs.existsSync(langJson), true);

	const themes = JSON.parse(fs.readFileSync(themesJson, 'utf8'));
	assert.ok(themes['dark-modern']);
	assert.ok(themes['light-modern']);

	const lang = JSON.parse(fs.readFileSync(langJson, 'utf8'));
	const vscodePkg = JSON.parse(fs.readFileSync(path.resolve(IDE_ROOT, '..', 'vscode', 'package.json'), 'utf8'));
	assert.equal(lang.sourceVscodeVersion, vscodePkg.version);
});

test('analyzeFileName recognizes English, Vietnamese, camelCase, and custom filenames', () => {
	assert.equal(analyzeFileName('login.html').archetype.id, 'login');
	assert.equal(analyzeFileName('dang-nhap.html').archetype.id, 'login');
	assert.equal(analyzeFileName('đăng-nhập.html').archetype.id, 'login');
	assert.equal(analyzeFileName('pricing-cards.html').archetype.id, 'pricing');
	assert.equal(analyzeFileName('gio-hang.html').archetype.id, 'cart');
	assert.equal(analyzeFileName('UserProfileCard.html').archetype.id, 'profile');
	assert.equal(analyzeFileName('navbar.css').language, 'css');
	assert.equal(analyzeFileName('coffee-menu.html').slug, 'coffee-menu');
});

test('HTML continuous suggestion advances step-by-step from empty login.html', () => {
	const allFiles = [
		{ path: 'login.html', name: 'login.html', content: '' },
		{ path: 'login.css', name: 'login.css', content: '' },
	];

	// Step 1: Empty file -> doctype & html head
	let s1 = computeContinuousSuggestion({
		filePath: 'login.html',
		content: '',
		lineNumber: 1,
		column: 1,
		allFiles,
		mode: 'smart',
	});
	assert.ok(s1.primary?.insertText.includes('<!DOCTYPE html>'));

	// Step 2: Inside <head> -> meta & title & link login.css
	const step2Doc = '<!DOCTYPE html>\n<html lang="vi">\n<head>\n  ';
	let s2 = computeContinuousSuggestion({
		filePath: 'login.html',
		content: step2Doc,
		lineNumber: 4,
		column: 3,
		allFiles,
		mode: 'smart',
	});
	assert.ok(s2.primary?.insertText.includes('charset'));

	// Step 3: Inside <form class="login-form"> before </form> -> suggests email input without duplicating </form>
	const step3Doc = [
		'<!DOCTYPE html>',
		'<html><head><meta charset="UTF-8"><title>Login</title></head>',
		'<body><main class="login-page"><section class="login-card">',
		'  <h1>Login</h1>',
		'  <form class="login-form">',
		'    ',
		'  </form>',
		'</section></main></body></html>',
	].join('\n');

	let s3 = computeContinuousSuggestion({
		filePath: 'login.html',
		content: step3Doc,
		lineNumber: 6,
		column: 5,
		allFiles,
		mode: 'smart',
	});
	assert.ok(s3.primary?.insertText.includes('type="email"'));
	assert.equal(s3.primary?.insertText.includes('</form>'), false);

	// Step 4: After email is written -> continuously suggests FULL password field-group next!
	const step4Doc = step3Doc.replace('    ', '    <div class="field-group"><input id="email" type="email" /></div>\n    ');
	let s4 = computeContinuousSuggestion({
		filePath: 'login.html',
		content: step4Doc,
		lineNumber: 7,
		column: 5,
		allFiles,
		mode: 'smart',
	});
	assert.ok(s4.primary?.insertText.includes('<div class="field-group">'));
	assert.ok(s4.primary?.insertText.includes('type="password"'));

	// Step 5: After password is written -> suggests submit button WITHOUT duplicating </form> or </body>
	const step5Doc = step4Doc.replace('    \n  </form>', '    <input id="password" type="password" />\n    \n  </form>');
	let s5 = computeContinuousSuggestion({
		filePath: 'login.html',
		content: step5Doc,
		lineNumber: 8,
		column: 5,
		allFiles,
		mode: 'smart',
	});
	assert.ok(s5.primary?.insertText.includes('type="submit"'));
	assert.equal(s5.primary?.insertText.includes('</form>'), false);

	// Step 6: Cursor sitting right at end of </div> after email block -> suggests full password block on NEW line!
	const afterEmailLine = [
		'<!DOCTYPE html>',
		'<html><head><meta charset="UTF-8"><title>Login</title></head>',
		'<body><main class="login-page"><section class="login-card">',
		'  <h1>Login</h1>',
		'  <form class="login-form">',
		'    <div class="field-group">',
		'      <input id="email" type="email" />',
		'    </div>',
		'  </form>',
		'</section></main></body></html>',
	].join('\n');
	const sAfterDiv = computeContinuousSuggestion({
		filePath: 'login.html',
		content: afterEmailLine,
		lineNumber: 8,
		column: 11,
		allFiles,
		mode: 'smart',
	});
	assert.ok(sAfterDiv.primary?.insertText.startsWith('\n'));
	assert.ok(sAfterDiv.primary?.insertText.includes('<div class="field-group">'));
	assert.ok(sAfterDiv.primary?.insertText.includes('<label for="password">'));

	// Step 7: Cursor at Ln 1, Col 1 before <!DOCTYPE html> -> does NOT suggest body/submit code at top of file
	const sTop = computeContinuousSuggestion({
		filePath: 'login.html',
		content: afterEmailLine,
		lineNumber: 1,
		column: 1,
		allFiles,
		mode: 'smart',
	});
	assert.equal(sTop.primary, null);
});

test('CSS continuous suggestion links classes from partner HTML and skips already styled selectors', () => {
	const html = `
		<main class="pricing-page">
			<div class="pricing-grid">
				<article class="pricing-card"></article>
				<button class="btn-upgrade">Nâng cấp</button>
			</div>
		</main>
	`;
	const allFiles = [
		{ path: 'pricing.html', name: 'pricing.html', content: html },
		{ path: 'pricing.css', name: 'pricing.css', content: '.pricing-page {\n  padding: 2rem;\n}\n\n' },
	];

	const partner = findPartnerFile('pricing.css', allFiles);
	assert.equal(partner?.path, 'pricing.html');
	assert.deepEqual(extractHtmlSymbols(html).classes, ['pricing-page', 'pricing-grid', 'pricing-card', 'btn-upgrade']);

	const res = computeContinuousSuggestion({
		filePath: 'pricing.css',
		language: 'css',
		content: '.pricing-page {\n  padding: 2rem;\n}\n\n',
		lineNumber: 5,
		column: 1,
		allFiles,
		mode: 'smart',
	});
	assert.deepEqual(res.unstyledHtmlClasses, ['pricing-grid', 'pricing-card', 'btn-upgrade']);
	// Dedicated filename blueprint (:root) comes before extra linked HTML classes
	assert.ok(res.primary?.insertText.startsWith(':root {'));
	assert.ok(res.upcomingSteps.some(st => st.title.includes('.pricing-grid')));

	// Once blueprint prefix (.pricing-page) is already written, .pricing-grid comes next followed by extra HTML classes
	const withTokens = ':root {\n  --bg: #0b1120;\n}\nbody {\n  margin: 0;\n}\n.pricing-page {\n  padding: 2rem;\n}\n\n';
	const resAfterBlueprint = computeContinuousSuggestion({
		filePath: 'pricing.css',
		language: 'css',
		content: withTokens,
		lineNumber: 10,
		column: 1,
		allFiles,
		mode: 'smart',
	});
	assert.ok(resAfterBlueprint.primary?.insertText.startsWith('.pricing-grid {'));
	assert.ok(resAfterBlueprint.primary?.insertText.includes('display: grid;'));

	// Explicit missing link should not fall back to unrelated style.css
	const missingLinkFiles = [
		{ path: 'pricing.html', name: 'pricing.html', content: '<link rel="stylesheet" href="pricing.css" />' },
		{ path: 'style.css', name: 'style.css', content: 'body {}' },
	];
	assert.equal(findPartnerFile('pricing.html', missingLinkFiles), null);

	// Cursor right after '}' at top-level CSS continuously suggests next unstyled rule on new blank line
	const afterBraceCss = ':root {\n  --bg: #0b1120;\n}\nbody {\n  margin: 0;\n}\n.pricing-page {\n  padding: 2rem;\n}';
	const resAfterBrace = computeContinuousSuggestion({
		filePath: 'pricing.css',
		language: 'css',
		content: afterBraceCss,
		lineNumber: 9,
		column: 2,
		allFiles,
		mode: 'smart',
	});
	assert.ok(resAfterBrace.primary?.insertText.startsWith('\n\n.pricing-grid {'));
});

test('CSS inside rule block suggests missing role-appropriate properties continuously', () => {
	const css = '.btn-submit {\n  display: inline-flex;\n  \n}';
	const res = computeContinuousSuggestion({
		filePath: 'custom.css',
		language: 'css',
		content: css,
		lineNumber: 3,
		column: 3,
		allFiles: [],
		mode: 'line',
	});
	assert.ok(res.primary?.insertText.includes('align-items: center;'));
	assert.equal(res.primary?.insertText.includes('display:'), false);
});

test('Line mode returns single line whereas Block mode returns multi-line block', () => {
	const lineRes = computeContinuousSuggestion({
		filePath: 'navbar.html',
		content: '',
		lineNumber: 1,
		column: 1,
		allFiles: [],
		mode: 'line',
	});
	const blockRes = computeContinuousSuggestion({
		filePath: 'navbar.html',
		content: '',
		lineNumber: 1,
		column: 1,
		allFiles: [],
		mode: 'block',
	});
	assert.equal(lineRes.primary?.insertText.includes('\n'), false);
	assert.equal(blockRes.primary?.insertText.includes('\n'), true);
});

test('workspaceStore falls back to browser localStorage mode on static hosts (GitHub Pages)', async () => {
	const mem = new Map();
	const fakeStorage = {
		getItem: k => (mem.has(k) ? mem.get(k) : null),
		setItem: (k, v) => mem.set(k, String(v)),
	};
	const origFetch = globalThis.fetch;
	globalThis.fetch = async () => new Response('Not Found', { status: 404, headers: { 'content-type': 'text/plain' } });
	try {
		const store = createWorkspaceStore({ storage: fakeStorage, probeServer: true });
		const initData = await store.init();
		assert.equal(initData.mode, 'browser');
		assert.equal(store.getBackend(), 'browser');
		assert.ok(initData.tree.some(n => n.name === 'login.html'));

		await store.saveFile('pages/pricing.html', '<h1>Pricing</h1>');
		await store.renameFile('pages/pricing.html', 'pages/bang-gia.html');
		const afterRename = await store.getTree();
		const pagesDir = afterRename.tree.find(n => n.type === 'directory' && n.name === 'pages');
		assert.ok(pagesDir?.children.some(c => c.path === 'pages/bang-gia.html'));

		await store.deleteFile('pages/bang-gia.html');
		const afterDel = await store.getTree();
		assert.equal(afterDel.tree.some(n => n.name === 'pages'), false);

	const tree = buildTreeFromMap({ 'a.html': '1', 'sub/b.css': '2' });
		assert.equal(tree[0].name, 'sub');
		assert.equal(tree[1].name, 'a.html');
	} finally {
		globalThis.fetch = origFetch;
	}
});

test('COMP1802 archetypes recognize all new page, exercise, CSS, and website topic filenames', () => {
	const catalog = getArchetypeCatalog();
	assert.equal(catalog.length, 49);

	assert.equal(analyzeFileName('about.html').archetype.id, 'about');
	assert.equal(analyzeFileName('change-password.html').archetype.id, 'change-password');
	assert.equal(analyzeFileName('feedback.html').archetype.id, 'feedback');
	assert.equal(analyzeFileName('manage.html').archetype.id, 'manage');
	assert.equal(analyzeFileName('cv.html').archetype.id, 'cv');
	assert.equal(analyzeFileName('aquarium.html').archetype.id, 'aquarium');
	assert.equal(analyzeFileName('tours.html').archetype.id, 'tourism');
	assert.equal(analyzeFileName('dalat.html').archetype.id, 'tourism');
	assert.equal(analyzeFileName('homestay.html').archetype.id, 'homestay');
	assert.equal(analyzeFileName('cuisine.html').archetype.id, 'cuisine');
	assert.equal(analyzeFileName('festivals.html').archetype.id, 'festivals');
	assert.equal(analyzeFileName('tickets.html').archetype.id, 'tickets');
	assert.equal(analyzeFileName('courses.html').archetype.id, 'courses');
	assert.equal(analyzeFileName('quiz.html').archetype.id, 'quiz');
	assert.equal(analyzeFileName('todo.html').archetype.id, 'todo');
	assert.equal(analyzeFileName('expenses.html').archetype.id, 'expenses');
	assert.equal(analyzeFileName('calendar.html').archetype.id, 'calendar');
	assert.equal(analyzeFileName('appointments.html').archetype.id, 'calendar');
	assert.equal(analyzeFileName('mini-tools.html').archetype.id, 'mini-tools');
	assert.equal(analyzeFileName('responsive.css').archetype.id, 'responsive');
	assert.equal(analyzeFileName('fashion.html').archetype.id, 'product');
	assert.equal(analyzeFileName('identity.css').archetype.id, 'variables');

	const cvSuggestion = computeContinuousSuggestion({
		filePath: 'cv.html',
		content: '<!DOCTYPE html><html><head><title>CV</title></head><body>\n  ',
		lineNumber: 2,
		column: 3,
		allFiles: [],
		mode: 'smart',
	});
	assert.ok(cvSuggestion.primary?.insertText.includes('class="resume"'));

	const aquaCss = computeContinuousSuggestion({
		filePath: 'aquarium.css',
		language: 'css',
		content: '',
		lineNumber: 1,
		column: 1,
		allFiles: [],
		mode: 'smart',
	});
	assert.ok(aquaCss.primary?.insertText.includes('.aquarium'));

	const respCss = computeContinuousSuggestion({
		filePath: 'responsive.css',
		language: 'css',
		content: '',
		lineNumber: 1,
		column: 1,
		allFiles: [{ path: 'index.html', name: 'index.html', content: '<div class="hero"></div>' }],
		mode: 'smart',
	});
	assert.ok(respCss.primary?.insertText.includes('@media (max-width: 950px)'));

	// CV CSS should prioritize dedicated COMP1802 CV stylesheet even when cv.html has unstyled classes
	const cvCssWhenHtmlPopulated = computeContinuousSuggestion({
		filePath: 'cv.css',
		language: 'css',
		content: '',
		lineNumber: 1,
		column: 1,
		allFiles: [{ path: 'cv.html', name: 'cv.html', content: '<main class="resume"><header class="profile"><span class="alias">Dev</span></header></main>' }],
		mode: 'smart',
	});
	assert.ok(cvCssWhenHtmlPopulated.primary?.insertText.includes('.resume { max-width: 880px;'));

	// HTML continuous Tab right after opening tag <head> advances cleanly without manual Enter
	const afterHeadOpen = computeContinuousSuggestion({
		filePath: 'cv.html',
		content: '<!DOCTYPE html>\n<html lang="vi">\n<head>',
		lineNumber: 3,
		column: 7,
		allFiles: [],
		mode: 'smart',
	});
	assert.ok(afterHeadOpen.primary?.insertText.startsWith('\n  <meta charset='));
});

test('Shop1 Male Fashion archetypes recognize storefront, shop filter, product details, checkout, blog details, deal countdown & testimonials', () => {
	const expectations = [
		['storefront.html', 'storefront'],
		['male-fashion.html', 'storefront'],
		['shop.html', 'shop'],
		['cua-hang.html', 'shop'],
		['shop-details.html', 'shop-details'],
		['product-details.html', 'shop-details'],
		['chi-tiet-san-pham.html', 'shop-details'],
		['shopping-cart.html', 'cart'],
		['gio-hang.html', 'cart'],
		['fashion.html', 'product'],
		['checkout.html', 'checkout'],
		['thanh-toan.html', 'checkout'],
		['blog-details.html', 'blog-details'],
		['chi-tiet-bai-viet.html', 'blog-details'],
		['blog.html', 'blog'],
		['deal-countdown.html', 'deal-countdown'],
		['flash-sale.html', 'deal-countdown'],
		['testimonials.html', 'testimonials'],
		['team.html', 'testimonials'],
	];

	for (const [fileName, expected] of expectations) {
		const info = analyzeFileName(fileName);
		assert.equal(info.archetype.id, expected, `${fileName} should match ${expected}, got ${info.archetype.id}`);

		const html = computeContinuousSuggestion({
			filePath: fileName,
			content: '',
			lineNumber: 1,
			column: 1,
			allFiles: [],
			mode: 'smart',
		});
		assert.ok(html.primary, `Empty ${fileName} should emit blueprint`);
	}

	const pdpBody = computeContinuousSuggestion({
		filePath: 'shop-details.html',
		content: '<!DOCTYPE html>\n<html lang="vi">\n<head>\n  <meta charset="UTF-8" />\n  <meta name="viewport" content="width=device-width, initial-scale=1.0" />\n  <title>Shop Details</title>\n  <link rel="stylesheet" href="shop-details.css" />\n</head>\n<body>',
		lineNumber: 9,
		column: 7,
		allFiles: [],
		mode: 'smart',
	});
	assert.ok(pdpBody.primary?.insertText.includes('product__details'));

	const pdpCss = computeContinuousSuggestion({
		filePath: 'shop-details.css',
		content: '',
		lineNumber: 1,
		column: 1,
		allFiles: [{ path: 'shop-details.html', content: '<div class="product__details__text"></div>' }],
		mode: 'smart',
	});
	assert.ok(pdpCss.primary?.insertText.includes('--mf-red: #e53637'));
	assert.ok(pdpCss.upcomingSteps.some(s => s.preview.includes('.product__details__text')));

	const checkoutCss = computeContinuousSuggestion({
		filePath: 'checkout.css',
		content: '',
		lineNumber: 1,
		column: 1,
		allFiles: [],
		mode: 'smart',
	});
	assert.ok(checkoutCss.upcomingSteps.some(s => s.preview.includes('.checkout__order')));

	const blogDetailsCss = computeContinuousSuggestion({
		filePath: 'blog-details.css',
		content: '',
		lineNumber: 1,
		column: 1,
		allFiles: [],
		mode: 'smart',
	});
	assert.ok(blogDetailsCss.upcomingSteps.some(s => s.preview.includes('.blog__details__quote')));

	// Step continuously through shop-details.css without repeating any step
	let cssContent = '';
	const insertedIds = [];
	for (let step = 0; step < 6; step++) {
		const lines = cssContent.split('\n');
		const s = computeContinuousSuggestion({
			filePath: 'shop-details.css',
			content: cssContent,
			lineNumber: lines.length,
			column: lines[lines.length - 1].length + 1,
			allFiles: [{ path: 'shop-details.html', content: pdpBody.primary?.insertText || '' }],
			mode: 'smart',
		});
		if (!s.upcomingSteps.length) break;
		assert.ok(!insertedIds.includes(s.upcomingSteps[0].id), `CSS step ${s.upcomingSteps[0].id} repeated!`);
		insertedIds.push(s.upcomingSteps[0].id);
		cssContent += s.primary.insertText;
	}
	assert.deepEqual(insertedIds, ['shop1-css-tokens', 'shop1-css-buttons', 'pdp-css-gallery', 'pdp-css-options']);
});

test('file-export builds valid ZIP archives, triggers single/ZIP downloads, and handles Save As picker + fallback', async () => {
	assert.equal(computeCrc32(new TextEncoder().encode('123456789')), 0xcbf43926);

	const zipBytes = buildStoredZip([
		{ path: 'shop-details.html', content: '<h1>Áo Khoác Nam</h1>' },
		{ path: 'css/shop-details.css', content: 'body { color: #111; }' },
	]);
	assert.equal(zipBytes[0], 0x50);
	assert.equal(zipBytes[1], 0x4b);
	assert.equal(zipBytes[2], 0x03);
	assert.equal(zipBytes[3], 0x04);
	// Check EOCD signature PK\x05\x06 at tail
	const eocdOffset = zipBytes.length - 22;
	assert.equal(zipBytes[eocdOffset], 0x50);
	assert.equal(zipBytes[eocdOffset + 1], 0x4b);
	assert.equal(zipBytes[eocdOffset + 2], 0x05);
	assert.equal(zipBytes[eocdOffset + 3], 0x06);

	// Mock DOM + URL + Blob environment for download verification
	const makeMockEnv = () => {
		const clicks = [];
		const urls = [];
		const doc = {
			body: { append() {} },
			createElement(tag) {
				assert.equal(tag, 'a');
				return {
					href: '',
					download: '',
					style: {},
					click() { clicks.push({ href: this.href, download: this.download }); },
					remove() {},
				};
			},
		};
		const urlApi = {
			createObjectURL(blob) {
				const u = `blob:mock/${urls.length}`;
				urls.push({ u, blob });
				return u;
			},
			revokeObjectURL() {},
		};
		class MockBlob {
			constructor(parts, opts) {
				this.parts = parts;
				this.type = opts?.type;
			}
		}
		return { clicks, urls, doc, urlApi, BlobCtor: MockBlob };
	};

	const singleEnv = makeMockEnv();
	const dlName = downloadSingleCodeFile('nested/pricing.html', '<h1>Pricing</h1>', singleEnv);
	assert.equal(dlName, 'pricing.html');
	assert.equal(singleEnv.clicks.length, 1);
	assert.equal(singleEnv.clicks[0].download, 'pricing.html');
	assert.equal(singleEnv.urls[0].blob.type, 'text/html;charset=utf-8');

	const zipEnv = makeMockEnv();
	const zipName = downloadAllCodeFilesZip([{ path: 'index.html', content: '<!doctype html>' }], 'demo.zip', zipEnv);
	assert.equal(zipName, 'demo.zip');
	assert.equal(zipEnv.clicks[0].download, 'demo.zip');
	assert.equal(zipEnv.urls[0].blob.type, 'application/zip');

	// Native Save File Picker path
	let written = '';
	const pickerRes = await saveFileWithPickerOrDownload({
		filePath: 'style.css',
		content: 'body { margin: 0; }',
		win: {
			async showSaveFilePicker(opts) {
				assert.equal(opts.suggestedName, 'style.css');
				return {
					name: 'custom-style.css',
					async createWritable() {
						return {
							async write(txt) { written += txt; },
							async close() {},
						};
					},
				};
			},
		},
		...makeMockEnv(),
	});
	assert.deepEqual(pickerRes, { method: 'picker', fileName: 'custom-style.css' });
	assert.equal(written, 'body { margin: 0; }');

	// User cancelled native Save File Picker
	const cancelRes = await saveFileWithPickerOrDownload({
		filePath: 'style.css',
		content: 'body {}',
		win: {
			async showSaveFilePicker() {
				const err = new Error('Cancelled');
				err.name = 'AbortError';
				throw err;
			},
		},
		...makeMockEnv(),
	});
	assert.deepEqual(cancelRes, { method: 'cancelled', fileName: 'style.css' });

	// Fallback to Blob download when showSaveFilePicker is absent
	const fbEnv = makeMockEnv();
	const fbRes = await saveFileWithPickerOrDownload({
		filePath: 'shop.html',
		content: '<main></main>',
		win: {},
		...fbEnv,
	});
	assert.deepEqual(fbRes, { method: 'download', fileName: 'shop.html' });
	assert.equal(fbEnv.clicks[0].download, 'shop.html');
});
