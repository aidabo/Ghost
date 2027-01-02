# 動画の job の費用の上限（Ghost で数える）

計画: front の `docs/planning/video-job-runner-plan.md` 7.1（1 job 3 USD・テナントの月 30 USD）。
Ghost 1 つが 1 テナントなので、「テナントの月の合計」はこの DB の動画の job の合計。

## 上限の決め方（2026-12-02 から。`utils/video-limits.js`）

front の `docs/planning/video-limits-simplify-plan.md`（決め §11）。**人が決めるのは Ghost の env の 3 つだけ**:
`VIDEO_JOB_MAX_COST_USD`（1 本、既定 **7**）・`VIDEO_JOB_MONTHLY_MAX_COST_USD`（月、30）・`VIDEO_JOB_MONTHLY_MAX_JOBS`（月の本数、30）。
ほかは `video-limits.js` が決める:

- **単価**（コードの表。env があれば上書き、Ghost だけが読む）: i2v・t2v の秒 0.10（1080P ×1.5）・顔（Wan3 480P）の秒 **0.05**・声 1 行 0.002。
- **作り方ごとの長さ** ＝ min(技術の上限, floor(1 本の USD ÷ 1 秒の費用))。1 秒の費用は単価＋声（10 秒に 1 行）。7 USD で `media_avatar` 139 秒・i2v／写真の物語 720P 69 秒・1080P 46 秒・声だけ（memories・intro・clip-presenter）180 秒。
- **写真の物語の枚数** ＝ min(20, ceil(720P の長さ ÷ 15) ＋ 1)。7 USD で 6 枚。
- **技術の上限**（コードの定数、env にしない）: 動画 180 秒・写真 20 枚・行（clip-presenter・アバター）60・Wan の 1 本 15 秒・顔の 1 かたまり 15 秒。
- **古い長さの env**（`VIDEO_JOB_MAX_SECONDS`・`VIDEO_JOB_MAX_CLIP_LINES`・`VIDEO_JOB_PHOTO_STORY_MAX_PHOTOS`）は要らない。書いてあれば上の値との**小さい方**（今より緩くならない）。起動して最初に読むときに 1 回だけ名前を log に出す（値は出さない）。
- **判定の順**: 中身の食い違い（写真の物語の語りが写真に入らない `narration_too_long`・アバターの `MEDIA_AVATAR_SCRIPT_TOO_LONG`。上限を上げても直らない）→ 1 本の USD → 長さ（・写真の枚数）。USD を超えた job は USD の理由で断る。
- **job の写し**: 受け付けで、video job は `payload.limits`、`media_avatar` は `avatar.estimate` に `max_cost_usd`・`max_seconds`・`prices` を書く。`reserve-cost` と job の `estimate` は写しを使う（受け付けの後に env を変えても途中の job は落ちない）。写しの無い古い job は今の env。`payload.limits` は要求からは受け取らない（Ghost が消して書き直す）。
- **422 の `details`**（code は今のまま）: `reason` が `job_cost`（`estimate_usd`・`max_job_usd`・`estimate_seconds`・`max_seconds`。worker の `reserve-cost` は USD で頼むので `estimate_seconds` は無い）・`too_long`（`estimate_seconds`・`max_seconds`。`VIDEO_JOB_TOO_LONG`・`narration_too_long`）・`month_cost`（`estimate_usd`・`monthly_max_usd`・`month_remaining_usd`）・`month_count`（`month_jobs`・`monthly_max_jobs`）。
- **`GET /social/ai/video/budget`** に `limits`（上の全部＋`monthly_max_usd`・`monthly_max_jobs`）。画面はこれで見込みと上限を出す。
- **`media_translation`（長い動画の翻訳）はどれにも当たらない**（`cost_month` も入らない。試験で固定）。
- **worker・runner も写しで比べる版と一緒に配る**（front jibunsee-react #1037）。この PR だけ先に配ると、worker・runner が自分の env（前の既定 3 USD・60 秒）で比べ直し、Ghost が通した job が途中で落ちうる。

作り方と `max_seconds` の鍵:

