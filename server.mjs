import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const DEFAULT_WORKSPACE = path.join(__dirname, 'workspace');

const args = process.argv.slice(2);
function getArg(flag, fallback) {
	const idx = args.indexOf(flag);
	return idx !== -1 && args[idx + 1] ? args[idx + 1] : fallback;
}

const PORT = Number(process.env.PORT || getArg('--port', '4173'));
const HOST = getArg('--host', '127.0.0.1');
let workspaceRoot = path.resolve(getArg('--workspace', DEFAULT_WORKSPACE));

const MIME_TYPES = {
	'.html': 'text/html; charset=utf-8',
	'.htm': 'text/html; charset=utf-8',
	'.js': 'text/javascript; charset=utf-8',
	'.mjs': 'text/javascript; charset=utf-8',
	'.css': 'text/css; charset=utf-8',
	'.json': 'application/json; charset=utf-8',
	'.svg': 'image/svg+xml',
	'.png': 'image/png',
	'.jpg': 'image/jpeg',
	'.webp': 'image/webp',
	'.ttf': 'font/ttf',
	'.woff': 'font/woff',
	'.woff2': 'font/woff2',
	'.ico': 'image/x-icon',
	'.txt': 'text/plain; charset=utf-8',
	'.md': 'text/markdown; charset=utf-8',
};

const TEXT_EXTENSIONS = new Set(['.html', '.htm', '.css', '.scss', '.js', '.mjs', '.json', '.md', '.txt', '.svg']);

function ensureStarterWorkspace(rootDir) {
	fs.mkdirSync(rootDir, { recursive: true });
	const entries = fs.readdirSync(rootDir);
	if (entries.length > 0) return;

	fs.writeFileSync(
		path.join(rootDir, 'index.html'),
		`<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Trang Chủ — Demo IDE</title>
  <link rel="stylesheet" href="style.css" />
</head>
<body>
  <header class="site-header">
    <a class="brand" href="#">CodeFlow IDE</a>
    <nav class="nav-links" aria-label="Điều hướng chính">
      <a href="#features">Tính năng</a>
      <a href="login.html">Đăng nhập</a>
    </nav>
  </header>

  <main class="hero">
    <span class="hero-badge">Powered by VS Code Core</span>
    <h1>Gợi ý code liên tục theo tên file HTML & CSS</h1>
    <p>Thử tạo file mới tên <code>pricing.html</code>, <code>dashboard.html</code>, <code>navbar.css</code> hoặc xóa bớt dòng bên dưới và nhấn <strong>Tab</strong> để xem gợi ý liên tục.</p>
    <div class="hero-actions">
      <a class="btn-primary" href="login.html">Mở trang Login</a>
    </div>
  </main>
</body>
</html>
`,
		'utf8'
	);

	fs.writeFileSync(
		path.join(rootDir, 'style.css'),
		`:root {
  --bg: #0b1020;
  --surface: #121a2f;
  --text: #e6edf7;
  --muted: #94a3b8;
  --accent: #38bdf8;
  --border: rgba(148, 163, 184, 0.22);
}

* {
  box-sizing: border-box;
}

body {
  margin: 0;
  font-family: system-ui, -apple-system, sans-serif;
  background: radial-gradient(circle at top, #172554 0%, var(--bg) 55%);
  color: var(--text);
  min-height: 100vh;
}

.site-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 1rem 2rem;
  border-bottom: 1px solid var(--border);
}

.brand {
  font-weight: 700;
  color: var(--text);
  text-decoration: none;
}

.nav-links {
  display: flex;
  gap: 1.25rem;
}

.nav-links a {
  color: var(--muted);
  text-decoration: none;
}

.hero {
  max-width: 780px;
  margin: 4rem auto;
  padding: 0 1.5rem;
  text-align: center;
}

.hero-badge {
  display: inline-block;
  padding: 0.35rem 0.85rem;
  border-radius: 999px;
  background: rgba(56, 189, 248, 0.14);
  color: var(--accent);
  font-size: 0.85rem;
  font-weight: 600;
}

.hero h1 {
  font-size: clamp(2rem, 4vw, 3.1rem);
  line-height: 1.15;
  margin: 1rem 0;
}

.hero p {
  color: var(--muted);
  line-height: 1.6;
}

.btn-primary {
  display: inline-flex;
  align-items: center;
  padding: 0.75rem 1.4rem;
  border-radius: 0.65rem;
  background: var(--accent);
  color: #082f49;
  font-weight: 700;
  text-decoration: none;
  margin-top: 1rem;
}
`,
		'utf8'
	);

	fs.writeFileSync(
		path.join(rootDir, 'login.html'),
		`<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Đăng nhập</title>
  <link rel="stylesheet" href="login.css" />
</head>
<body>
  <main class="login-page">
    <section class="login-card">
      <header class="login-header">
        <h1>Chào mừng trở lại</h1>
        <p>Đặt con trỏ ở dòng dưới rồi gõ hoặc nhấn Tab để nhận gợi ý tiếp theo cho login.html</p>
      </header>
      <form class="login-form">
        
      </form>
    </section>
  </main>
</body>
</html>
`,
		'utf8'
	);

	fs.writeFileSync(
		path.join(rootDir, 'login.css'),
		`/* Đặt con trỏ bên dưới để nhận gợi ý CSS tự động từ các class trong login.html */\n\n`,
		'utf8'
	);
}

