/**
 * ตั้งค่าการเชื่อมต่อกับระบบหลังบ้าน (Google Apps Script)
 *
 * 1) Deploy โค้ดในโฟลเดอร์ apps-script เป็น "เว็บแอป"
 *      - เรียกใช้ในฐานะ: ฉัน
 *      - ผู้ที่มีสิทธิ์เข้าถึง: ทุกคน
 * 2) คัดลอก URL ที่ลงท้ายด้วย /exec มาใส่ใน apiUrl ด้านล่าง แล้วกด Commit
 *
 * ตัวอย่าง: apiUrl: 'https://script.google.com/macros/s/AKfycbx.../exec'
 */
window.TT_CONFIG = {
  apiUrl: ''
};