| 作り方 | `limits.max_seconds` の鍵 | 7 USD のとき |
|---|---|---|
| `media_avatar`（顔は全部の文、`face_scope: all`） | `media_avatar` | 139 |
| `media_avatar`（顔は最初の 1 文だけ、`face_scope: first`） | `voice_only` | 180 |
| `media_avatar`（顔は冒頭と最後、`face_scope: first_last`）／顔なし（`none`） | `voice_only` | 180 |
| `oral-video`（写真・動画素材と時刻付き字幕） | `voice_only`（有料アバターを明示した `mode: all` のときは `media_avatar`） | 180／139 |
| `photo-story`・写真 → 動画・文字 → 動画 | `i2v["720P"]`・`i2v["1080P"]`（job の解像度） | 69・46 |
| `intro`・`memories`・`clip-presenter`（声だけ） | `voice_only` | 180 |

422 の例（`errors[0]`）:

```json
{"code": "VIDEO_JOB_BUDGET_EXCEEDED",
 "details": {"reason": "job_cost", "estimate_usd": 8.4, "max_job_usd": 7, "estimate_seconds": 168, "max_seconds": 139}}
```

下の節の env の既定（3 USD・60 秒・20 行・8 枚・顔 0.02）は 2026-12-02 より前のもの。今は上のとおり。

## 使う人向けの上限（画面に出すもの）

使う人に見せる上限は「1 本の長さ」と「月の本数」。ドルの上限は中の守りとしてそのまま残す。
今は env で決める。あとでサービス利用の表から読むので、読む所は `video-job-budget.js` の `serviceLimits()` 1 つにまとめた（差し替えはここだけ）。

| env | 既定 | 超えたら |
|---|---|---|
| ~~`VIDEO_JOB_MAX_SECONDS`~~（要らない。上の節） | 作り方ごと | 受け付けで 422 `VIDEO_JOB_TOO_LONG` |
| `VIDEO_JOB_MONTHLY_MAX_JOBS` | 30（仮） | 受け付けで 422 `VIDEO_JOB_MONTHLY_COUNT_EXCEEDED` |
| `VIDEO_JOB_CLIP_MAX_MB` | 500 | `clip-presenter` の携帯の動画（`clip.size_bytes`）。受け付けで 422 `clip_too_large`（worker も同じ名前で読む） |
| ~~`VIDEO_JOB_MAX_CLIP_LINES`~~（要らない。上の節） | 60 | `clip-presenter`・アバターの行の数。受け付けで 422 `VIDEO_JOB_TOO_LARGE` |

`clip-presenter`（携帯の動画に案内役。front `docs/planning/phone-video-avatar-plan.md`）の長さは別の式: max（切った後の動画, 一言の見積もり＋0.3 秒）（口の動きの ×1.2 は顔と一緒に外した）。動画だけで長すぎる（切った後の長さ）→ 422 `VIDEO_JOB_TOO_LONG`、動画だけなら収まるのに一言で長すぎる → 422 `narration_too_long`。動画の長さは費用に入れない。

- **1 本の長さ**は worker の並べ方（front `tools/video-worker/src/templates.js` の `sceneSeconds`）と同じ式で見積もる:
  場面ごとに max（その場面の行の声の秒＋0.6 秒, 見出しと説明を読む秒〔字数×0.12＋1.5〕, 3 秒）、場面の上限 60 秒、その合計を切り上げ。
  声の秒は下の「1 秒の字数」から。job の `estimate.video_seconds` に出る。
- **月の本数**は、queued・running・completed の job と、費用がかかった failed・canceled の job を数える。
  費用 0 の failed・canceled（worker が `cost_usd: 0` を付けて fail した job、取っていない queued の取り消し）は数えない。
  worker が `cost_usd` を付けずに fail すると予約が残るので 1 本に数える。
- 先月の job が今月に予約し直すと（下の `reserve-cost`）、今月の 1 本として数え直す。
- `GET /social/ai/video/budget` は `max_video_seconds`・`monthly_max_jobs`・`month_jobs`・`remaining_jobs` も返す（画面で「今月あと ◯ 本・1 本 1 分まで」）。

## 決めたこと

| こと | 決め |
|---|---|
| 月の区切り | **サイトの時間帯**（Ghost の設定 `timezone`）の `YYYY-MM`。読めない時間帯なら UTC |
| 月の上限 | env `VIDEO_JOB_MONTHLY_MAX_COST_USD`（既定 30。空は既定、0 は有料の job を受けない） |
| 1 job の上限 | env `VIDEO_JOB_MAX_COST_USD`（既定 3、前から） |
| 金額の持ち方 | micro USD の整数（1 USD = 1,000,000）。API は USD |
| 上限ちょうど | 通す（超えたら断る） |

## job が持つもの（`social_ai_video_jobs`）