ensureStarterWorkspace(workspaceRoot);

function safeResolveInWorkspace(relPath) {
	const cleaned = String(relPath || '').replace(/^\/+/, '');
	const resolved = path.resolve(workspaceRoot, cleaned);
	const normalizedRoot = workspaceRoot.endsWith(path.sep) ? workspaceRoot : workspaceRoot + path.sep;
	if (resolved !== workspaceRoot && !resolved.startsWith(normalizedRoot)) {
		throw new Error('Path outside workspace');
	}
	return resolved;
}

function scanWorkspaceTree(dir = workspaceRoot, baseRel = '') {
	const entries = fs.readdirSync(dir, { withFileTypes: true });
	entries.sort((a, b) => {
		if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1;
		return a.name.localeCompare(b.name);
	});
	const result = [];
	for (const entry of entries) {
		if (entry.name === 'node_modules' || entry.name === '.git') continue;
		const rel = baseRel ? `${baseRel}/${entry.name}` : entry.name;
		const full = path.join(dir, entry.name);
		if (entry.isDirectory()) {
			result.push({
				name: entry.name,
				path: rel,
				type: 'directory',
				children: scanWorkspaceTree(full, rel),
			});
		} else if (entry.isFile()) {
			const ext = path.extname(entry.name).toLowerCase();
			const node = {
				name: entry.name,
				path: rel,
				type: 'file',
				ext,
			};
			if (TEXT_EXTENSIONS.has(ext)) {
				const stat = fs.statSync(full);
				if (stat.size <= 512 * 1024) {
					node.content = fs.readFileSync(full, 'utf8');
				}
			}
			result.push(node);
		}
	}
	return result;
}

async function readJsonBody(req) {
	const chunks = [];
	let total = 0;
	for await (const chunk of req) {
		total += chunk.length;
		if (total > 5 * 1024 * 1024) throw new Error('Payload too large');
		chunks.push(chunk);
	}
	const raw = Buffer.concat(chunks).toString('utf8');
	return raw ? JSON.parse(raw) : {};
}

function sendJson(res, status, data) {
	const body = JSON.stringify(data);
	res.writeHead(status, {
		'Content-Type': 'application/json; charset=utf-8',
		'Cache-Control': 'no-store',
	});
	res.end(body);
}

