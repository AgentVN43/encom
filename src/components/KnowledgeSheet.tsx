"use client";

import { Volume2 } from "lucide-react";
import BottomSheet from "@/components/ui/BottomSheet";
import IconButton from "@/components/ui/IconButton";
import { splitAlternatives, type V2Card } from "@/lib/v2/types";

/**
 * Tấm "Kiến thức" của một câu mẫu: Cách dùng + Thay thế.
 *
 * Là nội dung PHỤ người học tự mở khi cần (nút (i)), nên đi bằng BottomSheet
 * chứ không bày thẳng lên thẻ: lần đầu gặp câu, nhồi thêm vài câu khác là quá
 * tải và làm loãng chính câu đang học.
 */
export default function KnowledgeSheet({
  card,
  open,
  onClose,
  onSpeak,
}: {
  card: Pick<V2Card, "english_text" | "usage_note" | "alternatives">;
  open: boolean;
  onClose: () => void;
  onSpeak: (text: string) => void;
}) {
  const usage = (card.usage_note ?? "").trim();
  const alternatives = splitAlternatives(card.alternatives);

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
            Cách nói khác cùng ý
          </p>
          <ul className="mt-2 space-y-2">
            {alternatives.map((alt, i) => (
              <li
                key={i}
                className="flex items-center gap-3 rounded-card border-2 border-cloud-deep bg-cloud px-4 py-2"
              >
                <span className="flex-1 font-display text-base font-bold text-ink">
                  {alt}
                </span>
                <IconButton
                  icon={<Volume2 size={18} strokeWidth={2.5} />}
                  label={`Nghe: ${alt}`}
                  onClick={() => onSpeak(alt)}
                />
              </li>
            ))}
          </ul>
        </section>
      )}
    </BottomSheet>
  );
}
