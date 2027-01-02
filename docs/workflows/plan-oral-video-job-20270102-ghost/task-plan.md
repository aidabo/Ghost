# Task plan

## oral-video-payload-ghost

- summary: 口播動画テンプレートのGhost受け付け・費用見込みとメディアアバターの顔範囲拡張
- goal: Ghostのvideo job / media jobの受け付けに口播動画（oral-video）テンプレートを追加し、字幕タイミング付き行・シーンの写真/動画素材・音声（本人録音またはTTS）・アバター表示モード（なし／全編／冒頭と最後のみ）を検証して長さと費用を見積もれるようにする。media-avatar-payload.jsの顔範囲に「冒頭と最後のみ」を足し、顔なしもpresenterなしで受けられるようにする。
- next_action: ghost/core/core/server/api/endpoints/utils/video-job-payload.js・media-avatar-payload.js・social-ai-video-jobs.jsと既存テンプレート（photo-story・explainer・clip-presenter）の検査とテストを読み、口播テンプレートのpayload形（scenesのimage/video asset・title、字幕行の本文と開始/終了時刻、voice、avatar.mode = none|all|first_last、lipsync不可、費用は有料アバターを明示フラグ時のみ計上）を定義して検証・見積りを実装する。VIDEO_JOB_TEMPLATE_IDSの既定に口播テンプレートを追加し、動画assetの利用権限確認も既存のvideo-asset-accessに揃える。古いpayloadとテンプレートの挙動は変えず、Ghostの単体テストを追加する。
- depends_on: なし
- status: docs / idle / ready
## oral-video-store-ghost

- summary: 口播動画jobの保存・再開・版履歴・依存無効化をGhost API/表に持たせる
- goal: 一つのjob_idに口播文案（版履歴とチャット履歴参照）・音声・字幕本文とタイミング・シーン構成・素材・アバター設定・プレビュー/書き出し物・状態と履歴を保存し、途中で再開・更新できるGhost側の保存先とAPIを用意する。素材・字幕だけの変更では音声を無効にしないなど、依存に応じた再生成対象を状態として保持できるようにする。
- next_action: social_ai_video_jobsのスキーマ/model/API（ghost/core/core/server/api/endpoints/social-ai-video-jobs.js・models/social-ai-video-jobs.js・data/schema/schema.js）と、docs/planning/talking-video-implementation-design.md §2の案C（1話の表＋items）を比べ、口播jobの保存形（台本の確定版・版履歴、チャット履歴の参照、シーン/字幕/素材/アバター設定、生成物と無効化状態、プロジェクト・本人・グループ権限）を決める。schema.js・modelのpermittedAttributes・新規migration・migrations/hooks/init/after.jsの名前付きindex・prd.DockerfileのCOPYを揃えてfresh DBでも作れることを確かめる。作成/取得/更新（下書き保存・再開）/版追加/状態遷移/削除のAPIを追加し、他人や別projectのjob・assetを拒否、project削除時の後始末、既存APIと旧クライアントが壊れないことを単体テストで確認する。
- depends_on: oral-video-payload-ghost
- status: docs / idle / ready
