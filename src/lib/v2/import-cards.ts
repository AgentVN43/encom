import { chunksToSentence, parseChunks, type DraftChunk } from "./session";
import type { V2Register } from "./types";
import type { DraftFiller, V2CardWithChunks } from "./db";

/**
 * Nhập hàng loạt câu cho v2.
 *
 * Giữ đúng dấu phân cách của v1 (`\s+-\s+`) để admin không phải nhớ hai cú
 * pháp: gạch ngang có khoảng trắng hai bên, không cắt nhầm từ ghép
 * ("T-shirt") hay link.
 *
 *   # Xin lỗi                          ← đổi chủ đề cho các dòng bên dưới
 *   Sorry, [my bad]! - Xin lỗi nhé! - thân mật
 *   + my mistake = lỗi của mình       ← cụm thay thế cho câu ngay phía trên
 *   Cách dùng: Dùng với người quen     ← kiến thức cho câu ngay phía trên
 *   DOMAIN: Work, Social               ← lĩnh vực cho câu ngay phía trên
 *   └── tiếng Anh, ngoặc vuông  └── tiếng Việt  └── mức trang trọng
 *                                                 (không bắt buộc)
 *
 * Phần "Thay thế" của tấm Kiến thức chính là các dòng '+' — không có cú pháp
 * riêng, soạn một lần dùng cho cả bài Rèn luyện lẫn nút (i).
 *
 * Nhãn (Cách dùng / DOMAIN) đứng riêng một dòng HAY nối vào cuối dòng câu /
 * dòng '+' bằng ' - ' đều được — xem `splitInlineLabels`. AI rất hay gộp hết
 * vào một dòng; trước đây phần gộp bị nuốt lặng lẽ vào nghĩa tiếng Việt.
 *
 * Chủ đề đi bằng DÒNG TIÊU ĐỀ chứ không thêm cột: dòng nhập đã có ba cột mà
 * hai cột cuối đều tuỳ chọn và nhận diện bằng nội dung — thêm cột nữa thì
 * không ai nhớ nổi thứ tự, và chỉ cần câu tiếng Việt trùng tên chủ đề là tách
 * sai. Tiêu đề bắt đầu bằng '#' thì dứt khoát, không phải đoán.
 *
 * Lĩnh vực (Work/Life/Social) ghi theo từng câu bằng nhãn DOMAIN; câu không
 * ghi thì nhận lĩnh vực mặc định chọn cho cả loạt ở khu admin.
 */
const SEPARATOR = /\s+-\s+/;

/**
 * Dòng cụm thay thế: dấu cộng, rồi số thứ tự chỗ trống (bỏ trống = chỗ đầu),
 * rồi `tiếng Anh = nghĩa tiếng Việt`.
 *
 *   + a quick chat = một buổi trao đổi nhanh      → chỗ trống thứ nhất
 *   +2 a solid idea = một ý tưởng chắc chắn       → chỗ trống thứ hai
 *
 * Dùng dấu `=` chứ không dùng lại ` - `: dòng câu đã lấy ` - ` làm dấu tách
 * cột, mà nghĩa tiếng Việt của cụm cũng có thể chứa gạch ngang.
 */
const FILLER_LINE = /^\+\s*(\d*)\s*(.*)$/;

/**
 * Dòng kiến thức: nhãn rồi dấu hai chấm, dấu `>` đầu dòng tuỳ chọn.
 *
 *   Cách dùng: Dùng khi nhắc lịch với đồng nghiệp ngang cấp
 *   > Cách dùng: dòng thứ hai nối tiếp
 *
 * Nhận diện bằng NHÃN chứ không bằng ký hiệu riêng như `+`: người soạn gõ đúng
 * chữ đang thấy trên form nên không phải nhớ thêm cú pháp. Câu tiếng Anh không
 * bao giờ mở đầu bằng "Cách dùng:" nên không có chỗ nhầm với dòng câu.
 */
const KNOWLEDGE_LINE = /^>?\s*([^:：]{2,20})\s*[:：]\s*(.*)$/;

/**
 * `misplaced` là nhãn "Thay thế" — KHÔNG phải một trường: phần Thay thế lấy từ
 * dòng '+'. Vẫn nhận diện để báo cách gõ đúng, thay vì để nó rơi xuống thành
 * một dòng câu rồi báo "Thiếu câu tiếng Việt" khó hiểu.
 */
