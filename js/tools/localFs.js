import { idbGet, idbSet, idbDelete } from '../storage.js';

const HANDLE_KEY = 'local_workspace_dir_handle';
const IGNORED_DIRS = new Set(['.git', 'node_modules', '.next', 'dist', 'build', '__pycache__']);

let cachedDirHandle = null;

export function isFileSystemAccessSupported() {
  return typeof window.showDirectoryPicker === 'function';
}

export async function restoreSavedDirectoryHandle() {
  if (!isFileSystemAccessSupported()) return null;
  if (cachedDirHandle) return cachedDirHandle;
  const saved = await idbGet(HANDLE_KEY);
  if (saved) {
    cachedDirHandle = saved;
  }
  return cachedDirHandle;
}

export async function pickLocalDirectory() {
  if (!isFileSystemAccessSupported()) {
    throw new Error('このブラウザは File System Access API（フォルダ選択）に対応していません。');
  }
  const handle = await window.showDirectoryPicker({ mode: 'readwrite' });
  cachedDirHandle = handle;
  await idbSet(HANDLE_KEY, handle);
  return handle;
}

export async function clearLocalDirectory() {
  cachedDirHandle = null;
  await idbDelete(HANDLE_KEY);
}

export async function ensureDirectoryPermission(mode = 'readwrite', promptIfNeeded = true) {
  const handle = await restoreSavedDirectoryHandle();
  if (!handle) {
    throw new Error('ローカルフォルダがまだ選択されていません。上部のフォルダボタンから作業フォルダを選択してください。');
  }
  const opts = { mode };
  if ((await handle.queryPermission(opts)) === 'granted') {
    return handle;
  }
  if (promptIfNeeded && (await handle.requestPermission(opts)) === 'granted') {
    return handle;
  }
  throw new Error('ローカルフォルダへのアクセス権限がありません。フォルダボタンから再許可してください。');
}

export async function getDirectoryStatus() {
  const handle = await restoreSavedDirectoryHandle();
  if (!handle) return { connected: false, name: null, granted: false };
  try {
    const perm = await handle.queryPermission({ mode: 'readwrite' });
    return { connected: true, name: handle.name, granted: perm === 'granted' };
  } catch {
    return { connected: false, name: null, granted: false };
  }
}

function splitCleanPath(relPath) {
  const normalized = (relPath || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  if (!normalized) return [];
  const parts = normalized.split('/').filter(Boolean);
  for (const part of parts) {
    if (part === '.' || part === '..') {
      throw new Error('相対パスに "." や ".." は使用できません。');
    }
  }
  return parts;
}

async function resolveDirectory(rootHandle, parts, create = false) {
  let curr = rootHandle;
  for (const part of parts) {
    curr = await curr.getDirectoryHandle(part, { create });
  }
  return curr;
}

export async function listLocalFiles({ path = '', maxDepth = 3 } = {}) {
  const root = await ensureDirectoryPermission('read', false);
  const parts = splitCleanPath(path);
  const targetDir = parts.length ? await resolveDirectory(root, parts, false) : root;
  const results = [];

  async function walk(dirHandle, prefix, depth) {
    if (depth > maxDepth || results.length >= 200) return;
    for await (const [name, entry] of dirHandle.entries()) {
      if (results.length >= 200) break;
      const entryPath = prefix ? `${prefix}/${name}` : name;
      if (entry.kind === 'directory') {
        results.push({ path: entryPath, kind: 'directory' });
        if (!IGNORED_DIRS.has(name)) {
          await walk(entry, entryPath, depth + 1);
        }
      } else {
        results.push({ path: entryPath, kind: 'file' });
      }
    }
  }

  await walk(targetDir, parts.join('/'), 1);
  return {
    rootName: root.name,
    basePath: parts.join('/') || '/',
    count: results.length,
    entries: results
  };
}

export async function readLocalFile({ path }) {
  const parts = splitCleanPath(path);
  if (!parts.length) throw new Error('読み込むファイルパスを指定してください。');
  const root = await ensureDirectoryPermission('read', false);
  const dir = await resolveDirectory(root, parts.slice(0, -1), false);
  const fileHandle = await dir.getFileHandle(parts[parts.length - 1]);
  const file = await fileHandle.getFile();
  if (file.size > 512 * 1024) {
    throw new Error(`ファイルサイズが大きすぎます (${file.size} bytes)。512KB以下のテキストファイルのみ読み込めます。`);
  }
  const content = await file.text();
  return { path: parts.join('/'), size: file.size, content };
}

export async function writeLocalFile({ path, content }) {
  const parts = splitCleanPath(path);
  if (!parts.length) throw new Error('書き込むファイルパスを指定してください。');
  const root = await ensureDirectoryPermission('readwrite', false);
  const dir = await resolveDirectory(root, parts.slice(0, -1), true);
  const fileHandle = await dir.getFileHandle(parts[parts.length - 1], { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(content ?? '');
  await writable.close();
  return { ok: true, path: parts.join('/'), bytes: new TextEncoder().encode(content ?? '').length };
}

export async function deleteLocalFile({ path }) {
  const parts = splitCleanPath(path);
  if (!parts.length) throw new Error('削除するファイルパスを指定してください。');
  const root = await ensureDirectoryPermission('readwrite', false);
  const dir = await resolveDirectory(root, parts.slice(0, -1), false);
  await dir.removeEntry(parts[parts.length - 1]);
  return { ok: true, deleted: parts.join('/') };
}
