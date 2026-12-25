# Flint CRM

Module chăm sóc khách hàng: **cơ hội bán hàng, hẹn gọi lại, khách tự đăng ký từ web, báo giá, sản phẩm & dịch vụ, báo cáo**. Mỗi nhân viên chỉ thấy khách của mình.

Backend **Go**, giao diện **TypeScript** (React), chia theo nghiệp vụ (**Domain-Driven Design**), cài được như ứng dụng (**PWA**).

Demo: https://flint-crm.pages.dev

## Chạy

Cần Go 1.26 và Node 22 để build. Máy chủ của khách chỉ cần một file `bin/flint`, giao diện nằm sẵn bên trong.

```bash
make            # build giao diện và máy chủ, ra bin/flint
./bin/flint     # http://127.0.0.1:5240, cấu hình configs/crm
make test       # test Go, kiểm tra kiểu TypeScript
make demo       # bản demo tĩnh cho Cloudflare Pages, ra web/dist-demo
deploy/release.sh   # gói cài đặt cho máy chủ của khách, ra release/
```

Cài lên máy chủ của khách, đăng nhập lần đầu, HTTPS, sao lưu, nâng cấp: xem [docs/HUONG-DAN-CAI-DAT.md](docs/HUONG-DAN-CAI-DAT.md).

| Biến môi trường | Ý nghĩa |
| --- | --- |
| `HOST`, `PORT` | Địa chỉ và cổng (mặc định 127.0.0.1, 5240) |
| `FLINT_CONFIG` | File cấu hình của khách (mặc định `configs/crm/config.json`) |
| `FLINT_DB` | File SQLite (mặc định `flint.sqlite`). File của bản JavaScript trước đây mở được luôn, nhớ sao lưu trước |
| `FLINT_TRUST_PROXY=1` | Khi chạy sau Caddy, Nginx hoặc Cloudflare Tunnel |
| `FLINT_BASE` | Đặt trang ở một đường dẫn con, ví dụ `/kho` |
| `FLINT_COOKIE` | Tên cookie đăng nhập. Đặt khác nhau khi nhiều bản chạy chung một địa chỉ |
| `FLINT_BACKUPS`, `FLINT_BACKUP_KEEP` | Thư mục sao lưu và số bản giữ lại (mặc định 14). `off` để tắt |
| `FLINT_BACKUP_HOOK` | Chương trình nhận đường dẫn của mỗi bản sao lưu mới, để chép sang máy khác |
| `FLINT_BACKUP_DAILY=0` | Không tự sao lưu mỗi ngày, khi đã có lịch bên ngoài |
| `FLINT_DEMO=0` | Tắt dữ liệu mẫu |
| `FLINT_FRAME_ANCESTORS` | Các trang được nhúng ứng dụng trong iframe |

Lần đầu mở trang, nhập mã thiết lập mà máy chủ in ra để tạo tài khoản chủ. `flint help` liệt kê các lệnh sao lưu, khôi phục, đặt lại mật khẩu.

`GET /healthz` cho biết máy chủ và dữ liệu có sẵn sàng không.

## Khách mới

```bash
./bin/flint new configs/<khách> --name "Tên cửa hàng" --color "#0f766e"
FLINT_CONFIG=configs/<khách>/config.json ./bin/flint
```

Lệnh này tạo thư mục khách mới từ `configs/crm` và bỏ dữ liệu của bản mẫu. Sửa tiếp trong `config.json` (cách gọi, đơn vị, tiền tố số phiếu), đặt logo và biểu tượng ứng dụng (`icon-192.png`, `icon-512.png`, `icon-maskable-512.png`) trong `configs/<khách>/public/`. Cấu hình sai thì chương trình báo lỗi ngay lúc mở.

### Nhận khách từ web, quảng cáo hoặc chatbot

Trang Cấu hình có sẵn địa chỉ và khóa. Gửi thông tin khách tới đó:

