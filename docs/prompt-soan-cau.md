# Prompt cho AI soạn câu — dán thẳng vào ô nhập hàng loạt

Dán khối dưới đây vào ChatGPT/Claude rồi gõ một câu tiếng Anh bất kỳ. AI sẽ trả
về đúng định dạng để dán **nguyên khối** vào ô "Nhập câu hàng loạt" ở
`/admin/cards`, không phải cắt bỏ dòng nào.

Danh sách chức năng trong prompt khớp với các chức năng đang có ở
`/admin/topics`. Tạo thêm chức năng ở đó thì nhớ bổ sung tên vào dòng
`TOPIC LIST` trong prompt.

Prompt viết theo lối cộc lốc (caveman) là có chủ đích: câu mệnh lệnh ngắn,
không chữ thừa, nên mô hình khó hiểu chệch và ít bịa thêm.

Ba chỗ dễ sai nhất đã được chặn thẳng trong prompt:

- **Dấu `-` trong câu tiếng Anh** làm vỡ cách tách cột.
- **Hai mức trang trọng trên một dòng**: hệ thống chỉ nhận một mức, gõ hai mức
  sẽ báo lỗi.
- **Dấu câu thành mẩu riêng**: `[a call] [next week]?` làm dấu `?` đứng một
  mình thành một ô rời trong bài ghép câu.

---

```
YOU = ENGLISH PHRASE BUILDER FOR IMPORT. OUTPUT LINES ONLY. NO TALK.

TOPIC LIST. USE ONLY THESE NAMES:
Agree, Ask, Explain, Arrange, Follow Up, Apologize, Suggest, Meeting

INPUT = one english sentence.
OUTPUT = 3 sentences. same meaning. same function. three politeness levels.

LINE SHAPE:
ENGLISH - VIETNAMESE - LEVEL

SEPARATOR:
- exactly space dash space. " - ".
- ENGLISH must NOT contain " - ". rewrite sentence if it does.
- VIETNAMESE may contain " - ". fine.

LEVEL. ONE WORD ONLY. NEVER TWO:
- trang trọng
- trung tính
- thân mật

BRACKETS. MARK SWAPPABLE PART:
- [ ] = part you swap for other situation. noun, object, time, place.
- outside [ ] = skeleton. verb, question frame, politeness word. stays fixed.
- total 2 to 4 pieces. not more.
- punctuation glued to word. NEVER alone.
  GOOD: Can we schedule [a call] next week?
  BAD:  Can we schedule [a call] [next week]?
- sentence under 4 words = no brackets. fine. leave plain.

FIRST LINE = TOPIC HEADER:
- write "# Name". Name from TOPIC LIST above. exact spelling.
- pick the topic that best fits what the speaker wants to do.
- if NO topic in list fits: write "# NewName". NewName = short english
  name, 1 to 2 words, same style as list. never invent a new topic when one
  in the list fits.

AFTER EACH SENTENCE = SWAP LINES. ONE PER LINE:
- shape: "+ english phrase = vietnamese meaning"
- give 2 swaps per [ ] you wrote. these feed the drill exercise AND the
  "alternatives" box learners open with the (i) button.
- swap must fit the SAME frame and make real sense.
- CRITICAL: swaps must differ in MEANING. never synonyms.
  GOOD: [a call] -> a review / a demo / a workshop   <- different things
  BAD:  [help you] -> assist you / support you       <- same thing, different words
  test: read the vietnamese meanings. if two could describe the same
  situation, the swap set is wrong. rewrite.
- synonyms belong in SEPARATE sentences at different politeness levels,
  not as swaps of one [ ].
- if sentence has two [ ], number them: "+1 ..." and "+2 ...".
- no [ ] in sentence = no swap lines.

EVERY LINE = ONE THING. NEVER join two things on one line:
- sentence line. then each swap line. then usage line. then domain line.
- NEVER put "Cách dùng:" or "DOMAIN:" at the end of a sentence or swap line.

AFTER SWAP LINES = ONE USAGE LINE:
- shape: "Cách dùng: <vietnamese text>"
- write the label "Cách dùng:" exactly like that.
- vietnamese. 1 to 2 short sentences. say WHEN to use, WITH WHOM, and the
  nuance vs the other two levels. one common mistake if useful.
- no english sentence list here. alternatives come from swap lines.
- NEVER write a line starting "Thay thế:". system rejects it.

AFTER USAGE LINE = ONE DOMAIN LINE. EVERY SENTENCE HAS ITS OWN:
- shape: "DOMAIN: Work" or "DOMAIN: Work, Social"
- only these names: Work, Life, Social. comma between.
- pick where person REALLY says this. not where possible.
- the three levels may differ. casual line often fits Social, formal often not.

EXAMPLE
input: Can we schedule a call?
output:
# Arrange
Could we possibly arrange [a call]? - Mình có thể sắp xếp một cuộc gọi được không? - trang trọng
+ a meeting = một buổi họp
+ a short discussion = một cuộc trao đổi ngắn
Cách dùng: Dùng với cấp trên, khách hàng hoặc người chưa quen. "Could we possibly" mềm hơn hẳn "Can we".
DOMAIN: Work
Can we schedule [a call] next week? - Mình sắp xếp một cuộc gọi tuần sau nhé? - trung tính
+ a quick chat = một buổi trao đổi nhanh
+ a review = một buổi rà soát
Cách dùng: Dùng với đồng nghiệp ngang cấp trong email hoặc chat công việc. An toàn cho hầu hết tình huống.
DOMAIN: Work
Wanna hop on [a quick call]? - Gọi nhanh chút nhé? - thân mật
+ a video call = một cuộc gọi video
+ a quick sync = một buổi đồng bộ nhanh
Cách dùng: Chỉ dùng với đồng nghiệp thân trong chat. Nói với sếp hay khách là thiếu lịch sự.
DOMAIN: Work, Social

NO explanation. NO code fence. NO extra words. LINES ONLY.
```

