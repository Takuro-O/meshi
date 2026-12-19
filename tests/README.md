# テスト

リポジトリのルートで、`node tests/<ファイル名>.mjs` と実行します。結果の最後に「N pass, M fail」と出ます。

- 画面のテスト（`*_ui.mjs`, `scene_test`, `tabs_test`, `backup_test`, `report_test`, `share_test`, `route_test`）は Playwright を使います。外部への通信（Google・Stripe・API）は、テスト内で遮断またはモックしています。
- `sw_test`（Service Worker）は、ローカルの http サーバー（localhost）を立てて、実際に登録・更新・オフライン起動を確かめます。
- サーバーのテスト（`billing_test`, `slots_test`, `nearby_test`）は Node 22 の `node:sqlite` で、D1 の代わりのデータベースを使います。Stripe と Google の呼び出しは、モックです。
- 実際の Stripe・Google との通信は、このテストでは確かめられません。本番の前に、実機で確認してください。
- 画面のテストは、本番と同じ URL（https://takuro-o.github.io/meshi/）で取りに来たファイルを、`_site.mjs` の `staticFor` で手元のファイル（index.html・style.css・js/*.js）から返します。コード内の文字列を調べるテストは `appSource()`（index.html と js/*.js を連結）を使います。
- `scripts_test` は、js/ のファイルの読み込み順で、読み込み時に実行される処理がまだ読み込まれていないファイルの関数を呼んでいないか（ファイル分割で壊れていないか）と、オフライン保存の一覧との食い違いを確かめます。
- `slots_ui.mjs` は名前が `_test` で終わりませんが、画面のテストです。`node tests/slots_ui.mjs` で実行します。
- `logic_test` は、ブラウザを使わず Node だけで、計算・判定の部分（価格帯・クールダウン・抽選の重み・月の予算ペース・月次集計・端末間の統合・バックアップの取り込みの無害化・文字のエスケープなど）を確かめます。0.3秒ほどで終わります。`_load.mjs` が、js/*.js を画面なしで読み込み、「いま」の時刻（2026-12-15 12:00）と乱数を固定します。計算ロジックを直したときは、まずこれを実行してください。
- `xss_test` は、IDや名前に `'` `"` `<` などを入れた悪意のあるデータを読み込ませ、画面を開く・★や編集や削除を押す・履歴の金額を直す、のどれでも何も実行されず、通常どおり動くことを確かめます（取り込み時のID無害化も）。`escape_lint_test` は、HTMLの属性（onclick・id・value など）に無害化していない値を埋め込んでいないか、`location.href` の代入が `isSafeRedirect()` つきかを、ソースを解析して調べます。画面を作る処理を直したら、この2つを実行してください。`onclick` の中は `esc()` ではなく `jsArg()` が必要です。
