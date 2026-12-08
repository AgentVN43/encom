"use client";

import { Volume2 } from "lucide-react";
import BottomSheet from "@/components/ui/BottomSheet";
import IconButton from "@/components/ui/IconButton";
import type { V2Card } from "@/lib/v2/types";
import type { KnowledgeAlternative } from "@/lib/v2/session";

/**
 * Tấm "Kiến thức" của một câu mẫu: Cách dùng + Thay thế.
 *
 * "Thay thế" không có dữ liệu riêng — dựng từ cụm thay thế của bài Rèn luyện
 * (`buildKnowledgeAlternatives`), mỗi cụm thành một câu đầy đủ.
 *
 * Là nội dung PHỤ người học tự mở khi cần (nút (i)), nên đi bằng BottomSheet
 * chứ không bày thẳng lên thẻ: lần đầu gặp câu, nhồi thêm vài câu khác là quá
 * tải và làm loãng chính câu đang học.
 */
export default function KnowledgeSheet({
  card,
  alternatives,
  open,
  onClose,
  onSpeak,
}: {
  card: Pick<V2Card, "english_text" | "usage_note">;
  alternatives: KnowledgeAlternative[];
  open: boolean;
  onClose: () => void;
  onSpeak: (text: string) => void;
}) {
  const usage = (card.usage_note ?? "").trim();

  return (
    <BottomSheet open={open} title="Kiến thức" onClose={onClose}>
      <p className="font-display text-base font-extrabold leading-snug text-grape-dark">
        {card.english_text}
      </p>

      {usage && (
        <section className="mt-5">
          <h3 className="text-sm font-bold uppercase tracking-wide text-ink-soft">
            Cách dùng
          </h3>
          {/* Giữ xuống dòng như người soạn viết */}
          <p className="mt-2 whitespace-pre-line text-base leading-relaxed text-ink">
            {usage}
          </p>
        </section>
      )}

      {alternatives.length > 0 && (
        <section className="mt-5">
          <h3 className="text-sm font-bold uppercase tracking-wide text-ink-soft">
            Thay thế
          </h3>
          <p className="mt-1 text-xs text-ink-faint">
            Giữ khung câu, đổi phần viền nét đứt
          </p>
          <ul className="mt-2 space-y-2">
            {alternatives.map((alt, i) => (
              <li
                key={i}
                className="flex items-center gap-3 rounded-card border-2 border-cloud-deep bg-cloud px-4 py-2"
              >
                <div className="min-w-0 flex-1">
                  <p className="font-display text-base font-bold text-ink">
                    <Highlighted sentence={alt.sentence} part={alt.filler_text} />
                  </p>
                  {alt.filler_vi && (
                    <p className="mt-0.5 text-sm text-ink-soft">
                      <span className="font-bold">{alt.filler_text}</span> ={" "}
                      {alt.filler_vi}
                    </p>
                  )}
                </div>
                <IconButton
                  icon={<Volume2 size={18} strokeWidth={2.5} />}
                  label={`Nghe: ${alt.sentence}`}
                  onClick={() => onSpeak(alt.sentence)}
                />
              </li>
            ))}
          </ul>
        </section>
      )}
    </BottomSheet>
  );
}

/** Tô phần cụm vừa thay trong câu — cùng kiểu viền nét đứt như ở thẻ học */
function Highlighted({ sentence, part }: { sentence: string; part: string }) {
  const at = sentence.indexOf(part);
  if (!part || at === -1) return <>{sentence}</>;
  return (
    <>
      {sentence.slice(0, at)}
      <span className="rounded-blob border-2 border-dashed border-sun bg-sun-soft px-1 text-sun-dark">
        {part}
      </span>
      {sentence.slice(at + part.length)}
    </>
  );
}
