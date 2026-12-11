const DB_NAME = 'personal-ai-agent-db';
const DB_VERSION = 1;
const STORE_KV = 'kv';
const SETTINGS_KEY = 'agent_settings_v1';
const MEMORY_KEY = 'agent_memory_v1';
const HISTORY_KEY = 'agent_chat_history_v1';

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_KV)) {
        db.createObjectStore(STORE_KV);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function idbGet(key) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_KV, 'readonly');
    const req = tx.objectStore(STORE_KV).get(key);
    req.onsuccess = () => resolve(req.result ?? null);
    req.onerror = () => reject(req.error);
  });
}

export async function idbSet(key, value) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_KV, 'readwrite');
    const req = tx.objectStore(STORE_KV).put(value, key);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export async function idbDelete(key) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_KV, 'readwrite');
    const req = tx.objectStore(STORE_KV).delete(key);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export function loadSettings() {
  const defaults = {
    geminiApiKey: '',
    geminiModel: 'gemini-2.5-flash',
    githubToken: '',
    githubUser: null,
    oauthClientId: '',
    oauthProxyUrl: '',
    themeMode: 'auto', // 'auto' | 'light' | 'dark'
    themeSource: 'system', // 'system' | 'custom' | 'wallpaper'
    seedColor: '#4f46e5',
    safeMode: true,
    maxSteps: 10,
    systemPrompt: ''
  };

  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return defaults;
    return { ...defaults, ...JSON.parse(raw) };
  } catch {
    return defaults;
  }
}

export function saveSettings(settings) {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

export function loadMemory() {
  try {
    const raw = localStorage.getItem(MEMORY_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function saveMemory(memoryObj) {
  localStorage.setItem(MEMORY_KEY, JSON.stringify(memoryObj));
}

export function loadChatHistory() {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function saveChatHistory(messages) {
  const trimmed = messages.slice(-60);
  localStorage.setItem(HISTORY_KEY, JSON.stringify(trimmed));
}
