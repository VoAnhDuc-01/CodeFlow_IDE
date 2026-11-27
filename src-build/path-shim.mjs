export function dirname(p = '') { const i = p.lastIndexOf('/'); return i <= 0 ? '.' : p.slice(0, i); }
export function basename(p = '') { const i = p.lastIndexOf('/'); return i < 0 ? p : p.slice(i + 1); }
export function extname(p = '') { const b = basename(p); const i = b.lastIndexOf('.'); return i <= 0 ? '' : b.slice(i); }
export function join(...parts) { return parts.filter(Boolean).join('/').replace(/\/+/g, '/'); }
export function resolve(...parts) { return join(...parts); }
export function normalize(p = '') { return p.replace(/\\/g, '/'); }
export const posix = { dirname, basename, extname, join, resolve, normalize };
export default { dirname, basename, extname, join, resolve, normalize, posix };