| 列 | 中身 |
|---|---|
| `cost_month` | 費用を数える月 |
| `cost_estimate_micros` | 受け付けの見込み（作り置きを見ない上限） |
| `cost_reserved_micros` | 予約（受け付けで見込みと同じ、のち worker が予約し直す） |
| `cost_actual_micros` | worker が知らせた実際（null = まだ） |

月に数える額: 開いた job（queued・running）は「予約と実際の大きい方」、終わった job は「実際（無ければ予約）」。
だれも取っていない queued の job を取り消したら予約は 0 に戻る（同意の取り消しで止めた job も同じ）。
送った後の取り消しは有料なので、running の job は取り消しても予約が残る。

この列を足す前の job は `cost_month` が無く、どの月にも数えない。

**job を消しても枠は戻らない**: job（や project）を消す前に、その job が月に数えていた額と本数を月の行
（`social_ai_video_cost_months.removed_cost_micros`・`removed_jobs`）に足してから行を消す。月の使った額・本数は
「今ある job の行の合計＋月の行に残した分」。

**実際の費用は断らない**: worker が `complete`・`fail`・`reserve-cost` で知らせる `cost_usd` は払った額なので、
予約や上限より高くても断らずに記録する（払った事実は消せない）。記録は月の行を押さえた中で行うので、
同じ月の確かめが古い合計で通ることはない。上限を超えたら、その月の以後の受け付けと予約（上げる方）は断る
（費用 0 の job でも）。予約より高い実費が出ないようにするのは worker の役目（`reserve-cost` で先に予約する）。

## 見込み（受け付けのとき）

- 声: 行の数 × `VIDEO_JOB_VOICE_LINE_COST_USD`（既定 0.002、仮）
- 顔（話す顔、`avatar.lipsync: true`）: **外した**（front の video-i2v-plan.md 7 章、Ghost #108）。front・API を使う側の変わる所:
  - `avatar.lipsync: true` は 422 `VIDEO_JOB_LIPSYNC_REMOVED`（止まった案内役はそのまま）。
  - `estimate.face_lines`・`estimate.face_seconds` は無くなった。
  - 止まった案内役に consent を付けるとき、consent の `uses` に `lipsync` は要らない。
  `VIDEO_JOB_FACE_ENABLED`・`VIDEO_JOB_FACE_SECOND_COST_USD`・`VIDEO_JOB_MAX_FACE_LINES` は読まない（配備の env に残っていれば手で消す）。
  配る前に、受け付け済みの lipsync の job が queued・running で残っていないか確かめる（残っていれば `estimate` の表示だけ顔の費用が消え、保存した `cost_estimate_usd` と食い違って見える）:
  `SELECT id, status FROM social_ai_video_jobs WHERE status IN ('queued','running') AND JSON_EXTRACT(payload, '$.avatar.lipsync') = true;`
- 受け付けのときは声がまだ無いので、声の秒は字数から見積もる（多めに、切り上げ。1 本の長さに使う）:

| `lang` | 1 秒の字数（tempo 1） |
|---|---|
| ja | 7 |
| zh | 4.5 |
| ko | 6 |
| ほか（英語など。空白・句読点も数える） | 14 |

  tempo が遅いほど秒が増える（字数 ÷（目安 × tempo））。
