"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import {
  getNewCards,
  getSubstitutionFillers,
  getV2Cards,
  getV2Chunks,
  getV2Topic,
  markUnderstood,
  type V2SubstitutionFiller,
  type V2Topic,
} from "@/lib/v2/db";
import { buildKnowledgeAlternatives } from "@/lib/v2/session";
import { useSearchParams } from "next/navigation";
import { REGISTER_LABEL, hasKnowledge } from "@/lib/v2/types";
import type { V2Card, V2Chunk } from "@/lib/v2/types";
import { Screen, Loader, EmptyState } from "@/components/ui/Layout";
import Button from "@/components/ui/Button";
import IconButton from "@/components/ui/IconButton";
import Card from "@/components/ui/Card";
import ProgressBar from "@/components/ui/ProgressBar";
import KnowledgeSheet from "@/components/KnowledgeSheet";
import { ArrowLeft, Eye, Info, Volume2 } from "lucide-react";
import { cancelSpeech, speakText } from "@/lib/utils";

/** Số câu mới mỗi lượt — học dồn quá nhiều thì ôn tập hôm sau vỡ trận */
const NEW_CARDS_PER_ROUND = 8;

export default function V2LearnPage() {
  const { topicId } = useParams<{ topicId: string }>();
  const router = useRouter();
  /**
   * `?xem=1` bật chế độ XEM LẠI: lướt toàn bộ câu của chủ đề, kể cả câu đã
   * học, chỉ đọc và nghe.
   *
   * Cố tình KHÔNG cho "học lại" theo nghĩa xoá tiến độ: bấm reset mỗi lần thấy
   * khó thì lịch FSRS không còn đo được gì. Xem lại thì không đụng tiến độ nên
   * cho thoải mái.
   */
  const searchParams = useSearchParams();
  const reviewOnly = searchParams.get("xem") === "1";

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [topic, setTopic] = useState<V2Topic | null>(null);
  const [cards, setCards] = useState<V2Card[]>([]);
  const [chunksByCard, setChunksByCard] = useState<Record<string, V2Chunk[]>>({});
  /** Cụm thay thế (bài Rèn luyện) — dùng lại làm mục "Thay thế" của nút (i) */
  const [fillers, setFillers] = useState<V2SubstitutionFiller[]>([]);

  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);
  /** Tấm Kiến thức (Cách dùng / Thay thế) của câu đang học */
  const [knowledgeOpen, setKnowledgeOpen] = useState(false);
  const closeKnowledge = useCallback(() => setKnowledgeOpen(false), []);

  useEffect(() => cancelSpeech, []);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) {
        router.replace(
          `/login?redirect=${encodeURIComponent(`/v2/learn/${topicId}`)}`
        );
        return;
      }
      if (cancelled) return;
      setUserId(session.user.id);

      try {
        const [topicRow, newCards] = await Promise.all([
          getV2Topic(topicId).catch(() => null),
          reviewOnly
            ? getV2Cards(topicId)
            : getNewCards(session.user.id, topicId, NEW_CARDS_PER_ROUND),
        ]);
        if (cancelled) return;

        setTopic(topicRow);
        setCards(newCards);

        // Lấy mẩu của cả lượt trong một request thay vì gọi lẻ từng thẻ
        const chunks = await getV2Chunks(newCards.map((c) => c.id)).catch(
          () => [] as V2Chunk[]
        );
        if (cancelled) return;

        const grouped: Record<string, V2Chunk[]> = {};
        for (const ch of chunks) (grouped[ch.card_id] ??= []).push(ch);
        setChunksByCard(grouped);

        // Cụm thay thế chỉ để làm giàu tấm Kiến thức — hỏng thì bỏ qua, không
        // được chặn cả buổi học
        const slotIds = chunks.filter((c) => c.kind === "slot").map((c) => c.id);
        const fillerRows = await getSubstitutionFillers(slotIds).catch(
          () => [] as V2SubstitutionFiller[]
        );
        if (cancelled) return;
        setFillers(fillerRows);
      } catch (err: unknown) {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "Không tải được bài học");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [router, topicId, reviewOnly]);

  const current = cards[index];

  /** Mục "Thay thế" của câu đang học — câu đầy đủ đã thay cụm */
  const alternatives = useMemo(
    () =>
      current
        ? buildKnowledgeAlternatives(chunksByCard[current.id] ?? [], fillers)
        : [],
    [current, chunksByCard, fillers]
  );

  const speak = useCallback((text: string) => {
    speakText(text, "en-US");
  }, []);

  /** Bấm "Đã hiểu" — không chấm điểm, chỉ đưa thẻ vào hàng chờ ôn tập */
  const handleUnderstood = async () => {
    if (!userId || !current || saving) return;

    // Xem lại thì không ghi gì cả — không đụng lịch ôn của câu đã học
    if (reviewOnly) {
      cancelSpeech();
      if (index < cards.length - 1) {
        setIndex((i) => i + 1);
        setRevealed(false);
        setKnowledgeOpen(false);
      } else {
        setDone(true);
      }
      return;
    }

    setSaving(true);
    try {
      await markUnderstood(userId, current.id);
    } catch {
      // Không chặn việc học vì một lần ghi hỏng — người học vẫn đi tiếp được,
      // thẻ chỉ đơn giản chưa vào lịch ôn và sẽ hiện lại ở lượt học mới sau
    } finally {
      setSaving(false);
    }

    cancelSpeech();
    if (index < cards.length - 1) {
      setIndex((i) => i + 1);
      setRevealed(false);
      setKnowledgeOpen(false);
    } else {
      setDone(true);
    }
  };

  if (loading) return <Loader label="Đang chuẩn bị bài học..." />;

  if (error) {
    return (
      <Screen width="narrow" className="py-10">
        <EmptyState
          emoji="😕"
          title="Không tải được bài học"
          hint={error}
          action={
            <Button className="mt-2" onClick={() => router.push("/home")}>
              Quay lại
            </Button>
          }
        />
      </Screen>
    );
  }

  if (cards.length === 0) {
    return (
      <Screen width="narrow" className="py-10">
        <EmptyState
          emoji="✅"
          title="Đã học hết chủ đề này"
          hint="Mọi câu ở đây đều đã vào lịch ôn tập. Bạn có thể xem lại toàn bộ câu mà không ảnh hưởng lịch ôn."
          action={
            <div className="mt-2 flex flex-col gap-3">
              <Button
                onClick={() => router.push(`/v2/learn/${topicId}?xem=1`)}
              >
                Xem lại toàn bộ
              </Button>
              <Button tone="plain" onClick={() => router.push("/home")}>
                Về trang chủ
              </Button>
            </div>
          }
        />
      </Screen>
    );
  }

  if (done) {
    return (
      <Screen width="narrow" className="py-10">
        <EmptyState
          emoji="🎯"
          title={
            reviewOnly
              ? `Đã xem lại ${cards.length} câu`
              : `Đã học ${cards.length} câu mới`
          }
          hint={
            reviewOnly
              ? "Lịch ôn tập không đổi — xem lại không tính là một lượt ôn."
              : "Những câu này sẽ xuất hiện trong phần ôn tập theo lịch giãn cách."
          }
          action={
            <div className="mt-2 flex flex-col gap-3">
              <Button onClick={() => router.push("/v2/review")}>
                Ôn tập ngay
              </Button>
              <Button tone="plain" onClick={() => router.push("/home")}>
                Về trang chủ
              </Button>
            </div>
          }
        />
      </Screen>
    );
  }

  if (!current) return null;

  const chunks = chunksByCard[current.id] ?? [];
  const percent = ((index + 1) / cards.length) * 100;

  return (
    <div className="dotted-bg min-h-dvh pb-32">
      <Screen width="narrow" className="py-4">
        <div className="flex items-center gap-3">
          <IconButton
            icon={<ArrowLeft size={20} strokeWidth={2.5} />}
            label="Quay lại trang chủ"
            onClick={() => router.push("/home")}
          />
          <ProgressBar
            percent={percent}
            tone="grape"
            className="flex-1"
            label={`Câu ${index + 1} trên ${cards.length}`}
          />
          <span className="shrink-0 font-display text-base font-extrabold text-ink-soft tabular-nums">
            {index + 1}/{cards.length}
          </span>
        </div>

        <Card key={current.id} className="anim-pop-in mt-4 p-5">
          <div className="flex items-center gap-2">
            {topic && (
              <p className="font-display text-sm font-bold uppercase tracking-wide text-grape-dark">
                {topic.name}
              </p>
            )}
            {reviewOnly && (
              <span className="rounded-pill bg-sky-soft px-2 py-0.5 text-xs font-bold text-sky-dark">
                Xem lại
              </span>
            )}
          </div>

          {/* Mặt trước: nghĩa tiếng Việt + chức năng. Cố tình chưa hiện câu
              tiếng Anh để người học phải tự nghĩ ra trước khi lật */}
          <p className="mt-2 text-xl font-bold leading-snug text-ink">
            {current.vietnamese_text}
          </p>

          {!revealed ? (
            <Button
              block
              className="mt-6"
              icon={<Eye size={20} strokeWidth={2.5} />}
              onClick={() => setRevealed(true)}
            >
              Xem câu tiếng Anh
            </Button>
          ) : (
            <div className="anim-slide-in mt-5 border-t-2 border-cloud-deep pt-5">
              <div className="flex items-start gap-3">
                <p className="flex-1 font-display text-xl font-extrabold leading-snug text-grape-dark">
                  {current.english_text}
                </p>
                <IconButton
                  icon={<Volume2 size={20} strokeWidth={2.5} />}
                  label="Nghe phát âm"
                  onClick={() => speak(current.english_text)}
                />
                {/* Chỉ hiện sau khi lật: phần Thay thế là câu tiếng Anh, mở
                    trước khi lật là lộ đáp án. Câu chưa soạn kiến thức thì
                    ẩn hẳn, khỏi mở ra một tấm trống. */}
                {hasKnowledge(current, alternatives.length) && (
                  <IconButton
                    icon={<Info size={20} strokeWidth={2.5} />}
                    label="Xem cách dùng và câu thay thế"
                    tone="grape"
                    onClick={() => setKnowledgeOpen(true)}
                  />
                )}
              </div>

              {/* Tô màu phân đoạn khung/chỗ thay được — tiếp xúc thụ động với
                  cấu trúc câu trước khi phải tự ghép lại ở bước ôn tập */}
              {chunks.length > 0 && (
                <div className="mt-4">
                  <p className="text-sm font-bold text-ink-soft">
                    Cấu trúc câu
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {chunks.map((ch) => (
                      <span
                        key={ch.id}
                        className={`rounded-pill border-2 px-3 py-1.5 font-display text-sm font-bold ${
                          ch.kind === "slot"
                            ? "border-dashed border-sun bg-sun-soft text-sun-dark"
                            : "border-cloud-deep bg-cloud text-ink-soft"
                        }`}
                      >
                        {ch.text}
                      </span>
                    ))}
                  </div>
                  {/* Chỉ BÁO HIỆU là câu này có khuôn dùng lại được, không dạy
                      cả bảng biến thể ở đây: người học đang gặp câu lần đầu,
                      nhồi thêm ba biến thể là quá tải và làm loãng chính câu
                      gốc. Phần khai triển để dành cho bài Rèn luyện, vài ngày
                      sau — vừa nhẹ đầu vừa được giãn cách. */}
                  <p className="mt-2 text-xs text-ink-faint">
                    Viền nét đứt là phần đổi được. Bạn sẽ luyện đổi phần này ở{" "}
                    <strong className="text-ink-soft">Rèn luyện</strong>.
                  </p>
                </div>
              )}

              {/* Mức trang trọng là thứ quyết định câu dùng được với ai —
                  chỗ người học sai nhiều nhất, nên hiện thẳng chứ không giấu */}
              <div className="mt-4">
                <span className="rounded-pill bg-sky-soft px-3 py-1 text-sm font-bold text-sky-dark">
                  {REGISTER_LABEL[current.register]}
                </span>
              </div>
            </div>
          )}
        </Card>
      </Screen>

      <KnowledgeSheet
        card={current}
        alternatives={alternatives}
        open={knowledgeOpen}
        onClose={closeKnowledge}
        onSpeak={speak}
      />

      {revealed && (
        <div className="anim-pop-in fixed inset-x-0 bottom-0 z-40 border-t-2 border-cloud-deep bg-white pb-[max(1rem,var(--safe-bottom))] pt-4">
          <Screen width="narrow">
            <Button
              block
              tone="leaf"
              loading={saving}
              onClick={handleUnderstood}
            >
              {reviewOnly
                ? index < cards.length - 1
                  ? "Câu tiếp"
                  : "Xong"
                : index < cards.length - 1
                  ? "Đã hiểu — câu tiếp"
                  : "Đã hiểu — xong"}
            </Button>
          </Screen>
        </div>
      )}
    </div>
  );
}
