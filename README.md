# Luyện phát âm tiếng Anh

Ứng dụng Next.js bằng tiếng Việt để luyện phát âm theo từng câu. Giao diện gọi các dịch vụ Kokoro (mẫu tiếng Anh), VieNeu-TTS tự host (hướng dẫn tiếng Việt) và máy chủ chấm phát âm qua proxy Next.js. Khóa API không được gửi tới trình duyệt. Nếu máy chủ chưa cấu hình hoặc không khả dụng, ứng dụng dùng Speech Synthesis và nhận dạng tiếng nói của trình duyệt làm phương án dự phòng.

## Chạy local

Yêu cầu Node.js 20+ và pnpm (repo có `pnpm-lock.yaml`):

```bash
pnpm install
cp .env.example .env.local
pnpm dev
```

Mở http://localhost:3000. Không cần cấu hình server ngoài để giao diện chạy, nhưng nghe mẫu và chấm theo âm sẽ yêu cầu dịch vụ tự host. Cần cấp quyền micro qua HTTPS hoặc localhost. Khi thay đổi biến môi trường, khởi động lại dev server.

## Cấu hình server Kokoro + Glosso

Tạo server tương thích với cả `POST /tts` và `POST /score`, triển khai tại HTTPS, rồi đặt:

- `PRONUNCIATION_API_URL`: URL gốc của server, ví dụ `https://speech-api.example.com/api` (không thêm `/tts` hoặc `/score`). Next.js proxy gọi `${PRONUNCIATION_API_URL}/tts` và `${PRONUNCIATION_API_URL}/score`.
- `PRONUNCIATION_API_KEY`: tùy chọn; khi có, proxy gửi header `Authorization: Bearer <key>` tới hai endpoint.

Các biến chỉ được đọc server-side. Không đặt địa chỉ localhost hoặc địa chỉ mạng riêng vào cấu hình deployment public; hãy dùng URL HTTPS có thể truy cập từ server ứng dụng. Có thể trỏ proxy tới gateway tự host gom cả Kokoro và Glosso. App không kèm hoặc tự triển khai server Kokoro/Glosso.

## Contract API

### `POST /tts`

Next.js route `/api/tts` nhận JSON và chuyển tiếp JSON đến server phát âm:

```json
{ "text": "Good morning!", "voice": "af_heart", "speed": 1 }
```

`voice` mặc định là `af_heart` cho Anh Mỹ; dùng `bf_emma` cho Anh Anh. `speed` mặc định `1`; nút nghe chậm và nút luyện từ riêng gửi `0.65` (server có thể hỗ trợ khoảng 0.5–1.5). Server trả bytes audio với content type audio (ví dụ `audio/mpeg` hoặc `audio/wav`). Proxy áp giới hạn 2.000 ký tự và thời gian chờ 45 giây. Nếu không cấu hình hoặc lỗi kết nối, client báo rõ và thử Google US/UK English hoặc giọng phù hợp có sẵn qua `speechSynthesis`.

### `POST /tts-vi` — VieNeu-TTS tự host

Sau mỗi kết quả chấm, app ưu tiên máy chủ VieNeu-TTS tự host phía server để đọc phần hướng dẫn tiếng Việt tự nhiên. Next.js route `/api/tts-vi` chuyển JSON `{ "text": "..." }` tới `${PRONUNCIATION_API_URL}/tts-vi`; dịch vụ trả audio bytes (`audio/*`). Route dùng cùng `PRONUNCIATION_API_KEY` tùy chọn và timeout 45 giây. Khi endpoint chưa cấu hình, không tìm thấy, hoặc lỗi, trình duyệt thử giọng `vi-VN`; nếu không có giọng Việt, hướng dẫn vẫn hiện đầy đủ bằng chữ và UI báo rõ.

### `POST /score`

Client gửi `multipart/form-data` tới `/api/score`; proxy kiểm tra giới hạn rồi chuyển nguyên dạng multipart đến server:

- `audio`: file ghi âm (tối đa 12 MB)
- `text`: câu tiếng Anh kỳ vọng
- `accent`: `en-US` hoặc `en-GB`

Server trả JSON dạng:

```json
{
  "score": 86,
  "transcript": "Good morning",
  "feedback": "Âm cuối trong morning cần rõ hơn.",
  "words": [
    { "word": "morning", "expected": "morning", "heard": "mornin", "status": "near" }
  ],
  "phonemes": [
    { "word": "morning", "expected": "/ŋ/", "heard": "/n/", "status": "near" }
  ]
}
```

`score` là số từ 0–100. Mỗi phần tử `words` gồm `word` hoặc `expected`, `heard`, `status` (`correct`, `near`, `wrong`); `phonemes` dùng `expected`, `heard`, `status` để cung cấp đối chiếu âm vị/IPA thật từ dịch vụ. `feedback` và `transcript` là chuỗi tùy chọn. Không trả về IPA/âm nghe được từ máy chủ thì giao diện không tự bịa các giá trị đó. Route `/api/score` xác thực cấu trúc và chỉ chuyển các đối chiếu hợp lệ.

## Chấm dự phòng và lịch sử

Khi server chấm chưa cấu hình hoặc thất bại, client sử dụng `SpeechRecognition` / `webkitSpeechRecognition` nếu trình duyệt hỗ trợ và so sánh transcript ở mức từ. Đây không phải phân tích âm thanh/âm vị; có thể khác nhau do trình duyệt, giọng địa phương, tiếng ồn và dịch vụ nhận dạng. UI luôn gắn nhãn **“Chấm dự phòng mức từ (chưa chấm từng âm)”**. Trong chế độ đó chỉ đánh dấu từ theo so khớp, không hiển thị IPA hay khẳng định server nghe thấy âm cụ thể. Nếu trình duyệt không hỗ trợ nhận dạng, bản ghi vẫn nghe lại được nhưng không có điểm dự phòng. Lịch sử lần đọc và xếp hạng từ sai được giữ trong phiên hiện tại, không được lưu qua lần tải lại. Ngưỡng gợi ý mặc định là 80; người dùng có thể chọn 70, 80 hoặc 90. Chỉ gợi ý qua câu khi điểm đạt ngưỡng và không còn lỗi đỏ nghiêm trọng. Điểm là ước lượng hỗ trợ luyện tập, không phải điểm thi hay chứng chỉ.

## Giấy phép

- Glosso: rà soát giấy phép AGPL của đúng phiên bản và nghĩa vụ tương ứng trước khi phân phối hoặc cung cấp dịch vụ mạng; bạn tự vận hành dịch vụ Glosso.
- Kokoro: dự án/model Kokoro được phát hành theo Apache-2.0; kiểm tra giấy phép của đúng phiên bản model, mã nguồn và các phụ thuộc trong môi trường tự host.