type KnowledgeField = "usage_note" | "domain" | "misplaced";

/** Nhãn chấp nhận được, cả có dấu, không dấu lẫn tiếng Anh */
const KNOWLEDGE_LABELS: Record<string, KnowledgeField> = {
  "cách dùng": "usage_note",
  "cach dung": "usage_note",
  usage: "usage_note",
  domain: "domain",
  domains: "domain",
  "lĩnh vực": "domain",
  "linh vuc": "domain",
  "thay thế": "misplaced",
  "thay the": "misplaced",
  alternative: "misplaced",
  alternatives: "misplaced",
};

/** Mức mặc định khi dòng nhập không ghi — phần lớn câu là trung tính */
const DEFAULT_REGISTER: V2Register = "neutral";

/** Tên mức trang trọng chấp nhận được, cả tiếng Anh lẫn tiếng Việt */
const REGISTER_ALIASES: Record<string, V2Register> = {
  formal: "formal",
  "trang trọng": "formal",
  "trang trong": "formal",
  neutral: "neutral",
  "trung tính": "neutral",
  "trung tinh": "neutral",
  informal: "informal",
  "thân mật": "informal",
  "than mat": "informal",
  casual: "informal",
};

/** Chủ đề đã có trong DB, để đối chiếu tên trong dòng tiêu đề */
export interface ImportTopic {
  id: string;
  name: string;
}

export interface ParsedV2Row {
  /** Số dòng trong ô nhập, tính từ 1 — để báo lỗi cho đúng chỗ */
  line: number;
  raw: string;
  /** Dòng tiêu đề '#' — không phải câu, chỉ đổi chủ đề cho phần bên dưới */
  isHeader?: boolean;
  /** Dòng cụm '+' — không phải câu, chỉ bổ sung cho câu phía trên */
  isFiller?: boolean;
  /** Dòng kiến thức (Cách dùng / Thay thế) — bổ sung cho câu phía trên */
  isKnowledge?: boolean;
  /**
   * Cụm thay thế cho từng chỗ trống, khoá theo VỊ TRÍ chỗ trống
   * (`fillers[0]` là cụm cho chỗ trống đầu tiên của câu).
   */
  fillers: DraftFiller[][];
  /** Chủ đề nhận được từ tiêu đề gần nhất phía trên, hoặc chủ đề mặc định */
  topic_id: string;
  vietnamese_text: string;
  /** Câu hoàn chỉnh, đã bỏ ngoặc vuông */
  english_text: string;
  chunks: DraftChunk[];
  register: V2Register;
  /** Kiến thức "Cách dùng" — nhiều dòng thì nối bằng xuống dòng */
  usage_note: string;
  /**
   * Lĩnh vực ghi riêng cho câu này (nhãn DOMAIN). `undefined` = câu không ghi,
   * khi nhập sẽ nhận lĩnh vực mặc định của cả loạt.
   */
  category_ids?: string[];
  /** Dòng không dùng được, kèm lý do */
  error?: string;
  /** Dòng vẫn nhập được nhưng có chỗ đáng ngờ */
  warning?: string;
}

export interface ParseV2Result {
  rows: ParsedV2Row[];
  valid: ParsedV2Row[];
  invalid: ParsedV2Row[];
  /**
   * Tên chức năng ở dòng '#' mà DB chưa có. Gom riêng để admin thấy ngay cần
   * tạo bổ sung chức năng nào, thay vì dò từng dòng lỗi.
   */
  unknownTopics: string[];
  /** Tên lĩnh vực ở nhãn DOMAIN mà DB chưa có — câu vẫn nhập, chỉ thiếu nhãn đó */
  unknownCategories: string[];
}

export const IMPORT_PLACEHOLDER =
  "# Đề nghị\n" +
  "Could you possibly spare [a moment]? - Anh/chị cho em xin một phút được không? - trang trọng\n" +
  "Can we schedule [a call] next week? - Mình sắp xếp một cuộc gọi tuần sau nhé? - trung tính\n" +
  "\n" +
  "# Xin lỗi\n" +
  "Sorry, [my bad]! - Xin lỗi nhé! - thân mật\n" +
  "+ my mistake = lỗi của mình\n" +
  "+ my fault = tại mình\n" +
  "Cách dùng: Lỗi nhỏ, với người quen. Lỗi lớn hoặc với cấp trên thì dùng câu trang trọng hơn.\n" +
  "DOMAIN: Work, Social";

