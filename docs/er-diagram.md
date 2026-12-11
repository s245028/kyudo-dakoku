# ER図（主要なテーブル）

列の定義の正は `supabase/migrations/`、各テーブルの役割は [`docs/supabase-migration.md`](supabase-migration.md) の「4. データモデル」にあります。
図を読みやすくするため、主な列だけを載せ、`created_by`・`updated_by`・`reviewed_by` などの「操作した人」を指す参照（いずれも `members.id`）は省いています。

```mermaid
erDiagram
    members ||--o| koma : "授業のコマ"
    members ||--o{ exceptions : "連絡・申請・予定"
    members ||--o{ punches : "打刻"
    members ||--o{ attendance : "出欠の判定"
    members ||--o{ penalties : "罰"
    penalty_types ||--o{ penalties : "罰の種類"
    penalties ||--o{ penalty_tasks : "やること"
    members ||--o{ hit_records : "的中の記録"
    members ||--o{ hit_record_history : "記録の変更履歴"
    selections ||--o{ selection_members : "対象者"
    members ||--o{ selection_members : "選考の対象"
    exceptions ||--o{ squad_absences : "強練の欠席"
    members ||--o{ squad_absences : ""
    members ||--o{ dojo_spots : "在室の配置"
    inventory_places ||--o{ inventory_shelves : "棚"
    inventory_places ||--o{ inventory_sections : "区画"
    inventory_shelves ||--o{ inventory_sections : "区画"
    inventory_items ||--o{ inventory_units : "1点物の1つずつ"
    inventory_items ||--o{ inventory_stocks : "区画ごとの数・残量"
    inventory_sections ||--o{ inventory_stocks : ""
    inventory_sections ||--o{ inventory_units : "置き場所"
    inventory_units ||--o{ inventory_loans : "貸出"
    members ||--o{ inventory_loans : "借りた人"
    inventory_items ||--o{ inventory_usage : "使った報告"
    members ||--o{ inventory_usage : ""
    inventory_items ||--o{ inventory_shopping : "買い出しリスト"
    inventory_items ||--o{ inventory_discards : "廃棄"
    inventory_items ||--o{ inventory_broken_reports : "壊れた知らせ"
    inventory_stocktakes ||--o{ inventory_section_work : "区画の鍵と済"
    inventory_sections ||--o{ inventory_section_work : ""
    members ||--o| device_transfers : "引き継ぎ番号"
    members ||--o{ arrival_reminders : "集合時刻の通知"

    members {
        uuid id PK
        text student_no UK
        text name
        text grade
        text gender
        text status "active / retired / suspended / graduated"
        text role "captain / vice など"
        boolean is_admin
        boolean approved
        uuid auth_user_id UK "匿名ログインのユーザー"
    }
    koma {
        uuid member_id PK, FK
        boolean mon4
        boolean mon5
        boolean tue4
        boolean tue5
        boolean thu4
        boolean thu5
    }
    exceptions {
        uuid id PK
        date date
        uuid member_id FK "null なら全員向け"
        text kind "day_off / absent_notice / late_notice / join など"
        text approval "pending / approved / rejected"
        boolean event_club_practice "行事の日の部活。null はあり、false は部活なし"
        text source "training / tournament（システムが入れた行。人は直さない）"
    }
    punches {
        bigint id PK
        uuid member_id FK
        timestamptz punched_at
        date practice_date "日本時間の日付"
        text kind "in / out / auto_out"
        timestamptz canceled_at "消さずに取り消し時刻を入れる"
    }
    attendance {
        date practice_date PK
        uuid member_id PK, FK
        text part "first / second / whole"
        time deadline
        text auto_result
        text manual_result
        text final_result "手動があれば手動"
    }
    penalty_types {
        text reason PK
        integer base_count
        text assigned_by "auto / officer"
    }
    penalties {
        uuid id PK
        date practice_date
        uuid member_id FK
        text reason FK
        integer base_count
        integer multiplier
        text auto_key UK "自動の罰を1日1件にする"
        date completed_on
        timestamptz canceled_at
    }
    penalty_tasks {
        uuid id PK
        uuid penalty_id FK
        text content
        timestamptz done_at "入ったら消化済み"
    }
    hit_records {
        uuid member_id PK, FK
        date practice_date PK
        text category PK "standing / drill / self"
        integer shots
        integer hits
        text source "manual / club"
    }
    hit_record_history {
        uuid id PK
        uuid member_id FK
        date practice_date
        jsonb before
        jsonb after
    }
    selections {
        uuid id PK
        text name
        text gender
        date date_from
        date date_to
        integer required_shots "規定本数"
        integer places "メンバーの人数"
        jsonb tournaments "大会 name, from, to, clubPractice（出ない人の部活）, extraMemberIds（付き添い・応援）"
    }
    selection_members {
        uuid selection_id PK, FK
        uuid member_id PK, FK
        text reason "選考を扱う人と本人だけが読む"
        boolean selected
    }
    squad_absences {
        uuid exception_id PK, FK
        uuid member_id PK, FK
        text reason
    }
    dojo_spots {
        date practice_date PK
        uuid member_id PK, FK
        smallint spot "的の番号"
    }
    inventory_places {
        uuid id PK
        text name
        boolean has_shelves
    }
    inventory_shelves {
        uuid id PK
        uuid place_id FK
        text name
        smallint row_count
        smallint col_count
    }
    inventory_sections {
        uuid id PK
        uuid place_id FK
        uuid shelf_id FK
        smallint no "上段の左から1"
    }
    inventory_items {
        uuid id PK
        text name
        text tracking "single/level/count"
        integer threshold "目安"
        text status "provisional/confirmed"
        uuid merged_into FK
    }
    inventory_units {
        uuid id PK
        uuid item_id FK
        integer no "①②③"
        uuid section_id FK
        text status
    }
    inventory_stocks {
        uuid item_id PK, FK
        uuid section_id PK, FK
        integer qty
        text level
    }
    inventory_stocktakes {
        uuid id PK
        timestamptz started_at
        timestamptz confirmed_at
        jsonb baseline
    }
    inventory_section_work {
        uuid stocktake_id PK, FK
        uuid section_id PK, FK
        uuid locked_by
        timestamptz active_at
        timestamptz done_at
    }
    inventory_loans {
        uuid id PK
        uuid unit_id FK
        uuid member_id FK
        date due_on
        text purpose
        timestamptz returned_at
    }
    inventory_usage {
        uuid id PK
        uuid item_id FK
        uuid member_id FK
        integer qty
        text level
        timestamptz canceled_at
    }
    inventory_shopping {
        uuid id PK
        uuid item_id FK
        boolean auto
        timestamptz bought_at
    }
    inventory_discards {
        uuid id PK
        uuid item_id FK
        uuid unit_id FK
        text reason
        timestamptz restored_at
    }
    inventory_broken_reports {
        uuid id PK
        uuid item_id FK
        uuid member_id FK
        timestamptz seen_at
    }
    device_transfers {
        uuid member_id PK, FK
        text code_hash
        timestamptz expires_at
    }
    arrival_reminders {
        date practice_date PK
        uuid member_id PK, FK
        timestamptz sent_at
    }
```