const server = http.createServer(async (req, res) => {
	const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
	const pathname = decodeURIComponent(url.pathname);

	try {
		if (pathname === '/api/workspace/tree' && req.method === 'GET') {
			return sendJson(res, 200, {
				root: workspaceRoot,
				tree: scanWorkspaceTree(),
			});
		}

		if (pathname === '/api/workspace/root' && req.method === 'POST') {
			const { root } = await readJsonBody(req);
			if (!root || typeof root !== 'string') {
				return sendJson(res, 400, { error: 'Thiếu đường dẫn thư mục' });
			}
			const target = path.resolve(root);
			if (!fs.existsSync(target) || !fs.statSync(target).isDirectory()) {
				return sendJson(res, 400, { error: `Thư mục không tồn tại: ${target}` });
			}
			workspaceRoot = target;
			return sendJson(res, 200, { root: workspaceRoot, tree: scanWorkspaceTree() });
		}

		if (pathname === '/api/workspace/file' && req.method === 'GET') {
			const rel = url.searchParams.get('path');
			const target = safeResolveInWorkspace(rel);
			if (!fs.existsSync(target) || !fs.statSync(target).isFile()) {
				return sendJson(res, 404, { error: 'File not found' });
			}
			return sendJson(res, 200, { path: rel, content: fs.readFileSync(target, 'utf8') });
		}

		if (pathname === '/api/workspace/file' && req.method === 'PUT') {
			const { path: rel, content = '' } = await readJsonBody(req);
			if (!rel) return sendJson(res, 400, { error: 'Missing file path' });
			const target = safeResolveInWorkspace(rel);
			fs.mkdirSync(path.dirname(target), { recursive: true });
			fs.writeFileSync(target, content, 'utf8');
			return sendJson(res, 200, { ok: true, path: rel });
		}

		if (pathname === '/api/workspace/folder' && req.method === 'POST') {
			const { path: rel } = await readJsonBody(req);
			if (!rel) return sendJson(res, 400, { error: 'Missing folder path' });
			const target = safeResolveInWorkspace(rel);
			fs.mkdirSync(target, { recursive: true });
			return sendJson(res, 200, { ok: true, path: rel });
		}

		if (pathname === '/api/workspace/rename' && req.method === 'POST') {
			const { oldPath, newPath } = await readJsonBody(req);
			if (!oldPath || !newPath) return sendJson(res, 400, { error: 'Missing oldPath or newPath' });
			const src = safeResolveInWorkspace(oldPath);
			const dst = safeResolveInWorkspace(newPath);
			if (!fs.existsSync(src)) return sendJson(res, 404, { error: 'Source not found' });
			fs.mkdirSync(path.dirname(dst), { recursive: true });
			fs.renameSync(src, dst);
			return sendJson(res, 200, { ok: true, path: newPath });
		}

		if (pathname === '/api/workspace/file' && req.method === 'DELETE') {
			const rel = url.searchParams.get('path');
			if (!rel) return sendJson(res, 400, { error: 'Missing file path' });
			const target = safeResolveInWorkspace(rel);
			if (target === workspaceRoot) return sendJson(res, 400, { error: 'Cannot delete workspace root' });
			if (!fs.existsSync(target)) return sendJson(res, 404, { error: 'Not found' });
			const stat = fs.statSync(target);
			if (stat.isDirectory()) {
				fs.rmSync(target, { recursive: true, force: true });
			} else {
				fs.unlinkSync(target);
			}
			return sendJson(res, 200, { ok: true });
		}

		// Static file serving from public/
		let relAsset = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
		let filePath = path.resolve(PUBLIC_DIR, relAsset);
		if (!filePath.startsWith(PUBLIC_DIR + path.sep) && filePath !== PUBLIC_DIR) {
			res.writeHead(403);
			res.end('Forbidden');
			return;
		}
		if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
			res.writeHead(404);
			res.end('Not Found');
			return;
		}
		const ext = path.extname(filePath).toLowerCase();
		if (relAsset === 'index.html') {
			const html = fs.readFileSync(filePath, 'utf8').replace(
				'<meta name="codeflow-backend" content="static" />',
				'<meta name="codeflow-backend" content="server" />'
			);
			res.writeHead(200, {
				'Content-Type': MIME_TYPES[ext],
				'Cache-Control': 'no-store',
			});
			res.end(html);
			return;
		}
		res.writeHead(200, {
			'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
			'Cache-Control': ext === '.ttf' || filePath.includes(`${path.sep}vendor${path.sep}`) ? 'public, max-age=3600' : 'no-store',
		});
		fs.createReadStream(filePath).pipe(res);
	} catch (err) {
		sendJson(res, 500, { error: err.message || 'Server error' });
	}
});

server.listen(PORT, HOST, () => {
	console.log(`VS Code HTML/CSS IDE running at http://${HOST}:${PORT}`);
	console.log(`Workspace root: ${workspaceRoot}`);
});
