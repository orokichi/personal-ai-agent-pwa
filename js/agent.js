import { loadMemory, saveMemory } from './storage.js';
import {
  listLocalFiles,
  readLocalFile,
  writeLocalFile,
  deleteLocalFile,
  getDirectoryStatus
} from './tools/localFs.js';
import {
  githubGetUser,
  githubListRepos,
  githubListFiles,
  githubReadFile,
  githubWriteFile,
  githubCreateIssue
} from './tools/github.js';

const WRITE_TOOLS = new Set([
  'write_local_file',
  'delete_local_file',
  'github_write_file',
  'github_create_issue'
]);

const TOOL_DECLARATIONS = [
  {
    name: 'list_local_files',
    description: 'ユーザーが許可したローカルフォルダ内のファイルとディレクトリ一覧を取得します。',
    parameters: {
      type: 'OBJECT',
      properties: {
        path: { type: 'STRING', description: 'フォルダ内の相対パス（ルートなら空文字）' },
        maxDepth: { type: 'INTEGER', description: '探索する最大階層（デフォルト3）' }
      }
    }
  },
  {
    name: 'read_local_file',
    description: 'ローカルフォルダ内のテキストファイルを読み込みます。',
    parameters: {
      type: 'OBJECT',
      properties: {
        path: { type: 'STRING', description: '読み込むファイルの相対パス' }
      },
      required: ['path']
    }
  },
  {
    name: 'write_local_file',
    description: 'ローカルフォルダ内にファイルを作成または上書き保存します。',
    parameters: {
      type: 'OBJECT',
      properties: {
        path: { type: 'STRING', description: '保存するファイルの相対パス' },
        content: { type: 'STRING', description: '保存するテキスト内容' }
      },
      required: ['path', 'content']
    }
  },
  {
    name: 'delete_local_file',
    description: 'ローカルフォルダ内のファイルを削除します。',
    parameters: {
      type: 'OBJECT',
      properties: {
        path: { type: 'STRING', description: '削除するファイルの相対パス' }
      },
      required: ['path']
    }
  },
  {
    name: 'github_get_user',
    description: 'ログイン中の GitHub アカウント情報を取得します。',
    parameters: { type: 'OBJECT', properties: {} }
  },
  {
    name: 'github_list_repos',
    description: 'ログイン中のユーザーの GitHub リポジトリ一覧を取得します。',
    parameters: {
      type: 'OBJECT',
      properties: {
        perPage: { type: 'INTEGER', description: '取得件数（最大50）' }
      }
    }
  },
  {
    name: 'github_list_files',
    description: 'GitHub リポジトリ内のファイル・ディレクトリ一覧を取得します。',
    parameters: {
      type: 'OBJECT',
      properties: {
        owner: { type: 'STRING', description: 'オーナー名' },
        repo: { type: 'STRING', description: 'リポジトリ名' },
        path: { type: 'STRING', description: 'パス（ルートは空文字）' },
        ref: { type: 'STRING', description: 'ブランチ名（省略可）' }
      },
      required: ['owner', 'repo']
    }
  },
  {
    name: 'github_read_file',
    description: 'GitHub リポジトリ内のファイルを読み込みます。',
    parameters: {
      type: 'OBJECT',
      properties: {
        owner: { type: 'STRING', description: 'オーナー名' },
        repo: { type: 'STRING', description: 'リポジトリ名' },
        path: { type: 'STRING', description: 'ファイルパス' },
        ref: { type: 'STRING', description: 'ブランチ名（省略可）' }
      },
      required: ['owner', 'repo', 'path']
    }
  },
  {
    name: 'github_write_file',
    description: 'GitHub リポジトリのファイルを新規作成または更新してコミットします。',
    parameters: {
      type: 'OBJECT',
      properties: {
        owner: { type: 'STRING', description: 'オーナー名' },
        repo: { type: 'STRING', description: 'リポジトリ名' },
        path: { type: 'STRING', description: 'ファイルパス' },
        content: { type: 'STRING', description: 'ファイルの内容' },
        message: { type: 'STRING', description: 'コミットメッセージ' },
        branch: { type: 'STRING', description: 'ブランチ名（省略時はデフォルトブランチ）' }
      },
      required: ['owner', 'repo', 'path', 'content']
    }
  },
  {
    name: 'github_create_issue',
    description: 'GitHub リポジトリに新しい Issue を作成します。',
    parameters: {
      type: 'OBJECT',
      properties: {
        owner: { type: 'STRING', description: 'オーナー名' },
        repo: { type: 'STRING', description: 'リポジトリ名' },
        title: { type: 'STRING', description: 'Issue のタイトル' },
        body: { type: 'STRING', description: 'Issue の本文' }
      },
      required: ['owner', 'repo', 'title']
    }
  },
  {
    name: 'read_memory',
    description: 'ブラウザ内に保存されているパーソナルエージェントの長期記憶（メモ・設定など）を読み出します。',
    parameters: {
      type: 'OBJECT',
      properties: {
        key: { type: 'STRING', description: '特定のキー（省略すると全メモリを返します）' }
      }
    }
  },
  {
    name: 'save_memory',
    description: 'パーソナルエージェントの長期記憶に情報を保存します（ユーザー情報、好み、タスク記録など）。',
    parameters: {
      type: 'OBJECT',
      properties: {
        key: { type: 'STRING', description: '保存するキー名' },
        value: { type: 'STRING', description: '保存する内容' }
      },
      required: ['key', 'value']
    }
  }
];

