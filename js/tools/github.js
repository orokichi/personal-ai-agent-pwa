const GITHUB_API = 'https://api.github.com';
const OAUTH_STATE_KEY = 'github_oauth_state';

function utf8ToBase64(str) {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToUtf8(b64) {
  const clean = b64.replace(/\s/g, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

async function githubFetch(path, token, options = {}) {
  if (!token) {
    throw new Error('GitHub にログインしていません。設定画面から GitHub トークンまたは OAuth でログインしてください。');
  }

  const res = await fetch(`${GITHUB_API}${path}`, {
    ...options,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {})
    }
  });

  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }

  if (!res.ok) {
    const msg = data?.message || `GitHub API エラー (${res.status})`;
    throw new Error(`${msg} [${res.status}]`);
  }
  return data;
}

export async function verifyGitHubToken(token) {
  const user = await githubFetch('/user', token);
  return {
    login: user.login,
    name: user.name || user.login,
    avatar_url: user.avatar_url,
    html_url: user.html_url,
    public_repos: user.public_repos
  };
}

export function startGitHubOAuthLogin({ clientId, scope = 'repo read:user' }) {
  if (!clientId) {
    throw new Error('OAuth Client ID を入力してください。');
  }
  const state = crypto.randomUUID();
  sessionStorage.setItem(OAUTH_STATE_KEY, state);

  const redirectUri = `${window.location.origin}${window.location.pathname}`;
  const authUrl = new URL('https://github.com/login/oauth/authorize');
  authUrl.searchParams.set('client_id', clientId.trim());
  authUrl.searchParams.set('redirect_uri', redirectUri);
  authUrl.searchParams.set('scope', scope);
  authUrl.searchParams.set('state', state);

  window.location.href = authUrl.toString();
}

export async function handleGitHubOAuthCallback({ oauthProxyUrl }) {
  const params = new URLSearchParams(window.location.search);
  const code = params.get('code');
  const state = params.get('state');
  if (!code) return null;

  const expectedState = sessionStorage.getItem(OAUTH_STATE_KEY);
  sessionStorage.removeItem(OAUTH_STATE_KEY);
  window.history.replaceState({}, document.title, window.location.pathname);

  if (expectedState && state !== expectedState) {
    throw new Error('GitHub OAuth の state 検証に失敗しました。');
  }
  if (!oauthProxyUrl) {
    throw new Error('OAuth トークン交換用プロキシ URL（Cloudflare Workers 等）が未設定です。');
  }

  const res = await fetch(oauthProxyUrl.trim(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      code,
      redirect_uri: `${window.location.origin}${window.location.pathname}`
    })
  });

  const data = await res.json();
  if (!res.ok || !data.access_token) {
    throw new Error(data.error_description || data.error || 'GitHub OAuth トークン取得に失敗しました。');
  }
  return data.access_token;
}

export async function githubGetUser(token) {
  return verifyGitHubToken(token);
}

export async function githubListRepos(token, { perPage = 20 } = {}) {
  const repos = await githubFetch(`/user/repos?sort=updated&per_page=${Math.min(50, perPage)}`, token);
  return repos.map((r) => ({
    full_name: r.full_name,
    private: r.private,
    default_branch: r.default_branch,
    description: r.description,
    html_url: r.html_url
  }));
}

export async function githubListFiles(token, { owner, repo, path = '', ref = '' }) {
  const cleanPath = (path || '').replace(/^\/+|\/+$/g, '');
  const query = ref ? `?ref=${encodeURIComponent(ref)}` : '';
  const data = await githubFetch(`/repos/${owner}/${repo}/contents/${cleanPath}${query}`, token);
  if (!Array.isArray(data)) {
    return [{ name: data.name, path: data.path, type: data.type, size: data.size }];
  }
  return data.map((item) => ({
    name: item.name,
    path: item.path,
    type: item.type,
    size: item.size
  }));
}

export async function githubReadFile(token, { owner, repo, path, ref = '' }) {
  const cleanPath = (path || '').replace(/^\/+/, '');
  const query = ref ? `?ref=${encodeURIComponent(ref)}` : '';
  const data = await githubFetch(`/repos/${owner}/${repo}/contents/${cleanPath}${query}`, token);
  if (Array.isArray(data)) {
    throw new Error(`${cleanPath} はディレクトリです。github_list_files を使ってください。`);
  }
  const content = data.encoding === 'base64' ? base64ToUtf8(data.content || '') : data.content;
  return {
    path: data.path,
    sha: data.sha,
    size: data.size,
    content
  };
}

export async function githubWriteFile(token, { owner, repo, path, content, message, branch = '' }) {
  const cleanPath = (path || '').replace(/^\/+/, '');
  let existingSha = undefined;

  try {
    const query = branch ? `?ref=${encodeURIComponent(branch)}` : '';
    const existing = await githubFetch(`/repos/${owner}/${repo}/contents/${cleanPath}${query}`, token);
    if (!Array.isArray(existing) && existing.sha) {
      existingSha = existing.sha;
    }
  } catch {
    // 新規作成の場合は 404 になるので無視
  }

  const body = {
    message: message || `Update ${cleanPath} via Personal AI Agent`,
    content: utf8ToBase64(content ?? ''),
    ...(existingSha ? { sha: existingSha } : {}),
    ...(branch ? { branch } : {})
  };

  const res = await githubFetch(`/repos/${owner}/${repo}/contents/${cleanPath}`, token, {
    method: 'PUT',
    body: JSON.stringify(body)
  });

  return {
    ok: true,
    path: res.content?.path || cleanPath,
    commit_sha: res.commit?.sha,
    html_url: res.content?.html_url
  };
}

export async function githubCreateIssue(token, { owner, repo, title, body = '' }) {
  const res = await githubFetch(`/repos/${owner}/${repo}/issues`, token, {
    method: 'POST',
    body: JSON.stringify({ title, body })
  });
  return {
    ok: true,
    number: res.number,
    title: res.title,
    html_url: res.html_url
  };
}