- 写真 → 動画（i2v）・文字 → 動画（t2v）（front `docs/planning/video-i2v-plan.md` PR 1）: **AI に頼む動画の秒数** × `VIDEO_JOB_I2V_SECOND_COST_USD`（既定 0.10、i2v・t2v 共通、worker と同じ名前）。`payload.i2v.resolution` が `1080P` なら 1.5 倍。
  - 頼む場面: `payload.kind` が `image_to_video` なら写真のある場面、どちらの kind でも `scenes[].kind: 't2v'` の場面。`kind` の無い job（今までの job）は 0 秒。
  - 1 場面の秒（2026-11-29 決め）: **語りが無い場面の動画はちょうど選んだ秒**（min（`payload.i2v.max_seconds`〔既定 5〕, 15））。場面の長さは選んだ秒**以上**（見出し・説明の読む時間や最小 3 秒の方が長ければその長さ。動画は最後のコマで止める）。`video_seconds` は場面の合計。語りがある場面は clamp（切り上げた場面の長さ〔0.1 秒に丸めず本当に切り上げる〕, 2, 選んだ秒）＝声の長さに合わせ、選んだ秒まで。上限は worker の env ではなく job の `payload.i2v.max_seconds`（host が env と config から決めて入れる）。
  - 写っている人の了解: `image_to_video` で写真がある job は `payload.i2v.people_consent: true` が要る（無ければ 422 `VIDEO_JOB_PEOPLE_CONSENT_REQUIRED`）。job の payload に残り、worker（front の i2v の続きの PR）は写真を送る直前に確かめる。`text_to_video` には要らない。配る順は worker（了解を確かめる版）を先か同時に。
  - 既定の値での目安: 0.10 USD/秒・1 本の上限 3 USD なら AI の動画は合わせて 30 秒まで。語りの無い 5 秒の場面は 6 つで上限、7 つ目で `VIDEO_JOB_BUDGET_EXCEEDED`。1 本の長さの上限 60 秒（`VIDEO_JOB_MAX_SECONDS`）は 5 秒の場面 12 個で当たる。
  - job の `estimate` に `i2v_clips`・`i2v_seconds`・`t2v_clips`・`t2v_seconds` が出る。見込みは月の予算にそのまま足す。
  - 受け付けの検査: `kind`（`image_to_video`・`text_to_video`）、`i2v` は `model`・`prompt`（5000 字）・`max_seconds`（2〜15 の整数、既定 5。画面のプルダウンで選ぶ）・`resolution`（`720P`・`1080P`）・`duck_model_audio`（既定 true）・`people_consent`（true/false）だけ。無い `resolution`・`max_seconds`・`duck_model_audio` は見込みに使った既定を書き込む。`scenes[].i2v_prompt`（1000 字）、`scenes[].kind: 't2v'`（写真なし・job か場面の prompt が要る）。`image_to_video` は写真が 1 枚以上、`text_to_video` は全部の場面が t2v。`clip-presenter` には使えない。
  - env `VIDEO_JOB_I2V_ENABLED`・`VIDEO_JOB_T2V_ENABLED`（既定 false）。切なら 422 `VIDEO_JOB_I2V_DISABLED`・`VIDEO_JOB_T2V_DISABLED`。
- 写真の物語 `photo-story`（front `docs/planning/video-photo-story-plan.md` PR 1、Ghost #121）: 写真 N 枚・語り 1 つ・prompt 1 つ・声。worker は写真 k → k+1 のつなぎを 1 本ずつ作る。
  - 長さ: つなぎ K = max(1, N−1)、1 本 d = clamp(ceil((S + 0.6) ÷ K), 2, 15) 秒（S は語りの全部の行の声の見込みの秒＝下の「1 秒の字数」）、**語りが空なら d = 4**（2026-12-01 決め。写真 8 枚＝7 本 × 4 秒 = 2.80 USD で上限 3 USD に収まる）。`video_seconds` = K × d。
  - 見込み: K × d × `VIDEO_JOB_I2V_SECOND_COST_USD`（1080P は 1.5 倍）＋ 行 × `VIDEO_JOB_VOICE_LINE_COST_USD`。`estimate.i2v_clips` = K、`i2v_seconds` = K × d。
    例（動画の分。声の行は別に 1 行 0.002 USD）: 写真 3 枚・語り 15 秒 → K=2、d=8 → 1.60 USD。写真 4 枚・語り 30 秒 → K=3、d=11 → 3.30 USD（上限 3 USD を超えて 422 `VIDEO_JOB_BUDGET_EXCEEDED`）。
    語りが空なら 1 本 4 秒なので、**720P なら**写真 8 枚でも 7 × 4 秒 = 2.80 USD で通る（1080P は 1.5 倍の 4.20 USD で `VIDEO_JOB_BUDGET_EXCEEDED`）。
  - 断るもの（422）: 語りが K × 15 秒に入らない → `narration_too_long`（作る前に）。K × d が `VIDEO_JOB_MAX_SECONDS` を超える → `VIDEO_JOB_TOO_LONG`。写真が 1〜`VIDEO_JOB_PHOTO_STORY_MAX_PHOTOS`（既定 8）枚でない → `VIDEO_JOB_TOO_LARGE`。写真でない asset（`asset_type` が image でない）→ `VIDEO_JOB_PHOTO_NOT_IMAGE`。`i2v.people_consent` が true でない → `VIDEO_JOB_PEOPLE_CONSENT_REQUIRED`。`VIDEO_JOB_I2V_ENABLED` が切 → `VIDEO_JOB_I2V_DISABLED`。
  - 受け付けの検査: 一番上は `template_id`・`template_version`・`lang`・`scenes`・`lines`・`voice`・`i2v`・`base_job_id`・`aspect` だけ（`motion`・`fit`・`avatar`・`captions`・`kind`・`clip` は worker が決めるので断る）。`aspect` は作る人が選ぶ形で `16:9`・`9:16` だけ（無ければ worker が最初の写真に合わせる。2026-12-02 決め、Ghost #138）。縦横で秒も費用も変わらない。`scenes[]` は `key`・`image_asset_id`（必須）だけ。`lines[]` は `key`・`text` だけ（`scene_key` は持たない）。`i2v` は `model`・`prompt`（空でよい・5000 字）・`resolution`（既定 720P を書き込む）・`duck_model_audio`（既定 true）・`people_consent` だけ（`max_seconds` は持たない）。
  - 配る順: **video worker（photo-story を知る版、語りなし 4 秒の版＝front #1000 の 2dc39832 以降）を先か同時に**。秒の決まりは Ghost（見込み）と worker（実際に作る秒）の両方にあるので、片方だけ変えると、Ghost の見込みで通った job を worker が上限超えで止めることがある。前の worker は知らないテンプレートを `unknown_template` で、声や動画を作る前に費用 0 で fail する（月の本数にも数えない）。
  - `aspect` を受ける版（Ghost #138）も、**video worker（photo-story の 16:9 を知る版＝front の worker の PR）を先か同時に**。前の worker は photo-story の `16:9` を `invalid_payload` で、声や動画を作る前に費用 0 で fail する。画面（front の host の PR）は worker と Ghost がそろってから配る。

