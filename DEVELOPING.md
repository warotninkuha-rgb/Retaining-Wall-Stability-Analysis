# วิธีแก้ไขและ build โปรแกรม

เว็บนี้เป็นหน้าเดียว (static) ที่ GitHub Pages เสิร์ฟจาก branch `main` ตรงๆ ไม่ต้องมี server

## ไฟล์สำคัญ

| ไฟล์ | หน้าที่ |
|---|---|
| `src/app.jsx` | **ซอร์สโค้ดหลัก** (React + JSX) แก้สูตร/หน้าจอที่นี่ |
| `index.html` | โครงหน้า, CSS เฉพาะ (พิมพ์ A4 ฯลฯ), ตัวดักข้อผิดพลาดตอนโหลด |
| `assets/app.js` | JS ที่ build แล้วจาก `src/app.jsx` (ห้ามแก้ตรง) |
| `assets/app.css` | Tailwind ที่คอมไพล์แล้ว เฉพาะคลาสที่ใช้จริง (ห้ามแก้ตรง) |
| `assets/vendor/` | React 18.3.1 (UMD) เก็บไว้ใน repo ไม่ต้องพึ่ง CDN |

## ขั้นตอนแก้ไข

```bash
npm ci            # ครั้งแรกครั้งเดียว (ต้องมี Node.js 18 ขึ้นไป)
# แก้ src/app.jsx หรือคลาส Tailwind ใน index.html
npm run build     # สร้าง assets/ ใหม่ และอัปเดต ?v=... ใน index.html
```

แล้ว commit ทั้ง `src/`, `assets/` และ `index.html` พร้อมกัน

`npm run check` จะ build แล้วตรวจว่าไฟล์ใน `assets/` ตรงกับซอร์ส (GitHub Actions รันให้ทุก PR)

## ทดสอบในเครื่อง

เปิดผ่าน web server เช่น `python3 -m http.server` แล้วเข้า http://localhost:8000
(เปิดไฟล์ตรงด้วย file:// ก็ได้ แต่ค่าที่บันทึกจะแยกจากเว็บจริง)
