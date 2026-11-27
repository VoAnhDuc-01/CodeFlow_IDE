/**
 * Pure client-side helpers for saving and downloading code files (single file, Save As picker, or ZIP archive).
 * Works cleanly on both GitHub Pages (static) and localhost without backend dependencies.
 */

const MIME_BY_EXT = {
	'.html': 'text/html;charset=utf-8',
	'.htm': 'text/html;charset=utf-8',
	'.css': 'text/css;charset=utf-8',
	'.scss': 'text/plain;charset=utf-8',
	'.js': 'application/javascript;charset=utf-8',
	'.mjs': 'application/javascript;charset=utf-8',
	'.json': 'application/json;charset=utf-8',
	'.svg': 'image/svg+xml;charset=utf-8',
	'.md': 'text/markdown;charset=utf-8',
};

const CRC32_TABLE = (() => {
	const table = new Uint32Array(256);
	for (let i = 0; i < 256; i++) {
		let c = i;
		for (let k = 0; k < 8; k++) {
			c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
		}
		table[i] = c >>> 0;
	}
	return table;
})();

export function computeCrc32(bytes) {
	let crc = 0xffffffff;
	for (let i = 0; i < bytes.length; i++) {
		crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
	}
	return (crc ^ 0xffffffff) >>> 0;
}

export function sanitizeDownloadFilename(filePath, fallback = 'code.txt') {
	const clean = String(filePath || '').trim().replace(/^\/+/, '');
	if (!clean) return fallback;
	const base = clean.split('/').pop();
	return base || fallback;
}

export function getMimeTypeForFile(fileName) {
	const clean = String(fileName || '').toLowerCase();
	const dot = clean.lastIndexOf('.');
	const ext = dot >= 0 ? clean.slice(dot) : '';
	return MIME_BY_EXT[ext] || 'text/plain;charset=utf-8';
}

function getDosTimeDate(date = new Date()) {
	const year = Math.max(1980, date.getFullYear());
	const dosTime =
		((date.getHours() & 0x1f) << 11) |
		((date.getMinutes() & 0x3f) << 5) |
		((date.getSeconds() >> 1) & 0x1f);
	const dosDate =
		(((year - 1980) & 0x7f) << 9) |
		(((date.getMonth() + 1) & 0x0f) << 5) |
		(date.getDate() & 0x1f);
	return { dosTime, dosDate };
}

/**
 * Build a valid standard ZIP archive (Store method = 0, UTF-8 names, CRC-32 checksums).
 * @param {Array<{ path: string, content: string }>} entries
 * @returns {Uint8Array}
 */
export function buildStoredZip(entries = []) {
	const encoder = new TextEncoder();
	const { dosTime, dosDate } = getDosTimeDate();
	const localParts = [];
	const centralParts = [];
	let offset = 0;
	let count = 0;

	for (const entry of entries) {
		const relPath = String(entry?.path || '').replace(/^\/+/, '');
		if (!relPath) continue;
		const nameBytes = encoder.encode(relPath);
		const dataBytes = encoder.encode(typeof entry.content === 'string' ? entry.content : '');
		const crc = computeCrc32(dataBytes);

		const localHeader = new Uint8Array(30 + nameBytes.length);
		const lv = new DataView(localHeader.buffer);
		lv.setUint32(0, 0x04034b50, true); // Local file header signature
		lv.setUint16(4, 20, true); // Version needed to extract (2.0)
		lv.setUint16(6, 0x0800, true); // UTF-8 filename flag
		lv.setUint16(8, 0, true); // Compression method 0 (Store)
		lv.setUint16(10, dosTime, true);
		lv.setUint16(12, dosDate, true);
		lv.setUint32(14, crc, true);
		lv.setUint32(18, dataBytes.length, true);
		lv.setUint32(22, dataBytes.length, true);
		lv.setUint16(26, nameBytes.length, true);
		lv.setUint16(28, 0, true);
		localHeader.set(nameBytes, 30);

		const centralHeader = new Uint8Array(46 + nameBytes.length);
		const cv = new DataView(centralHeader.buffer);
		cv.setUint32(0, 0x02014b50, true); // Central directory header signature
		cv.setUint16(4, 20, true); // Version made by
		cv.setUint16(6, 20, true); // Version needed
		cv.setUint16(8, 0x0800, true); // UTF-8 filename flag
		cv.setUint16(10, 0, true); // Compression method 0
		cv.setUint16(12, dosTime, true);
		cv.setUint16(14, dosDate, true);
		cv.setUint32(16, crc, true);
		cv.setUint32(20, dataBytes.length, true);
		cv.setUint32(24, dataBytes.length, true);
		cv.setUint16(28, nameBytes.length, true);
		cv.setUint16(30, 0, true);
		cv.setUint16(32, 0, true);
		cv.setUint16(34, 0, true);
		cv.setUint16(36, 0, true);
		cv.setUint32(38, 0, true);
		cv.setUint32(42, offset, true);
		centralHeader.set(nameBytes, 46);

		localParts.push(localHeader, dataBytes);
		centralParts.push(centralHeader);
		offset += localHeader.length + dataBytes.length;
		count += 1;
	}

	let centralSize = 0;
	for (const part of centralParts) centralSize += part.length;

	const eocd = new Uint8Array(22);
	const ev = new DataView(eocd.buffer);
	ev.setUint32(0, 0x06054b50, true); // End of central directory signature
	ev.setUint16(4, 0, true);
	ev.setUint16(6, 0, true);
	ev.setUint16(8, count, true);
	ev.setUint16(10, count, true);
	ev.setUint32(12, centralSize, true);
	ev.setUint32(16, offset, true);
	ev.setUint16(20, 0, true);

	const totalLen = offset + centralSize + eocd.length;
	const out = new Uint8Array(totalLen);
	let cursor = 0;
	for (const p of localParts) {
		out.set(p, cursor);
		cursor += p.length;
	}
	for (const p of centralParts) {
		out.set(p, cursor);
		cursor += p.length;
	}
	out.set(eocd, cursor);
	return out;
}

