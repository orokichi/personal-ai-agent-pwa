import {
  loadSettings,
  saveSettings,
  loadChatHistory,
  saveChatHistory
} from './storage.js';
import {
  applyMaterial3Theme,
  extractSeedColorFromImage
} from './theme.js';
import {
  pickLocalDirectory,
  ensureDirectoryPermission,
  getDirectoryStatus,
  isFileSystemAccessSupported
} from './tools/localFs.js';
import {
  verifyGitHubToken,
  startGitHubOAuthLogin,
  handleGitHubOAuthCallback
} from './tools/github.js';
import { runAgentLoop } from './agent.js';

const el = {
  chatStream: document.getElementById('chatStream'),
  welcomeCard: document.getElementById('welcomeCard'),
  composerForm: document.getElementById('composerForm'),
  promptInput: document.getElementById('promptInput'),
  sendBtn: document.getElementById('sendBtn'),
  stopBtn: document.getElementById('stopBtn'),
  agentStateBadge: document.getElementById('agentStateBadge'),
  folderChipBtn: document.getElementById('folderChipBtn'),
  folderDot: document.getElementById('folderDot'),
  folderChipLabel: document.getElementById('folderChipLabel'),
  githubChipBtn: document.getElementById('githubChipBtn'),
  githubAvatar: document.getElementById('githubAvatar'),
  githubDot: document.getElementById('githubDot'),
  githubChipLabel: document.getElementById('githubChipLabel'),
  installPwaBtn: document.getElementById('installPwaBtn'),
  clearChatBtn: document.getElementById('clearChatBtn'),
  openSettingsBtn: document.getElementById('openSettingsBtn'),
  settingsDialog: document.getElementById('settingsDialog'),
  closeSettingsBtn: document.getElementById('closeSettingsBtn'),
  saveSettingsBtn: document.getElementById('saveSettingsBtn'),
  geminiApiKeyInput: document.getElementById('geminiApiKeyInput'),
  geminiModelInput: document.getElementById('geminiModelInput'),
  maxStepsInput: document.getElementById('maxStepsInput'),
  safeModeInput: document.getElementById('safeModeInput'),
  systemPromptInput: document.getElementById('systemPromptInput'),
  githubAccountBox: document.getElementById('githubAccountBox'),
  githubPatInput: document.getElementById('githubPatInput'),
  githubPatLoginBtn: document.getElementById('githubPatLoginBtn'),
  oauthClientIdInput: document.getElementById('oauthClientIdInput'),
  oauthProxyUrlInput: document.getElementById('oauthProxyUrlInput'),
  githubOAuthBtn: document.getElementById('githubOAuthBtn'),
  githubLogoutBtn: document.getElementById('githubLogoutBtn'),
  themeModeSelect: document.getElementById('themeModeSelect'),
  themeSourceSelect: document.getElementById('themeSourceSelect'),
  seedColorInput: document.getElementById('seedColorInput'),
  wallpaperInput: document.getElementById('wallpaperInput'),
  checkApi: document.getElementById('checkApi'),
  checkFolder: document.getElementById('checkFolder'),
  checkGithub: document.getElementById('checkGithub'),
  confirmDialog: document.getElementById('confirmDialog'),
  confirmSummary: document.getElementById('confirmSummary'),
  confirmPayload: document.getElementById('confirmPayload'),
  confirmAllowBtn: document.getElementById('confirmAllowBtn'),
  confirmDenyBtn: document.getElementById('confirmDenyBtn')
};

