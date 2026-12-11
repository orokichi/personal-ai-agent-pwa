/**
 * Cloudflare Workers 用 GitHub OAuth トークン交換プロキシ（無料枠で動作）
 *
 * デプロイ手順:
 * 1. Cloudflare Workers に新規 Worker を作成してこのコードを貼り付ける
 * 2. 環境変数 (Secrets) に GITHUB_CLIENT_ID と GITHUB_CLIENT_SECRET を設定する
 * 3. ALLOWED_ORIGIN をあなたの GitHub Pages URL（例: https://username.github.io）に変更する
 * 4. 発行された Workers URL を PWA の設定画面「トークン交換プロキシ URL」に入力する
 */
export default {
  async fetch(request, env) {
    const allowedOrigin = env.ALLOWED_ORIGIN || '*';
    const corsHeaders = {
      'Access-Control-Allow-Origin': allowedOrigin,
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type'
    };

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    if (request.method !== 'POST') {
      return new Response(JSON.stringify({ error: 'Method not allowed' }), {
        status: 405,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    try {
      const { code, redirect_uri } = await request.json();
      const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          client_id: env.GITHUB_CLIENT_ID,
          client_secret: env.GITHUB_CLIENT_SECRET,
          code,
          redirect_uri
        })
      });

      const data = await tokenRes.json();
      return new Response(JSON.stringify(data), {
        status: tokenRes.ok ? 200 : 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    } catch (err) {
      return new Response(JSON.stringify({ error: err.message }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }
  }
};