export const IMPORT_HINT =
  "Mỗi dòng một câu: câu tiếng Anh - câu tiếng Việt - mức trang trọng " +
  "(không bắt buộc, mặc định trung tính). Dòng '# Tên chủ đề' đổi chủ đề cho " +
  "các dòng bên dưới. Đặt trong [ ] phần đổi được, rồi thêm dòng " +
  "'+ cụm tiếng Anh = nghĩa' — dùng cho bài Rèn luyện và phần Thay thế ở " +
  "nút (i). Thêm 'Cách dùng: ...' và 'DOMAIN: Work, Social' dưới câu (dòng " +
  "riêng hoặc nối cuối dòng bằng ' - ').";

/**
 * Cột cuối có phải mức trang trọng không.
 *
 * Phải nhận diện bằng NỘI DUNG chứ không bằng vị trí: câu tiếng Việt có thể
 * chứa " - " nên số cột không cố định. Chỉ khi cột cuối đúng là một tên mức
 * hợp lệ thì mới tách ra — nếu không, nó là một phần của câu tiếng Việt.
 */
function readRegister(part: string): V2Register | null {
  return REGISTER_ALIASES[part.trim().toLowerCase()] ?? null;
}

/**
 * Cột cuối có phải một DANH SÁCH mức trang trọng không.
 *
 * Cần riêng hàm này vì mức là đơn trị: gõ "trung tính, thân mật" thì
 * `readRegister` trả null, và nếu không bắt lại thì cả cụm đó bị nối vào câu
 * tiếng Việt — người soạn tưởng đã gắn mức, thực ra vừa nhét rác vào câu mà
 * không có cảnh báo nào.
 */
function looksLikeRegisterList(part: string): boolean {
  const items = part
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return items.length > 1 && items.every((i) => readRegister(i) !== null);
}

function parseLine(raw: string, line: number): ParsedV2Row {
  const parts = raw.split(SEPARATOR).map((p) => p.trim());
  const englishLine = parts[0] ?? "";
  const rest = parts.slice(1);

  // Thử đọc cột cuối thành mức trang trọng; không phải thì trả lại cho câu
  // tiếng Việt. Chỉ xét khi còn ít nhất hai cột, để dòng hai cột không bị
  // hiểu nhầm câu tiếng Việt thành mức.
  let register: V2Register = DEFAULT_REGISTER;
  let registerError: string | undefined;
  if (rest.length > 1) {
    const last = rest[rest.length - 1];
    const maybe = readRegister(last);
    if (maybe) {
      register = maybe;
      rest.pop();
    } else if (looksLikeRegisterList(last)) {
      // Bỏ cụm đó ra khỏi câu tiếng Việt luôn, để phần xem trước hiện đúng
      // câu người soạn định viết chứ không kèm đuôi rác
      rest.pop();
      registerError =
        "Mức trang trọng chỉ chọn MỘT. Câu dùng được ở nhiều mức thì tách thành nhiều dòng, mỗi dòng một mức";
    }
  }

  const vietnamese_text = rest.join(" - ").trim();
  const chunks = parseChunks(englishLine);
  const english_text = chunksToSentence(chunks);

  let error: string | undefined;
  let warning: string | undefined;

  if (!englishLine) {
    error = "Thiếu câu tiếng Anh";
  } else if (!vietnamese_text) {
    error = "Thiếu câu tiếng Việt (dùng dấu ' - ' để ngăn cách)";
  } else if (chunks.length === 0) {
    // Gõ đúng "[]" hoặc chỉ toàn ngoặc rỗng
    error = "Câu tiếng Anh rỗng sau khi bỏ ngoặc";
  } else if (registerError) {
    error = registerError;
  } else {
    const opens = (englishLine.match(/\[/g) ?? []).length;
    const closes = (englishLine.match(/\]/g) ?? []).length;
    if (opens !== closes) {
      warning = "Ngoặc vuông không khớp — kiểm tra lại cách chia mẩu";
    } else if (chunks.length === 1) {
      // Vẫn ra được bài, chỉ là dạng dễ hơn: khay có mẩu nhiễu nên người học
      // CHỌN đúng câu thay vì XẾP lại thứ tự. Câu ngắn như "Sounds good" thì
      // để vậy là hợp lý, không cần cố chia.
      warning =
        "Câu chưa chia mẩu — người học sẽ chọn đúng câu thay vì xếp thứ tự (dễ hơn). Dùng [ ] để tách phần đổi được nếu câu đủ dài";
    }
  }

  return {
    line,
    raw,
    topic_id: "",
    vietnamese_text,
    english_text,
    chunks,
    register,
    usage_note: "",
    fillers: [],
    error,
    warning,
  };
}