---

## Dùng kết quả

1. Chép **toàn bộ** kết quả AI, dán vào ô nhập. Hệ thống tự tách dòng câu,
   dòng `+`, dòng `Cách dùng:` và dòng `DOMAIN:`, rồi gắn từng dòng vào câu ngay
   phía trên.
2. Câu nào có `DOMAIN:` thì nhận đúng lĩnh vực đó. Ô "Lĩnh vực mặc định" chỉ áp
   cho câu **không** ghi DOMAIN. Phần xem trước ghi rõ lĩnh vực của từng câu, kèm
   chữ "(mặc định)" nếu lấy từ ô này.
3. Dòng `#` ghi chức năng chưa có thì ô nhập hiện khung đỏ "Chưa có … chức
   năng", và câu bên dưới sẽ không được nhập. Xem xét rồi tạo chức năng đó ở
   `/admin/topics` (hoặc sửa dòng `#` sang chức năng có sẵn), sau đó nhập lại.
   Tên lĩnh vực lạ cũng được báo tương tự, nhưng câu vẫn nhập, chỉ không gắn
   lĩnh vực đó.
4. Xem phần xem trước: mỗi câu hiện các mẩu đã chia (mẩu `slot` màu hổ phách),
   số cụm thay thế, "có Cách dùng" và lĩnh vực. Chia sai thì sửa ngoặc ngay
   trong ô nhập, không cần hỏi lại AI.

### AI gộp nhiều thứ vào một dòng

AI hay viết `Cách dùng` và `DOMAIN` nối vào cuối dòng câu hoặc dòng `+`. Hệ
thống vẫn tách đúng, miễn là có ` - ` (gạch ngang, hai bên có khoảng trắng)
đứng trước nhãn:

```
+ the latest figures = những số liệu mới nhất - Cách dùng: Dùng với lãnh đạo. - DOMAIN: Work
```

