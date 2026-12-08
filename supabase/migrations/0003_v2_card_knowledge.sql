-- =============================================================================
-- 0003_v2_card_knowledge.sql — Kiến thức kèm câu mẫu: Cách dùng
-- =============================================================================
-- Chạy SAU 0000 → 0001 → 0002. Idempotent (ADD COLUMN IF NOT EXISTS), chạy lại
-- an toàn. RLS của v2_cards đã có ở 0002 và áp cho cả cột mới, không cần sửa.
--
-- PHẢI chạy trên Supabase TRƯỚC khi deploy code mới: form admin và bản nhập
-- hàng loạt ghi thẳng cột này, thiếu cột thì lưu câu sẽ lỗi.
--
--   usage_note — "Cách dùng": khi nào nói câu này, với ai, lưu ý gì. Văn bản
--                tự do, giữ xuống dòng. Mặc định chuỗi rỗng (không null) để
--                code khỏi xử lý hai trạng thái "chưa có"; câu cũ tự nhận ''.
--
-- Phần "Thay thế" của tấm Kiến thức KHÔNG có cột riêng: dùng lại cụm thay thế
-- đã có ở v2_substitution_fillers (bài Rèn luyện), để người soạn chỉ nhập một
-- lần cho cả hai chỗ.
-- =============================================================================

alter table public.v2_cards
  add column if not exists usage_note text not null default '';
