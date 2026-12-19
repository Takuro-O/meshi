# テスト

リポジトリのルートで、`node tests/<ファイル名>.mjs` と実行します。結果の最後に「N pass, M fail」と出ます。

- 画面のテスト（`*_ui.mjs`, `scene_test`, `tabs_test`, `backup_test`, `report_test`, `share_test`, `route_test`）は Playwright を使います。外部への通信（Google・Stripe・API）は、テスト内で遮断またはモックしています。
- `sw_test`（Service Worker）は、ローカルの http サーバー（localhost）を立てて、実際に登録・更新・オフライン起動を確かめます。
- サーバーのテスト（`billing_test`, `slots_test`, `nearby_test`）は Node 22 の `node:sqlite` で、D1 の代わりのデータベースを使います。Stripe と Google の呼び出しは、モックです。
- 実際の Stripe・Google との通信は、このテストでは確かめられません。本番の前に、実機で確認してください。
