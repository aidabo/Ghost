# Workflow summary: projectメンバー共有チャット履歴のGhost APIと認可

- requirement: `interview-47ff0692-4fce-46c9-8bbe-6ec8262182aa` (clarified)
- plan: `plan-project-shared-chat-history-ghost` (approved)

## 概要図

### 1. 対象範囲（front plan との分担）

```mermaid
flowchart LR
  subgraph Front["aidabo/jibunsee-react（別plan: front）"]
    W["/social-ai/projects/[id] 作業台<br/>PC: 一覧・チャット・成果物 / 携帯: chat-first"]
  end
  subgraph Ghost["aidabo/Ghost（本plan）"]
    API["social-ai-chats API<br/>project_id scope"]
    AUTH["project 閲覧権限の認可<br/>既存 assertRowAccess と同等"]
    DB[("social_ai_conversations<br/>social_ai_messages")]
  end
  W --> API --> AUTH --> DB
```

### 2. 共有履歴の認可シーケンス

```mermaid
sequenceDiagram
  actor M as projectを開ける人
  participant W as Project workbench
  participant API as Ghost chat API
  participant P as social_ai_projects / group / staff-scope
  participant DB as conversations / messages
  M->>W: projectを開く
  W->>API: 会話一覧取得 project_id
  API->>P: project閲覧権限の確認（既存 project API と同じ判定）
  alt projectを開ける人（既存の閲覧権限あり）
    API->>DB: project_idの会話を取得
    DB-->>API: 共有履歴
    API-->>W: 一覧・履歴
    M->>W: メッセージ送信
    W->>API: 追加 project_id
    API->>DB: 共有メッセージ保存
  else 権限なし / projectなし / 別projectのconversation
    API-->>W: 403（権限なし）/ 404（存在しない・別project）
  end
```

### 3. データとmigration

```mermaid
flowchart TD
  subgraph Existing["既存会話（互換維持）"]
    UCONV["user-scoped conversation"]
    GCONV["group-scoped conversation"]
  end
  subgraph New["project共有スコープ（追加）"]
    PCONV["project-scoped conversation<br/>project_idで分離"]
    PMSG["shared messages"]
    PCONV --> PMSG
  end
  PRJ["social_ai_projects"] --> PCONV
  PRJ -.->|members CRUD 専用・認可には使わない| MEM["social_ai_project_members<br/>(viewer / editor)"]
  PRJ --> AUTH["認可判定<br/>既存 project 閲覧権限と一致<br/>admin / group / owner / newsroom / integration"]
  AUTH --> PCONV
  USR["users"] -.->|conversations.user_id と messages.user_id の cascadeDelete を見直し、共有履歴は残す| PCONV
  USR -.-> PMSG
  GCONV -.->|group_idのみの既存会話はproject一覧に混ぜない| PCONV
  MG[("migration / backfill<br/>既存データを誤所属させない")] --> PCONV
```

### 4. 同時送信時の扱い

```mermaid
sequenceDiagram
  actor A as Member A
  actor B as Member B
  participant API as Ghost chat API
  participant DB as social_ai_messages（append-only）
  A->>API: add turn A（client_message_id）
  B->>API: add turn B（client_message_id）
  API->>DB: append turn A（server order）
  API->>DB: append turn B（server order）
  API-->>A: saved_message_ids
  API-->>B: saved_message_ids
  Note over A,B: 次回read/ポーリングで双方の履歴をIDで重複排除して表示
```


## 仕様

- 背景: /dashboard のマイホームは現在家族グループ専用で、familynews など年配の利用者向けに作られている。以前 /dashboard に家族・一般グループ・一般公開をすべて入れた画面は利用者にわかりにくいと言われ、2026-11-19 に家族専用へ整理された。QuickPost は既に一般公開・一般グループ・家族の宛先に対応している。一方、一般公開・一般グループのコンテンツも家族マイホームと同じ使い勝手で作成したい要望があり、上級者向けには project 単位でチャットしながら作業できる workspace（かつて project ページを再デザインしたが不評）が求められている。
- 問題: 一般公開・一般グループには家族マイホームのような簡単な作成画面がなく、上級者には project を単位にチャットで仕事を進められ、成果物や runner を同じ場所で見られる使いやすい作業台が不足している。以前の混在した /dashboard や project ページの全面再デザインはわかりにくさ・不評の原因になった。
- 期待結果: 家族マイホームの内容・部品を共通化した一般公開・一般グループ向けのかんたん画面と、プロジェクト単位でチャット・共有履歴・成果物・runner ツールを使える上級者向けの作業台を提供する。まず一般公開・一般グループ向けかんたん画面を実装し、その後 project 作業台に取り組む。
- リスク: high

### 対象

