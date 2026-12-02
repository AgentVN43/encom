-- =============================================================================
-- 0002_rls_and_auth.sql — Trigger Auth, Helper Admin & RLS cho toàn bộ 17 bảng
-- =============================================================================
-- Chạy file này SAU KHI đã chạy:
--   1. 0000_v1_baseline.sql
--   2. 0001_v2_baseline.sql
--
-- Toàn bộ lệnh đều idempotent (CREATE OR REPLACE / DROP ... IF EXISTS),
-- có thể chạy lại an toàn nếu cần đồng bộ policy.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1) Trigger tự động tạo hồ sơ trong public.profiles khi user mới đăng ký
-- -----------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Luôn ép role = 'user' tại server, tuyệt đối không tin raw_user_meta_data->>'role'
  insert into public.profiles (id, email, role, display_name)
  values (
    new.id,
    coalesce(new.email, ''),
    'user',
    nullif(trim(coalesce(new.raw_user_meta_data ->> 'display_name', '')), '')
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- -----------------------------------------------------------------------------
-- 2) Helper kiểm tra quyền admin (SECURITY DEFINER để tránh đệ quy RLS trên profiles)
-- -----------------------------------------------------------------------------
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and role = 'admin'
  );
$$;

revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to anon, authenticated;

-- -----------------------------------------------------------------------------
-- 3) Chốt chặn tầng DB chống leo quyền trên public.profiles
--    Chặn mọi nỗ lực đổi cột role từ client thường; chỉ cho phép khi:
--      • Chạy từ SQL Editor / service_role (auth.uid() IS NULL), HOẶC
--      • Người gọi hiện tại đã là admin (public.is_admin() = true).
-- -----------------------------------------------------------------------------
create or replace function public.prevent_profile_role_escalation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.role is distinct from old.role then
    if auth.uid() is not null and not public.is_admin() then
      raise exception 'Không có quyền thay đổi vai trò tài khoản'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_prevent_profile_role_escalation on public.profiles;
create trigger trg_prevent_profile_role_escalation
  before update on public.profiles
  for each row execute function public.prevent_profile_role_escalation();

-- -----------------------------------------------------------------------------
-- 4) Bật Row Level Security (RLS) cho TOÀN BỘ 17 bảng (7 v1/dùng chung + 10 v2)
-- -----------------------------------------------------------------------------
alter table public.profiles                enable row level security;
alter table public.categories              enable row level security;
alter table public.topics                  enable row level security;
alter table public.cards                   enable row level security;
alter table public.progress                enable row level security;
alter table public.study_sessions          enable row level security;
alter table public.user_settings           enable row level security;

alter table public.v2_categories           enable row level security;
alter table public.v2_topics               enable row level security;
alter table public.v2_cards                enable row level security;
alter table public.v2_card_categories      enable row level security;
alter table public.v2_chunks               enable row level security;
alter table public.v2_substitution_fillers enable row level security;
alter table public.v2_adjacency_pairs      enable row level security;
alter table public.v2_user_settings        enable row level security;
alter table public.v2_progress             enable row level security;
alter table public.v2_practice_attempts    enable row level security;

-- =============================================================================
-- 5) Policies cho bảng profiles
-- =============================================================================
drop policy if exists "profiles_select_own_or_admin" on public.profiles;
create policy "profiles_select_own_or_admin"
  on public.profiles
  for select
  to authenticated
  using (id = auth.uid() or public.is_admin());

-- User thường chỉ được sửa thông tin cá nhân (vd display_name) và KHÔNG được đổi role
drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
  on public.profiles
  for update
  to authenticated
  using (id = auth.uid())
  with check (id = auth.uid() and role = 'user');

-- Admin được phép cập nhật hồ sơ (kể cả phân quyền nếu cần)
drop policy if exists "profiles_update_admin" on public.profiles;
create policy "profiles_update_admin"
  on public.profiles
  for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- =============================================================================
-- 6) Policies cho bảng NỘI DUNG CHUNG — Danh mục hiển thị trên /home
--    Ghi chú: Trang chủ (/home) cho phép khách chưa đăng nhập xem danh sách
--    chủ đề trước khi bấm "Vào học" (AppShell.tsx & home/page.tsx), nên mở
--    SELECT cho cả anon và authenticated. Nếu muốn khóa kín chỉ cho user đã
--    đăng nhập, đổi `to anon, authenticated` thành `to authenticated`.
--    INSERT / UPDATE / DELETE chỉ dành cho admin.
-- =============================================================================

