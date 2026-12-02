-- =============================================================================
-- 0001_v2_baseline.sql — DDL baseline cho 10 bảng v2_*
-- =============================================================================
--
--  ⚠️  DDL TÁI DỰNG TỪ CODE (src/lib/v2/db.ts @ 618bb21 + src/lib/v2/types.ts,
--      src/lib/v2/srs.ts), CHƯA ĐỐI CHIẾU VỚI SUPABASE THẬT.
--
--  NGUỒN CHUẨN (source of truth) hiện vẫn là database Supabase production, KHÔNG
--  phải file này. Những thứ dưới đây được SUY RA từ cách code đọc/ghi, nên
--  KHÔNG phải nguồn chuẩn và CẦN OWNER XÁC MINH trước khi dùng để tạo/di trú:
--    • Kiểu cột chính xác (text vs varchar, int4 vs int8, numeric vs float8,
--      timestamptz vs timestamp, uuid vs text).
--    • PRIMARY KEY / UNIQUE / CHECK / NOT NULL / DEFAULT.
--    • FOREIGN KEY và quy tắc ON DELETE / ON UPDATE.
--    • INDEX (kể cả index phục vụ .order()/.in()/.eq() trong code).
--    • TOÀN BỘ RLS (Row Level Security) + policies — KHÔNG có trong repo, xem
--      phần cuối file và báo cáo .jira/reports/RED-150-rls-audit.md.
--
--  KHÔNG tái dựng RPC: grep "\.rpc(" trên src/ = 0 kết quả → code hiện KHÔNG gọi
--  stored function/RPC nào của Postgres. Nếu Supabase thật có function (trigger
--  updated_at, v.v.) thì chúng nằm NGOÀI phạm vi suy ra được từ code.
--
--  Bảng dùng chung với v1 (KHÔNG thuộc 10 bảng v2_* nên không định nghĩa ở đây):
--    • auth.users      — Supabase Auth, mọi user_id trỏ về đây.
--    • profiles        — hồ sơ người dùng dùng chung (phân quyền admin).
--    • study_sessions  — lịch sử buổi học dùng chung (startV2ReviewSession ghi vào).
--
--  CÁCH DÙNG: chỉ đọc/tham chiếu. TUYỆT ĐỐI KHÔNG chạy lên production trước khi
--  Owner đối chiếu bằng pg_dump --schema-only (xem báo cáo).
-- =============================================================================

-- Mọi id ở code sinh bằng crypto.randomUUID() (client-side) — xem
-- createV2CardsWithChunks. DEFAULT dưới đây CHỈ để bảng tự đứng được khi id
-- không truyền; Supabase thật có thể KHÔNG đặt default này. [CẦN XÁC MINH]
create extension if not exists "pgcrypto";

-- -----------------------------------------------------------------------------
-- 1) v2_categories — Lĩnh vực (Work / Life / Social). [interface V2Category]
-- -----------------------------------------------------------------------------
create table if not exists public.v2_categories (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  description text not null default '',          -- [CẦN XÁC MINH nullable/default]
  position    integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- 2) v2_topics — Chức năng giao tiếp. [interface V2Topic]
--    Lưu ý: KHÔNG có category_id (lĩnh vực đã chuyển xuống câu, đa trị).
-- -----------------------------------------------------------------------------
create table if not exists public.v2_topics (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  description text not null default '',          -- [CẦN XÁC MINH nullable/default]
  position    integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- 3) v2_cards — Câu mẫu. [interface V2Card + insert trong createV2Card*]
--    register: 'formal' | 'neutral' | 'informal' (V2Register, đơn trị, có thứ tự).
--    Suy ra CHECK; Supabase thật có thể dùng ENUM type v2_register. [CẦN XÁC MINH]
-- -----------------------------------------------------------------------------
create table if not exists public.v2_cards (
  id                      uuid primary key default gen_random_uuid(),
  topic_id                uuid not null
                            references public.v2_topics (id) on delete cascade,
                            -- ^ ON DELETE CASCADE suy từ comment deleteV2Topic
                            --   ("xoá chủ đề thì mất cả câu"). [CẦN XÁC MINH]
  vietnamese_text         text not null,
  english_text            text not null,
  pronunciation_audio_url text not null default '',  -- [CẦN XÁC MINH nullable]
  register                text not null default 'neutral'
                            check (register in ('formal', 'neutral', 'informal')),
  position                integer not null default 0,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now()
);

create index if not exists v2_cards_topic_pos_idx
  on public.v2_cards (topic_id, position);

-- -----------------------------------------------------------------------------
-- 4) v2_card_categories — Bảng nối Câu ↔ Lĩnh vực (nhiều-nhiều).
--    [getCardCategories / setCardCategories]
--    Comment deleteV2Category nêu rõ ON DELETE CASCADE trên bảng nối này.
-- -----------------------------------------------------------------------------
create table if not exists public.v2_card_categories (
  card_id     uuid not null
                references public.v2_cards (id) on delete cascade,
  category_id uuid not null
                references public.v2_categories (id) on delete cascade,
  primary key (card_id, category_id)            -- [CẦN XÁC MINH PK kép]
);
create index if not exists v2_card_categories_category_idx
  on public.v2_card_categories (category_id);

