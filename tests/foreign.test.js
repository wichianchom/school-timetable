// จำลอง: ตารางเดิม 59 ห้อง (จากกระดาษ) → นำเข้า → เพิ่มครูต่างชาติแทนคาบภาษาอังกฤษเดิม
const fs = require('fs'), vm = require('vm'), path = require('path');
function boot() {
  const ctx = { console, Proxy, setTimeout, JSON, Math, Date }; ctx.globalThis = ctx; vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, 'mock-gas.js'), 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'apps-script', 'Code.gs'), 'utf8'), ctx);
  ctx.Logger = { log() {} };
  return ctx;
}
let fails = 0; const ok = (c, m) => { console.log((c ? '  ✓ ' : '  ✗ ') + m); if (!c) fails++; };
const DAY = ['จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์'];

// ---------- 1) สร้าง "ตารางกระดาษ" จากโรงเรียนจำลอง
const A = boot();
const callA = (fn, ...a) => { A._memo = {}; return JSON.parse(JSON.stringify(A[fn](...a))); };
A.setup();
const tokA = callA('apiLogin', 'admin', 'admin1234', false).token;
let st = callA('apiApplySchoolTemplate', tokA, { rooms: { 'อ.3': 5, 'ป.1': 9, 'ป.2': 9, 'ป.3': 9, 'ป.4': 9, 'ป.5': 9, 'ป.6': 9 }, replacePeriods: true }).state;
const S = Object.fromEntries(st.subjects.map(s => [s.id, s]));
const order = ['อ.3', 'ป.1', 'ป.2', 'ป.3', 'ป.4', 'ป.5', 'ป.6'];
const classes = st.classes.slice().sort((a, b) => order.indexOf(a.level) - order.indexOf(b.level) || a.name.localeCompare(b.name, 'th', { numeric: true }));
const advNames = new Set(['แนะแนว', 'ลูกเสือ-เนตรนารี', 'ชุมนุม', 'กิจกรรมเคลื่อนไหวและจังหวะ', 'กิจกรรมเสริมประสบการณ์', 'กิจกรรมศิลปะสร้างสรรค์', 'กิจกรรมเล่นตามมุม', 'กิจกรรมเล่นกลางแจ้ง', 'เกมการศึกษา', 'พักผ่อน (นอนกลางวัน)']);
const load = {}, tOf = {}, pools = {}; let kAdv = {};
const mkT = (name, dept, max) => { const t = callA('apiSave', tokA, 'teachers', { name, department: dept, maxPeriods: max }).saved[0]; load[t.id] = 0; return t; };
classes.filter(c => c.level === 'อ.3').forEach((c, i) => kAdv[c.id] = mkT('ครูอนุบาล ' + (i + 1), 'ปฐมวัย', 35).id);
classes.forEach(c => st.assignments.filter(a => a.classId === c.id).forEach(a => { const n = S[a.subjectId].name; if (advNames.has(n)) return; (pools[n.replace('ปฐมวัย', '')] = pools[n.replace('ปฐมวัย', '')] || []).push(a); }));
Object.keys(pools).forEach(key => { let cur = null, k = 0; pools[key].forEach(a => { if (!cur || load[cur.id] + a.periodsPerWeek > 20) cur = mkT('ครู' + key + ' ' + (++k), S[a.subjectId].department, 24); tOf[a.id] = cur.id; load[cur.id] += a.periodsPerWeek; }); });
const used = {}, adv = [];
classes.forEach(c => { if (kAdv[c.id]) return adv.push({ id: c.id, advisorId: kAdv[c.id] }); const cand = st.assignments.filter(a => a.classId === c.id && tOf[a.id] && !used[tOf[a.id]]).map(a => tOf[a.id]).sort((x, y) => load[x] - load[y]); used[cand[0]] = 1; adv.push({ id: c.id, advisorId: cand[0] }); });
st = callA('apiUpdateAdvisors', tokA, adv);
const advOf = Object.fromEntries(st.classes.map(c => [c.id, c.advisorId]));
st = callA('apiUpdateAssignmentTeachers', tokA, st.assignments.map(a => ({ id: a.id, teacherId: tOf[a.id] || (S[a.subjectId].name === 'พักผ่อน (นอนกลางวัน)' ? '' : advOf[a.classId]) })));
st = callA('apiAutoSchedule', tokA, { mode: 'rebuild' }).state;
const T = Object.fromEntries(st.teachers.map(t => [t.id, t.name]));
const teach = st.periods.filter(p => !p.isBreak);
// แปลงเป็นข้อความแบบที่ครูพิมพ์จากกระดาษ (มีคอลัมน์พักกลางวัน, ใช้ Alt+Enter ในบางช่อง)
const header = ['ห้อง', 'วัน', 'คาบ 1', 'คาบ 2', 'คาบ 3', 'พักกลางวัน', 'คาบ 4', 'คาบ 5', 'คาบ 6', 'คาบ 7'];
const lines = [header.join('\t')];
let i = 0;
classes.forEach(c => DAY.forEach((dn, di) => {
  const row = [di === 0 ? c.name : '', dn];
  teach.forEach((p, pi) => {
    if (pi === 3) row.push('');
    const e = st.timetable.find(x => x.classId === c.id && x.day === di + 1 && x.periodId === p.id);
    if (!e) return row.push('');
    const sub = S[e.subjectId].name, tn = e.teacherId ? T[e.teacherId] : '';
    row.push(!tn ? sub : (i++ % 3 === 0 ? `"${sub}\n${tn}"` : `${sub} / ${tn}`));
  });
  lines.push(row.join('\t'));
}));
const paper = lines.join('\n');
const paperEntries = st.timetable.length;
console.log(`    ตารางกระดาษ: ${classes.length} ห้อง, ${paperEntries} คาบ, ${lines.length} แถว`);