```bash
curl -X POST https://ten-mien.vn/api/crm/intake -H "x-intake-key: KHÓA" -H "content-type: application/json" \
  -d '{"name":"Anh Nam","phone":"0912345678","need":"Hỏi giá sơn","source":"Website"}'
```

Khách mới được chia lần lượt cho nhân viên và có ngay một việc gọi lại. Số điện thoại đã có trong danh sách thì không tạo trùng khách. Form trên web khác gửi thẳng từ trình duyệt được; khi đó khóa nằm lộ trong trang, nhưng khóa này chỉ gửi khách vào được, không đọc được gì ra. Đổi khóa trong Cấu hình.

## Cấu hình

`config.json` là giá trị ban đầu. Những mục sửa trên trang Cấu hình được lưu trong dữ liệu và thắng file. Các khóa chính:

| Khóa | Ý nghĩa |
| --- | --- |
| `pipeline` | Các bước của cơ hội: tên, khả năng chốt (%), số ngày nằm lại thì bị nhắc, `auto: "quote"` là bước tự chuyển tới khi có báo giá |
| `sources`, `lostReasons`, `outcomes`, `tags` | Nguồn khách, lý do không thành, kết quả cuộc gọi, nhãn khách |
| `sleepDays` | Bao nhiêu ngày không mua thì tính là "Lâu chưa mua" |
| `carePlans` | Bộ việc hẹn đặt một lần; `when: "won"` là tự đặt khi chốt được cơ hội |
| `templates` | Tin nhắn mẫu, tự điền {khach}, {nhanvien}, {congty} |
| `intake` | Chia khách mới thế nào, phải gọi lại trong bao nhiêu phút, nguồn mặc định |
| `units`, `customerGroups`, `quoteValidDays` | Đơn vị tính, nhóm khách và chiết khấu, số ngày báo giá có hiệu lực |
| `modules` | `["crm"]` là chỉ có CRM. `["crm", "banhang"]` mở thêm đơn hàng, công nợ và các trang của Flint Bán hàng |
| `salesPages`, `pos`, `warehousePages` | Bật hoặc tắt riêng các trang bán hàng, bán tại quầy, kho |
| `layout` | `side` menu trái, `top` menu ngang |

## Quy tắc nghiệp vụ

- **Khách và cơ hội tách riêng:** một khách có thể có nhiều cơ hội. Khách là Tiềm năng, Đang mua hay Lâu chưa mua được tính lại từ các cơ hội đã chốt (hoặc từ đơn hàng khi dùng chung với Flint Bán hàng), không ai phải tự đổi.
- **Mỗi cơ hội luôn cần một hẹn tiếp theo.** Cơ hội không có hẹn, trễ hẹn hoặc nằm quá lâu ở một bước được nhắc trên trang Tổng quan.
- **Xong một việc** thì ghi kết quả và đặt luôn hẹn kế tiếp trong một lần bấm. Việc lặp lại tự sinh lần sau.
- **Số dự kiến** là giá trị cơ hội nhân khả năng chốt của bước đang đứng.
- **Khách đồng ý báo giá** thì cơ hội của báo giá đó tự chốt với đúng số tiền. Báo giá chưa gắn cơ hội nào thì có luôn một cơ hội đã chốt. Mở lại báo giá thì cơ hội cũng mở lại.
- **Sản phẩm & dịch vụ** chỉ có tên, giá và đơn vị tính, để chọn nhanh khi lập báo giá. Không có tồn kho hay mua hàng.
- **Đóng cơ hội** thì các việc hẹn còn mở của nó được dọn. Mở lại được, lịch sử giữ nguyên.
- **Trùng khách** được nhận ra theo số điện thoại dù viết 09…, +84… hay có dấu cách. Gộp khách chuyển hết đơn, tiền, cơ hội và lịch sử sang một người, không tách lại được.