/** Dòng chỉ dẫn (#, + hoặc kiến thức) bị hỏng — giữ lại để báo đúng số dòng */
function directiveError(
  line: number,
  raw: string,
  error: string,
  kind: "header" | "filler" | "knowledge"
): ParsedV2Row {
  return {
    line,
    raw,
    isHeader: kind === "header",
    isFiller: kind === "filler",
    isKnowledge: kind === "knowledge",
    topic_id: "",
    vietnamese_text: "",
    english_text: "",
    chunks: [],
    register: DEFAULT_REGISTER,
    usage_note: "",
    fillers: [],
    error,
  };
}

/** Câu gần nhất phía trên, bỏ qua các dòng chỉ dẫn */
function lastSentence(rows: ParsedV2Row[]): ParsedV2Row | undefined {
  return [...rows]
    .reverse()
    .find((r) => !r.isHeader && !r.isFiller && !r.isKnowledge);
}

/** Nhãn đầu dòng có phải một trường kiến thức không */
function readKnowledgeLabel(label: string): KnowledgeField | null {
  return KNOWLEDGE_LABELS[label.trim().toLowerCase()] ?? null;
}

interface InlineLabel {
  field: KnowledgeField;
  value: string;
}

/**
 * Tách các đoạn có nhãn (Cách dùng / DOMAIN / Thay thế) ra khỏi một dòng.
 *
 *   "+ x = nghĩa - Cách dùng: abc - DOMAIN: Work"
 *     → base "+ x = nghĩa", labels [usage_note "abc", domain "Work"]
 *   "Cách dùng: abc"  → base "", labels [usage_note "abc"]
 *
 * Cắt theo ' - ' rồi tìm đoạn ĐẦU TIÊN mở đầu bằng một nhãn đã biết; mọi thứ
 * từ đó trở đi là nhãn. Đoạn không nhãn đứng sau một nhãn thuộc về nhãn đó
 * (Cách dùng có thể chứa ' - '). Nhãn lạ ("Note:", "Lưu ý:") không tính, nên
 * câu có dấu hai chấm vẫn nguyên vẹn.
 */
function splitInlineLabels(line: string): { base: string; labels: InlineLabel[] } {
  const parts = line.split(SEPARATOR);
  const labelOf = (part: string): InlineLabel | null => {
    const m = KNOWLEDGE_LINE.exec(part.trim());
    const field = m ? readKnowledgeLabel(m[1]) : null;
    return m && field ? { field, value: (m[2] ?? "").trim() } : null;
  };

  const first = parts.findIndex((p) => labelOf(p) !== null);
  if (first === -1) return { base: line, labels: [] };

  const labels: InlineLabel[] = [];
  for (const part of parts.slice(first)) {
    const label = labelOf(part);
    if (label) labels.push(label);
    else labels[labels.length - 1].value += ` - ${part.trim()}`;
  }
  return { base: parts.slice(0, first).join(" - ").trim(), labels };
}

/** Thêm cảnh báo mà không đè cảnh báo đã có */
function addWarning(row: ParsedV2Row, msg: string) {
  row.warning = row.warning ? `${row.warning}. ${msg}` : msg;
}

/**
 * Gắn một nhãn vào câu. Trả về lý do hỏng (để báo đúng dòng), hoặc null.
 *
 * Lĩnh vực lạ KHÔNG chặn câu: câu vẫn học được, chỉ thiếu nhãn đó — chặn cả
 * câu vì một chữ gõ sai là quá tay. Thay vào đó gom tên lạ để báo riêng.
 */