export function triggerBlobDownload(
	fileName,
	data,
	mimeType = 'text/plain;charset=utf-8',
	{ doc = globalThis.document, urlApi = globalThis.URL, BlobCtor = globalThis.Blob } = {},
) {
	if (!doc || !urlApi || typeof BlobCtor !== 'function') {
		throw new Error('Trình duyệt không hỗ trợ tạo file tải về.');
	}
	const blob = new BlobCtor([data], { type: mimeType });
	const objectUrl = urlApi.createObjectURL(blob);
	const anchor = doc.createElement('a');
	anchor.href = objectUrl;
	anchor.download = fileName;
	anchor.style.display = 'none';
	if (doc.body) doc.body.append(anchor);
	anchor.click();
	anchor.remove();
	globalThis.setTimeout?.(() => urlApi.revokeObjectURL(objectUrl), 1000);
	return fileName;
}

export function downloadSingleCodeFile(filePath, content = '', env) {
	const fileName = sanitizeDownloadFilename(filePath, 'code.html');
	const mimeType = getMimeTypeForFile(fileName);
	triggerBlobDownload(fileName, content, mimeType, env);
	return fileName;
}

export function downloadAllCodeFilesZip(files = [], zipName = 'codeflow-project.zip', env) {
	const zipBytes = buildStoredZip(files);
	triggerBlobDownload(zipName, zipBytes, 'application/zip', env);
	return zipName;
}

function buildPickerTypes(fileName) {
	const lower = fileName.toLowerCase();
	if (lower.endsWith('.html') || lower.endsWith('.htm')) {
		return [{ description: 'HTML Document', accept: { 'text/html': ['.html', '.htm'] } }];
	}
	if (lower.endsWith('.css')) {
		return [{ description: 'CSS Stylesheet', accept: { 'text/css': ['.css'] } }];
	}
	if (lower.endsWith('.js') || lower.endsWith('.mjs')) {
		return [{ description: 'JavaScript File', accept: { 'application/javascript': ['.js', '.mjs'] } }];
	}
	return undefined;
}

export async function saveFileWithPickerOrDownload(
	{ filePath, content = '', win = globalThis.window, doc = globalThis.document, urlApi = globalThis.URL, BlobCtor = globalThis.Blob },
) {
	const suggestedName = sanitizeDownloadFilename(filePath, 'code.html');
	if (typeof win?.showSaveFilePicker === 'function') {
		try {
			const types = buildPickerTypes(suggestedName);
			const handle = await win.showSaveFilePicker({
				suggestedName,
				...(types ? { types } : {}),
			});
			const writable = await handle.createWritable();
			await writable.write(content);
			await writable.close();
			return { method: 'picker', fileName: handle.name || suggestedName };
		} catch (err) {
			if (err?.name === 'AbortError') {
				return { method: 'cancelled', fileName: suggestedName };
			}
			// Fall back to regular download if Save File Picker fails (e.g. iframe/permission restriction)
		}
	}
	downloadSingleCodeFile(suggestedName, content, { doc, urlApi, BlobCtor });
	return { method: 'download', fileName: suggestedName };
}