async function executeTool(name, args, { settings, confirmAction }) {
  if (WRITE_TOOLS.has(name) && settings.safeMode && typeof confirmAction === 'function') {
    const approved = await confirmAction(name, args);
    if (!approved) {
      return { cancelled: true, reason: 'ユーザーが実行をキャンセルしました。' };
    }
  }

  switch (name) {
    case 'list_local_files':
      return await listLocalFiles(args || {});
    case 'read_local_file':
      return await readLocalFile(args || {});
    case 'write_local_file':
      return await writeLocalFile(args || {});
    case 'delete_local_file':
      return await deleteLocalFile(args || {});
    case 'github_get_user':
      return await githubGetUser(settings.githubToken);
    case 'github_list_repos':
      return await githubListRepos(settings.githubToken, args || {});
    case 'github_list_files':
      return await githubListFiles(settings.githubToken, args || {});
    case 'github_read_file':
      return await githubReadFile(settings.githubToken, args || {});
    case 'github_write_file':
      return await githubWriteFile(settings.githubToken, args || {});
    case 'github_create_issue':
      return await githubCreateIssue(settings.githubToken, args || {});
    case 'read_memory': {
      const mem = loadMemory();
      if (args?.key) {
        return { key: args.key, value: mem[args.key] ?? null };
      }
      return mem;
    }
    case 'save_memory': {
      const mem = loadMemory();
      mem[args.key] = args.value;
      saveMemory(mem);
      return { ok: true, key: args.key };
    }
    default:
      throw new Error(`未対応のツールです: ${name}`);
  }
}

async function buildSystemInstruction(settings) {
  const dirStatus = await getDirectoryStatus();
  const memory = loadMemory();
  const githubLine = settings.githubUser
    ? `ログイン済み (@${settings.githubUser.login})`
    : '未ログイン';
  const localLine = dirStatus.connected
    ? `接続済み (${dirStatus.name} / 権限: ${dirStatus.granted ? '許可済' : '要再許可'})`
    : '未選択';

  const base = [
    'あなたは Chromebook 上の PWA として動作する、ユーザーの「自律型パーソナル AI エージェント」です。',
    '日本語で簡潔かつ親しみやすく応答してください。',
    '必要に応じて、ローカルフォルダ操作ツール・GitHub 連携ツール・長期記憶ツール（save_memory / read_memory）を自律的に組み合わせてタスクを完遂してください。',
    '実行前に必要なファイル一覧や現在地を確認し、存在しないパスを推測で書き換えないでください。',
    `現在の接続状態: ローカルフォルダ=${localLine}, GitHub=${githubLine}`,
    Object.keys(memory).length ? `保存済みの記憶: ${JSON.stringify(memory)}` : '保存済みの記憶: なし'
  ];

  if (settings.systemPrompt?.trim()) {
    base.push(`ユーザー指定のカスタム指示:\n${settings.systemPrompt.trim()}`);
  }
  return base.join('\n\n');
}