## API

| 道 | だれ | 中身 |
|---|---|---|
| `POST /social/ai/video/jobs`（受け付け） | スタッフ | 長すぎる → `VIDEO_JOB_TOO_LONG`、月の本数 → `VIDEO_JOB_MONTHLY_COUNT_EXCEEDED`、月の合計＋見込み > 上限 → `VIDEO_JOB_MONTHLY_BUDGET_EXCEEDED`（どれも 422） |
| `POST /social/ai/video/jobs/:id/reserve-cost` | worker（lease を持つ者） | body `{claim_*, total_usd, cost_usd?}`。下を見る |
| `POST .../complete`・`.../fail` | worker | `cost_usd`（それまでの実際の合計）を付けられる |
| `GET /social/ai/video/budget` | スタッフ・worker | `{month, max_video_seconds, monthly_max_jobs, month_jobs, remaining_jobs, monthly_max_usd, month_total_usd, remaining_usd}` |

`reserve-cost` は有料の段（i2v・t2v）を送る前に呼ぶ。`total_usd` は「この段を終えたときの job の費用の合計」
（使った分＋この段、作り置きの行は 0）。同じ値で何度呼んでも同じ答え。

- 1 job の上限を超える → 422 `VIDEO_JOB_BUDGET_EXCEEDED`
- 月の上限を超える → 422 `VIDEO_JOB_MONTHLY_BUDGET_EXCEEDED`。worker はその段を送らず、job を `fail`（`error_code=budget_exceeded`）にする。作り置きは残る
- 同じ月の中で下げるのは確かめずに通る。月が変わったときは下げる呼び出しでも新しい月で確かめるので、断られることがある
  （例: 11 月に 1 USD で受け付けた job が 12 月に 0.5 USD を予約 → 12 月が満杯なら 422）
- 答え: `{approved, reserved_usd, actual_usd, month, monthly_max_usd, month_total_usd, remaining_usd}`
- 先月に受け付けた job が今月に予約すると、job の費用はまるごと今月に移る

## 同時に来たとき

確かめはどれも 1 つのトランザクションで、先にその月の行（`social_ai_video_cost_months`、月ごとに 1 行）を
`SELECT … FOR UPDATE` で押さえ、job の合計は `FOR SHARE` で最新を読む。同じ月の確かめは 1 つずつ進むので、2 つ同時でも上限を超えない。
実際の費用の記録と job の削除も同じ月の行を押さえる。

## 本番イメージ

足したファイルは `ghost/core/core/server/api/endpoints/`（utils も）と `migrations/versions/5.116/` の下で、
`.docker/prd.Dockerfile` はどちらもディレクトリごと COPY 済み。`schema.js` も COPY 済み。

## 動画に案内役（media job の `media_avatar`）も同じ予算で数える（2026-11-30）