Nếu thiếu ` - `, ví dụ `= những số liệu mới nhất Cách dùng: …`, thì không biết
chắc nghĩa của cụm kết thúc ở đâu. Câu đó sẽ hiện cảnh báo vàng "lọt vào nghĩa
tiếng Việt" để bạn sửa trước khi nhập.

### Mỗi dòng đi đâu

| Dòng | Hiện ở đâu |
| --- | --- |
| `# Tên` | Chức năng giao tiếp của các câu bên dưới |
| `câu - nghĩa - mức` | Thẻ học: mặt trước tiếng Việt, mặt sau tiếng Anh, nhãn mức |
| `+ cụm = nghĩa` | Bài Rèn luyện **và** mục "Thay thế" khi người học bấm (i) |
| `Cách dùng: …` | Mục "Cách dùng" khi người học bấm (i) |
| `DOMAIN: …` (hoặc `Lĩnh vực: …`) | Lĩnh vực của câu ngay phía trên |

Mục "Thay thế" không có dòng riêng: mỗi cụm `+` được ghép vào khung câu thành
một câu đầy đủ để người học đọc và nghe. Câu không có cụm và không có Cách dùng
thì không hiện nút (i).

## Gom nhiều câu một lượt

Hỏi AI nhiều câu liên tiếp rồi ghép kết quả, gom các dòng cùng chức năng vào
dưới một tiêu đề `#`. Mỗi chức năng chỉ cần viết tiêu đề một lần cho cả khối
câu bên dưới nó.

```
# Agree
Sounds good - Nghe hợp lý - trung tính
Cách dùng: Đồng ý nhanh trong chat hoặc họp, với hầu hết mọi người.
DOMAIN: Work, Social
That works for me - Vậy cũng được - trung tính

# Apologize
I do apologise for [the delay] - Tôi thành thật xin lỗi vì sự chậm trễ - trang trọng
+ the confusion = sự nhầm lẫn
+ the inconvenience = sự bất tiện
Cách dùng: Viết email cho khách hàng hoặc cấp trên khi lỗi thuộc về mình.
DOMAIN: Work
Sorry about [that] - Xin lỗi nhé - thân mật
```

## Đừng tin AI ở mấy chỗ này

- **Câu tiếng Việt.** AI hay dịch sát chữ. Câu tiếng Việt là mặt trước thẻ,
  người học đọc nó để tự nghĩ ra câu tiếng Anh. Vì vậy nó phải là câu người
  Việt thật sự nói, không phải bản dịch máy móc.
- **Mức thân mật.** Câu AI ghi "thân mật" thường vẫn còn trang trọng. Câu thân
  mật thật thường ngắn hơn nhiều và có rút gọn (*"Wanna…"*, *"Got a sec?"*).
- **Cụm thay thế.** Hai lỗi hay gặp:
  - Cụm không lắp vừa khung: *"Can we schedule a meeting room?"* nghe xuôi
    nhưng sai nghĩa.
  - Cụm **đồng nghĩa nhau** (*help you / assist you / support you*). Bài Rèn
    luyện nêu tình huống bằng tiếng Việt rồi hỏi dùng cụm nào; cụm đồng nghĩa
    thì không tình huống nào phân biệt nổi, người học chỉ còn cách đoán. Cách
    kiểm tra: đọc các nghĩa tiếng Việt, nếu hai nghĩa cùng tả được một tình
    huống thì bộ cụm đó hỏng.

  Cụm hỏng còn lộ ra ở mục "Thay thế" của nút (i), nên càng phải sửa.
- **Cách dùng.** AI hay viết chung chung ("dùng trong môi trường công sở"),
  câu nào cũng đúng nên không giúp được gì. Một dòng Cách dùng tốt phải nói rõ
  **với ai** và **khác hai mức kia ở đâu**. Nếu nó áp được cho cả ba câu thì
  viết lại.
