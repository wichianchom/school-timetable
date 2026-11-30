// ทดสอบ backend: node test/server.test.js
const fs = require('fs'), vm = require('vm'), path = require('path'), crypto = require('crypto');
const ctx = { console, Proxy, setTimeout, JSON, Math, Date };
ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, 'mock-gas.js'), 'utf8'), ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'apps-script', 'Code.gs'), 'utf8'), ctx);
const call = (fn, ...a) => { ctx._memo = {}; return JSON.parse(JSON.stringify(ctx[fn](...a))); };
let fails = 0;
const ok = (c, m) => { console.log((c ? '  ✓ ' : '  ✗ ') + m); if (!c) fails++; };
const throws = (f, re, m) => { try { f(); ok(false, m + ' (ไม่ throw)'); } catch (e) { ok(re.test(e.message), m + ' → ' + e.message); } };

// sha256 ตรงกับ node crypto
ok(ctx.__sha256hex('สวัสดี abc') === crypto.createHash('sha256').update('สวัสดี abc').digest('hex'), 'SHA-256 mock ถูกต้อง');

ctx.setup(); ctx.setup();
let st;
ok(call('apiPublicInfo').schoolName === 'โรงเรียนของฉัน', 'apiPublicInfo');
throws(() => call('apiLogin', 'admin', 'wrong', false), /ไม่ถูกต้อง/, 'login ผิดรหัส');
let r = call('apiLogin', 'ADMIN ', 'admin1234', true);
const tok = r.token; st = r.state;
ok(tok && st.user.role === 'admin' && st.user.mustChange === true, 'login admin + mustChange');
ok(st.periods.length === 9 && st.periods[4].isBreak === true && st.periods[0].start === '08:30', 'คาบเริ่มต้น 9 แถว (มีพัก)');
ok(!('passwordHash' in st.users[0]), 'ไม่ส่ง hash ออกไป');
throws(() => call('apiBootstrap', 'bad'), /SESSION_EXPIRED/, 'token ปลอม');

ctx.loadSampleData();
st = call('apiBootstrap', tok);
ok(st.teachers.length === 11 && st.classes.length === 4 && st.assignments.length === 44, 'ข้อมูลตัวอย่าง');

// CRUD
r = call('apiSave', tok, 'teachers', { name: 'ครูทดสอบ', department: 'X', maxPeriods: '18' });
const tid = r.saved[0].id;
ok(r.saved[0].maxPeriods === 18, 'เพิ่มครู (แปลงตัวเลข)');
throws(() => call('apiSave', tok, 'teachers', { name: 'ครูทดสอบ' }), /มีอยู่แล้ว/, 'ชื่อครูซ้ำ');
const xs = call('apiSave', tok, 'subjects', { code: 'X99', name: 'วิชาทดสอบ' }).saved[0];
r = call('apiSave', tok, 'assignments', { teacherId: tid, subjectId: xs.id, classIds: [st.classes[0].id, st.classes[1].id], periodsPerWeek: 1, maxPerDay: 1 });
ok(r.saved.length === 2, 'เพิ่มภาระงานหลายชั้นพร้อมกัน');
throws(() => call('apiSave', tok, 'assignments', { teacherId: '', subjectId: xs.id, classId: st.classes[0].id, periodsPerWeek: 1 }), /อยู่แล้ว/, 'ภาระงานซ้ำ');

// slot + conflicts
st = call('apiBootstrap', tok);
const P = st.periods.filter(p => !p.isBreak);
const a1 = st.assignments.find(a => a.teacherId === tid && a.classId === st.classes[0].id);
const a2 = st.assignments.find(a => a.teacherId === tid && a.classId === st.classes[1].id);
r = call('apiSaveSlot', tok, { day: 1, periodId: P[0].id, assignmentId: a1.id }, false);
ok(r.ok && r.slot.classId === st.classes[0].id, 'วางคาบ');
r = call('apiSaveSlot', tok, { day: 1, periodId: P[0].id, assignmentId: a2.id }, false);
ok(!r.ok && /สอน/.test(r.conflicts[0]), 'ตรวจครูชน: ' + (r.conflicts || []).join('; '));
r = call('apiSaveSlot', tok, { day: 1, periodId: P[0].id, assignmentId: a2.id }, true);
ok(r.ok, 'บังคับบันทึกทั้งที่ชน');
throws(() => call('apiSaveSlot', tok, { day: 1, periodId: st.periods[4].id, assignmentId: a1.id }, true), /พัก/, 'ห้ามวางช่วงพัก');
const sid = r.slot.id;
r = call('apiSaveSlot', tok, { id: sid, day: 2, periodId: P[1].id }, false);
ok(r.ok && r.slot.day === 2 && r.slot.assignmentId === a2.id, 'ย้ายคาบ (ลาก)');
r = call('apiToggleLock', tok, sid); ok(r.slot.locked === true, 'ล็อกคาบ');
throws(() => call('apiDeleteSlot', tok, sid), /ล็อก/, 'ลบคาบที่ล็อกไม่ได้');

// teacher unavailable
call('apiSave', tok, 'teachers', Object.assign({}, st.teachers[0], { unavailable: '1@' + P[0].id + ',1@' + P[1].id }));