front の `docs/planning/video-i2v-plan.md` §8.1・PR 6a-G。手元の動画に案内役の顔（Wan3 の口の動き）を重ねる media job。

| こと | 決め |
|---|---|
| 1 本の上限 | video job と同じ `VIDEO_JOB_MAX_COST_USD`（既定 3）。受け付けで 422 `VIDEO_JOB_BUDGET_EXCEEDED` |
| 月の上限・本数 | video job と**合わせて**数える（`social_ai_media_jobs` にも `cost_month` などの 4 列。翻訳の job は空＝どの月にも数えない） |
| 見込み | 声の行 × `VIDEO_JOB_VOICE_LINE_COST_USD` ＋ 顔の秒 × `MEDIA_AVATAR_FACE_SECOND_COST_USD`（既定 0.02、6c で本物の値段を確かめる）。原稿があれば行をつないだ**通しの語り**（頭 0.3 秒＋行の字数からの秒＋行の間 0.3 秒）を、行の境で 15 秒まで詰めた**かたまり**の数で数える: 顔の秒＝切り上げ（語りの秒＋かたまり数 × 1.5 秒）（1.5 秒＝切り上げと、Wan3 の遅れのために 1 秒多く頼む分。15 秒を超える 1 行は 切り上げ(秒 / 15) かたまりで、その直後の行は新しいかたまりから詰め直す＝見込みは多めに出る）。無ければ切った後の動画の秒を全部話す見込み（10 秒に 1 行、かたまりは 13 秒で数える）。`estimate.narration_seconds` に語りの秒（2026-12-02、front `media-avatar-continuous-lipsync-plan.md`） |
| 長さ | 切った後の動画が `VIDEO_JOB_MAX_SECONDS`（既定 60）まで。原稿は `VIDEO_JOB_MAX_CLIP_LINES` 行・`VIDEO_JOB_MAX_LINE_CHARS` 字まで |
| 実費 | runner が `complete`・`fail` の `cost_usd` で渡す（下げない・断らない） |
| 取り消し | だれも取っていない queued は予約を 0 に戻す |
| retry | しない（422 `MEDIA_AVATAR_NO_RETRY`）。作り直しは `avatar.base_job_id` で新しい job（作り置きを使い回す） |
| 案内役 | news の案内役（`status: active`・`rights_status: approved`・有効な版に画像）か、作る人が使える写真（`people_consent: true` が必須）。画像の URL は Ghost が決める（頼みの中の URL は使わない） |
| 動画 | `avatar.video_asset_id`。移行の間は、id の無い古い front の `file_url` も受ける（その URL を `storage_url` に持つ、本人の自分の場所の動画を探して同じ確かめをする。見つからなければ 403。front が皆 id を送るようになったら外す）。clip-presenter と同じ `assertOwnVideo`: 頼んだ本人が自分の場所（`owner_scope` user・group なし）に上げた動画だけ（管理者も他人の動画は使えない。管理者が `user_id` で他人の job を作るときも 403。integration は `user_id` で名指しした人の自分の動画だけ、`user_id` 無しは 403）。`input_asset_url`・`input_file_name` に入れる値は資産の行から Ghost が決める（頼みの `file_url` は、移行中に本人の資産を探す手がかりにだけ使い、そのまま入れない。`input_file_name` は使わない）。無い id は 404、動画でない資産は 422（2026-11-30、front `video-i2v-plan.md` §9.2） |
| claim | runner が `job_types` に `media_avatar` を書いたときだけ渡す（書かない古い runner は翻訳だけ。知らない種類を書いたら 422 `MEDIA_JOB_INVALID_TYPE`） |
| 原稿の 1 行 | 字数から 30 秒を超える行は 422 `MEDIA_AVATAR_LINE_TOO_LONG`（分けてもらう）。15〜30 秒の行は runner がいちばん静かな所で 2 つのかたまりに分ける（2026-12-02 に 15 秒から緩めた） |
| 語りが動画より長い | 原稿の通しの語り ＞ 切った後の動画の秒＋**5 秒**（`SCRIPT_OVER_GRACE_SECONDS`、front の dialog・runner も同じ定数。2026-12-03）なら 422 `MEDIA_AVATAR_SCRIPT_TOO_LONG`。5 秒までは受け付け、runner が元の動画の最後のコマを止めて延ばす（声・口合わせ・字幕は語りの最後まで）。見込みの `hold_seconds` が延ばす秒（長くなければ 0）、出来上がりの長さの上限（`VIDEO_JOB_TOO_LONG`）は延ばした秒も数える。例: 動画 60 秒に語り 65.0 秒は作る（延ばす 5.0 秒）、65.1 秒は断る（1 字減らす）。`errors[0].details` に `{narration_seconds, video_seconds, over_seconds, over_chars}`（秒は小数 1 桁、`over_seconds` は動画より何秒長いかで 5.1 以上、`over_chars` は 5 秒の猶予に収まるまで減らす数で ja・zh・ko は字・en は語＝6 字で 1 語、1 以上）。message にも同じ数（details を見ない MCP など向け）。原稿なしは runner が実の声で確かめ、顔の前に `script_too_long` で止める（`avatar_result.too_long`） |
| 字幕 | `captions` が無ければ `narration`（字幕を出す。2026-12-02 に `none` から変えた。画面は前から必ず送る） |
| 一覧 | `?job_type=media_avatar` で絞る |