function applyLabel(
  target: ParsedV2Row | undefined,
  label: InlineLabel,
  categories: ImportTopic[],
  unknownCategories: string[]
): string | null {
  if (label.field === "misplaced") {
    return "Thay thế không có dòng riêng — viết thành dòng cụm '+ cụm tiếng Anh = nghĩa' ngay dưới câu (cần [ ] quanh phần đổi được)";
  }
  if (!target) return "Cách dùng / DOMAIN phải nằm dưới (hoặc cùng dòng với) một câu";
  if (target.error) return "Câu phía trên đang lỗi nên chưa gắn được Cách dùng / DOMAIN";

  const text = label.value.trim();
  if (label.field === "usage_note") {
    if (!text) return "'Cách dùng:' đang trống";
    // Nhiều dòng "Cách dùng" thì nối lại, giữ xuống dòng như người soạn viết
    target.usage_note = target.usage_note ? `${target.usage_note}\n${text}` : text;
    return null;
  }

  const names = text
    .split(/[,/|;]/)
    .map((n) => n.trim())
    .filter(Boolean);
  if (names.length === 0) return "'DOMAIN:' đang trống";

  const ids = new Set(target.category_ids ?? []);
  const missing: string[] = [];
  for (const name of names) {
    const found = categories.find(
      (c) => c.name.trim().toLowerCase() === name.toLowerCase()
    );
    if (found) ids.add(found.id);
    else missing.push(name);
  }
  // Ghi cả khi rỗng: câu đã ghi DOMAIN thì không lấy lĩnh vực mặc định nữa,
  // kể cả khi mọi tên đều lạ — lấy mặc định là gắn bừa thứ người soạn không chọn
  target.category_ids = [...ids];
  for (const name of missing) {
    if (!unknownCategories.some((n) => n.toLowerCase() === name.toLowerCase())) {
      unknownCategories.push(name);
    }
    addWarning(target, `Lĩnh vực "${name}" chưa có nên bị bỏ qua`);
  }
  return null;
}

/**
 * Nhãn còn sót lại trong chữ — dấu hiệu người soạn quên ' - ' trước nhãn, nên
 * nó bị hiểu là một phần câu/nghĩa. Chỉ cảnh báo, không tự cắt: không có dấu
 * phân cách thì không biết chắc ranh giới ở đâu.
 */
const STRAY_LABEL = /(^|\s)(cách dùng|cach dung|usage|domain|lĩnh vực|linh vuc|thay thế|thay the)\s*[:：]/i;

/**
 * Tách `tiếng Anh = nghĩa tiếng Việt`.
 *
 * Trả về chuỗi lỗi thay vì ném ngoại lệ: cả hai chỗ gọi đều cần lý do hỏng để
 * hiện cho người soạn, không phải để dừng luồng.
 */
function splitFiller(body: string): DraftFiller | string {
  const eq = body.indexOf("=");
  if (eq === -1) return "Thiếu dấu '=' giữa cụm tiếng Anh và nghĩa tiếng Việt";
  const filler_text = body.slice(0, eq).trim();
  const filler_vi = body.slice(eq + 1).trim();
  if (!filler_text) return "Thiếu cụm tiếng Anh";
  // Không có nghĩa thì bài Rèn luyện không nêu được tình huống để hỏi
  if (!filler_vi) return "Thiếu nghĩa tiếng Việt của cụm";
  return { filler_text, filler_vi };
}

export interface ParsedFillerBlock {
  fillers: DraftFiller[];
  errors: { line: number; raw: string; error: string }[];
}

/**
 * Đọc một khối cụm dán vào ô sửa thẻ.
 *
 * Chấp nhận cả dạng có dấu `+` đầu dòng: kết quả AI trả về mang sẵn dấu đó,
 * bắt người soạn xoá tay từng dòng là việc thừa.
 *
 * `slotNumber` (đếm từ 1) để bắt lỗi dán nhầm ô: dán `+2 ...` vào ô của chỗ
 * trống thứ nhất mà im lặng bỏ qua số 2 thì cụm vào sai chỗ, sau rất khó lần.
 */