-- categories (v1)
drop policy if exists "categories_select" on public.categories;
create policy "categories_select"
  on public.categories for select to anon, authenticated using (true);
drop policy if exists "categories_admin_insert" on public.categories;
create policy "categories_admin_insert"
  on public.categories for insert to authenticated with check (public.is_admin());
drop policy if exists "categories_admin_update" on public.categories;
create policy "categories_admin_update"
  on public.categories for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists "categories_admin_delete" on public.categories;
create policy "categories_admin_delete"
  on public.categories for delete to authenticated using (public.is_admin());

-- topics (v1)
drop policy if exists "topics_select" on public.topics;
create policy "topics_select"
  on public.topics for select to anon, authenticated using (true);
drop policy if exists "topics_admin_insert" on public.topics;
create policy "topics_admin_insert"
  on public.topics for insert to authenticated with check (public.is_admin());
drop policy if exists "topics_admin_update" on public.topics;
create policy "topics_admin_update"
  on public.topics for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists "topics_admin_delete" on public.topics;
create policy "topics_admin_delete"
  on public.topics for delete to authenticated using (public.is_admin());

-- cards (v1)
drop policy if exists "cards_select" on public.cards;
create policy "cards_select"
  on public.cards for select to anon, authenticated using (true);
drop policy if exists "cards_admin_insert" on public.cards;
create policy "cards_admin_insert"
  on public.cards for insert to authenticated with check (public.is_admin());
drop policy if exists "cards_admin_update" on public.cards;
create policy "cards_admin_update"
  on public.cards for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists "cards_admin_delete" on public.cards;
create policy "cards_admin_delete"
  on public.cards for delete to authenticated using (public.is_admin());

-- v2_categories
drop policy if exists "v2_categories_select" on public.v2_categories;
create policy "v2_categories_select"
  on public.v2_categories for select to anon, authenticated using (true);
drop policy if exists "v2_categories_admin_insert" on public.v2_categories;
create policy "v2_categories_admin_insert"
  on public.v2_categories for insert to authenticated with check (public.is_admin());
drop policy if exists "v2_categories_admin_update" on public.v2_categories;
create policy "v2_categories_admin_update"
  on public.v2_categories for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists "v2_categories_admin_delete" on public.v2_categories;
create policy "v2_categories_admin_delete"
  on public.v2_categories for delete to authenticated using (public.is_admin());

-- v2_topics
drop policy if exists "v2_topics_select" on public.v2_topics;
create policy "v2_topics_select"
  on public.v2_topics for select to anon, authenticated using (true);
drop policy if exists "v2_topics_admin_insert" on public.v2_topics;
create policy "v2_topics_admin_insert"
  on public.v2_topics for insert to authenticated with check (public.is_admin());
drop policy if exists "v2_topics_admin_update" on public.v2_topics;
create policy "v2_topics_admin_update"
  on public.v2_topics for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists "v2_topics_admin_delete" on public.v2_topics;
create policy "v2_topics_admin_delete"
  on public.v2_topics for delete to authenticated using (public.is_admin());

-- v2_cards
drop policy if exists "v2_cards_select" on public.v2_cards;
create policy "v2_cards_select"
  on public.v2_cards for select to anon, authenticated using (true);
drop policy if exists "v2_cards_admin_insert" on public.v2_cards;
create policy "v2_cards_admin_insert"
  on public.v2_cards for insert to authenticated with check (public.is_admin());
drop policy if exists "v2_cards_admin_update" on public.v2_cards;
create policy "v2_cards_admin_update"
  on public.v2_cards for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists "v2_cards_admin_delete" on public.v2_cards;
create policy "v2_cards_admin_delete"
  on public.v2_cards for delete to authenticated using (public.is_admin());

-- v2_card_categories
drop policy if exists "v2_card_categories_select" on public.v2_card_categories;
create policy "v2_card_categories_select"
  on public.v2_card_categories for select to anon, authenticated using (true);
drop policy if exists "v2_card_categories_admin_insert" on public.v2_card_categories;
create policy "v2_card_categories_admin_insert"
  on public.v2_card_categories for insert to authenticated with check (public.is_admin());
drop policy if exists "v2_card_categories_admin_update" on public.v2_card_categories;
create policy "v2_card_categories_admin_update"
  on public.v2_card_categories for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists "v2_card_categories_admin_delete" on public.v2_card_categories;