### 顔の範囲 `face_scope`（2026-12-03、front `talking-video-flow-plan.md` §5）

- `avatar.face_scope`: `all`（既定＝今まで。欄の無い古い front もこれ）／`first`（最初の 1 文）／`first_last`（最初と最後の 1 文）／`none`（顔なし。presenter は省略し、送った場合は拒否）。声と字幕はどの範囲でも最後まで。ほかの値は 422 `MEDIA_AVATAR_INVALID_INPUT`。
- 見込み: 声は全部の行。顔は `first` なら 1 行目、`first_last` なら最初と最後の行（1 行だけなら重複計上しない）。原稿なしは `first` なら先頭 1 かたまり、`first_last` は先頭と末尾の各 1 かたまり。`none` は顔秒・顔費用とも 0。`estimate.face_scope` に範囲。
- 長さ: `first`・`first_last`・`none` は顔の秒で縛らず `voice_only`（7 USD で 180 秒）。`all` は `media_avatar`（139 秒）。費用は 1 本の USD で今どおり確かめる。job の写し `estimate.max_seconds` も範囲の値（runner はこれで比べる）。
- 配る順: **Ghost を先に**（古い front は欄を送らず `all` のまま）→ front の画面と runner を一緒に。front だけ先だと古い Ghost が知らない欄で 422、runner だけ古いと `first` でも全部の文に顔を作る（見込みより多く使う）。

### 配る順（2026-12-02、口合わせ PR 2・3）

1. **front の runner を先に（または同時に）**: 15 秒を超える行をかたまりで分ける runner（front の口合わせ PR 3）。古い runner は 15 秒を超える行を止まった顔（写真＋声）にする（job は止めない）ので、Ghost を先に配っても壊れはしないが、その行の口が動かない。
2. **Ghost**（この見込み・30 秒・`MEDIA_AVATAR_SCRIPT_TOO_LONG`・字幕の既定）。
3. front の画面（dialog の赤字と送れないボタン）。古い画面のまま Ghost が断っても、今の「作れませんでした」の文に Ghost の理由（英語、数入り）が添えて出る。

## 本番の env（compose で Ghost のコンテナに渡すもの、2026-11-30）

Ghost は下の env を `process.env` で読む。**compose の `environment:` に書いたものだけがコンテナに入る**
（env-prd.sh に書いただけでは入らない）。60-think・thinkestate の compose（`02-ghost-compose`）にも janabiz の
compose（front `tenants/janabiz/deploy/backend/docker-compose.yml`）にも、2026-11-30 の時点でこの行は無い＝
i2v・t2v は off、上限は全部既定。入れる手順は front の `docs/operations/video-avatar-production.md`。