export function parseFillerBlock(
  text: string,
  slotNumber: number
): ParsedFillerBlock {
  const fillers: DraftFiller[] = [];
  const errors: ParsedFillerBlock["errors"] = [];

  text.split(/\r?\n/).forEach((raw, i) => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    const line = i + 1;

    let body = trimmed;
    const prefixed = FILLER_LINE.exec(trimmed);
    if (prefixed) {
      const num = prefixed[1] ? Number(prefixed[1]) : slotNumber;
      if (num !== slotNumber) {
        errors.push({
          line,
          raw: trimmed,
          error: `Dòng này ghi chỗ trống số ${num}, không phải số ${slotNumber}`,
        });
        return;
      }
      body = prefixed[2] ?? "";
    }

    const parsed = splitFiller(body);
    if (typeof parsed === "string") {
      errors.push({ line, raw: trimmed, error: parsed });
      return;
    }
    fillers.push(parsed);
  });

  return { fillers, errors };
}

/**
 * Đọc một dòng `+` và gắn cụm vào câu ngay phía trên.
 *
 * Trả về mảng rỗng khi thành công — dòng cụm không phải một thẻ nên không sinh
 * dòng nào; chỉ khi hỏng mới trả về một dòng lỗi để báo đúng số dòng.
 */
function readFillerLine(
  match: RegExpExecArray,
  raw: string,
  line: number,
  rows: ParsedV2Row[]
): ParsedV2Row[] {
  const fail = (msg: string) => [directiveError(line, raw, msg, "filler")];

  const target = lastSentence(rows);
  if (!target) {
    return fail("Dòng cụm phải nằm ngay dưới một câu");
  }
  if (target.error) {
    return fail("Câu phía trên đang lỗi nên chưa gắn được cụm");
  }

  const slots = target.chunks.filter((c) => c.kind === "slot");
  if (slots.length === 0) {
    return fail(
      "Câu phía trên không có chỗ trống nào — đặt [ ] quanh phần đổi được trước"
    );
  }

  // Số thứ tự bỏ trống nghĩa là chỗ trống đầu tiên, tiện cho câu chỉ có một chỗ
  const slotIndex = match[1] ? Number(match[1]) - 1 : 0;
  if (slotIndex < 0 || slotIndex >= slots.length) {
    return fail(
      `Câu phía trên chỉ có ${slots.length} chỗ trống, không có chỗ số ${slotIndex + 1}`
    );
  }

  const parsed = splitFiller(match[2] ?? "");
  if (typeof parsed === "string") return fail(parsed);
  const { filler_text, filler_vi } = parsed;

  while (target.fillers.length <= slotIndex) target.fillers.push([]);
  target.fillers[slotIndex].push({ filler_text, filler_vi });
  return [];
}

/**
 * Tách văn bản dán vào thành danh sách thẻ.
 *
 * Bỏ qua dòng trống. Dòng lỗi được giữ lại kèm lý do để admin sửa.
 *
 * `defaultTopicId` áp cho các dòng đứng TRƯỚC tiêu đề đầu tiên — dán một loạt
 * cùng chức năng thì không cần gõ tiêu đề nào cả.
 */