create policy "v2_card_categories_admin_delete"
  on public.v2_card_categories for delete to authenticated using (public.is_admin());

-- =============================================================================
-- 7) Policies cho bảng NỘI DUNG HỌC CHUYÊN SÂU (chỉ đọc khi đã đăng nhập)
-- =============================================================================

-- v2_chunks
drop policy if exists "v2_chunks_select" on public.v2_chunks;
create policy "v2_chunks_select"
  on public.v2_chunks for select to authenticated using (true);
drop policy if exists "v2_chunks_admin_insert" on public.v2_chunks;
create policy "v2_chunks_admin_insert"
  on public.v2_chunks for insert to authenticated with check (public.is_admin());
drop policy if exists "v2_chunks_admin_update" on public.v2_chunks;
create policy "v2_chunks_admin_update"
  on public.v2_chunks for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists "v2_chunks_admin_delete" on public.v2_chunks;
create policy "v2_chunks_admin_delete"
  on public.v2_chunks for delete to authenticated using (public.is_admin());

-- v2_substitution_fillers
drop policy if exists "v2_substitution_fillers_select" on public.v2_substitution_fillers;
create policy "v2_substitution_fillers_select"
  on public.v2_substitution_fillers for select to authenticated using (true);
drop policy if exists "v2_substitution_fillers_admin_insert" on public.v2_substitution_fillers;
create policy "v2_substitution_fillers_admin_insert"
  on public.v2_substitution_fillers for insert to authenticated with check (public.is_admin());
drop policy if exists "v2_substitution_fillers_admin_update" on public.v2_substitution_fillers;
create policy "v2_substitution_fillers_admin_update"
  on public.v2_substitution_fillers for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists "v2_substitution_fillers_admin_delete" on public.v2_substitution_fillers;
create policy "v2_substitution_fillers_admin_delete"
  on public.v2_substitution_fillers for delete to authenticated using (public.is_admin());

-- v2_adjacency_pairs
drop policy if exists "v2_adjacency_pairs_select" on public.v2_adjacency_pairs;
create policy "v2_adjacency_pairs_select"
  on public.v2_adjacency_pairs for select to authenticated using (true);
drop policy if exists "v2_adjacency_pairs_admin_insert" on public.v2_adjacency_pairs;
create policy "v2_adjacency_pairs_admin_insert"
  on public.v2_adjacency_pairs for insert to authenticated with check (public.is_admin());
drop policy if exists "v2_adjacency_pairs_admin_update" on public.v2_adjacency_pairs;
create policy "v2_adjacency_pairs_admin_update"
  on public.v2_adjacency_pairs for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists "v2_adjacency_pairs_admin_delete" on public.v2_adjacency_pairs;
create policy "v2_adjacency_pairs_admin_delete"
  on public.v2_adjacency_pairs for delete to authenticated using (public.is_admin());

-- =============================================================================
-- 8) Policies cho bảng DỮ LIỆU RIÊNG CỦA HỌC VIÊN
--    • Học viên chỉ đọc/ghi bản ghi có user_id = auth.uid().
--    • Admin được SELECT để phục vụ màn hình Theo dõi học viên (/admin/students).
-- =============================================================================

-- progress (v1)
drop policy if exists "progress_select_own_or_admin" on public.progress;
create policy "progress_select_own_or_admin"
  on public.progress for select to authenticated
  using (user_id = auth.uid() or public.is_admin());
drop policy if exists "progress_insert_own" on public.progress;
create policy "progress_insert_own"
  on public.progress for insert to authenticated
  with check (user_id = auth.uid());
drop policy if exists "progress_update_own" on public.progress;
create policy "progress_update_own"
  on public.progress for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "progress_delete_own" on public.progress;
create policy "progress_delete_own"
  on public.progress for delete to authenticated
  using (user_id = auth.uid());

-- study_sessions (dùng chung v1 & v2)
drop policy if exists "study_sessions_select_own_or_admin" on public.study_sessions;
create policy "study_sessions_select_own_or_admin"
  on public.study_sessions for select to authenticated
  using (user_id = auth.uid() or public.is_admin());
drop policy if exists "study_sessions_insert_own" on public.study_sessions;
create policy "study_sessions_insert_own"
  on public.study_sessions for insert to authenticated
  with check (user_id = auth.uid());