let settings = loadSettings();
let chatHistory = loadChatHistory();
let currentAbortController = null;
let deferredInstallPrompt = null;

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderSafeMarkdown(text) {
  const blocks = [];
  let escaped = escapeHtml(text || '');

  escaped = escaped.replace(/```(\w*)\n([\s\S]*?)```/g, (_, _lang, code) => {
    const idx = blocks.length;
    blocks.push(`<pre><code>${code}</code></pre>`);
    return `__CODE_BLOCK_${idx}__`;
  });

  escaped = escaped.replace(/`([^`\n]+)`/g, '<code>$1</code>');
  escaped = escaped.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  escaped = escaped.replace(
    /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
    '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>'
  );
  escaped = escaped.replace(/\n/g, '<br>');

  return escaped.replace(/__CODE_BLOCK_(\d+)__/g, (_, i) => blocks[Number(i)]);
}

function scrollChatBottom() {
  el.chatStream.scrollTop = el.chatStream.scrollHeight;
}

function appendMessageBubble(role, text) {
  el.welcomeCard.classList.add('hidden');
  const row = document.createElement('div');
  row.className = `msg-row ${role}`;
  const bubble = document.createElement('div');
  bubble.className = 'msg-bubble';
  bubble.innerHTML = renderSafeMarkdown(text);
  row.appendChild(bubble);
  el.chatStream.appendChild(row);
  scrollChatBottom();
  return row;
}

function createTraceCard() {
  el.welcomeCard.classList.add('hidden');
  const card = document.createElement('div');
  card.className = 'trace-card';
  const header = document.createElement('div');
  header.className = 'trace-header';
  header.innerHTML = '<span>⚡ 自律エージェント実行ログ</span><span class="trace-step-label">準備中</span>';
  const steps = document.createElement('div');
  steps.className = 'trace-steps';
  card.appendChild(header);
  card.appendChild(steps);
  el.chatStream.appendChild(card);
  scrollChatBottom();

  return {
    setStatus(label) {
      header.querySelector('.trace-step-label').textContent = label;
    },
    addEntry(text, isError = false) {
      const item = document.createElement('div');
      item.className = isError ? 'trace-item err' : 'trace-item';
      item.textContent = text;
      steps.appendChild(item);
      scrollChatBottom();
    }
  };
}

function renderSavedHistory() {
  for (const msg of chatHistory) {
    appendMessageBubble(msg.role, msg.text);
  }
}

async function refreshHeaderStatuses() {
  // ローカルフォルダ状態
  const dir = await getDirectoryStatus();
  el.folderDot.className = 'chip-dot';
  if (!isFileSystemAccessSupported()) {
    el.folderChipLabel.textContent = 'フォルダ非対応';
    el.checkFolder.classList.remove('done');
  } else if (dir.connected && dir.granted) {
    el.folderDot.classList.add('active');
    el.folderChipLabel.textContent = `📁 ${dir.name}`;
    el.checkFolder.classList.add('done');
  } else if (dir.connected) {
    el.folderDot.classList.add('warn');
    el.folderChipLabel.textContent = `📁 ${dir.name} (要許可)`;
    el.checkFolder.classList.remove('done');
  } else {
    el.folderChipLabel.textContent = 'フォルダ未接続';
    el.checkFolder.classList.remove('done');
  }

  // GitHub 状態
  el.githubDot.className = 'chip-dot';
  if (settings.githubUser) {
    el.githubDot.classList.add('active');
    el.githubChipLabel.textContent = `@${settings.githubUser.login}`;
    if (settings.githubUser.avatar_url) {
      el.githubAvatar.src = settings.githubUser.avatar_url;
      el.githubAvatar.classList.remove('hidden');
    }
    el.githubAccountBox.textContent = `ログイン中: ${settings.githubUser.name} (@${settings.githubUser.login})`;
    el.githubLogoutBtn.classList.remove('hidden');
    el.checkGithub.classList.add('done');
  } else {
    el.githubAvatar.classList.add('hidden');
    el.githubChipLabel.textContent = 'GitHub 未ログイン';
    el.githubAccountBox.textContent = '未ログインです。PAT または OAuth でログインできます。';
    el.githubLogoutBtn.classList.add('hidden');
    el.checkGithub.classList.remove('done');
  }

  // API キー状態
  el.checkApi.classList.toggle('done', Boolean(settings.geminiApiKey?.trim()));
}

function syncSettingsToForm() {
  el.geminiApiKeyInput.value = settings.geminiApiKey || '';
  el.geminiModelInput.value = settings.geminiModel || 'gemini-2.5-flash';
  el.maxStepsInput.value = settings.maxSteps || 10;
  el.safeModeInput.checked = settings.safeMode !== false;
  el.systemPromptInput.value = settings.systemPrompt || '';
  el.githubPatInput.value = settings.githubToken || '';
  el.oauthClientIdInput.value = settings.oauthClientId || '';
  el.oauthProxyUrlInput.value = settings.oauthProxyUrl || '';
  el.themeModeSelect.value = settings.themeMode || 'auto';
  el.themeSourceSelect.value = settings.themeSource || 'system';
  el.seedColorInput.value = settings.seedColor || '#4f46e5';
}

function readFormToSettings() {
  settings = {
    ...settings,
    geminiApiKey: el.geminiApiKeyInput.value.trim(),
    geminiModel: el.geminiModelInput.value.trim() || 'gemini-2.5-flash',
    maxSteps: Number(el.maxStepsInput.value) || 10,
    safeMode: el.safeModeInput.checked,
    systemPrompt: el.systemPromptInput.value,
    oauthClientId: el.oauthClientIdInput.value.trim(),
    oauthProxyUrl: el.oauthProxyUrlInput.value.trim(),
    themeMode: el.themeModeSelect.value,
    themeSource: el.themeSourceSelect.value,
    seedColor: el.seedColorInput.value
  };
  saveSettings(settings);
  applyMaterial3Theme(settings);
  refreshHeaderStatuses();
}

function confirmSafeAction(toolName, args) {
  return new Promise((resolve) => {
    el.confirmSummary.textContent = `ツール「${toolName}」を実行しようとしています。内容を確認して許可してください。`;
    el.confirmPayload.textContent = JSON.stringify(args, null, 2);

    const cleanup = (result) => {
      el.confirmAllowBtn.removeEventListener('click', onAllow);
      el.confirmDenyBtn.removeEventListener('click', onDeny);
      el.confirmDialog.removeEventListener('cancel', onCancel);
      if (el.confirmDialog.open) el.confirmDialog.close();
      resolve(result);
    };

    const onAllow = () => cleanup(true);
    const onDeny = () => cleanup(false);
    const onCancel = (e) => {
      e.preventDefault();
      cleanup(false);
    };

    el.confirmAllowBtn.addEventListener('click', onAllow);
    el.confirmDenyBtn.addEventListener('click', onDeny);
    el.confirmDialog.addEventListener('cancel', onCancel);
    el.confirmDialog.showModal();
  });
}

function setRunningState(running) {
  el.sendBtn.disabled = running;
  el.stopBtn.classList.toggle('hidden', !running);
  el.agentStateBadge.classList.toggle('hidden', !running);
}

async function handleSendPrompt(rawText) {
  const userText = rawText.trim();
  if (!userText || currentAbortController) return;

  el.promptInput.value = '';
  el.promptInput.style.height = 'auto';

  appendMessageBubble('user', userText);
  const historyBefore = [...chatHistory];
  chatHistory.push({ role: 'user', text: userText });
  saveChatHistory(chatHistory);

  const trace = createTraceCard();
  currentAbortController = new AbortController();
  setRunningState(true);

  try {
    const result = await runAgentLoop({
      historyMessages: historyBefore,
      userText,
      settings,
      signal: currentAbortController.signal,
      confirmAction: confirmSafeAction,
      onEvent(ev) {
        if (ev.type === 'thinking') {
          trace.setStatus(`ステップ ${ev.step} 思考中…`);
        } else if (ev.type === 'thought_text') {
          trace.addEntry(`💭 ${ev.text}`);
        } else if (ev.type === 'tool_call') {
          trace.setStatus(`ステップ ${ev.step} 実行: ${ev.name}`);
          trace.addEntry(`▶ ${ev.name}(${JSON.stringify(ev.args)})`);
        } else if (ev.type === 'tool_result') {
          const preview = JSON.stringify(ev.result);
          const clipped = preview.length > 340 ? `${preview.slice(0, 340)}…` : preview;
          trace.addEntry(`${ev.isError ? '✖' : '✔'} ${ev.name} => ${clipped}`, ev.isError);
        }
      }
    });

    trace.setStatus(`完了 (${result.stepsUsed} ステップ)`);
    appendMessageBubble('assistant', result.text);
    chatHistory.push({ role: 'assistant', text: result.text });
    saveChatHistory(chatHistory);
  } catch (err) {
    const message = err.name === 'AbortError'
      ? 'エージェントの実行を停止しました。'
      : `エラー: ${err.message || err}`;
    trace.setStatus('中断');
    appendMessageBubble('error', message);
  } finally {
    currentAbortController = null;
    setRunningState(false);
  }
}

async function loginWithToken(token) {
  const user = await verifyGitHubToken(token);
  settings.githubToken = token;
  settings.githubUser = user;
  saveSettings(settings);
  await refreshHeaderStatuses();
  return user;
}

function bindEvents() {
  el.promptInput.addEventListener('input', () => {
    el.promptInput.style.height = 'auto';
    el.promptInput.style.height = `${Math.min(160, el.promptInput.scrollHeight)}px`;
  });

  el.promptInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      handleSendPrompt(el.promptInput.value);
    }
  });

  el.composerForm.addEventListener('submit', (e) => {
    e.preventDefault();
    handleSendPrompt(el.promptInput.value);
  });

  el.stopBtn.addEventListener('click', () => {
    currentAbortController?.abort();
  });

  for (const chip of document.querySelectorAll('.suggestion-chip')) {
    chip.addEventListener('click', () => {
      handleSendPrompt(chip.dataset.prompt || '');
    });
  }

  el.folderChipBtn.addEventListener('click', async () => {
    try {
      const status = await getDirectoryStatus();
      if (status.connected && !status.granted) {
        await ensureDirectoryPermission('readwrite', true);
      } else {
        await pickLocalDirectory();
      }
      await refreshHeaderStatuses();
    } catch (err) {
      if (err.name !== 'AbortError') {
        alert(err.message);
      }
    }
  });

  el.githubChipBtn.addEventListener('click', () => {
    syncSettingsToForm();
    el.settingsDialog.showModal();
  });

  el.openSettingsBtn.addEventListener('click', () => {
    syncSettingsToForm();
    el.settingsDialog.showModal();
  });

  el.closeSettingsBtn.addEventListener('click', () => {
    el.settingsDialog.close();
  });

  el.saveSettingsBtn.addEventListener('click', () => {
    readFormToSettings();
    el.settingsDialog.close();
  });

  el.clearChatBtn.addEventListener('click', () => {
    if (!confirm('表示中の会話履歴をクリアしますか？（保存済みの長期記憶は残ります）')) return;
    chatHistory = [];
    saveChatHistory(chatHistory);
    el.chatStream.querySelectorAll('.msg-row, .trace-card').forEach((n) => n.remove());
    el.welcomeCard.classList.remove('hidden');
  });

  el.githubPatLoginBtn.addEventListener('click', async () => {
    const token = el.githubPatInput.value.trim();
    if (!token) {
      alert('GitHub Personal Access Token を入力してください。');
      return;
    }
    el.githubPatLoginBtn.disabled = true;
    el.githubPatLoginBtn.textContent = '確認中…';
    try {
      const user = await loginWithToken(token);
      alert(`@${user.login} として GitHub にログインしました！`);
    } catch (err) {
      alert(`GitHub ログイン失敗: ${err.message}`);
    } finally {
      el.githubPatLoginBtn.disabled = false;
      el.githubPatLoginBtn.textContent = 'トークンでログイン';
    }
  });

  el.githubOAuthBtn.addEventListener('click', () => {
    readFormToSettings();
    try {
      startGitHubOAuthLogin({ clientId: settings.oauthClientId });
    } catch (err) {
      alert(err.message);
    }
  });

  el.githubLogoutBtn.addEventListener('click', async () => {
    settings.githubToken = '';
    settings.githubUser = null;
    el.githubPatInput.value = '';
    saveSettings(settings);
    await refreshHeaderStatuses();
  });

  el.themeModeSelect.addEventListener('change', readFormToSettings);
  el.themeSourceSelect.addEventListener('change', readFormToSettings);
  el.seedColorInput.addEventListener('input', () => {
    el.themeSourceSelect.value = 'custom';
    readFormToSettings();
  });

  for (const swatch of document.querySelectorAll('.swatch')) {
    swatch.addEventListener('click', () => {
      el.seedColorInput.value = swatch.dataset.color;
      el.themeSourceSelect.value = 'custom';
      readFormToSettings();
    });
  }

  el.wallpaperInput.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const extracted = await extractSeedColorFromImage(file);
      el.seedColorInput.value = extracted;
      el.themeSourceSelect.value = 'wallpaper';
      readFormToSettings();
    } catch (err) {
      alert(err.message);
    }
  });

  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (settings.themeMode === 'auto') {
      applyMaterial3Theme(settings);
    }
  });

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    el.installPwaBtn.classList.remove('hidden');
  });

  el.installPwaBtn.addEventListener('click', async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    el.installPwaBtn.classList.add('hidden');
  });
}

async function init() {
  applyMaterial3Theme(settings);
  bindEvents();
  renderSavedHistory();

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch((err) => {
      console.warn('Service Worker registration failed:', err);
    });
  }

  try {
    const oauthToken = await handleGitHubOAuthCallback({ oauthProxyUrl: settings.oauthProxyUrl });
    if (oauthToken) {
      await loginWithToken(oauthToken);
    }
  } catch (err) {
    appendMessageBubble('error', `GitHub OAuth ログインエラー: ${err.message}`);
  }

  await refreshHeaderStatuses();
}

init();
