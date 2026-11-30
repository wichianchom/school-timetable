// ทดสอบโครงสร้างโรงเรียนจริง: อ.3 ×5, ป.1–ป.6 ×9, 7 คาบ/วัน, ครูสอนตามวิชาเอก
const fs = require('fs'), vm = require('vm'), path = require('path');
const ctx = { console, Proxy, setTimeout, JSON, Math, Date }; ctx.globalThis = ctx; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, 'mock-gas.js'), 'utf8'), ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'apps-script', 'Code.gs'), 'utf8'), ctx);
const call = (fn, ...a) => { ctx._memo = {}; return JSON.parse(JSON.stringify(ctx[fn](...a))); };
let fails = 0; const ok = (c, m) => { console.log((c ? '  ✓ ' : '  ✗ ') + m); if (!c) fails++; };

ctx.setup();
const tok = call('apiLogin', 'admin', 'admin1234', false).token;
let r = call('apiApplySchoolTemplate', tok, { rooms: { 'อ.3': 5, 'ป.1': 9, 'ป.2': 9, 'ป.3': 9, 'ป.4': 9, 'ป.5': 9, 'ป.6': 9 }, replacePeriods: true, createAssignments: true });
let st = r.state;
console.log('    summary', JSON.stringify(r.summary));
ok(st.classes.length === 59, 'ห้องเรียน 59 ห้อง');
ok(st.periods.length === 8 && st.periods.filter(p => !p.isBreak).length === 7 && st.periods[3].isBreak && st.periods[3].start === '11:30', 'คาบ 7 คาบ + พักกลางวัน 11:30');
ok(st.assignments.length === 5 * 8 + 54 * 14, 'ภาระงานสอน ' + st.assignments.length);
const r2 = call('apiApplySchoolTemplate', tok, { rooms: { 'อ.3': 5, 'ป.1': 9 }, replacePeriods: false, createAssignments: true });
ok(r2.summary.classes === 0 && r2.summary.assignments === 0 && r2.summary.subjects === 0, 'รันซ้ำไม่สร้างซ้ำ');

// ---- สร้างครูตามวิชาเอก
const S = Object.fromEntries(st.subjects.map(s => [s.id, s]));
const lv = c => c.level;
const order = ['อ.3', 'ป.1', 'ป.2', 'ป.3', 'ป.4', 'ป.5', 'ป.6'];
const classes = st.classes.slice().sort((a, b) => order.indexOf(a.level) - order.indexOf(b.level) || a.name.localeCompare(b.name, 'th', { numeric: true }));
const teachers = []; const mkT = (name, dept, max) => { const t = call('apiSave', tok, 'teachers', { name, department: dept, maxPeriods: max }).saved[0]; teachers.push(t); return t; };
const assignT = {}; const load = {};
// K3 advisors
const kAdv = {};
classes.filter(c => c.level === 'อ.3').forEach((c, i) => { kAdv[c.id] = mkT('ครูอนุบาล ' + (i + 1), 'ปฐมวัย', 35).id; });
// subject teachers by subject name (exclude adv/none subjects)
const advNames = new Set(['แนะแนว', 'ลูกเสือ-เนตรนารี', 'ชุมนุม', 'กิจกรรมเคลื่อนไหวและจังหวะ', 'กิจกรรมเสริมประสบการณ์', 'กิจกรรมศิลปะสร้างสรรค์', 'กิจกรรมเล่นตามมุม', 'กิจกรรมเล่นกลางแจ้ง', 'เกมการศึกษา', 'พักผ่อน (นอนกลางวัน)']);
const pools = {};
classes.forEach(c => st.assignments.filter(a => a.classId === c.id).forEach(a => {
  const sub = S[a.subjectId]; if (advNames.has(sub.name)) return;
  const key = sub.name.replace('ปฐมวัย', '');
  (pools[key] = pools[key] || []).push(a);
}));
const TARGET = 20;
Object.keys(pools).forEach(key => {
  let cur = null, n = 0, k = 0;
  pools[key].forEach(a => {
    if (!cur || load[cur.id] + a.periodsPerWeek > TARGET) { cur = mkT('ครู' + key + ' ' + (++k), S[a.subjectId].department, 24); load[cur.id] = 0; }
    assignT[a.id] = cur.id; load[cur.id] += a.periodsPerWeek;
  });
});
// primary advisors: lowest-load teacher teaching that class
const advisors = [];
classes.forEach(c => {
  if (c.level === 'อ.3') { advisors.push({ id: c.id, advisorId: kAdv[c.id] }); return; }
  const cand = st.assignments.filter(a => a.classId === c.id && assignT[a.id]).map(a => assignT[a.id]);
  const used = new Set(advisors.map(x => x.advisorId));
  const best = [...new Set(cand)].filter(t => !used.has(t)).sort((x, y) => load[x] - load[y])[0] || cand[0];
  advisors.push({ id: c.id, advisorId: best });
});
st = call('apiUpdateAdvisors', tok, advisors);
const advOf = Object.fromEntries(st.classes.map(c => [c.id, c.advisorId]));
const changes = st.assignments.map(a => ({ id: a.id, teacherId: assignT[a.id] || (S[a.subjectId].name === 'พักผ่อน (นอนกลางวัน)' ? '' : advOf[a.classId]) }));
st = call('apiUpdateAssignmentTeachers', tok, changes);
const tLoad = {}; st.assignments.forEach(a => { if (a.teacherId) tLoad[a.teacherId] = (tLoad[a.teacherId] || 0) + a.periodsPerWeek; });
const loads = Object.values(tLoad);
console.log(`    teachers ${st.teachers.length}, load min ${Math.min(...loads)} max ${Math.max(...loads)}, total periods ${st.assignments.reduce((s, a) => s + a.periodsPerWeek, 0)}`);
ok(st.assignments.filter(a => !a.teacherId).length === 5, 'เหลือไม่มีครูเฉพาะนอนกลางวัน');