drop policy if exists "study_sessions_update_own" on public.study_sessions;
create policy "study_sessions_update_own"
  on public.study_sessions for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "study_sessions_delete_own" on public.study_sessions;
create policy "study_sessions_delete_own"
  on public.study_sessions for delete to authenticated
  using (user_id = auth.uid());

-- user_settings (v1)
drop policy if exists "user_settings_select_own_or_admin" on public.user_settings;
create policy "user_settings_select_own_or_admin"
  on public.user_settings for select to authenticated
  using (user_id = auth.uid() or public.is_admin());
drop policy if exists "user_settings_insert_own" on public.user_settings;
create policy "user_settings_insert_own"
  on public.user_settings for insert to authenticated
  with check (user_id = auth.uid());
drop policy if exists "user_settings_update_own" on public.user_settings;
create policy "user_settings_update_own"
  on public.user_settings for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "user_settings_delete_own" on public.user_settings;
create policy "user_settings_delete_own"
  on public.user_settings for delete to authenticated
  using (user_id = auth.uid());

-- v2_user_settings
drop policy if exists "v2_user_settings_select_own_or_admin" on public.v2_user_settings;
create policy "v2_user_settings_select_own_or_admin"
  on public.v2_user_settings for select to authenticated
  using (user_id = auth.uid() or public.is_admin());
drop policy if exists "v2_user_settings_insert_own" on public.v2_user_settings;
create policy "v2_user_settings_insert_own"
  on public.v2_user_settings for insert to authenticated
  with check (user_id = auth.uid());
drop policy if exists "v2_user_settings_update_own" on public.v2_user_settings;
create policy "v2_user_settings_update_own"
  on public.v2_user_settings for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "v2_user_settings_delete_own" on public.v2_user_settings;
create policy "v2_user_settings_delete_own"
  on public.v2_user_settings for delete to authenticated
  using (user_id = auth.uid());

-- v2_progress
drop policy if exists "v2_progress_select_own_or_admin" on public.v2_progress;
create policy "v2_progress_select_own_or_admin"
  on public.v2_progress for select to authenticated
  using (user_id = auth.uid() or public.is_admin());
drop policy if exists "v2_progress_insert_own" on public.v2_progress;
create policy "v2_progress_insert_own"
  on public.v2_progress for insert to authenticated
  with check (user_id = auth.uid());
drop policy if exists "v2_progress_update_own" on public.v2_progress;
create policy "v2_progress_update_own"
  on public.v2_progress for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "v2_progress_delete_own" on public.v2_progress;
create policy "v2_progress_delete_own"
  on public.v2_progress for delete to authenticated
  using (user_id = auth.uid());

-- v2_practice_attempts
drop policy if exists "v2_practice_attempts_select_own_or_admin" on public.v2_practice_attempts;
create policy "v2_practice_attempts_select_own_or_admin"
  on public.v2_practice_attempts for select to authenticated
  using (user_id = auth.uid() or public.is_admin());
drop policy if exists "v2_practice_attempts_insert_own" on public.v2_practice_attempts;
create policy "v2_practice_attempts_insert_own"
  on public.v2_practice_attempts for insert to authenticated
  with check (user_id = auth.uid());
drop policy if exists "v2_practice_attempts_update_own" on public.v2_practice_attempts;
create policy "v2_practice_attempts_update_own"
  on public.v2_practice_attempts for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "v2_practice_attempts_delete_own" on public.v2_practice_attempts;
create policy "v2_practice_attempts_delete_own"
  on public.v2_practice_attempts for delete to authenticated
  using (user_id = auth.uid());

-- =============================================================================
-- 9) PHONG QUYỀN ADMIN CHO TÀI KHOẢN ĐẦU TIÊN (chạy tay trong Supabase SQL Editor)
-- =============================================================================
-- Sau khi đăng ký tài khoản đầu tiên qua trang /login (hoặc tạo user trong
-- Supabase Dashboard > Authentication > Users), chạy 1 trong 2 lệnh dưới đây
-- trong SQL Editor rồi đăng xuất / đăng nhập lại:
--
--   -- Trường hợp tạo user bằng email thật trong Supabase Auth:
--   update public.profiles
--   set role = 'admin'
--   where email = 'admin@example.com';
--
--   -- Trường hợp đăng ký bằng số điện thoại trên trang /login (VD: 0901234567):
--   update public.profiles
--   set role = 'admin'
--   where email = '0901234567@funnylearn.local';
-- =============================================================================