## ほかの表と主な関係を持たないテーブル

下の表は、部員とのつながりが「操作した人」（`updated_by`・`executed_by`）か、ログインのユーザー（`auth.users`）への参照だけのものです。立ち順と部の立ちの記録は、部員を jsonb の中に記録時の写しとして持ちます。

```mermaid
erDiagram
    settings {
        text key PK "入口QR・道場の位置・締め切りの分数など"
        jsonb value
    }
    practice_rules {
        uuid id PK
        smallint weekday
        text condition "all / no_koma / koma4 / koma5"
        text part "first / second / whole"
        time deadline "集合時刻"
        time start_time
        time end_time
    }
    lineups {
        date practice_date PK
        text part PK
        text format "targets / groups"
        jsonb groups "立ち順の並び"
        boolean published
    }
    club_tachi_rounds {
        date practice_date PK
        text part PK
        integer tachi_no PK
        integer round_no PK
        jsonb archers "射手の名前・位置・射の写し"
        integer revision
    }
    nightly_runs {
        date practice_date PK
        timestamptz ran_at
        integer checked_out
        integer judged
    }
    grade_promotions {
        integer fiscal_year PK
        timestamptz executed_at
    }
    push_subscriptions {
        text endpoint PK
        uuid auth_user_id "auth.users"
        text p256dh
        text auth_secret
    }
    push_keys {
        boolean id PK "1行だけ"
        text public_key
        text private_key
    }
    admins {
        uuid auth_user_id PK "auth.users"
    }
```

| テーブル | 役割 |
|---|---|
| `settings` | アプリの設定（key と jsonb の値） |
| `practice_rules` | 曜日と授業のコマごとの、区分・集合時刻・練習時間 |
| `lineups` | 立ち順（日付・区分ごと） |
| `club_tachi_rounds` | 部の立ちの1回ごとの記録 |
| `nightly_runs` | 夜の自動退室・判定を1日1回にする記録 |
| `grade_promotions` | 学年の繰り上げを年度ごとに1回にする記録 |
| `push_subscriptions`・`push_keys` | Web Push の届け先と署名の鍵（Edge Function だけが読む） |
| `admins` | 開発用の管理者 |
