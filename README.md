# Personal AI Agent PWA

Chromebook 上で動く、**Material 3 Expressive** デザイン採用の自律型パーソナル AI エージェント PWA です。
ビルドツール不要（HTML / CSS / ES Modules）のため、そのまま **GitHub Pages** に置いて無料で公開・インストールできます。

## 主な機能
- **自律型 AI エージェントループ (`js/agent.js`)**: Gemini API（無料枠対応）の Function Calling を使い、AI がツールを自律的に連続実行してタスクを完了します。
- **ローカルフォルダ操作 (`js/tools/localFs.js`)**: File System Access API により、許可した Chromebook 内フォルダのファイル一覧取得・読み込み・作成・更新・削除に対応。
- **GitHub ログイン & 連携 (`js/tools/github.js`)**:
  - **方法 A（サーバー不要）**: GitHub Personal Access Token（PAT）ですぐログイン。
  - **方法 B（公開アプリ向け OAuth）**: 同梱の `cloudflare-worker-oauth.js` を Cloudflare Workers（無料枠）へデプロイして「GitHub でログイン」ボタンを有効化。
  - リポジトリ一覧・ファイル読み書き（コミット）・Issue 作成に対応。
- **長期記憶 (`save_memory` / `read_memory`)**: ユーザーの好みやコンテキストをブラウザ内に保存。
- **Material 3 Expressive 動的テーマ (`js/theme.js`)**: 端末のライト/ダーク・アクセントカラー追従、および壁紙画像からのカラー抽出に対応。

## GitHub Pages での公開方法（無料）
1. GitHub で新しいリポジトリを作成し、このフォルダの中身をすべてプッシュします。
2. リポジトリの **Settings → Pages** を開き、Source を `Deploy from a branch`、Branch を `main` / `/ (root)` に設定して保存します。
3. 発行された `https://<ユーザー名>.github.io/<リポジトリ名>/` を Chromebook の Chrome で開きます。
4. アドレスバー右端のインストールアイコン（またはアプリ内の「アプリをインストール」）から PWA としてインストールします。

## 初期設定
1. 右上の **⚙️** を開き、[Google AI Studio](https://aistudio.google.com/apikey) で取得した無料の **Gemini API キー** を入力します。
2. 上部の **フォルダ未接続** をクリックし、エージェントに操作を許可する作業フォルダを選択します。
3. 必要に応じて **⚙️** から GitHub アカウントでログインします。