export async function runAgentLoop({
  historyMessages,
  userText,
  settings,
  signal,
  onEvent,
  confirmAction
}) {
  if (!settings.geminiApiKey?.trim()) {
    throw new Error('Gemini API キーが未設定です。右上の設定アイコンから無料の Gemini API キーを入力してください。');
  }

  const systemText = await buildSystemInstruction(settings);

  // 過去のユーザー/アシスタント発話を Gemini の contents 形式に変換
  const contents = historyMessages
    .filter((m) => (m.role === 'user' || m.role === 'assistant') && m.text)
    .slice(-16)
    .map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.text }]
    }));

  contents.push({
    role: 'user',
    parts: [{ text: userText }]
  });

  const model = encodeURIComponent(settings.geminiModel || 'gemini-2.5-flash');
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(settings.geminiApiKey.trim())}`;
  const maxSteps = Math.max(1, Math.min(20, Number(settings.maxSteps) || 10));

  for (let step = 1; step <= maxSteps; step += 1) {
    if (signal?.aborted) {
      throw new DOMException('エージェントの実行が停止されました。', 'AbortError');
    }

    onEvent?.({ type: 'thinking', step });

    const res = await fetch(endpoint, {
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemText }] },
        contents,
        tools: [{ functionDeclarations: TOOL_DECLARATIONS }]
      })
    });

    const payload = await res.json();
    if (!res.ok) {
      const errMsg = payload?.error?.message || `Gemini API エラー (${res.status})`;
      throw new Error(errMsg);
    }

    const candidate = payload?.candidates?.[0];
    const modelContent = candidate?.content;
    if (!modelContent || !Array.isArray(modelContent.parts)) {
      throw new Error('AI からの応答が空でした。');
    }

    contents.push(modelContent);

    const functionCalls = modelContent.parts
      .filter((p) => p.functionCall)
      .map((p) => p.functionCall);

    const textParts = modelContent.parts
      .filter((p) => typeof p.text === 'string' && p.text.trim())
      .map((p) => p.text);

    if (functionCalls.length === 0) {
      const finalText = textParts.join('\n\n') || '(応答テキストなし)';
      return { text: finalText, stepsUsed: step };
    }

    if (textParts.length > 0) {
      onEvent?.({ type: 'thought_text', step, text: textParts.join('\n') });
    }

    const responseParts = [];
    for (const fc of functionCalls) {
      if (signal?.aborted) {
        throw new DOMException('エージェントの実行が停止されました。', 'AbortError');
      }
      onEvent?.({ type: 'tool_call', step, name: fc.name, args: fc.args || {} });

      let toolOutput;
      let isError = false;
      try {
        toolOutput = await executeTool(fc.name, fc.args || {}, { settings, confirmAction });
      } catch (err) {
        isError = true;
        toolOutput = { error: err.message || String(err) };
      }

      onEvent?.({ type: 'tool_result', step, name: fc.name, result: toolOutput, isError });

      responseParts.push({
        functionResponse: {
          name: fc.name,
          response: isError ? { error: toolOutput.error } : { result: toolOutput }
        }
      });
    }

    contents.push({
      role: 'user',
      parts: responseParts
    });
  }

  return {
    text: `最大ステップ数 (${maxSteps}) に達したため自律ループを終了しました。続きを実行したい場合は再度指示してください。`,
    stepsUsed: maxSteps
  };
}
