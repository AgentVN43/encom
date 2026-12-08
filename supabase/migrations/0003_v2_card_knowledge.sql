-- =============================================================================
-- 0003_v2_card_knowledge.sql — Kiến thức kèm câu mẫu: Cách dùng + Thay thế
-- =============================================================================
-- Chạy SAU 0000 → 0001 → 0002. Idempotent (ADD COLUMN IF NOT EXISTS), chạy lại
-- an toàn. RLS của v2_cards đã có ở 0002 và áp cho cả cột mới, không cần sửa.
--
-- PHẢI chạy trên Supabase TRƯỚC khi deploy code mới: form admin và bản nhập
-- hàng loạt ghi thẳng hai cột này, thiếu cột thì lưu câu sẽ lỗi.
--
--   usage_note   — "Cách dùng": khi nào nói câu này, với ai, lưu ý gì. Văn bản
--                  tự do, giữ xuống dòng.
--   alternatives — "Thay thế": các cách nói khác cùng ý, MỖI DÒNG MỘT CÂU.
--                  Lưu text thay vì text[] để form và bản nhập chỉ cần nối/tách
--                  theo dòng, và để cột cũ của Supabase không phải đổi kiểu.
--
-- Cả hai mặc định chuỗi rỗng (không null) để code khỏi phải xử lý hai trạng
-- thái "chưa có". Câu cũ tự nhận '' nên không cần backfill.
-- =============================================================================

alter table public.v2_cards
  add column if not exists usage_note   text not null default '',
  add column if not exists alternatives text not null default '';