-- -----------------------------------------------------------------------------
-- 5) v2_chunks — Mẩu câu (frame/slot). [interface V2Chunk]
--    kind: 'frame' | 'slot' (V2ChunkKind). replaceChunks xoá-rồi-chèn theo card_id.
-- -----------------------------------------------------------------------------
create table if not exists public.v2_chunks (
  id         uuid primary key default gen_random_uuid(),
  card_id    uuid not null
               references public.v2_cards (id) on delete cascade,
  text       text not null,
  kind       text not null check (kind in ('frame', 'slot')),
  position   integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- Code .order("position") và .in("card_id", …) nhiều nơi → nên có index. [CẦN XÁC MINH]
create index if not exists v2_chunks_card_id_idx on public.v2_chunks (card_id);

-- -----------------------------------------------------------------------------
-- 6) v2_substitution_fillers — Cụm thay thế đã duyệt cho mẩu 'slot'.
--    [interface V2SubstitutionFiller]
--    slot_chunk_id → v2_chunks ON DELETE CASCADE: comment replaceAllFillers nói
--    rõ "slot_chunk_id là khoá ngoại ON DELETE CASCADE".
-- -----------------------------------------------------------------------------
create table if not exists public.v2_substitution_fillers (
  id            uuid primary key default gen_random_uuid(),
  slot_chunk_id uuid not null
                  references public.v2_chunks (id) on delete cascade,
  filler_text   text not null,
  filler_vi     text not null,                  -- code lọc filler_vi rỗng ở tầng app
  position      integer not null default 0,
  created_at    timestamptz not null default now()
  -- Lưu ý: interface KHÔNG có updated_at (khác v2_chunks). [CẦN XÁC MINH]
);
create index if not exists v2_substitution_fillers_slot_idx
  on public.v2_substitution_fillers (slot_chunk_id);

-- -----------------------------------------------------------------------------
-- 7) v2_adjacency_pairs — Cặp thoại hỏi-đáp. [interface V2AdjacencyPair]
--    HAI FK cùng trỏ v2_cards (target & response) — xem comment getAdjacencyPairs.
-- -----------------------------------------------------------------------------
create table if not exists public.v2_adjacency_pairs (
  id               uuid primary key default gen_random_uuid(),
  target_card_id   uuid not null
                     references public.v2_cards (id) on delete cascade,
  response_card_id uuid not null
                     references public.v2_cards (id) on delete cascade,
  created_at       timestamptz not null default now()
  -- [CẦN XÁC MINH] có UNIQUE(target_card_id, response_card_id) không?
);
create index if not exists v2_adjacency_pairs_target_idx
  on public.v2_adjacency_pairs (target_card_id);

-- -----------------------------------------------------------------------------
-- 8) v2_user_settings — Cài đặt người học. [getRequestRetention/setRequestRetention]
--    upsert onConflict "user_id" → user_id là PK/UNIQUE.
--    request_retention mặc định FSRS = 0.9 (DEFAULT_REQUEST_RETENTION).
-- -----------------------------------------------------------------------------
create table if not exists public.v2_user_settings (
  user_id           uuid primary key
                      references auth.users (id) on delete cascade,
  request_retention double precision not null default 0.9  -- [CẦN XÁC MINH kiểu số]
);

-- -----------------------------------------------------------------------------
-- 9) v2_progress — Tiến độ FSRS theo (user, card). [interface V2ProgressRow]
--    upsert onConflict "user_id, card_id" → PK kép (user_id, card_id).
--    Cột nullable (fsrs_due/stability/difficulty/last_review) suy từ V2ProgressRow.
-- -----------------------------------------------------------------------------
create table if not exists public.v2_progress (
  user_id              uuid not null
                         references auth.users (id) on delete cascade,
  card_id              uuid not null
                         references public.v2_cards (id) on delete cascade,
  streak               integer not null default 0,   -- 0 = chưa qua "Đã hiểu"
  fsrs_due             timestamptz,                   -- null = thẻ mới, chưa có lịch
  fsrs_stability       double precision,              -- nullable
  fsrs_difficulty      double precision,              -- nullable
  fsrs_elapsed_days    integer not null default 0,
  fsrs_scheduled_days  integer not null default 0,
  fsrs_learning_steps  integer not null default 0,
  fsrs_reps            integer not null default 0,
  fsrs_lapses          integer not null default 0,
  fsrs_state           integer not null default 0,    -- ts-fsrs State 0..3 (smallint?)
  last_review          timestamptz,                   -- null = chưa ôn lần nào
  primary key (user_id, card_id)
);
-- getDueCards lọc .eq(user_id).lte(fsrs_due).order(fsrs_due) → nên có index. [CẦN XÁC MINH]
create index if not exists v2_progress_due_idx
  on public.v2_progress (user_id, fsrs_due);

-- -----------------------------------------------------------------------------
-- 10) v2_practice_attempts — Log lượt luyện Vận dụng/Phản xạ. [logPracticeAttempt]
--     stage: 'applying' | 'quiz'. Chỉ INSERT trong code; id/created_at suy ra.
-- -----------------------------------------------------------------------------
create table if not exists public.v2_practice_attempts (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  card_id    uuid not null references public.v2_cards (id) on delete cascade,
  stage      text not null check (stage in ('applying', 'quiz')),
  is_correct boolean not null,
  created_at timestamptz not null default now()
);
create index if not exists v2_practice_attempts_user_idx
  on public.v2_practice_attempts (user_id, created_at desc);

-- =============================================================================
-- RLS & Auth Trigger: đã được tách sang file 0002_rls_and_auth.sql
-- Chạy nối tiếp: 0000_v1_baseline.sql → 0001_v2_baseline.sql → 0002_rls_and_auth.sql
-- =============================================================================