- 一般公開・一般グループ向けのかんたん画面は、家族マイホームとは別の『みんなに公開』入口を作り、一般公開または参加している一般グループのカードを選んだら公開先専用画面にして画面内では公開先を固定する。見た目・ボタン・内容は家族マイホームと同様にし、内部のコンポーネントを共通化する。
- 一般グループは family 以外で参加しているすべてのグループを対象とし、この画面からグループ作成もでき、招待（invite）は家族と同じようにできる。
- 一般公開の読者範囲は『だれでも（一般公開）』を先に実装し、会員・有料会員・tiers は後から追加してよい。
- 家族マイホームにも同じ整理を適用し、『送る』と『残す』（写真・動画・文章等）をまとめて、作成画面の最後に『保存』と『家族に送信／共有／公開』のボタンを置く。一般公開は家族ではないので /article のような共有ボタンにする。グループでは家族送信ではなく共有にする。
- 一般公開・一般グループのかんたん画面には家族・家系図の入口を出さない（歴史人物関係などは既存の family chart で作成できる）。
- 『作ったもの』は /panel から作った・更新した記事で project に紐付いていないものも含め、その公開先の記事を表示する。グループ（家族・一般グループ）の共有はグループ内だけに限定し、/panel ではグループ記事・家族記事・公開記事をそれぞれ分けて作成でき、/editor の右 attribute パネルで project を設定できる既存の仕組みを保つ。
- 公開コンテンツは既存の公開ページ・home・検索と同様に HostDataSource も便利に利用する。
- 一般公開・一般グループの『作ったもの』等の作業用 project は既存の関連 project があれば使い、project を自動作成してよいかは実装計画で検討する。
- プロジェクト作業台は /social-ai/projects/[id] をチャット中心の画面にする。PC は左にプロジェクト一覧カードとそのプロジェクトの会話履歴、中央にチャット、右にプロジェクトの成果物・artifacts（素材とできたもの）を置く。携帯はチャットを主にし、一覧・履歴と素材・成果物は別々に開く。
- プロジェクトの会話履歴はプロジェクト共有とし、プロジェクトを開ける人（既存の project 閲覧権限を持つ人）全員が共有の履歴を見られ、メッセージを追加できる。プロジェクトは複数人・別ユーザーで使えてよい。`social_ai_project_members` の role（viewer / editor）は認可に使わない。
- プロジェクト作業台には各 runner（サイドバーツール）を含め、アイコン・名前・短い説明のカード一覧としてチャットの横に置き、押すとその runner を開く。ツールを選んでもチャットは閉じず、流れ作成の対象や結果を同じ画面で見られるようにする。
- プロジェクト作業台はプロジェクトを開ける人（既存の project 閲覧権限を持つ人）なら誰でも使える。複雑にしない。
- 上記（一般公開・一般グループ向けかんたん画面とプロジェクト作業台）ができた時点で、一般公開・一般グループのかんたん画面、整理後の家族マイホーム、プロジェクト作業台、サイドバーツールのカードを含む全体のUIのサンプルデザインを、PC・携帯の両方で確認できる形（既存のHTMLモックアップのように）で作成して提示する。
- plan・docs・全体のUIサンプルデザインは、作者以外の provider による cross-review とユーザー確認を通す。実装は 1 PR ずつ cross-review とテストを通し、merge は人が行う。

### 対象外

- 家族・一般グループ・一般公開を1画面で切り替える以前の混在 /dashboard に戻さない。
- 家族マイホームの見た目や複雑な設定を増やさない。
- 一般公開・一般グループのかんたん画面に家族の家系図を表示しない。
- 会員・有料会員・tiers 向けの公開範囲は初回の必須にしない（後から追加可）。
- プロジェクト作業台を複雑な多機能画面にしない。

### 制約

- 家族マイホームと一般公開・一般グループ画面は内部コンポーネントを共通化し、内容は家族グループと同様にする。
- 一般公開・一般グループの公開先は画面ごとに固定し、取り違えを防ぐ。
- 一般公開・一般グループで project を自動作成してよいかは実装時に検討し、既存 project があれば優先して使う。
- グループ（家族・一般グループ）の共有はグループ内だけにし、/panel 由来で project の無い記事も取りこぼさない。
- 実装順は一般公開・一般グループ向けかんたん画面を先、プロジェクト作業台を後にし、1 PR ずつ cross-review を通す。既存の権限・HostDataSource・公開の仕組みを維持する。
- plan・docs・UIサンプルデザイン・実装 PR は cross-review（claude / codex 等、作者以外）とユーザー確認・テストを通す。

### 完了条件

