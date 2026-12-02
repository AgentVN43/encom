-- =============================================================================
-- 0000_v1_baseline.sql — DDL nền tảng cho các bảng dùng chung & bảng v1
-- =============================================================================
-- Chạy file này ĐẦU TIÊN trên một Supabase Postgres DB trống, trước khi chạy:
--   1. 0000_v1_baseline.sql  (file này: profiles, categories, topics, cards,
--                             progress, study_sessions, user_settings)
--   2. 0001_v2_baseline.sql  (10 bảng v2_*)
--   3. 0002_rls_and_auth.sql (trigger tạo profile, is_admin(), RLS policies)
--
-- Toàn bộ lệnh đều idempotent (IF NOT EXISTS / CREATE OR REPLACE), an toàn
-- khi chạy lại trên DB mới.
-- =============================================================================

create extension if not exists "pgcrypto";

-- -----------------------------------------------------------------------------
-- Helper: tự động cập nhật cột updated_at mỗi khi bản ghi bị UPDATE
-- -----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- 1) profiles — Hồ sơ người dùng dùng chung (v1 & v2), gắn 1-1 với auth.users
--    [src/lib/types.ts: Profile, src/lib/db.ts, src/lib/useAdminGuard.ts]
-- -----------------------------------------------------------------------------
create table if not exists public.profiles (
  id           uuid primary key
                 references auth.users (id) on delete cascade,
  email        text not null,
  role         text not null default 'user'
                 check (role in ('admin', 'user')),
  display_name text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

drop trigger if exists set_profiles_updated_at on public.profiles;
create trigger set_profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 2) categories — Nhóm cấp cao v1 ("Tiếng Anh tiểu học", "Tiếng Trung"...)
--    [src/lib/types.ts: Category, src/lib/db.ts]
-- -----------------------------------------------------------------------------
create table if not exists public.categories (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  description text not null default '',
  language    text not null default 'en'
                check (language in ('en', 'zh')),
  is_fallback boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- Đảm bảo chỉ có tối đa 1 nhóm mặc định "Chưa phân loại"
create unique index if not exists categories_single_fallback_idx
  on public.categories (is_fallback)
  where is_fallback = true;

drop trigger if exists set_categories_updated_at on public.categories;
create trigger set_categories_updated_at
  before update on public.categories
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 3) topics — Chủ đề từ vựng/mẫu câu v1
--    [src/lib/types.ts: Topic, src/lib/db.ts]
--    category_id nullable + ON DELETE SET NULL để xoá category không làm mất
--    chủ đề bên trong (trang chủ tự gom các chủ đề không có category vào "Khác").
-- -----------------------------------------------------------------------------
create table if not exists public.topics (
  id              uuid primary key default gen_random_uuid(),
  category_id     uuid
                    references public.categories (id) on delete set null,
  name            text not null,
  description     text not null default '',
  image           text not null default '',
  mode            text not null default 'word'
                    check (mode in ('word', 'sentence')),
  question_prompt text not null default '',
  is_fallback     boolean not null default false,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create index if not exists topics_category_id_idx
  on public.topics (category_id);

-- Đảm bảo chỉ có tối đa 1 chủ đề mặc định "Chưa phân loại"
create unique index if not exists topics_single_fallback_idx
  on public.topics (is_fallback)
  where is_fallback = true;

drop trigger if exists set_topics_updated_at on public.topics;
create trigger set_topics_updated_at
  before update on public.topics
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 4) cards — Thẻ học v1 (từ vựng hoặc mẫu câu)
--    [src/lib/types.ts: Card, src/lib/db.ts]
--    deleteTopic() trong app tự chuyển thẻ sang chủ đề fallback trước khi xoá
--    chủ đề; ON DELETE CASCADE giữ toàn vẹn quan hệ nếu xoá trực tiếp ở DB.
-- -----------------------------------------------------------------------------
create table if not exists public.cards (
  id            uuid primary key default gen_random_uuid(),
  topic_id      uuid not null
                  references public.topics (id) on delete cascade,
  word          text not null,
  meaning_vi    text not null,
  pronunciation text,
  image         text not null default '',
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create index if not exists cards_topic_id_idx
  on public.cards (topic_id);

create index if not exists cards_word_idx
  on public.cards (word);

drop trigger if exists set_cards_updated_at on public.cards;
create trigger set_cards_updated_at
  before update on public.cards
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 5) progress — Tiến độ học v1 theo cặp (user_id, card_id)
--    [src/lib/types.ts: Progress, src/lib/db.ts: upsertProgress]
--    UNIQUE (user_id, card_id) bắt buộc để upsert(..., { onConflict: "user_id, card_id" }) chạy đúng.
-- -----------------------------------------------------------------------------
create table if not exists public.progress (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null
                  references auth.users (id) on delete cascade,
  card_id       uuid not null
                  references public.cards (id) on delete cascade,
  correct_count integer not null default 0,
  wrong_count   integer not null default 0,
  streak        integer not null default 0,
  status        text not null default 'learning'
                  check (status in ('learning', 'mastered')),
  last_reviewed timestamptz not null default now(),
  created_at    timestamptz not null default now(),
  unique (user_id, card_id)
);

create index if not exists progress_card_id_idx
  on public.progress (card_id);

-- -----------------------------------------------------------------------------
-- 6) study_sessions — Lịch sử từng buổi học (DÙNG CHUNG cho cả v1 và v2)
--    [src/lib/types.ts: StudySession, src/lib/db.ts, src/lib/v2/db.ts]
--    topic_id nullable + ON DELETE SET NULL vì:
--      • Phiên ôn tập v2 (startV2ReviewSession) ghi topic_id = null.
--      • Xoá chủ đề v1 không được làm mất lịch sử buổi học cũ.
-- -----------------------------------------------------------------------------
create table if not exists public.study_sessions (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null
                    references auth.users (id) on delete cascade,
  topic_id        uuid
                    references public.topics (id) on delete set null,
  topic_name      text not null default '',
  total_questions integer not null default 0,
  correct_count   integer not null default 0,
  wrong_count     integer not null default 0,
  started_at      timestamptz not null default now(),
  ended_at        timestamptz not null default now(),
  created_at      timestamptz not null default now()
);

create index if not exists study_sessions_user_started_idx
  on public.study_sessions (user_id, started_at desc);

create index if not exists study_sessions_started_idx
  on public.study_sessions (started_at desc);

-- -----------------------------------------------------------------------------
-- 7) user_settings — Cài đặt số thẻ mỗi phiên của học viên (v1)
--    [src/lib/types.ts: UserSettings, src/lib/db.ts, src/lib/constants.ts]
--    cards_per_session = 0 là giá trị đặc biệt "học hết cả chủ đề" nên chỉ
--    kiểm tra >= 0.
-- -----------------------------------------------------------------------------
create table if not exists public.user_settings (
  user_id           uuid primary key
                      references auth.users (id) on delete cascade,
  cards_per_session integer not null default 10
                      check (cards_per_session >= 0),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

drop trigger if exists set_user_settings_updated_at on public.user_settings;
create trigger set_user_settings_updated_at
  before update on public.user_settings
  for each row execute function public.set_updated_at();