// ---------- 2) โรงเรียนจริง: setupMySchool แล้วนำเข้าตารางกระดาษ
const B = boot();
const call = (fn, ...a) => { B._memo = {}; return JSON.parse(JSON.stringify(B[fn](...a))); };
B.setupMySchool();
const tok = call('apiLogin', 'admin', 'admin1234', false).token;
// ใช้ parser จาก Index.html (ตัวเดียวกับหน้าเว็บ)
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const fnSrc = html.slice(html.indexOf('const DAY_ALIAS'), html.indexOf('function ttTemplate'));
const P = {}; vm.runInNewContext(fnSrc + '; P.parse = parseTimetableText;', { P });
const parsed = P.parse(paper);
ok(parsed.errors.length === 0, 'อ่านข้อความตารางได้ทุกแถว ' + parsed.errors.slice(0, 2).join(';'));
ok(parsed.rows.filter(r => r.subject).length === paperEntries, `แยกช่องได้ ${parsed.rows.filter(r => r.subject).length}/${paperEntries} (ข้ามคอลัมน์พักกลางวัน, ช่องหลายบรรทัด)`);
let r = call('apiImportTimetable', tok, parsed.rows, { lock: true, prune: true });
st = r.state;
console.log('    report', JSON.stringify(r.report));
ok(r.report.classes === 59 && r.report.entries === paperEntries, 'นำเข้าครบ 59 ห้อง');
ok(r.report.created.classes === 0 && r.report.created.subjects === 0, 'จับคู่ห้องและวิชาที่มีอยู่ได้ (ไม่สร้างซ้ำ)');
ok(r.report.created.teachers === Object.keys(T).length, `สร้างครูจากชื่อในตาราง ${r.report.created.teachers} คน`);
ok(r.report.clashes === 0, 'ไม่มีครูชน');
const need = st.assignments.reduce((s, a) => s + a.periodsPerWeek, 0);
ok(need === st.timetable.length, `ภาระงานสอนตรงกับตารางเดิม (${need} คาบ)`);
ok(st.timetable.every(e => e.locked), 'ล็อกคาบที่นำเข้า');
const S2 = Object.fromEntries(st.subjects.map(s => [s.id, s]));
const thai41 = st.timetable.filter(e => st.classes.find(c => c.id === e.classId).name === 'ป.4/1' && S2[e.subjectId].name === 'ภาษาไทย');
ok(thai41.length === 4 && thai41.every(e => S2[e.subjectId].code === 'ท14101'), 'วิชาชื่อซ้ำ (ภาษาไทย) จับคู่รหัสตามชั้นถูก (ท14101)');
r = call('apiAutoSchedule', tok, { mode: 'fill' });
ok(r.report.added === 0, 'หลังนำเข้า กดจัดอัตโนมัติไม่เติมอะไรเพิ่ม');

