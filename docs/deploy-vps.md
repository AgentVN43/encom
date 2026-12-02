# Hướng dẫn dựng Supabase DB mới & Deploy EnCom lên VPS

Tài liệu này hướng dẫn đầy đủ từ lúc tạo cơ sở dữ liệu Supabase trắng cho tới khi chạy ứng dụng EnCom (`Next.js 16`) trên VPS bằng **Docker Compose + Nginx** (hoặc **Coolify**).

---

## Phần 1: Tạo Supabase Project mới

### Lựa chọn A: Supabase Cloud (nhanh nhất, miễn phí gói Free)
1. Truy cập https://supabase.com/dashboard và bấm **New Project**.
2. Chọn Organization, đặt tên project (ví dụ `encom-prod`), đặt **Database Password** mạnh, chọn Region gần Việt Nam (**Singapore**).
3. Đợi ~2 phút project khởi tạo xong.
4. Vào **Project Settings → API** (hoặc **Connect**) lấy 2 giá trị:
   - `Project URL` → dùng cho `NEXT_PUBLIC_SUPABASE_URL`
   - `anon / public key` → dùng cho `NEXT_PUBLIC_SUPABASE_ANON_KEY`

### Lựa chọn B: Supabase Self-hosted (chạy trên VPS riêng)
- Nếu chạy trên Coolify: vào **Projects → `+ New` → Services → Supabase** (khuyên dùng VPS từ 4 GB RAM trở lên nếu chạy chung với Next.js).
- Sau khi khởi động, lấy `API_EXTERNAL_URL` và `ANON_KEY` trong phần cấu hình dịch vụ Supabase.

### ⚠️ Cấu hình Auth BẮT BUỘC (dành cho đăng ký bằng SĐT)
EnCom cho phép học viên đăng ký nhanh bằng số điện thoại (hệ thống tự quy đổi sang email ảo `<so-dien-thoai>@funnylearn.local`). Vì vậy bạn **cần tắt xác nhận email**:
1. Vào **Authentication → Providers → Email**.
2. **Tắt (Disable)** mục **Confirm email** → bấm **Save**.

---

## Phần 2: Chạy 3 file SQL Migration theo đúng thứ tự

Mở **SQL Editor** trên Supabase Dashboard, tạo truy vấn mới và chạy **lần lượt từng file** (copy toàn bộ nội dung file → bấm **Run**):

1. **`supabase/migrations/0000_v1_baseline.sql`**
   - Tạo 7 bảng dùng chung & v1: `profiles`, `categories`, `topics`, `cards`, `progress`, `study_sessions`, `user_settings`, kèm các index và trigger `updated_at`.
2. **`supabase/migrations/0001_v2_baseline.sql`**
   - Tạo 10 bảng v2 (`v2_categories`, `v2_topics`, `v2_cards`, `v2_card_categories`, `v2_chunks`, `v2_substitution_fillers`, `v2_adjacency_pairs`, `v2_user_settings`, `v2_progress`, `v2_practice_attempts`).
3. **`supabase/migrations/0002_rls_and_auth.sql`**
   - Tạo trigger `on_auth_user_created` tự chèn hồ sơ vào `public.profiles` mỗi khi có user mới.
   - Bật **Row Level Security (RLS)** cho toàn bộ 17 bảng, tạo hàm `public.is_admin()`, policy phân quyền nội dung / dữ liệu cá nhân và trigger chặn tự leo quyền `role`.

> **Kiểm tra nhanh:** Vào **Table Editor** thấy đủ 17 bảng trong schema `public` và tất cả đều có biểu tượng **RLS Enabled** (ổ khóa xanh).

---

## Phần 3: Tạo tài khoản đầu tiên & phong quyền Admin

1. Tạo tài khoản admin bằng 1 trong 2 cách:
   - **Cách 1 (khuyên dùng — dùng email thật):** Vào **Supabase Dashboard → Authentication → Users → Add user → Create new user**, nhập email & mật khẩu mạnh, tích **Auto Confirm User** → bấm **Create user**.
   - **Cách 2 (đăng ký bằng SĐT trên web):** Sau khi deploy xong, mở `/login` nhập SĐT và bấm **Tạo tài khoản mới** (mật khẩu mặc định `11111111`, nhớ đổi mật khẩu trong mục **Cài đặt**).