| env | 既定 | 読む所 |
|---|---|---|
| `VIDEO_JOB_I2V_ENABLED` / `VIDEO_JOB_T2V_ENABLED` | `false` | `utils/video-job-payload.js`（off なら 422 `VIDEO_JOB_I2V_DISABLED`・`VIDEO_JOB_T2V_DISABLED`）。host・video-job-worker と同じ値にする |
| `VIDEO_JOB_MONTHLY_MAX_COST_USD` | 30 | `utils/video-job-budget.js`（video job と `media_avatar` の合計） |
| `VIDEO_JOB_MONTHLY_MAX_JOBS` | 30 | 同上 |
| `VIDEO_JOB_MAX_COST_USD` | 7 | `utils/video-limits.js`（長さもここから） |
| `VIDEO_JOB_I2V_SECOND_COST_USD` | 0.10 | i2v・t2v・photo-story の 720P の秒の単価（1080P は 1.5 倍） |
| `VIDEO_JOB_MAX_SECONDS`・`VIDEO_JOB_PHOTO_STORY_MAX_PHOTOS`・`VIDEO_JOB_MAX_CLIP_LINES` | 渡さない | 要らない。残っていれば自動の値との小さい方（上の節） |
| `MEDIA_AVATAR_FACE_SECOND_COST_USD` | 0.05 | `utils/video-limits.js`（ふつうは渡さない） |
| `VIDEO_JOB_VOICE_LINE_COST_USD` | 0.002 | payload・`media-avatar-payload.js` |
| `VIDEO_JOB_TEMPLATE_IDS`（既定 `intro,memories,clip-presenter,photo-story,oral-video`。説明動画 `explainer` は既定に無く、開けるテナントだけ足す。環境変数を明示すると既定を置き換える）・`VIDEO_JOB_MAX_SCENES`・`VIDEO_JOB_MAX_LINES`（既定 60）・`VIDEO_JOB_MAX_LINE_CHARS`・`VIDEO_JOB_CLIP_MAX_MB` | 上の表 | ふつうは渡さない（既定で動く） |

### 口播 `oral-video`

- `scenes[]` は `key`・`title` と画像または動画の asset id 1 つ。動画素材には `duration_seconds` が必要。字幕・語り `lines[]` は `scene_key`・`text`・scene 内の `start_seconds` / `end_seconds` を持ち、同じ scene 内で重複・逆行せず、素材の長さを越えない。
- `voice.source` は `tts` または本人録音 `recording`。録音は `audio_asset_id` が必須。TTS は行ごとの声費用を計上し、録音には TTS 費用を計上しない。顔は `avatar.mode` の `none`（既定）／`all`／`first_last`。oral-video の `first_last` は最初と最後の**シーン**、media_avatar の `face_scope: first_last` は最初と最後の**原稿の行**を指す。`paid_generation: true` が明示されるまでアバター生成費用は 0。明示時は `consent_id` が必須。同意は取り消されておらず、`avatar.photo_asset_id` と同じ写真を指す必要がある（同意が無い・取り消されている・別の写真を指す場合は 422 `VIDEO_JOB_CONSENT_REQUIRED`）。作成者以外の人の同意レコードは 403（システム管理者は例外として使える）。lipsync は受け付けない。
- 画像・音声は利用可能な asset を確認し、動画は本人が自分の場所へ上げた video asset に限る。asset の `project_id` がある場合は job の project と一致する必要がある。
- 同じ画像 asset は複数の画像用途に使える。画像・動画・録音音声の種類が食い違う用途への兼用は 422 `VIDEO_JOB_ORAL_ASSET_ROLE_CONFLICT`。
- 配布順: worker が `oral-video` を描画し、scene の動画と録音音声を `inputAssets` から取得できる版を先に配布する。その後に Ghost を配布する。Ghost は既定で受け付けるため、worker 対応前の Ghost 配布は行わない。

空の値（`VAR=`）は既定として読む（`Number('')` を 0 にしない）。なので compose には `${VAR:-}` の形で書いてよい:

```yaml
      - VIDEO_JOB_I2V_ENABLED=${VIDEO_JOB_I2V_ENABLED:-false}
      - VIDEO_JOB_T2V_ENABLED=${VIDEO_JOB_T2V_ENABLED:-false}
      - VIDEO_JOB_MONTHLY_MAX_COST_USD=${VIDEO_JOB_MONTHLY_MAX_COST_USD:-}
      - VIDEO_JOB_MONTHLY_MAX_JOBS=${VIDEO_JOB_MONTHLY_MAX_JOBS:-}
```

`media_avatar` を受けるかどうかの Ghost の env は無い（front の `MEDIA_AVATAR_ENABLED` が画面と送る口を閉じる）。

`.docker/prd.Dockerfile` の最後の確かめに、video の受け付けのファイル（`video-job-payload.js`・`video-job-budget.js`・
`video-asset-access.js`・`social-ai-video-jobs.js`・費用の列の migration）があること、上の env を読んでいること、
`utils/` の 5 つ（2026-12-02 に `video-limits.js` を足した）が node で読めることを足した（COPY 漏れで本番が起動しない・off のままになるのを build で止める）。