// ---------- 3) ครูต่างชาติ 2 คน แทนคาบภาษาอังกฤษเดิม ห้องละ 1 คาบ (ป.1–ป.6)
const john = call('apiSave', tok, 'teachers', { name: 'Teacher John', department: 'ภาษาต่างประเทศ', maxPeriods: 30 }).saved[0];
const anna = call('apiSave', tok, 'teachers', { name: 'Teacher Anna', department: 'ภาษาต่างประเทศ', maxPeriods: 30 }).saved[0];
const fsub = call('apiSave', tok, 'subjects', { code: '', name: 'ภาษาอังกฤษ (ครูต่างชาติ)', department: 'ภาษาต่างประเทศ' }).saved[0];
const low = st.classes.filter(c => ['ป.1', 'ป.2', 'ป.3'].includes(c.level)).map(c => c.id);
const high = st.classes.filter(c => ['ป.4', 'ป.5', 'ป.6'].includes(c.level)).map(c => c.id);
call('apiSave', tok, 'assignments', { teacherId: john.id, subjectId: fsub.id, classIds: low, periodsPerWeek: 1, maxPerDay: 1, takeFrom: 'ภาษาอังกฤษ' });
call('apiSave', tok, 'assignments', { teacherId: anna.id, subjectId: fsub.id, classIds: high, periodsPerWeek: 1, maxPerDay: 1, takeFrom: 'ภาษาอังกฤษ' });
const engBefore = st.timetable.filter(e => S2[e.subjectId].name === 'ภาษาอังกฤษ').length;
let t0 = Date.now();
r = call('apiAutoSchedule', tok, { mode: 'fill' });
st = r.state;
console.log(`    foreign: added ${r.report.added}, replaced ${r.report.replaced}, unplaced ${JSON.stringify(r.report.unplaced)}, ${Date.now() - t0}ms, attempts ${r.report.attempts}`);
ok(r.report.added === 54 && r.report.replaced === 54, 'วางครูต่างชาติครบ 54 ห้อง โดยแทนคาบอังกฤษเดิม');
const S3 = Object.fromEntries(st.subjects.map(s => [s.id, s]));
const engAfter = st.timetable.filter(e => S3[e.subjectId].name === 'ภาษาอังกฤษ').length;
ok(engBefore - engAfter === 54, `คาบอังกฤษเดิมลดลง 54 (${engBefore}→${engAfter})`);
const seen = {}; let clash = 0;
st.timetable.forEach(e => [e.teacherId && 't' + e.teacherId, 'c' + e.classId].forEach(k => { if (!k) return; const kk = k + '|' + e.day + '|' + e.periodId; if (seen[kk]) clash++; seen[kk] = 1; }));
ok(clash === 0, 'ครูต่างชาติไม่ชนกันเอง และไม่มีครู/ห้องชน');
const engNeed = st.assignments.filter(a => S3[a.subjectId].name === 'ภาษาอังกฤษ').reduce((s, a) => s + a.periodsPerWeek, 0);
ok(engNeed === engAfter, 'ภาระงานอังกฤษเดิมลดตาม (ครูไทยภาระลดลง)');
ok(st.timetable.length === st.assignments.reduce((s, a) => s + a.periodsPerWeek, 0), 'จำนวนคาบรวมเท่าเดิม');
r = call('apiAutoSchedule', tok, { mode: 'fill' });
ok(r.report.added === 0, 'กดซ้ำไม่แทนคาบเพิ่ม');
console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED'); process.exit(fails ? 1 : 0);