2. Trigger `on_auth_user_created` sẽ tự tạo 1 dòng trong `public.profiles` với `role = 'user'`.
3. Mở **SQL Editor** chạy lệnh phong quyền `admin`:

```sql
-- Nếu tạo bằng email thật:
update public.profiles
set role = 'admin'
where email = 'admin@example.com';

-- Nếu đăng ký bằng số điện thoại (VD: 0901234567):
update public.profiles
set role = 'admin'
where email = '0901234567@funnylearn.local';
```

4. Đăng xuất và đăng nhập lại trên web — menu sẽ hiện nhãn **Admin** và các mục quản trị nội dung.

---

## Phần 4: Deploy lên VPS

> [!IMPORTANT]
> Vì `NEXT_PUBLIC_SUPABASE_URL` và `NEXT_PUBLIC_SUPABASE_ANON_KEY` là biến `NEXT_PUBLIC_*`, Next.js sẽ **nhúng trực tiếp giá trị vào mã client lúc build (`npm run build`)**. Nếu đổi giá trị 2 biến này, bạn **phải build lại Docker image**.

### Cách 1: Deploy bằng Docker Compose + Nginx (VPS Linux thuần)

#### 4.1. Lấy source & tạo file `.env`
```bash
git clone <URL_REPO_ENCOM> /opt/encom
cd /opt/encom
cp .env.example .env
nano .env
```

Điền đúng 2 biến Supabase vào `.env`:
```env
NEXT_PUBLIC_SUPABASE_URL=https://xxxxxxxxxxxx.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=eyJhbGciOi...
APP_PORT=3000
```

#### 4.2. Build & khởi chạy container
```bash
docker compose up -d --build
```

Kiểm tra trạng thái & log:
```bash
docker compose ps
docker compose logs -f encom
```

Thử gọi local trên VPS:
```bash
curl -I http://127.0.0.1:3000
```

#### 4.3. Cấu hình Nginx Reverse Proxy & SSL (HTTPS)
Tạo file `/etc/nginx/sites-available/encom`:

```nginx
server {
    listen 80;
    server_name encom.tenmiencuaban.com;

    # Giới hạn dung lượng upload (ảnh thẻ / import)
    client_max_body_size 10M;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 60s;
    }
}
```

Kích hoạt cấu hình & cài chứng chỉ SSL miễn phí với Certbot:
```bash
sudo ln -s /etc/nginx/sites-available/encom /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d encom.tenmiencuaban.com
```

#### 4.4. Cập nhật phiên bản mới sau này
```bash
cd /opt/encom
git pull
docker compose up -d --build
docker image prune -f
```

---

### Cách 2: Deploy trực tiếp trên Coolify (nếu VPS đang dùng Coolify)
1. Vào **Projects → chọn Project → `production` → `+ New` → GitHub Repository** (Public hoặc Private via GitHub App).
2. Chọn nhánh muốn deploy (ví dụ `main` hoặc `feature/encom-v2-wave0`).
3. **Build Pack:** chọn **`Dockerfile`** (Coolify sẽ tự đọc file `Dockerfile` ở gốc repo).
4. **Ports Exposes:** nhập **`3000`**.
5. **Domains:** dùng link tự động `http://encom.<IP_VPS>.sslip.io` hoặc tên miền thật `https://encom.tenmiencuaban.com`.
6. Sang tab **Environment Variables**, thêm 2 biến:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - **Bắt buộc tích chọn `Available at Buildtime`** cho cả 2 biến này!
7. Bấm **Deploy** và đợi trạng thái chuyển sang **Running**.

---

## Kiểm tra nhanh sau khi deploy
- Mở `/home`: hiển thị trang chủ (không lỗi console).
- Mở `/login`: đăng nhập tài khoản admin đã phong quyền ở Phần 3.
- Vào `/admin/v2/categories` hoặc `/admin/categories`: tạo thử 1 danh mục mới để xác nhận kết nối Supabase + RLS hoạt động đúng.
- Mở thử route phát âm `/api/tts?text=Hello&lang=en`: trả về file âm thanh MP3.