export function parseV2ImportText(
  text: string,
  topics: ImportTopic[] = [],
  defaultTopicId = "",
  /** Lĩnh vực đang có, để đối chiếu tên ở nhãn DOMAIN */
  categories: ImportTopic[] = []
): ParseV2Result {
  const rows: ParsedV2Row[] = [];
  const unknownTopics: string[] = [];
  const unknownCategories: string[] = [];
  let currentTopicId = defaultTopicId;

  text.split(/\r?\n/).forEach((raw, i) => {
    const original = raw.trim();
    if (!original) return; // dòng trống không tính là lỗi
    const line = i + 1;

    const { base, labels } = splitInlineLabels(original);
    // Phần còn lại sau khi bóc nhãn — xử lý như dòng bình thường
    const trimmed = base;

    /** Gắn nhãn vào `target`; nhãn hỏng thành MỘT dòng lỗi mang số dòng này */
    const attach = (target: ParsedV2Row | undefined) => {
      const errors = labels
        .map((l) => applyLabel(target, l, categories, unknownCategories))
        .filter((e): e is string => e !== null);
      if (errors.length > 0) {
        rows.push(directiveError(line, original, errors.join(". "), "knowledge"));
      }
    };

    // Cả dòng chỉ toàn nhãn: gắn vào câu gần nhất phía trên
    if (!trimmed) {
      attach(lastSentence(rows));
      return;
    }

    const header = /^#\s*(.*)$/.exec(trimmed);
    if (header) {
      const name = header[1].trim();
      const found = topics.find(
        (t) => t.name.trim().toLowerCase() === name.toLowerCase()
      );
      if (!name) {
        // Đặt rỗng chứ không giữ chủ đề cũ: tiêu đề hỏng mà vẫn đổ tiếp vào
        // chủ đề trước đó là âm thầm gán sai chức năng cho cả khối bên dưới
        currentTopicId = "";
        rows.push(
          directiveError(
            line,
            trimmed,
            "Dòng tiêu đề thiếu tên chủ đề",
            "header"
          )
        );
      } else if (!found) {
        currentTopicId = "";
        if (
          !unknownTopics.some((n) => n.toLowerCase() === name.toLowerCase())
        ) {
          unknownTopics.push(name);
        }
        rows.push(
          directiveError(
            line,
            trimmed,
            `Chức năng "${name}" chưa có — tạo bổ sung ở trang Chức năng giao tiếp rồi nhập lại`,
            "header"
          )
        );
      } else {
        currentTopicId = found.id;
      }
      if (labels.length > 0) {
        rows.push(
          directiveError(
            line,
            original,
            "Cách dùng / DOMAIN không đặt trên dòng tiêu đề '#' — đặt dưới từng câu",
            "knowledge"
          )
        );
      }
      return;
    }

    const filler = FILLER_LINE.exec(trimmed);
    if (filler) {
      rows.push(...readFillerLine(filler, original, line, rows));
      attach(lastSentence(rows));
      return;
    }

    const row = parseLine(trimmed, line);
    row.topic_id = currentTopicId;

    // Gõ trần tên chủ đề làm dòng phân cách là phản xạ rất tự nhiên. Báo
    // "Thiếu câu tiếng Việt" ở đây thì đúng về mặt máy nhưng vô dụng với
    // người — đoán ra ý định rồi chỉ thẳng cách sửa.
    if (row.error) {
      const asTopic = topics.find(
        (t) => t.name.trim().toLowerCase() === trimmed.toLowerCase()
      );
      if (asTopic) {
        row.error = `Có phải bạn muốn đổi chủ đề? Thêm dấu # ở đầu: "# ${asTopic.name}"`;
      }
    }

    if (!row.error && !row.topic_id) {
      row.error =
        "Chưa rõ chủ đề — thêm dòng '# Tên chủ đề' phía trên, hoặc chọn chủ đề mặc định";
    }
    row.raw = original;
    rows.push(row);
    // Câu lỗi thì đã có dòng báo lỗi rồi, khỏi báo thêm cho nhãn nối đuôi
    if (!row.error) attach(row);
  });

  // Lưới an toàn: nhãn lọt vào chữ vì thiếu ' - ' đứng trước
  for (const row of rows) {
    if (row.error || row.isHeader || row.isFiller || row.isKnowledge) continue;
    const texts = [row.vietnamese_text, ...row.fillers.flat().map((f) => f.filler_vi)];
    if (texts.some((t) => STRAY_LABEL.test(t))) {
      addWarning(
        row,
        "Có chữ 'Cách dùng:' / 'DOMAIN:' lọt vào nghĩa tiếng Việt — thêm ' - ' trước nhãn hoặc đưa xuống dòng riêng"
      );
    }
  }

  return {
    rows,
    // Dòng chỉ dẫn (#, + và kiến thức) không phải câu nên không tính vào số sẽ nhập
    valid: rows.filter(
      (r) => !r.error && !r.isHeader && !r.isFiller && !r.isKnowledge
    ),
    invalid: rows.filter((r) => r.error),
    unknownTopics,
    unknownCategories,
  };
}

/**
 * Chuyển một dòng đã phân tích thành đầu vào ghi DB cho `createV2CardsWithChunks`.
 *
 * Tách thành hàm thuần (không phụ thuộc React/DB) để test được và để CHỖ GỌI
 * không tự chọn cột — trước đây `handleImport` map tay và quên `fillers`, khiến
 * mọi cụm thay thế người soạn gõ bị rơi mất lặng lẽ (RED-149). Gói ở một chỗ
 * thì chỉ cần đúng một lần.
 */
export function mapParsedRowToCardInput(row: ParsedV2Row): V2CardWithChunks {
  return {
    vietnamese_text: row.vietnamese_text,
    english_text: row.english_text,
    register: row.register,
    usage_note: row.usage_note,
    category_ids: row.category_ids,
    chunks: row.chunks,
    fillers: row.fillers,
  };
}
