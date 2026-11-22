import { describe, expect, it, vi } from "vitest";

// `selectDrillSlots` là hàm thuần, nhưng import db.ts kéo theo supabase.ts gọi
// createClient — văng khi không có URL. Giả lập để chỉ nạp phần logic cần test.
vi.mock("../supabase", () => ({ supabase: {} }));

import {
  selectDrillSlots,
  type DrillFillerRow,
  type LearnedCard,
} from "./db";

/**
 * Dựng một dòng cụm thay thế thô như Supabase trả về (đã nhúng v2_chunks).
 * Mặc định có `filler_vi` để không vô tình bị loại vì thiếu nghĩa.
 */
function fillerRow(
  slotChunkId: string,
  cardId: string,
  overrides: Partial<DrillFillerRow> = {}
): DrillFillerRow {
  return {
    id: `${slotChunkId}-${Math.random()}`,
    slot_chunk_id: slotChunkId,
    filler_text: "a chat",
    filler_vi: "trao đổi",
    position: 0,
    created_at: "2026-01-01T00:00:00.000Z",
    v2_chunks: { id: slotChunkId, card_id: cardId },
    ...overrides,
  };
}

/** Một slot đủ điều kiện cần ÍT NHẤT hai cụm đã dịch */
function twoFillers(slotChunkId: string, cardId: string): DrillFillerRow[] {
  return [
    fillerRow(slotChunkId, cardId, { filler_vi: "trao đổi" }),
    fillerRow(slotChunkId, cardId, { filler_vi: "rà soát" }),
  ];
}

describe("selectDrillSlots", () => {
  it("chỉ lấy slot của câu người học ĐÃ HỌC (có trong danh sách learned)", () => {
    const rows = [
      ...twoFillers("slot-A", "card-learned"),
      ...twoFillers("slot-B", "card-unlearned"),
    ];
    const learned: LearnedCard[] = [
      { card_id: "card-learned", last_review: "2026-02-01T00:00:00.000Z" },
    ];

    const slots = selectDrillSlots(rows, learned);
    expect(slots.map((s) => s.card_id)).toEqual(["card-learned"]);
  });

  it("câu chưa học thì không ra đề dù có đủ cụm", () => {
    const rows = twoFillers("slot-A", "card-x");
    expect(selectDrillSlots(rows, [])).toEqual([]);
  });

  it("bỏ slot có dưới hai cụm", () => {
    const rows = [fillerRow("slot-A", "card-1", { filler_vi: "trao đổi" })];
    const learned: LearnedCard[] = [{ card_id: "card-1", last_review: null }];
    expect(selectDrillSlots(rows, learned)).toEqual([]);
  });

  it("bỏ cụm chưa dịch (filler_vi rỗng) — nếu còn dưới hai cụm thì loại cả slot", () => {
    const rows = [
      fillerRow("slot-A", "card-1", { filler_vi: "trao đổi" }),
      fillerRow("slot-A", "card-1", { filler_vi: "   " }),
    ];
    const learned: LearnedCard[] = [{ card_id: "card-1", last_review: null }];
    expect(selectDrillSlots(rows, learned)).toEqual([]);
  });

  it("giữ slot khi vẫn còn đủ hai cụm đã dịch sau khi lọc cụm rỗng", () => {
    const rows = [
      fillerRow("slot-A", "card-1", { filler_vi: "trao đổi" }),
      fillerRow("slot-A", "card-1", { filler_vi: "" }),
      fillerRow("slot-A", "card-1", { filler_vi: "rà soát" }),
    ];
    const learned: LearnedCard[] = [{ card_id: "card-1", last_review: null }];
    const slots = selectDrillSlots(rows, learned);
    expect(slots).toHaveLength(1);
    expect(slots[0].fillers).toHaveLength(2);
  });

  it("ưu tiên câu có last_review CŨ hơn lên trước", () => {
    const rows = [
      ...twoFillers("slot-new", "card-new"),
      ...twoFillers("slot-old", "card-old"),
    ];
    const learned: LearnedCard[] = [
      { card_id: "card-new", last_review: "2026-03-01T00:00:00.000Z" },
      { card_id: "card-old", last_review: "2026-01-01T00:00:00.000Z" },
    ];
    const slots = selectDrillSlots(rows, learned);
    expect(slots.map((s) => s.card_id)).toEqual(["card-old", "card-new"]);
  });

  it("câu chưa từng ôn (last_review null) coi là cũ nhất, xếp trước", () => {
    const rows = [
      ...twoFillers("slot-reviewed", "card-reviewed"),
      ...twoFillers("slot-never", "card-never"),
    ];
    const learned: LearnedCard[] = [
      { card_id: "card-reviewed", last_review: "2026-01-01T00:00:00.000Z" },
      { card_id: "card-never", last_review: null },
    ];
    const slots = selectDrillSlots(rows, learned);
    expect(slots.map((s) => s.card_id)).toEqual(["card-never", "card-reviewed"]);
  });
});