// auto schedule all
let t0 = Date.now();
r = call('apiAutoSchedule', tok, { mode: 'rebuild', classIds: [] });
console.log('    auto: added', r.report.added, 'unplaced', JSON.stringify(r.report.unplaced), 'attempts', r.report.attempts, (Date.now() - t0) + 'ms');
st = r.state;
const need = st.assignments.reduce((s, a) => s + a.periodsPerWeek, 0);
ok(st.timetable.length === need, `จัดครบ ${st.timetable.length}/${need}`);
ok(st.timetable.some(e => e.id === sid && e.locked), 'คาบที่ล็อกยังอยู่');
// verify no conflicts except forced
const seen = {}; let clash = 0, ua = 0, perDay = 0;
const T = Object.fromEntries(st.teachers.map(t => [t.id, t])), A = Object.fromEntries(st.assignments.map(a => [a.id, a]));
st.timetable.forEach(e => {
  ['t' + e.teacherId, 'c' + e.classId, e.roomId ? 'r' + e.roomId : null].forEach(k => { if (!k) return; const key = k + '|' + e.day + '|' + e.periodId; if (seen[key]) clash++; seen[key] = 1; });
  if (String(T[e.teacherId].unavailable).split(',').includes(e.day + '@' + e.periodId)) ua++;
});
const cnt = {}; st.timetable.forEach(e => { const k = e.assignmentId + '|' + e.day; cnt[k] = (cnt[k] || 0) + 1; if (A[e.assignmentId] && cnt[k] > A[e.assignmentId].maxPerDay) perDay++; });
ok(clash === 0, 'ไม่มีครู/ชั้น/ห้องชนกัน (clash=' + clash + ')');
ok(ua === 0, 'เคารพเวลาไม่ว่างของครู');
ok(perDay === 0, 'เคารพสูงสุด/วัน');

// fill mode adds nothing more
r = call('apiAutoSchedule', tok, { mode: 'fill' });
ok(r.report.added === 0, 'โหมดเติม: ไม่มีคาบเพิ่มเมื่อครบแล้ว');

// stress: bigger school (24 classes)
ctx._memo = {};
const subj = st.subjects.filter(x => x.code !== 'X99');
for (let i = 0; i < 20; i++) call('apiSave', tok, 'classes', { name: 'ม.3/' + (i + 1), level: 'ม.3' });
st = call('apiBootstrap', tok);
const newCls = st.classes.filter(c => c.level === 'ม.3');
// 3 teachers per subject pool for new classes
const pool = {};
subj.forEach((s, si) => { pool[s.id] = []; for (let k = 0; k < 3; k++) pool[s.id].push(call('apiSave', tok, 'teachers', { name: 'ครู' + s.name + k, maxPeriods: 30 }).saved[0].id); });
const plan = [3, 4, 3, 2, 1, 3, 2, 2, 2, 1, 1];
newCls.forEach((c, ci) => subj.forEach((s, si) => call('apiSave', tok, 'assignments', { teacherId: pool[s.id][ci % 3], subjectId: s.id, classId: c.id, periodsPerWeek: plan[si], maxPerDay: plan[si] >= 4 ? 2 : 1, roomId: si === 2 && ci % 3 === 0 ? st.rooms[0].id : '' })));
t0 = Date.now();
r = call('apiAutoSchedule', tok, { mode: 'fill' });
const needBig = r.state.assignments.reduce((s, a) => s + a.periodsPerWeek, 0);
console.log(`    big: classes ${r.state.classes.length}, placed ${r.state.timetable.length}/${needBig}, unplaced ${JSON.stringify(r.report.unplaced.length)}, ${Date.now() - t0}ms, attempts ${r.report.attempts}`);
ok(r.state.timetable.length === needBig, 'โรงเรียนใหญ่ (มีห้องวิทย์ร่วม) จัดได้ครบ');

// delete cascade
st = call('apiDelete', tok, 'teachers', tid);
ok(!st.assignments.some(a => a.teacherId === tid) && !st.timetable.some(e => e.teacherId === tid), 'ลบครูแล้วลบภาระงาน/คาบที่เกี่ยวข้อง');

// users
st = call('apiSaveUser', tok, { username: 'acad', displayName: 'วิชาการ', role: 'academic' }, 'pass123');
r = call('apiCreateTeacherAccounts', tok, 'teach123');
ok(r.created.length === r.state.teachers.length, 'สร้างบัญชีครูทั้งหมด ' + r.created.length);
const tl = call('apiLogin', 't001', 'teach123', false);
ok(tl.state.user.role === 'teacher' && tl.state.users.length === 0, 'ครูล็อกอินได้ และไม่เห็นรายชื่อผู้ใช้');
throws(() => call('apiSave', tl.token, 'teachers', { name: 'x' }), /สิทธิ์/, 'ครูแก้ข้อมูลไม่ได้');
throws(() => call('apiChangePassword', tok, 'nope', 'newpass1'), /เดิม/, 'เปลี่ยนรหัส: รหัสเดิมผิด');
st = call('apiChangePassword', tok, 'admin1234', 'newpass1');
ok(st.user.mustChange === false, 'เปลี่ยนรหัสผ่าน');
ok(call('apiLogin', 'admin', 'newpass1', false).token, 'login ด้วยรหัสใหม่');
st = call('apiSaveSettings', tok, { schoolName: 'โรงเรียนทดสอบ', days: '6' });
ok(st.settings.days === '6', 'ตั้งค่าวันเรียน');
st = call('apiImport', tok, 'rooms', [{ name: 'ห้องดนตรี', type: 'พิเศษ', capacity: '30' }, { name: 'ห้องสมุด' }]);
ok(st.rooms.length === 5, 'นำเข้าห้อง');
throws(() => call('apiImport', tok, 'rooms', [{ name: 'ห้องดนตรี' }]), /แถวที่ 1/, 'นำเข้าซ้ำแจ้งแถว');
for (let i = 0; i < 6; i++) { try { call('apiLogin', 'acad', 'bad', false); } catch (e) {} }
throws(() => call('apiLogin', 'acad', 'pass123', false), /5 ครั้ง/, 'ล็อกบัญชีเมื่อผิดเกิน 5 ครั้ง');

console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
process.exit(fails ? 1 : 0);