Chưa có: tự gửi tin Zalo hay email (nút nhắn tin chép sẵn nội dung và mở Zalo), ghi âm cuộc gọi, tính hoa hồng nhân viên.

## Cấu trúc

```
internal/kernel/            thứ mọi nghiệp vụ dùng chung: lỗi, số, chữ, mã
internal/platform/          hạ tầng: dữ liệu, đánh số, sự kiện, đường dẫn API, máy chủ web, cấu hình
internal/access/            Tài khoản, phân quyền, nhật ký
internal/crm/               Cơ hội, hẹn, khách của từng nhân viên
internal/delivery/          Vận đơn
internal/importing/         Nhập danh sách từ Excel
internal/inventory/         Kho: chứng từ, thẻ kho, giá vốn
internal/pricing/           Bảng giá
internal/purchasing/        Nhà cung cấp và công nợ
internal/sales/             Khách, báo giá, đơn, thu tiền
internal/shifts/            Ca thu ngân
internal/suite/             ghép các nghiệp vụ thành một ứng dụng; máy chủ, demo và test đều bắt đầu từ đây
cmd/flint, cmd/demo         máy chủ; và cùng chương trình đó chạy trong trình duyệt
web/src/domains/<tên>/      trang và api.ts của từng nghiệp vụ, trùng tên với bên Go
web/src/products/           menu, giao diện và các trang của sản phẩm
configs/<khách>/            cấu hình, dữ liệu mẫu, logo
```

Mỗi nghiệp vụ gồm `domain/` (quy tắc thuần Go, không biết tới database hay web), `app/` (việc người dùng làm được), `sqlite/` (lưu và đọc) và `module.go` (đường dẫn API, kiểu cho TypeScript).

Quy ước:

1. **Quy tắc nằm trong `domain`.** Tồn kho chỉ đổi qua `StockCard`, nên tồn và thẻ kho không thể lệch nhau.
2. **Nghiệp vụ chỉ ghi bảng của mình.** Cần nghiệp vụ khác phản ứng thì phát sự kiện: phiếu nhập hoàn thành, `purchasing` tự ghi khoản trả nhà cung cấp. Cần hỏi thì qua một interface trong `ports.go`. Báo cáo được đọc chéo bảng, không được ghi.
3. **Một yêu cầu là một transaction**, kể cả khi đi qua nhiều nghiệp vụ: hoặc xong hết, hoặc không có gì thay đổi.
4. **Kiểu dữ liệu viết một lần ở Go.** `make types` sinh `types.gen.ts`; đổi tên trường ở Go mà quên giao diện thì không build được.
5. **Đổi cấu trúc bảng** là thêm một bước vào cuối `Migrations`, không sửa bước cũ.
6. **Lỗi cho người dùng** dùng `kernel.Invalid(...)`; lỗi khác được ghi log và người dùng chỉ thấy câu chung.

## Demo không cần máy chủ

Demo nằm trên hosting tĩnh, nơi máy chủ Go không chạy được. `cmd/demo` biên dịch chính chương trình Go này sang WebAssembly, chạy trong trình duyệt trên SQLite; mỗi người xem có dữ liệu riêng trên máy họ. Nhờ vậy demo luôn đúng như bản bàn giao, không phải viết nghiệp vụ hai lần, và không mở thêm cổng nào ra internet. Tải lần đầu khoảng 2 MB sau khi nén.

## Chừa chỗ cho dự án lớn hơn

- Dữ liệu đứng sau interface `Store` và `Reports`: thêm bản PostgreSQL cạnh `sqlite/` là chạy được nhiều máy chủ, quy tắc nghiệp vụ không đổi. Đăng nhập, đánh số và phần báo cáo cũng cần bản PostgreSQL. Hiện chưa làm.
- Trợ lý AI có thể gọi đúng các hàm trong `app/` như người dùng, nên chịu cùng quy tắc. Hiện chưa làm.

## Giấy phép

Bảo lưu mọi quyền, xem [LICENSE](LICENSE).