- 『みんなに公開』の入口から一般公開または参加している一般グループを大きなカードで選ぶと、公開先が固定された専用画面が開き、家族マイホームと同じ見た目・ボタンで写真・動画・声・資料・文章を作成できる。
- 一般グループの画面からグループ作成と家族同様の招待ができ、グループの共有・『作ったもの』はグループ内だけに表示される。
- 作成画面の最後に保存と送信／共有／公開のボタンがあり、家族は家族に送信、一般グループは共有、一般公開は /article のような共有ボタンになる。
- 一般公開・一般グループの画面には家族・家系図の入口が出ない。
- 一般公開の投稿はまず『だれでも』で公開でき、既存の公開ページ・home・検索・HostDataSource から利用できる。
- 『作ったもの』には /panel から作成・更新し project に紐付いていない記事も含め、その公開先の記事だけが表示される。
- プロジェクト作業台の PC 画面で、左にプロジェクト一覧とプロジェクト共有の会話履歴、中央にチャット、右に素材・成果物が表示され、携帯ではチャットを主に一覧・履歴と素材・成果物を別々に開ける。
- プロジェクト作業台で runner のサイドバーツールがカード一覧で表示され、カードを押すと runner が開き、チャットを閉じずに流れ作成を続けられる。
- プロジェクトを開ける人は誰でもプロジェクト作業台と共有会話履歴を使え、複数ユーザーのプロジェクトでも動作する。認可は既存の project 閲覧権限と一致し、作成者・発言者のユーザー削除でも共有履歴は消えない。
- 上記の実装ができた時点で、一般公開・一般グループ向けかんたん画面、整理後の家族マイホーム、プロジェクト作業台、サイドバーツールのカードを含む全体のUIのサンプルデザイン（PC・携帯）が作成され、確認できる。
- plan・docs・全体のUIサンプルデザインが cross-review とユーザー確認を経て承認され、実装 PR は 1 本ずつ cross-review とテストを通過している。

## Task

### 1. `project-shared-chat-history-ghost` — projectメンバー共有チャット履歴のGhost APIと認可

- goal: 同一projectを開けるメンバーが、project内の会話履歴を共同で閲覧・継続できるproject-scoped chat contractを追加する。既存の個人/グループ会話と権限境界を維持する。同時利用ではappend-only・安定順序・冪等キー・同時新規作成の扱いを保証する。
- next action: social_ai_conversations、social_ai_projects、既存の project 閲覧権限（assertRowAccess / assertProjectAccess）に合わせた認可、social-ai-chats APIを調査し、project_id scopeのmigration/API契約（append-only、安定順序、client_message_id等の冪等キー、同一conversation同時新規作成の扱い、users の cascadeDelete 2 箇所の見直し、既存データ互換）を設計・実装・検証する。既存Ghost checkoutの未追跡 ghost/core/content は変更しない。
- agent: 未割当
- status: docs / idle / ready
- acceptance criteria:
- project_id単位で会話一覧・読取・追加が分離され、project を開ける人（既存の project 閲覧権限を持つ人: group member / owner / system admin / newsroom の Super Editor 等、`assertRowAccess` と同等）が履歴を共有できる
- 既存の project 閲覧権限を持たない人（staff であっても権限がなければ含む）はconversation/messagesにアクセスできず、存在しない project・別 project の conversation_id を指定した取得・更新は 403（権限なし）/ 404（存在しない・別 project）で拒否される
- 認可は既存の project 閲覧権限（`assertRowAccess` / `assertProjectAccess`）と一致し、`social_ai_project_members` と role（`viewer` / `editor`）は認可に使わない。group member だが project_members にいない人、viewer、editor、system admin、Super Editor（newsroom）、integration、別 project の各ケースの許可・拒否をテストする
- project 共有履歴は作成者・発言者のユーザー削除で消えず（conversations.user_id / messages.user_id の 2 つの cascadeDelete を見直す）、project 削除時は消える。既存の user-scoped / group-scoped 会話は従来どおりユーザー削除で消える
- 既存のuser-scoped/group-scoped conversation、integration caller、admin権限の挙動を壊さず、group_idだけを持つ既存会話がproject一覧に混ざらず、migration/backfillは既存データを誤所属させない
- API/model/migrationのテストで同一project共有、project間分離、権限拒否、既存会話の互換を検証する
- Ghost main worktreeの未追跡/既存変更を保持し、作業は専用worktreeで行う
- 実装PRは作者以外のcross-reviewとテストを通過し、人がmergeする
- 同じprojectを開ける複数人が同時にaddしても、両方のメッセージが欠落・重複なく保存され、サーバーが定めた安定順序で一覧できる
- client_message_id等の冪等キーで同じメッセージの二重保存を防ぎ、同一conversationの同時新規作成でも重複やエラーにならない扱いが定義されている
- 同時add・同一時刻add・二重送信・同一conversation同時作成をmigration/API/modelのテストで検証する