// ---- auto schedule
let t0 = Date.now();
r = call('apiAutoSchedule', tok, { mode: 'rebuild' });
const need = r.state.assignments.reduce((s, a) => s + a.periodsPerWeek, 0);
console.log(`    auto: placed ${r.state.timetable.length}/${need} in ${Date.now() - t0}ms, attempts ${r.report.attempts}, issues ${JSON.stringify(r.report.unplaced.slice(0, 5))}`);
ok(r.state.timetable.length === need, 'จัดครบทุกคาบ');
st = r.state;
const P = Object.fromEntries(st.periods.map(p => [p.id, p]));
const seen = {}; let clash = 0;
st.timetable.forEach(e => ['t' + e.teacherId, 'c' + e.classId].forEach(k => { if (k === 't') return; const key = k + '|' + e.day + '|' + e.periodId; if (seen[key]) clash++; seen[key] = 1; }));
ok(clash === 0, 'ไม่ชนกัน');
const nap = st.timetable.filter(e => S[e.subjectId] && S[e.subjectId].name === 'พักผ่อน (นอนกลางวัน)');
ok(nap.length === 25 && nap.every(e => P[e.periodId].label === '5'), 'นอนกลางวันอยู่คาบ 5 ทุกวัน (25 คาบ)');
const A = Object.fromEntries(st.assignments.map(a => [a.id, a]));
const perDay = {}; let pd = 0; st.timetable.forEach(e => { const k = e.assignmentId + '|' + e.day; perDay[k] = (perDay[k] || 0) + 1; if (perDay[k] > A[e.assignmentId].maxPerDay) pd++; });
ok(pd === 0, 'ไทย/คณิต/อังกฤษ ไม่เกินวันละ 1 คาบ');

// ---- propagate teacher change to timetable
const a0 = st.assignments.find(a => S[a.subjectId].name === 'ภาษาไทย');
const newT = mkT('ครูไทยสำรอง', 'ภาษาไทย', 24);
st = call('apiUpdateAssignmentTeachers', tok, [{ id: a0.id, teacherId: newT.id }]);
ok(st.timetable.filter(e => e.assignmentId === a0.id).every(e => e.teacherId === newT.id), 'เปลี่ยนครูแล้วคาบในตารางเปลี่ยนตาม');
// teacherless report
st = call('apiUpdateAssignmentTeachers', tok, [{ id: a0.id, teacherId: '' }]);
st = call('apiClearTimetable', tok, { keepLocked: false });
r = call('apiAutoSchedule', tok, { mode: 'fill', classIds: [a0.classId] });
ok(r.report.unplaced.some(x => x.assignmentId === a0.id && x.reason === 'noTeacher'), 'รายงาน "ยังไม่ระบุครู"');
console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED'); process.exit(fails ? 1 : 0);
