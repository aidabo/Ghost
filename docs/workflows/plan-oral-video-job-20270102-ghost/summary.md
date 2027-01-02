# Workflow summary: workspaceで口播動画を一体型jobとして制作・保存する（Ghost）

- requirement: `oral-video-job-20270102` (clarified)
- plan: `plan-oral-video-job-20270102-ghost` (approved)

## 仕様

- 背景: 既存のworkspace project pageに、口播動画の企画・台本作成・音声・字幕・画面編集・書き出しを一体として扱う制作機能を追加する。90-ghost-skillのRemotion手順と既存の動画job runnerを活用する。
- 問題: 口播文案をチャットで作成・修正しながら、音声、字幕、写真・動画などの画面素材をまとめ、同じ制作単位として保存・再開・プレビュー・書き出しできる一貫した場所が必要。
- 期待結果: 口播動画制作を一つの保存可能なjobとして提供し、チャットでの文案改訂から音声・字幕・画面構成・任意アバター・プレビュー・完成動画まで一貫して管理する。
- リスク: medium

### 対象

- 一つのjob_idに台本、関連チャット履歴、音声、字幕、シーン構成、写真・動画素材、アバター設定、プレビュー・書き出し物、状態と履歴を紐づける
- チャットから口播文案を作成・修正し、確定版と版履歴を保存する
- 本人の録音または選択した音声を使い、文案と音声のシーン対応を保持する
- 音声から字幕とタイミングを生成し、字幕文面を個別に修正できる
- 写真・動画・タイトル・字幕をシーン単位で配置し、Remotion/FFmpegでプレビューとMP4を書き出す
- アバター表示チェックと、表示する場合の全編／冒頭と最後のみのモードを選べる。アバターなしでも音声・字幕・実素材だけで完成できる
- 編集差分に応じて再生成範囲を管理し、古い下流成果物を明示する

### 対象外

- 自動公開やSNSへの投稿
- 明示操作なしで有料アバター動画生成APIを呼び出すこと
- 口播以外のPPT制作など別flow全体の新規実装

### 現在のreview状態

- status: `approved`
- docs PR: https://github.com/aidabo/Ghost/pull/232

### 制約

- 既存のworkspace 3ペイン構成とproject単位の素材・成果物管理を活用する
- 90-ghost-skill product-intro-videoのRemotion/FFmpeg工程と既存job runnerを調査して再利用する
- 本人画像を使うアバター生成は同意と明示実行を必要とし、費用が発生する場合は実行前に分かるようにする
- 台本文案変更は音声・字幕・映像の依存を更新対象にし、字幕または映像素材だけの編集では不要な音声生成を繰り返さない

### 完了条件

- チャットで作成・修正した口播文案がjobに保存され、履歴を確認して制作を再開できる
- 音声、字幕本文とタイミング、シーン順、素材、アバター設定が同一jobに紐づき、プレビュー上で同期して確認できる
- アバターなし／全編／冒頭と最後のみを選択でき、選択に応じたシーンだけが生成・表示される
- 素材または字幕だけの変更で音声を再生成しないなど、依存関係に応じた再生成範囲が明示される
- 本人の確認後に1080x1920 MP4を書き出せ、生成物と完了状態をjobに保存する
- テストでjobの保存・再開、変更による無効化、アバター各モード、音声と字幕の時間同期を検証する

## Task

### 1. `oral-video-payload-ghost` — 口播動画テンプレートのGhost受け付け・費用見込みとメディアアバターの顔範囲拡張

- goal: Ghostのvideo job / media jobの受け付けに口播動画（oral-video）テンプレートを追加し、字幕タイミング付き行・シーンの写真/動画素材・音声（本人録音またはTTS）・アバター表示モード（なし／全編／冒頭と最後のみ）を検証して長さと費用を見積もれるようにする。media-avatar-payload.jsの顔範囲に「冒頭と最後のみ」を足し、顔なしもpresenterなしで受けられるようにする。
- next action: ghost/core/core/server/api/endpoints/utils/video-job-payload.js・media-avatar-payload.js・social-ai-video-jobs.jsと既存テンプレート（photo-story・explainer・clip-presenter）の検査とテストを読み、口播テンプレートのpayload形（scenesのimage/video asset・title、字幕行の本文と開始/終了時刻、voice、avatar.mode = none|all|first_last、lipsync不可、費用は有料アバターを明示フラグ時のみ計上）を定義して検証・見積りを実装する。VIDEO_JOB_TEMPLATE_IDSの既定に口播テンプレートを追加し、動画assetの利用権限確認も既存のvideo-asset-accessに揃える。古いpayloadとテンプレートの挙動は変えず、Ghostの単体テストを追加する。
- depends_on: なし
- agent: 未割当
- status: docs / idle / ready
- acceptance criteria:
- 口播テンプレートのpayloadが検証され、字幕時刻の逆転・上限超過・他人や他projectの素材・不正なアバター指定を422で断る。
- アバターなし／全編／冒頭と最後のみの各モードを検証・見積もりでき、明示指定が無い限り有料のアバター生成費用を計上しない。
- media_avatarが「冒頭と最後のみ」の顔範囲を受け、顔なし（presenterなし）も受けられる。既存のall/firstの動きは変わらない。
- 既存テンプレートのpayloadとテストがそのまま通り、追加した検証の単体テストが通る。

### 2. `oral-video-store-ghost` — 口播動画jobの保存・再開・版履歴・依存無効化をGhost API/表に持たせる

- goal: 一つのjob_idに口播文案（版履歴とチャット履歴参照）・音声・字幕本文とタイミング・シーン構成・素材・アバター設定・プレビュー/書き出し物・状態と履歴を保存し、途中で再開・更新できるGhost側の保存先とAPIを用意する。素材・字幕だけの変更では音声を無効にしないなど、依存に応じた再生成対象を状態として保持できるようにする。
- next action: social_ai_video_jobsのスキーマ/model/API（ghost/core/core/server/api/endpoints/social-ai-video-jobs.js・models/social-ai-video-jobs.js・data/schema/schema.js）と、docs/planning/talking-video-implementation-design.md §2の案C（1話の表＋items）を比べ、口播jobの保存形（台本の確定版・版履歴、チャット履歴の参照、シーン/字幕/素材/アバター設定、生成物と無効化状態、プロジェクト・本人・グループ権限）を決める。schema.js・modelのpermittedAttributes・新規migration・migrations/hooks/init/after.jsの名前付きindex・prd.DockerfileのCOPYを揃えてfresh DBでも作れることを確かめる。作成/取得/更新（下書き保存・再開）/版追加/状態遷移/削除のAPIを追加し、他人や別projectのjob・assetを拒否、project削除時の後始末、既存APIと旧クライアントが壊れないことを単体テストで確認する。
- depends_on: oral-video-payload-ghost
- agent: 未割当
- status: docs / idle / ready
- acceptance criteria:
- 口播jobを生成前の下書きとして保存・再読込・再開でき、台本の版履歴とチャット履歴の紐づけが保たれる。
- 変更種別（台本・音声・字幕・素材・アバター設定）に応じて無効になる下流成果物をjobの状態として記録・取得できる。
- 他人・他projectのjob/assetの参照や更新を拒否し、project削除時の連動が定義どおり動く。
- schema/model/migration/after.js/Dockerfileが揃い、fresh DBでも既存DBでもマイグレーションが通る。単体テストが通る。
