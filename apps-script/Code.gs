/**
 * ระบบจัดตารางสอน (School Timetable System)
 * Google Apps Script + Google Sheets
 *
 * ใช้ได้ 2 แบบ:
 *   ก) หน้าเว็บอยู่บน GitHub Pages แล้วเรียก API นี้ผ่าน doPost (แนะนำ)
 *   ข) หน้าเว็บอยู่ใน Apps Script เอง (ต้องมีไฟล์ HTML ชื่อ Index ในโปรเจกต์)
 *
 * วิธีติดตั้งโดยย่อ (ดูรายละเอียดในคู่มือ):
 *   1) สร้าง Google Sheet ใหม่ > ส่วนขยาย > Apps Script
 *   2) วางไฟล์ Code.gs และสร้างไฟล์ HTML ชื่อ Index แล้ววางโค้ด
 *   3) เลือกฟังก์ชัน setup แล้วกด "เรียกใช้" (อนุญาตสิทธิ์ครั้งแรก)
 *   4) ทำให้ใช้งานได้ > การทำให้ใช้งานได้รายการใหม่ > เว็บแอป
 *      - เรียกใช้ในฐานะ: ฉัน
 *      - ผู้ที่มีสิทธิ์เข้าถึง: ทุกคน
 *   5) เข้าระบบด้วย admin / admin1234 แล้วเปลี่ยนรหัสผ่านทันที
 */

var APP_VERSION = '1.4.0';

var SCHEMA = {
  Settings:    ['key', 'value'],
  Users:       ['id', 'username', 'passwordHash', 'salt', 'displayName', 'role', 'teacherId', 'active', 'mustChange', 'createdAt'],
  Teachers:    ['id', 'name', 'department', 'maxPeriods', 'unavailable', 'note'],
  Subjects:    ['id', 'code', 'name', 'department', 'color'],
  Classes:     ['id', 'name', 'level', 'advisorId', 'homeroom'],
  Rooms:       ['id', 'name', 'type', 'capacity'],
  Periods:     ['id', 'order', 'label', 'start', 'end', 'isBreak'],
  Assignments: ['id', 'teacherId', 'subjectId', 'classId', 'roomId', 'periodsPerWeek', 'maxPerDay', 'fixedSlots', 'takeFrom'],
  Timetable:   ['id', 'day', 'periodId', 'classId', 'subjectId', 'teacherId', 'roomId', 'assignmentId', 'locked', 'note'],
  Assets:      ['key', 'value']
};

var NUM_COLS  = { maxPeriods: 1, capacity: 1, order: 1, periodsPerWeek: 1, maxPerDay: 1, day: 1 };
var BOOL_COLS = { active: 1, mustChange: 1, isBreak: 1, locked: 1 };
var TIME_COLS = { start: 1, end: 1 };

var ROLES = ['admin', 'academic', 'executive', 'teacher'];
var EDIT_ROLES = ['admin', 'academic'];

/** ชื่อชนิดข้อมูลที่หน้าเว็บส่งมา -> ชื่อชีต */
var ENTITY = {
  teachers: 'Teachers',
  subjects: 'Subjects',
  classes: 'Classes',
  rooms: 'Rooms',
  periods: 'Periods',
  assignments: 'Assignments'
};

var DEFAULT_SETTINGS = {
  schoolName: 'โรงเรียนของฉัน',
  academicYear: '2569',
  term: '2',
  days: '5',
  // หัวกระดาษตอนพิมพ์ตารางเรียน: {ชั้น} {ชั้นย่อ} {ห้องประจำ} {ครูประจำชั้น} {ภาคเรียน} {ปีการศึกษา} {โรงเรียน}
  // ข้อความใน [ ] จะถูกตัดออกถ้าข้อมูลข้างในว่าง
  printTitle: 'ตารางเรียนนักเรียน {ชั้นย่อ} [ห้องเรียนประจำ {ห้องประจำ}] ภาคเรียนที่ {ภาคเรียน}/{ปีการศึกษา} {โรงเรียน}',
  // ช่องลงชื่อท้ายตาราง คั่นด้วย |
  printSign: 'ผู้ช่วยฯฝ่ายวิชาการ|ผู้อำนวยการ'
};

var SUBJECT_COLORS = ['#4f46e5', '#0891b2', '#059669', '#d97706', '#dc2626', '#7c3aed', '#db2777', '#2563eb', '#65a30d', '#ea580c', '#0d9488', '#9333ea'];

var SESSION_HOURS_SHORT = 12;
var SESSION_DAYS_REMEMBER = 7;
var HASH_ROUNDS = 300;

/* =========================================================
 * Web app entry
 * ========================================================= */

function doGet() {
  var title = 'ระบบจัดตารางสอน';
  try {
    var s = getSettings_();
    if (s.schoolName) title = s.schoolName + ' · ระบบจัดตารางสอน';
  } catch (e) { /* ยังไม่ได้ setup */ }
  try {
    return HtmlService.createHtmlOutputFromFile('Index')
      .setTitle(title)
      .addMetaTag('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover')
      .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
  } catch (e) {
    // ไม่มีไฟล์ Index = ใช้หน้าเว็บบน GitHub Pages แทน
    return ContentService.createTextOutput(JSON.stringify({ ok: true, service: 'timetable-api', version: APP_VERSION }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

/**
 * API สำหรับหน้าเว็บที่อยู่นอก Apps Script (เช่น GitHub Pages)
 * หน้าเว็บส่ง POST แบบ text/plain: {"fn": "apiLogin", "args": [...]}
 * ตอบกลับ JSON: {"ok": true, "data": ...} หรือ {"ok": false, "error": "ข้อความ"}
 * (ส่งเป็น text/plain เพื่อไม่ให้เบราว์เซอร์ส่ง preflight ซึ่ง Apps Script ไม่รองรับ)
 */
function doPost(e) {
  var API = {
    apiPublicInfo: apiPublicInfo, apiGetLogo: apiGetLogo, apiSaveLogo: apiSaveLogo,
    apiLogin: apiLogin, apiLogout: apiLogout, apiBootstrap: apiBootstrap, apiChangePassword: apiChangePassword,
    apiSave: apiSave, apiDelete: apiDelete, apiImport: apiImport, apiImportTimetable: apiImportTimetable,
    apiUpdateAssignmentTeachers: apiUpdateAssignmentTeachers, apiUpdateAdvisors: apiUpdateAdvisors,
    apiSaveSlot: apiSaveSlot, apiDeleteSlot: apiDeleteSlot, apiToggleLock: apiToggleLock,
    apiAutoSchedule: apiAutoSchedule, apiClearTimetable: apiClearTimetable,
    apiSaveSettings: apiSaveSettings, apiSaveUser: apiSaveUser, apiDeleteUser: apiDeleteUser,
    apiCreateTeacherAccounts: apiCreateTeacherAccounts, apiGetTemplates: apiGetTemplates, apiApplySchoolTemplate: apiApplySchoolTemplate
  };
  var out;
  try {
    var body = e && e.postData && e.postData.contents;
    if (!body) throw new Error('ไม่มีข้อมูลคำขอ');
    if (body.length > 2000000) throw new Error('ข้อมูลใหญ่เกินไป');
    var req = JSON.parse(body);
    var fn = API.hasOwnProperty(req.fn) ? API[req.fn] : null;
    if (!fn) throw new Error('ไม่รู้จักคำสั่ง ' + String(req.fn).slice(0, 40));
    var args = Array.isArray(req.args) ? req.args : [];
    _memo = {};
    var data = fn.apply(null, args);
    out = { ok: true, data: data === undefined ? null : data };
  } catch (err) {
    out = { ok: false, error: String((err && err.message) || err).replace(/^Exception:\s*/, '') };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

/* =========================================================
 * Setup / maintenance (เรียกจากหน้า Apps Script editor)
 * ========================================================= */

/** สร้างชีตทั้งหมด ค่าตั้งต้น คาบเรียน และผู้ดูแลระบบ (เรียกซ้ำได้ ไม่ลบข้อมูลเดิม) */
function setup() {
  var props = PropertiesService.getScriptProperties();
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss && !props.getProperty('SPREADSHEET_ID')) {
    // โปรเจกต์แบบแยก (เช่น สร้างด้วย clasp) ไม่มี Sheet ผูกอยู่ → สร้างไฟล์ฐานข้อมูลใหม่ใน Drive
    ss = SpreadsheetApp.create('ระบบจัดตารางสอน — ฐานข้อมูล');
    Logger.log('สร้าง Google Sheet ฐานข้อมูลแล้ว: ' + ss.getUrl());
  }
  if (ss) props.setProperty('SPREADSHEET_ID', ss.getId());
  // สร้างชีตที่ยังไม่มี และอัปเดตหัวคอลัมน์ให้ตรงกับเวอร์ชันล่าสุด (ไม่ลบข้อมูลเดิม)
  Object.keys(SCHEMA).forEach(function (name) {
    var sh = sheet_(name);
    sh.getRange(1, 1, 1, SCHEMA[name].length).setValues([SCHEMA[name]]).setFontWeight('bold').setBackground('#e8eaf6');
  });

  var settings = getSettings_();
  var rows = [];
  Object.keys(DEFAULT_SETTINGS).forEach(function (k) {
    rows.push({ key: k, value: settings[k] !== undefined && settings[k] !== '' ? settings[k] : DEFAULT_SETTINGS[k] });
  });
  Object.keys(settings).forEach(function (k) {
    if (DEFAULT_SETTINGS[k] === undefined) rows.push({ key: k, value: settings[k] });
  });
  writeAll_('Settings', rows);

  if (readAll_('Periods').length === 0) {
    var def = [
      ['1', '08:30', '09:20', false], ['2', '09:20', '10:10', false], ['3', '10:10', '11:00', false],
      ['4', '11:00', '11:50', false], ['พักกลางวัน', '11:50', '12:50', true], ['5', '12:50', '13:40', false],
      ['6', '13:40', '14:30', false], ['7', '14:30', '15:20', false], ['8', '15:20', '16:10', false]
    ];
    writeAll_('Periods', def.map(function (p, i) {
      return { id: newId_('P'), order: i + 1, label: p[0], start: p[1], end: p[2], isBreak: p[3] };
    }));
  }

  var users = readAll_('Users');
  if (!users.some(function (u) { return u.role === 'admin'; })) {
    var salt = newSalt_();
    users.push({
      id: newId_('U'), username: 'admin', passwordHash: hash_('admin1234', salt), salt: salt,
      displayName: 'ผู้ดูแลระบบ', role: 'admin', teacherId: '', active: true, mustChange: true,
      createdAt: new Date().toISOString()
    });
    writeAll_('Users', users);
  }
  Logger.log('ตั้งค่าเสร็จแล้ว: เข้าระบบด้วย admin / admin1234 แล้วเปลี่ยนรหัสผ่านทันที');
}

/** ใส่ข้อมูลตัวอย่าง (ครู วิชา ชั้นเรียน ภาระงานสอน) สำหรับทดลองระบบ */
function loadSampleData() {
  setup();
  var dept = ['ภาษาไทย', 'คณิตศาสตร์', 'วิทยาศาสตร์', 'สังคมศึกษา', 'ภาษาต่างประเทศ', 'สุขศึกษาและพลศึกษา', 'ศิลปะ', 'การงานอาชีพ', 'กิจกรรมพัฒนาผู้เรียน'];
  var T = [
    ['ครูสมศรี ใจดี', 0], ['ครูประเสริฐ เก่งเลข', 1], ['ครูวิไล รักคำนวณ', 1], ['ครูอนันต์ ทดลอง', 2],
    ['ครูมาลี วิทยา', 2], ['ครูสมชาย ไทยแท้', 3], ['ครูจันทร์เพ็ญ English', 4], ['ครูธนา แข็งแรง', 5],
    ['ครูศิริพร ศิลป์งาม', 6], ['ครูบุญมี ช่างคิด', 7], ['ครูกาญจนา แนะแนว', 8]
  ].map(function (t) { return { id: newId_('T'), name: t[0], department: dept[t[1]], maxPeriods: 22, unavailable: '', note: '' }; });

  var S = [
    ['ท21101', 'ภาษาไทย', 0], ['ค21101', 'คณิตศาสตร์', 1], ['ว21101', 'วิทยาศาสตร์', 2], ['ส21101', 'สังคมศึกษา', 3],
    ['ส21103', 'ประวัติศาสตร์', 3], ['อ21101', 'ภาษาอังกฤษ', 4], ['พ21101', 'สุขศึกษาและพลศึกษา', 5],
    ['ศ21101', 'ศิลปะ', 6], ['ง21101', 'การงานอาชีพ', 7], ['ว21103', 'วิทยาการคำนวณ', 2], ['ก21901', 'แนะแนว', 8]
  ].map(function (s, i) { return { id: newId_('S'), code: s[0], name: s[1], department: dept[s[2]], color: SUBJECT_COLORS[i % SUBJECT_COLORS.length] }; });

  var C = ['ม.1/1', 'ม.1/2', 'ม.2/1', 'ม.2/2'].map(function (n) { return { id: newId_('C'), name: n, level: n.split('/')[0], advisorId: '' }; });
  var R = [['ห้องวิทย์ 1', 'ห้องปฏิบัติการ'], ['ห้องคอม 1', 'ห้องคอมพิวเตอร์'], ['สนามกีฬา', 'สนาม']]
    .map(function (r) { return { id: newId_('R'), name: r[0], type: r[1], capacity: 40 }; });

  // [วิชา, ครู(ม.1), ครู(ม.2), คาบ/สัปดาห์, ห้อง]
  var plan = [[0, 0, 0, 3, ''], [1, 1, 2, 4, ''], [2, 3, 4, 3, 0], [3, 5, 5, 2, ''], [4, 5, 5, 1, ''], [5, 6, 6, 3, ''],
              [6, 7, 7, 2, 2], [7, 8, 8, 2, ''], [8, 9, 9, 2, ''], [9, 9, 3, 1, 1], [10, 10, 10, 1, '']];
  var A = [];
  C.forEach(function (c, ci) {
    plan.forEach(function (p) {
      A.push({ id: newId_('A'), teacherId: T[ci < 2 ? p[1] : p[2]].id, subjectId: S[p[0]].id, classId: c.id,
               roomId: p[4] === '' ? '' : R[p[4]].id, periodsPerWeek: p[3], maxPerDay: p[3] >= 4 ? 2 : 1 });
    });
  });
  writeAll_('Teachers', T); writeAll_('Subjects', S); writeAll_('Classes', C); writeAll_('Rooms', R);
  writeAll_('Assignments', A); writeAll_('Timetable', []);
  Logger.log('ใส่ข้อมูลตัวอย่างแล้ว');
}

/* =========================================================
 * แม่แบบโครงสร้างโรงเรียน (อนุบาล – ประถมศึกษา)
 * ---------------------------------------------------------
 * คาบ/สัปดาห์ด้านล่างอิงโครงสร้างเวลาเรียนตามหลักสูตรแกนกลางฯ 2551 (ปรับปรุง 2560)
 * (ชั่วโมง/ปี ÷ 40 สัปดาห์) และนโยบายภาษาอังกฤษ ป.1–3 = 200 ชม./ปี
 * โรงเรียนที่ใช้หลักสูตรปี 2568 หรือมีโครงสร้างของตัวเอง แก้ตัวเลขได้ที่นี่
 * หรือแก้ในหน้า "ภาระงานสอน" หลังสร้างแล้ว
 *   teacher: 'adv' = ครูประจำชั้นสอน, 'none' = ไม่ต้องมีครู (เช่น นอนกลางวัน)
 *   fixed:   'daily:5' = ล็อกไว้คาบที่ชื่อ "5" ทุกวัน
 * ========================================================= */

var DEPT_COLORS = {
  'ภาษาไทย': '#4f46e5', 'คณิตศาสตร์': '#0891b2', 'วิทยาศาสตร์และเทคโนโลยี': '#059669',
  'สังคมศึกษา ศาสนา และวัฒนธรรม': '#d97706', 'สุขศึกษาและพลศึกษา': '#dc2626', 'ศิลปะ': '#db2777',
  'การงานอาชีพ': '#65a30d', 'ภาษาต่างประเทศ': '#7c3aed', 'กิจกรรมพัฒนาผู้เรียน': '#0d9488', 'ปฐมวัย': '#ea580c'
};

var KINDER_SUBJECTS = [
  { name: 'กิจกรรมเคลื่อนไหวและจังหวะ', dept: 'ปฐมวัย', ppw: 5, teacher: 'adv' },
  { name: 'กิจกรรมเสริมประสบการณ์', dept: 'ปฐมวัย', ppw: 5, teacher: 'adv' },
  { name: 'กิจกรรมศิลปะสร้างสรรค์', dept: 'ปฐมวัย', ppw: 5, teacher: 'adv' },
  { name: 'กิจกรรมเล่นตามมุม', dept: 'ปฐมวัย', ppw: 5, teacher: 'adv' },
  { name: 'กิจกรรมเล่นกลางแจ้ง', dept: 'ปฐมวัย', ppw: 4, teacher: 'adv' },
  { name: 'เกมการศึกษา', dept: 'ปฐมวัย', ppw: 4, teacher: 'adv' },
  { name: 'ภาษาอังกฤษปฐมวัย', dept: 'ภาษาต่างประเทศ', ppw: 2 },
  { name: 'พักผ่อน (นอนกลางวัน)', dept: 'ปฐมวัย', ppw: 5, teacher: 'none', fixed: 'daily:5' }
];

function primarySubjects_(g) {
  var lower = g <= 3;
  var c = function (prefix, tail) { return prefix + '1' + g + tail; };
  return [
    { code: c('ท', '101'), name: 'ภาษาไทย', dept: 'ภาษาไทย', ppw: lower ? 5 : 4, maxPerDay: 1 },
    { code: c('ค', '101'), name: 'คณิตศาสตร์', dept: 'คณิตศาสตร์', ppw: lower ? 5 : 4, maxPerDay: 1 },
    { code: c('ว', '101'), name: 'วิทยาศาสตร์', dept: 'วิทยาศาสตร์และเทคโนโลยี', ppw: 2 },
    { code: c('ว', '103'), name: 'วิทยาการคำนวณ', dept: 'วิทยาศาสตร์และเทคโนโลยี', ppw: 1 },
    { code: c('ส', '101'), name: 'สังคมศึกษา', dept: 'สังคมศึกษา ศาสนา และวัฒนธรรม', ppw: 2 },
    { code: c('ส', '102'), name: 'ประวัติศาสตร์', dept: 'สังคมศึกษา ศาสนา และวัฒนธรรม', ppw: 1 },
    { code: c('พ', '101'), name: 'สุขศึกษาและพลศึกษา', dept: 'สุขศึกษาและพลศึกษา', ppw: 2 },
    { code: c('ศ', '101'), name: 'ศิลปะ', dept: 'ศิลปะ', ppw: 2 },
    { code: c('ง', '101'), name: 'การงานอาชีพ', dept: 'การงานอาชีพ', ppw: lower ? 1 : 2 },
    { code: c('อ', '101'), name: 'ภาษาอังกฤษ', dept: 'ภาษาต่างประเทศ', ppw: lower ? 5 : 2, maxPerDay: 1 },
    { code: c('ส', '231'), name: 'หน้าที่พลเมือง', dept: 'สังคมศึกษา ศาสนา และวัฒนธรรม', ppw: 1 },
    { code: '', name: 'แนะแนว', dept: 'กิจกรรมพัฒนาผู้เรียน', ppw: 1, teacher: 'adv' },
    { code: '', name: 'ลูกเสือ-เนตรนารี', dept: 'กิจกรรมพัฒนาผู้เรียน', ppw: 1, teacher: 'adv' },
    { code: '', name: 'ชุมนุม', dept: 'กิจกรรมพัฒนาผู้เรียน', ppw: 1 }
  ];
}

var LEVELS = ['อ.1', 'อ.2', 'อ.3', 'ป.1', 'ป.2', 'ป.3', 'ป.4', 'ป.5', 'ป.6'];

function levelTemplate_(level) {
  if (level.charAt(0) === 'อ') return KINDER_SUBJECTS;
  return primarySubjects_(Number(level.split('.')[1]));
}

/** คาบเรียน 7 คาบ คาบละ 60 นาที พักกลางวัน 11:30–12:30 */
var PERIODS_7x60 = [
  ['1', '08:30', '09:30', false], ['2', '09:30', '10:30', false], ['3', '10:30', '11:30', false],
  ['พักเที่ยง', '11:30', '12:30', true], ['4', '12:30', '13:30', false], ['5', '13:30', '14:30', false],
  ['6', '14:30', '15:30', false], ['7', '15:30', '16:30', false]
];

/** ส่งแม่แบบให้หน้าเว็บแสดงตัวอย่าง */
function apiGetTemplates(token) {
  requireUser_(token, ['admin']);
  var out = {};
  LEVELS.forEach(function (l) { out[l] = levelTemplate_(l); });
  return { levels: LEVELS, templates: out, periods: PERIODS_7x60 };
}

/**
 * สร้างโครงสร้างโรงเรียน
 * opts = { rooms: {'อ.3': 5, 'ป.1': 9, ...}, replacePeriods: bool, createAssignments: bool }
 */
function apiApplySchoolTemplate(token, opts) {
  var user = requireUser_(token, ['admin']);
  return withLock_(function () {
    var summary = applySchoolTemplate_(opts || {});
    return { state: state_(user), summary: summary };
  });
}

function applySchoolTemplate_(opts) {
  var summary = { classes: 0, subjects: 0, assignments: 0, periods: 0 };
  var rooms = opts.rooms || {};

  if (opts.replacePeriods) {
    writeAll_('Timetable', []);
    writeAll_('Periods', PERIODS_7x60.map(function (p, i) {
      return { id: newId_('P'), order: i + 1, label: p[0], start: p[1], end: p[2], isBreak: p[3] };
    }));
    summary.periods = PERIODS_7x60.length;
  }
  var periods = readAll_('Periods');
  var days = Number(getSettings_().days) || 5;

  var classes = readAll_('Classes');
  var subjects = readAll_('Subjects');
  var assigns = readAll_('Assignments');

  LEVELS.forEach(function (level) {
    var n = Math.max(0, Math.min(30, Number(rooms[level]) || 0));
    if (!n) return;
    var levelClasses = [];
    for (var i = 1; i <= n; i++) {
      var name = level + '/' + i;
      var c = classes.filter(function (x) { return x.name === name; })[0];
      if (!c) {
        c = { id: newId_('C'), name: name, level: level, advisorId: '', homeroom: '' };
        classes.push(c);
        summary.classes++;
      }
      levelClasses.push(c);
    }
    if (opts.createAssignments === false) return;

    levelTemplate_(level).forEach(function (t) {
      var sub = subjects.filter(function (x) { return t.code ? x.code === t.code : (!x.code && x.name === t.name); })[0];
      if (!sub) {
        sub = { id: newId_('S'), code: t.code || '', name: t.name, department: t.dept, color: DEPT_COLORS[t.dept] || SUBJECT_COLORS[subjects.length % SUBJECT_COLORS.length] };
        subjects.push(sub);
        summary.subjects++;
      }
      var fixed = '';
      if (t.fixed && t.fixed.indexOf('daily:') === 0) {
        var label = t.fixed.split(':')[1];
        var p = periods.filter(function (x) { return String(x.label) === label && !x.isBreak; })[0];
        if (p) { var arr = []; for (var d = 1; d <= days; d++) arr.push(d + '@' + p.id); fixed = arr.join(','); }
      }
      levelClasses.forEach(function (c) {
        if (assigns.some(function (a) { return a.classId === c.id && a.subjectId === sub.id; })) return;
        assigns.push({
          id: newId_('A'), teacherId: t.teacher === 'adv' ? (c.advisorId || '') : '', subjectId: sub.id, classId: c.id,
          roomId: '', periodsPerWeek: t.ppw, maxPerDay: t.maxPerDay || 1, fixedSlots: fixed
        });
        summary.assignments++;
      });
    });
  });
  writeAll_('Classes', classes);
  writeAll_('Subjects', subjects);
  writeAll_('Assignments', assigns);
  return summary;
}

/**
 * ตั้งค่าโครงสร้างของโรงเรียนนี้ในครั้งเดียว (เรียกจาก editor หลัง setup)
 * อนุบาล 3 = 5 ห้อง, ป.1–ป.6 ชั้นละ 9 ห้อง, 7 คาบ คาบละ 60 นาที พักกลางวัน 11:30–12:30
 */
function setupMySchool() {
  setup();
  _memo = {};
  var s = applySchoolTemplate_({
    rooms: { 'อ.3': 5, 'ป.1': 9, 'ป.2': 9, 'ป.3': 9, 'ป.4': 9, 'ป.5': 9, 'ป.6': 9 },
    replacePeriods: readAll_('Timetable').length === 0,
    createAssignments: true
  });
  Logger.log('สร้างแล้ว: ชั้นเรียน ' + s.classes + ' ห้อง, รายวิชา ' + s.subjects + ', ภาระงานสอน ' + s.assignments + ' รายการ');
}

/** กู้รหัสผ่านผู้ดูแลระบบ: แก้ค่าในบรรทัดด้านล่างแล้วกดเรียกใช้จาก editor */
function resetAdminPassword() {
  var NEW_PASSWORD = 'admin1234';
  var users = readAll_('Users');
  var admin = users.filter(function (u) { return u.username === 'admin'; })[0];
  if (!admin) { setup(); return; }
  admin.salt = newSalt_();
  admin.passwordHash = hash_(NEW_PASSWORD, admin.salt);
  admin.active = true;
  admin.mustChange = true;
  writeAll_('Users', users);
  CacheService.getScriptCache().remove('fail_admin');
  Logger.log('รีเซ็ตรหัสผ่าน admin แล้ว');
}

/* =========================================================
 * Public API (เรียกจากหน้าเว็บผ่าน google.script.run)
 * ========================================================= */

/** ข้อมูลที่แสดงบนหน้าเข้าสู่ระบบ (ไม่ต้องล็อกอิน) */
function apiPublicInfo() {
  try {
    var s = getSettings_();
    return { schoolName: s.schoolName, academicYear: s.academicYear, term: s.term, logo: getLogo_() };
  } catch (e) {
    return { schoolName: '', notSetup: true };
  }
}

/** ตราโรงเรียน (data URL) — เก็บแบ่งเป็นหลายแถวในชีต Assets เพราะเซลล์หนึ่งเก็บข้อความได้ไม่เกิน 50,000 ตัวอักษร */
function getLogo_() {
  return readAll_('Assets').filter(function (r) { return r.key === 'logo'; }).map(function (r) { return r.value; }).join('');
}

function apiGetLogo() {
  try { return { logo: getLogo_() }; } catch (e) { return { logo: '' }; }
}

function apiSaveLogo(token, dataUrl) {
  requireUser_(token, ['admin']);
  dataUrl = String(dataUrl || '');
  if (dataUrl && !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+\/=]+$/.test(dataUrl)) throw new Error('ไฟล์รูปไม่ถูกต้อง');
  if (dataUrl.length > 400000) throw new Error('รูปใหญ่เกินไป');
  return withLock_(function () {
    var rows = readAll_('Assets').filter(function (r) { return r.key !== 'logo'; });
    for (var i = 0; i < dataUrl.length; i += 40000) rows.push({ key: 'logo', value: dataUrl.slice(i, i + 40000) });
    writeAll_('Assets', rows);
    return { logo: dataUrl };
  });
}

function apiLogin(username, password, remember) {
  username = String(username || '').trim().toLowerCase();
  password = String(password || '');
  if (!username || !password) throw new Error('กรุณากรอกชื่อผู้ใช้และรหัสผ่าน');

  var cache = CacheService.getScriptCache();
  var failKey = 'fail_' + username;
  var fails = Number(cache.get(failKey) || 0);
  if (fails >= 5) throw new Error('เข้าสู่ระบบผิดเกิน 5 ครั้ง กรุณารอ 5 นาทีแล้วลองใหม่');

  var user = readAll_('Users').filter(function (u) { return String(u.username).toLowerCase() === username; })[0];
  if (!user || !user.active || hash_(password, user.salt) !== user.passwordHash) {
    cache.put(failKey, String(fails + 1), 300);
    throw new Error('ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
  }
  cache.remove(failKey);
  cleanupSessions_();
  var token = newSession_(user.id, !!remember);
  return { token: token, state: state_(user) };
}

function apiLogout(token) {
  if (token) PropertiesService.getScriptProperties().deleteProperty('s_' + token);
  return true;
}

function apiBootstrap(token) {
  return state_(requireUser_(token));
}

/** บันทึกข้อมูลพื้นฐาน: teachers/subjects/classes/rooms/periods/assignments */
function apiSave(token, type, rec) {
  requireUser_(token, EDIT_ROLES);
  var sheetName = ENTITY[type];
  if (!sheetName) throw new Error('ไม่รู้จักชนิดข้อมูล: ' + type);
  return withLock_(function () {
    var rows = readAll_(sheetName);
    var saved = [];
    var input = [];
    var propagate_ = [];
    if (type === 'assignments' && !rec.id && rec.classIds && rec.classIds.length) {
      rec.classIds.forEach(function (cid) {
        var r = JSON.parse(JSON.stringify(rec)); delete r.classIds; r.classId = cid; input.push(r);
      });
    } else {
      input.push(rec);
    }
    input.forEach(function (r) {
      var clean = validate_(type, r, rows);
      if (clean.id) {
        var idx = indexOf_(rows, clean.id);
        if (idx < 0) throw new Error('ไม่พบข้อมูลที่ต้องการแก้ไข');
        if (type === 'assignments') propagate_.push({ before: rows[idx], after: clean });
        rows[idx] = clean;
      } else {
        clean.id = newId_(sheetName.charAt(0));
        rows.push(clean);
      }
      saved.push(clean);
    });
    if (type === 'periods') rows.sort(function (a, b) { return a.order - b.order; });
    writeAll_(sheetName, rows);
    var touched = propagate_.length ? propagateAssignments_(propagate_) : [];
    return { saved: saved, timetable: touched.length ? readAll_('Timetable') : null };
  });
}

/** ลบข้อมูลพื้นฐาน พร้อมลบ/ล้างข้อมูลที่อ้างถึง แล้วส่งสถานะทั้งหมดกลับ */
function apiDelete(token, type, id) {
  var user = requireUser_(token, EDIT_ROLES);
  var sheetName = ENTITY[type];
  if (!sheetName) throw new Error('ไม่รู้จักชนิดข้อมูล: ' + type);
  return withLock_(function () {
    var rows = readAll_(sheetName).filter(function (r) { return r.id !== id; });
    writeAll_(sheetName, rows);
    var tt = readAll_('Timetable');
    var asg = readAll_('Assignments');
    if (type === 'teachers' || type === 'subjects' || type === 'classes') {
      var key = { teachers: 'teacherId', subjects: 'subjectId', classes: 'classId' }[type];
      writeAll_('Assignments', asg.filter(function (a) { return a[key] !== id; }));
      writeAll_('Timetable', tt.filter(function (e) { return e[key] !== id; }));
      if (type === 'teachers') {
        var users = readAll_('Users');
        users.forEach(function (u) { if (u.teacherId === id) u.teacherId = ''; });
        writeAll_('Users', users);
        var cls = readAll_('Classes');
        cls.forEach(function (c) { if (c.advisorId === id) c.advisorId = ''; });
        writeAll_('Classes', cls);
      }
    } else if (type === 'rooms') {
      asg.forEach(function (a) { if (a.roomId === id) a.roomId = ''; });
      tt.forEach(function (e) { if (e.roomId === id) e.roomId = ''; });
      writeAll_('Assignments', asg); writeAll_('Timetable', tt);
    } else if (type === 'periods') {
      writeAll_('Timetable', tt.filter(function (e) { return e.periodId !== id; }));
    } else if (type === 'assignments') {
      writeAll_('Timetable', tt.filter(function (e) { return e.assignmentId !== id; }));
    }
    return state_(user);
  });
}

/**
 * แก้ครูผู้สอนของภาระงานหลายรายการพร้อมกัน (จากหน้า "มอบหมายครูรายระดับชั้น")
 * changes = [{id, teacherId}]
 */
function apiUpdateAssignmentTeachers(token, changes) {
  var user = requireUser_(token, EDIT_ROLES);
  if (!changes || !changes.length) return state_(user);
  return withLock_(function () {
    var rows = readAll_('Assignments');
    var teachers = {};
    readAll_('Teachers').forEach(function (t) { teachers[t.id] = 1; });
    var pairs = [];
    changes.forEach(function (c) {
      var idx = indexOf_(rows, String(c.id));
      if (idx < 0) return;
      var tid = String(c.teacherId || '');
      if (tid && !teachers[tid]) throw new Error('ไม่พบรายชื่อครูที่เลือก');
      var before = JSON.parse(JSON.stringify(rows[idx]));
      rows[idx].teacherId = tid;
      pairs.push({ before: before, after: rows[idx] });
    });
    writeAll_('Assignments', rows);
    propagateAssignments_(pairs);
    return state_(user);
  });
}

/** ตั้งครูประจำชั้นหลายห้องพร้อมกัน: changes = [{id, advisorId}] */
function apiUpdateAdvisors(token, changes) {
  var user = requireUser_(token, EDIT_ROLES);
  return withLock_(function () {
    var cls = readAll_('Classes');
    (changes || []).forEach(function (c) {
      var idx = indexOf_(cls, String(c.id));
      if (idx >= 0) cls[idx].advisorId = String(c.advisorId || '');
    });
    writeAll_('Classes', cls);
    return state_(user);
  });
}

/** เมื่อแก้ภาระงานสอน ให้คาบในตารางที่มาจากภาระงานนั้นเปลี่ยนตาม (ครู วิชา ชั้น ห้อง) */
function propagateAssignments_(pairs) {
  var map = {};
  pairs.forEach(function (p) { map[p.after.id] = p; });
  var tt = readAll_('Timetable');
  var touched = [];
  tt.forEach(function (e) {
    var p = map[e.assignmentId];
    if (!p) return;
    e.teacherId = p.after.teacherId;
    e.subjectId = p.after.subjectId;
    e.classId = p.after.classId;
    if (e.roomId === p.before.roomId) e.roomId = p.after.roomId;
    touched.push(e.id);
  });
  if (touched.length) writeAll_('Timetable', tt);
  return touched;
}

/** นำเข้าหลายรายการพร้อมกัน (วางจาก Excel/Sheets) */
function apiImport(token, type, list) {
  var user = requireUser_(token, EDIT_ROLES);
  var sheetName = ENTITY[type];
  if (!sheetName || type === 'assignments') throw new Error('นำเข้าข้อมูลชนิดนี้ไม่ได้');
  if (!list || !list.length) throw new Error('ไม่มีข้อมูลให้นำเข้า');
  if (list.length > 500) throw new Error('นำเข้าได้ครั้งละไม่เกิน 500 รายการ');
  return withLock_(function () {
    var rows = readAll_(sheetName);
    list.forEach(function (r, i) {
      delete r.id;
      try {
        var clean = validate_(type, r, rows);
        clean.id = newId_(sheetName.charAt(0));
        rows.push(clean);
      } catch (e) {
        throw new Error('แถวที่ ' + (i + 1) + ': ' + e.message);
      }
    });
    if (type === 'periods') rows.sort(function (a, b) { return a.order - b.order; });
    writeAll_(sheetName, rows);
    return state_(user);
  });
}

/**
 * นำเข้าตารางเรียนเดิม (เช่น พิมพ์จากกระดาษ)
 * rows = [{cls, day, slot, subject, teacher, room, line}]
 *   slot = ลำดับคาบสอนของวัน (1..N ไม่นับช่วงพัก)
 * opts = {lock: bool, prune: bool}
 *   lock  = ล็อกคาบที่นำเข้า (จัดใหม่ทั้งหมดแล้วไม่หาย)
 *   prune = ลบภาระงานของห้องที่นำเข้า ที่ไม่มีในตารางเดิม (กันระบบเติมวิชาที่ไม่ได้เรียนจริง)
 * ห้อง วิชา ครู ห้องพิเศษ ที่ยังไม่มีในระบบจะถูกสร้างให้อัตโนมัติ
 */
function apiImportTimetable(token, rows, opts) {
  var user = requireUser_(token, EDIT_ROLES);
  opts = opts || {};
  if (!rows || !rows.length) throw new Error('ไม่มีข้อมูลตาราง');
  if (rows.length > 5000) throw new Error('นำเข้าได้ครั้งละไม่เกิน 5,000 ช่อง');
  return withLock_(function () {
    var st = rawState_();
    var days = Number(st.settings.days) || 5;
    var teach = st.periods.filter(function (p) { return !p.isBreak; });
    var norm = function (x) { return String(x == null ? '' : x).replace(/\s+/g, ' ').trim(); };
    var key = function (x) { return norm(x).toLowerCase().replace(/^(ครู|t\.|teacher|mr\.?|ms\.?|mrs\.?)\s*/i, '').replace(/[\s.]/g, ''); };
    var classes = st.classes, subjects = st.subjects, teachers = st.teachers, rooms = st.rooms, assigns = st.assignments;
    var created = { classes: 0, subjects: 0, teachers: 0, rooms: 0 };
    var errors = [];

    var findClass = function (name) {
      var k = norm(name).replace(/\s/g, '');
      // "6/9" หรือ "ป6/9" ให้ตรงกับ "ป.6/9" ที่มีในระบบ
      var tries = [k, k.replace(/^([ปอม])(\d)/, '$1.$2'), /^\d/.test(k) ? 'ป.' + k : ''];
      var c = null;
      for (var i = 0; i < tries.length && !c; i++) {
        if (!tries[i]) continue;
        c = classes.filter(function (x) { return x.name.replace(/\s/g, '') === tries[i]; })[0];
      }
      if (!c) {
        c = { id: newId_('C'), name: k, level: k.split('/')[0], advisorId: '', homeroom: '' };
        classes.push(c); created.classes++;
      }
      return c;
    };
    var gradeOf = function (c) { var m = String(c.level || c.name).match(/^ป\.?(\d)/); return m ? '1' + m[1] : ''; };
    var findSubject = function (text, c) {
      text = norm(text);
      var m = text.match(/^([ก-ฮA-Za-z]{1,2}\s?\d{5})\s*(.*)$/);
      if (m) {
        var code = m[1].replace(/\s/g, ''), nm = norm(m[2]);
        var byCode = subjects.filter(function (x) { return x.code === code; })[0];
        if (byCode) return byCode;
        var ns = { id: newId_('S'), code: code, name: nm || code, department: '', color: SUBJECT_COLORS[subjects.length % SUBJECT_COLORS.length] };
        subjects.push(ns); created.subjects++;
        return ns;
      }
      var cands = subjects.filter(function (x) { return key(x.name) === key(text); });
      if (cands.length > 1) {
        var g = gradeOf(c);
        var pref = cands.filter(function (x) { return g && x.code && x.code.substr(1, 2) === g; });
        if (pref.length) return pref[0];
        var noCode = cands.filter(function (x) { return !x.code; });
        if (noCode.length) return noCode[0];
      }
      if (cands.length) return cands[0];
      var sub = { id: newId_('S'), code: '', name: text, department: '', color: SUBJECT_COLORS[subjects.length % SUBJECT_COLORS.length] };
      subjects.push(sub); created.subjects++;
      return sub;
    };
    var findTeacher = function (text, sub) {
      text = norm(text);
      if (!text || text === '-') return '';
      var k = key(text);
      var t = teachers.filter(function (x) { return key(x.name) === k; })[0] ||
              (k.length >= 3 ? teachers.filter(function (x) { return key(x.name).indexOf(k) === 0; })[0] : null);
      if (!t) {
        t = { id: newId_('T'), name: text, department: sub.department || '', maxPeriods: 25, unavailable: '', note: '' };
        teachers.push(t); created.teachers++;
      }
      return t.id;
    };
    var findRoom = function (text) {
      text = norm(text);
      if (!text) return '';
      var r = rooms.filter(function (x) { return key(x.name) === key(text); })[0];
      if (!r) { r = { id: newId_('R'), name: text, type: '', capacity: 0 }; rooms.push(r); created.rooms++; }
      return r.id;
    };

    var imported = {}, cells = {};
    rows.forEach(function (r, i) {
      var line = r.line || (i + 1);
      var d = Number(r.day), slot = Number(r.slot);
      if (!norm(r.cls)) { errors.push('แถว ' + line + ': ไม่มีชื่อห้อง'); return; }
      if (!(d >= 1 && d <= days)) { errors.push('แถว ' + line + ': วันไม่ถูกต้อง'); return; }
      var p = teach[slot - 1];
      if (!p) { errors.push('แถว ' + line + ': คาบที่ ' + slot + ' เกินจำนวนคาบที่ตั้งไว้ (' + teach.length + ' คาบ)'); return; }
      var c = findClass(r.cls);
      imported[c.id] = 1;
      if (!norm(r.subject)) return;
      var sub = findSubject(r.subject, c);
      cells[c.id + '|' + d + '|' + p.id] = {
        id: newId_('E'), day: d, periodId: p.id, classId: c.id, subjectId: sub.id,
        teacherId: findTeacher(r.teacher, sub), roomId: findRoom(r.room), assignmentId: '', locked: opts.lock !== false, note: norm(r.note).slice(0, 200)
      };
    });
    var entries = Object.keys(cells).map(function (k) { return cells[k]; });
    if (!Object.keys(imported).length) throw new Error('ไม่พบข้อมูลที่นำเข้าได้' + (errors.length ? ': ' + errors[0] : ''));

    // สร้าง/ปรับภาระงานสอนให้ตรงกับตารางเดิม (จำนวนคาบ = ที่พบในตาราง, ครู = คนที่สอนบ่อยที่สุด)
    var groups = {};
    entries.forEach(function (e) {
      var g = groups[e.classId + '|' + e.subjectId] = groups[e.classId + '|' + e.subjectId] || { list: [], t: {}, r: {}, perDay: {} };
      g.list.push(e);
      if (e.teacherId) g.t[e.teacherId] = (g.t[e.teacherId] || 0) + 1;
      if (e.roomId) g.r[e.roomId] = (g.r[e.roomId] || 0) + 1;
      g.perDay[e.day] = (g.perDay[e.day] || 0) + 1;
    });
    var top = function (m) { var b = '', n = 0; Object.keys(m).forEach(function (x) { if (m[x] > n) { n = m[x]; b = x; } }); return b; };
    var keepA = {};
    Object.keys(groups).forEach(function (gk) {
      var g = groups[gk], cid = gk.split('|')[0], sid = gk.split('|')[1];
      var maxDay = 0; Object.keys(g.perDay).forEach(function (d) { maxDay = Math.max(maxDay, g.perDay[d]); });
      var a = assigns.filter(function (x) { return x.classId === cid && x.subjectId === sid; })[0];
      if (!a) {
        a = { id: newId_('A'), teacherId: '', subjectId: sid, classId: cid, roomId: '', periodsPerWeek: 0, maxPerDay: 1, fixedSlots: '', takeFrom: '' };
        assigns.push(a);
      }
      a.teacherId = top(g.t) || a.teacherId;
      a.roomId = top(g.r) || '';
      a.periodsPerWeek = g.list.length;
      a.maxPerDay = Math.max(a.maxPerDay || 1, maxDay);
      a.fixedSlots = '';
      // ช่องที่ไม่ได้พิมพ์ชื่อครู ใช้ครูของภาระงานนั้น
      // กิจกรรมรวม (มีหมายเหตุ เช่น "ป.6" แต่ไม่มีครู) ไม่ใส่ครู
      var groupOnly = !Object.keys(g.t).length && g.list.some(function (e) { return e.note; });
      if (groupOnly) a.teacherId = '';
      // ช่องที่ไม่ได้พิมพ์ชื่อครู ใช้ครูของภาระงานนั้น
      g.list.forEach(function (e) { e.assignmentId = a.id; if (!e.teacherId && !e.note) e.teacherId = a.teacherId; });
      keepA[a.id] = 1;
    });
    if (opts.prune !== false) {
      assigns = assigns.filter(function (a) { return !imported[a.classId] || keepA[a.id] || a.takeFrom; });
    }

    var tt = st.timetable.filter(function (e) { return !imported[e.classId]; }).concat(entries);

    // ห้องเรียนประจำ = ห้องที่ใช้บ่อยที่สุดของแต่ละห้อง (ถ้ายังไม่ได้ตั้งไว้)
    var roomName = {};
    rooms.forEach(function (x) { roomName[x.id] = x.name; });
    classes.forEach(function (c) {
      if (!imported[c.id] || c.homeroom) return;
      var cnt = {};
      entries.forEach(function (e) { if (e.classId === c.id && e.roomId) cnt[e.roomId] = (cnt[e.roomId] || 0) + 1; });
      var best = top(cnt);
      if (best && cnt[best] >= 3) c.homeroom = roomName[best];
    });

    // นับคาบที่ครูหรือห้องชนกัน
    var seen = {}, clashes = 0;
    tt.forEach(function (e) {
      [e.teacherId ? 't' + e.teacherId : '', e.roomId ? 'r' + e.roomId : ''].forEach(function (k) {
        if (!k) return;
        var kk = k + '|' + e.day + '|' + e.periodId;
        if (seen[kk]) clashes++;
        seen[kk] = 1;
      });
    });

    writeAll_('Classes', classes);
    writeAll_('Subjects', subjects);
    writeAll_('Teachers', teachers);
    writeAll_('Rooms', rooms);
    writeAll_('Assignments', assigns);
    writeAll_('Timetable', tt);
    return {
      state: state_(user),
      report: { classes: Object.keys(imported).length, entries: entries.length, created: created, errors: errors.slice(0, 50), errorCount: errors.length, clashes: clashes }
    };
  });
}

/**
 * วาง/ย้ายคาบสอน 1 ช่อง
 * slot = {id?, day, periodId, classId, assignmentId?, subjectId?, teacherId?, roomId?, note?}
 * ถ้ามีการชนและ force=false จะไม่บันทึก และส่งรายการที่ชนกลับไป
 */
function apiSaveSlot(token, slot, force) {
  requireUser_(token, EDIT_ROLES);
  return withLock_(function () {
    var st = rawState_();
    var tt = st.timetable;
    var s = {
      id: slot.id || '',
      day: Number(slot.day),
      periodId: String(slot.periodId || ''),
      classId: String(slot.classId || ''),
      subjectId: String(slot.subjectId || ''),
      teacherId: String(slot.teacherId || ''),
      roomId: String(slot.roomId || ''),
      assignmentId: String(slot.assignmentId || ''),
      locked: false,
      note: String(slot.note || '').slice(0, 200)
    };
    var moving = null;
    if (s.id) {
      moving = tt.filter(function (e) { return e.id === s.id; })[0];
      if (!moving) throw new Error('ไม่พบคาบที่ต้องการย้าย');
      if (moving.locked) throw new Error('คาบนี้ถูกล็อกไว้ ปลดล็อกก่อนจึงย้ายได้');
      if (!slot.assignmentId && !slot.subjectId) {
        s.assignmentId = moving.assignmentId; s.subjectId = moving.subjectId;
        s.teacherId = moving.teacherId; s.roomId = moving.roomId; s.note = moving.note;
      }
      if (!s.classId) s.classId = moving.classId;
    }
    if (s.assignmentId) {
      var a = st.assignments.filter(function (x) { return x.id === s.assignmentId; })[0];
      if (!a) throw new Error('ไม่พบภาระงานสอนนี้');
      s.subjectId = a.subjectId; s.teacherId = a.teacherId; s.classId = a.classId;
      if (!slot.roomId) s.roomId = a.roomId;
    }
    if (!s.classId || !s.subjectId) throw new Error('ต้องระบุชั้นเรียนและรายวิชา');
    var days = Number(st.settings.days) || 5;
    if (!(s.day >= 1 && s.day <= days)) throw new Error('วันไม่ถูกต้อง');
    var period = st.periods.filter(function (p) { return p.id === s.periodId; })[0];
    if (!period) throw new Error('ไม่พบคาบเรียน');
    if (period.isBreak) throw new Error('ช่วงพักไม่สามารถจัดคาบสอนได้');

    var others = tt.filter(function (e) { return e.id !== s.id; });
    var occupant = others.filter(function (e) { return e.classId === s.classId && e.day === s.day && e.periodId === s.periodId; })[0];
    var asgObj = s.assignmentId ? st.assignments.filter(function (x) { return x.id === s.assignmentId; })[0] : null;
    var subjName = function (id) { var x = st.subjects.filter(function (y) { return y.id === id; })[0]; return x ? x.name : ''; };
    // ภาระงานที่ตั้งให้แทนคาบวิชาเดิม วางทับคาบวิชานั้นได้ แม้คาบนั้นจะล็อกไว้
    var donorOk = !!(occupant && asgObj && asgObj.takeFrom && subjName(occupant.subjectId) === asgObj.takeFrom && occupant.assignmentId !== asgObj.id);
    if (occupant && occupant.locked && !donorOk) throw new Error('ช่องนี้มีคาบที่ถูกล็อกไว้');

    var conflicts = conflictsFor_(s, others.filter(function (e) { return e !== occupant; }), st);
    if (conflicts.length && !force) return { ok: false, conflicts: conflicts };

    var removedIds = [];
    if (occupant) removedIds.push(occupant.id);
    var next = others.filter(function (e) { return e !== occupant; });
    if (!s.id) s.id = newId_('E');
    next.push(s);
    writeAll_('Timetable', next);
    var assignments = null;
    if (donorOk && occupant.assignmentId) {
      var dec = {}; dec[occupant.assignmentId] = 1;
      assignments = reduceDonors_(dec);
    }
    return { ok: true, slot: s, removedIds: removedIds, assignments: assignments };
  });
}

function apiDeleteSlot(token, id) {
  requireUser_(token, EDIT_ROLES);
  return withLock_(function () {
    var tt = readAll_('Timetable');
    var e = tt.filter(function (x) { return x.id === id; })[0];
    if (!e) return { removedIds: [] };
    if (e.locked) throw new Error('คาบนี้ถูกล็อกไว้ ปลดล็อกก่อนจึงลบได้');
    writeAll_('Timetable', tt.filter(function (x) { return x.id !== id; }));
    return { removedIds: [id] };
  });
}

function apiToggleLock(token, id) {
  requireUser_(token, EDIT_ROLES);
  return withLock_(function () {
    var tt = readAll_('Timetable');
    var e = tt.filter(function (x) { return x.id === id; })[0];
    if (!e) throw new Error('ไม่พบคาบนี้');
    e.locked = !e.locked;
    writeAll_('Timetable', tt);
    return { slot: e };
  });
}

/**
 * จัดตารางอัตโนมัติ
 * opts = {mode: 'fill' | 'rebuild', classIds: [..] (ว่าง = ทุกชั้น)}
 *   fill    = เติมเฉพาะคาบที่ยังขาด ไม่แตะคาบเดิม
 *   rebuild = ลบคาบที่ไม่ได้ล็อก (ในชั้นที่เลือก) แล้วจัดใหม่ทั้งหมด
 */
function apiAutoSchedule(token, opts) {
  var user = requireUser_(token, EDIT_ROLES);
  opts = opts || {};
  return withLock_(function () {
    var st = rawState_();
    var result = autoSchedule_(st, { mode: opts.mode === 'rebuild' ? 'rebuild' : 'fill', classIds: opts.classIds || [], budgetMs: 25000 });
    writeAll_('Timetable', result.kept.concat(result.added));
    var replaced = 0;
    Object.keys(result.donorCount).forEach(function (k) { replaced += result.donorCount[k]; });
    if (replaced) reduceDonors_(result.donorCount);
    return { state: state_(user), report: { added: result.added.length, replaced: replaced, unplaced: result.unplaced, attempts: result.attempts } };
  });
}

/** ลดจำนวนคาบ/สัปดาห์ของภาระงานที่ถูกแบ่งคาบไปให้วิชาอื่น ({assignmentId: จำนวนที่ลด}) */
function reduceDonors_(dec) {
  var rows = readAll_('Assignments');
  rows.forEach(function (a) { if (dec[a.id]) a.periodsPerWeek = Math.max(0, a.periodsPerWeek - dec[a.id]); });
  rows = rows.filter(function (a) { return a.periodsPerWeek > 0; });
  writeAll_('Assignments', rows);
  return rows;
}

/** ล้างตาราง: opts = {classId?: string, keepLocked: bool} */
function apiClearTimetable(token, opts) {
  var user = requireUser_(token, EDIT_ROLES);
  opts = opts || {};
  return withLock_(function () {
    var tt = readAll_('Timetable').filter(function (e) {
      var inScope = !opts.classId || e.classId === opts.classId;
      if (!inScope) return true;
      return opts.keepLocked !== false && e.locked;
    });
    writeAll_('Timetable', tt);
    return state_(user);
  });
}

function apiSaveSettings(token, obj) {
  var user = requireUser_(token, ['admin']);
  return withLock_(function () {
    var cur = getSettings_();
    ['schoolName', 'academicYear', 'term', 'days', 'printTitle', 'printSign'].forEach(function (k) {
      if (obj[k] !== undefined) cur[k] = String(obj[k]).trim().slice(0, k.indexOf('print') === 0 ? 300 : 120);
    });
    if (!cur.printTitle) cur.printTitle = DEFAULT_SETTINGS.printTitle;
    var d = Number(cur.days);
    if (!(d >= 1 && d <= 7)) throw new Error('จำนวนวันเรียนต้องอยู่ระหว่าง 1–7');
    writeAll_('Settings', Object.keys(cur).map(function (k) { return { key: k, value: cur[k] }; }));
    return state_(user);
  });
}

function apiSaveUser(token, rec, newPassword) {
  var me = requireUser_(token, ['admin']);
  return withLock_(function () {
    var users = readAll_('Users');
    var username = String(rec.username || '').trim().toLowerCase();
    if (!/^[a-z0-9._-]{3,40}$/.test(username)) throw new Error('ชื่อผู้ใช้ต้องเป็น a-z, 0-9, . _ - ยาว 3–40 ตัว');
    if (users.some(function (u) { return u.username === username && u.id !== rec.id; })) throw new Error('ชื่อผู้ใช้นี้มีอยู่แล้ว');
    if (ROLES.indexOf(rec.role) < 0) throw new Error('สิทธิ์ไม่ถูกต้อง');
    var u;
    if (rec.id) {
      u = users.filter(function (x) { return x.id === rec.id; })[0];
      if (!u) throw new Error('ไม่พบผู้ใช้');
      if (u.id === me.id && (rec.role !== 'admin' || rec.active === false)) throw new Error('ไม่สามารถลดสิทธิ์หรือปิดบัญชีของตัวเองได้');
    } else {
      if (!newPassword) throw new Error('กรุณากำหนดรหัสผ่านเริ่มต้น');
      u = { id: newId_('U'), createdAt: new Date().toISOString(), mustChange: true };
      users.push(u);
    }
    u.username = username;
    u.displayName = String(rec.displayName || username).trim().slice(0, 100);
    u.role = rec.role;
    u.teacherId = String(rec.teacherId || '');
    u.active = rec.active !== false;
    if (newPassword) {
      checkPassword_(newPassword);
      u.salt = newSalt_();
      u.passwordHash = hash_(newPassword, u.salt);
      u.mustChange = u.id !== me.id;
    }
    writeAll_('Users', users);
    return state_(me);
  });
}

function apiDeleteUser(token, id) {
  var me = requireUser_(token, ['admin']);
  if (id === me.id) throw new Error('ไม่สามารถลบบัญชีของตัวเองได้');
  return withLock_(function () {
    writeAll_('Users', readAll_('Users').filter(function (u) { return u.id !== id; }));
    return state_(me);
  });
}

/** สร้างบัญชีให้ครูที่ยังไม่มีบัญชีทั้งหมด: ชื่อผู้ใช้ t001, t002 ... รหัสผ่านเริ่มต้นตามที่กำหนด */
function apiCreateTeacherAccounts(token, defaultPassword) {
  var me = requireUser_(token, ['admin']);
  checkPassword_(defaultPassword);
  return withLock_(function () {
    var users = readAll_('Users');
    var teachers = readAll_('Teachers');
    var has = {};
    users.forEach(function (u) { if (u.teacherId) has[u.teacherId] = 1; });
    var n = 1, created = [];
    teachers.forEach(function (t) {
      if (has[t.id]) return;
      var name;
      do { name = 't' + ('00' + n).slice(-3); n++; } while (users.some(function (u) { return u.username === name; }));
      var salt = newSalt_();
      var u = { id: newId_('U'), username: name, passwordHash: hash_(defaultPassword, salt), salt: salt,
                displayName: t.name, role: 'teacher', teacherId: t.id, active: true, mustChange: true,
                createdAt: new Date().toISOString() };
      users.push(u);
      created.push({ username: name, displayName: t.name });
    });
    writeAll_('Users', users);
    return { state: state_(me), created: created };
  });
}

function apiChangePassword(token, oldPassword, newPassword) {
  var me = requireUser_(token);
  return withLock_(function () {
    var users = readAll_('Users');
    var u = users.filter(function (x) { return x.id === me.id; })[0];
    if (hash_(String(oldPassword || ''), u.salt) !== u.passwordHash) throw new Error('รหัสผ่านเดิมไม่ถูกต้อง');
    checkPassword_(newPassword);
    if (newPassword === oldPassword) throw new Error('รหัสผ่านใหม่ต้องไม่ซ้ำกับรหัสเดิม');
    u.salt = newSalt_();
    u.passwordHash = hash_(newPassword, u.salt);
    u.mustChange = false;
    writeAll_('Users', users);
    return state_(u);
  });
}

/* =========================================================
 * State
 * ========================================================= */

function rawState_() {
  return {
    settings: getSettings_(),
    teachers: readAll_('Teachers'),
    subjects: readAll_('Subjects'),
    classes: readAll_('Classes'),
    rooms: readAll_('Rooms'),
    periods: readAll_('Periods').sort(function (a, b) { return a.order - b.order; }),
    assignments: readAll_('Assignments'),
    timetable: readAll_('Timetable')
  };
}

function state_(user) {
  var st = rawState_();
  st.user = publicUser_(user);
  st.users = user.role === 'admin' ? readAll_('Users').map(publicUser_) : [];
  st.version = APP_VERSION;
  return st;
}

function publicUser_(u) {
  return { id: u.id, username: u.username, displayName: u.displayName, role: u.role,
           teacherId: u.teacherId, active: u.active, mustChange: u.mustChange };
}

function getSettings_() {
  var o = {};
  readAll_('Settings').forEach(function (r) { if (r.key) o[r.key] = r.value; });
  Object.keys(DEFAULT_SETTINGS).forEach(function (k) { if (o[k] === undefined || o[k] === '') o[k] = DEFAULT_SETTINGS[k]; });
  return o;
}

/* =========================================================
 * Validation
 * ========================================================= */

function validate_(type, r, existing) {
  var s = function (v, max) { return String(v === undefined || v === null ? '' : v).trim().slice(0, max || 120); };
  var n = function (v, def) { var x = Number(v); return isFinite(x) && v !== '' && v !== null && v !== undefined ? x : def; };
  var out;
  var dupe = function (field, value, label) {
    var v = String(value).toLowerCase();
    if (existing.some(function (x) { return x.id !== r.id && String(x[field]).toLowerCase() === v; })) {
      throw new Error(label + ' "' + value + '" มีอยู่แล้ว');
    }
  };
  switch (type) {
    case 'teachers':
      out = { id: s(r.id), name: s(r.name), department: s(r.department), maxPeriods: Math.max(0, Math.min(60, n(r.maxPeriods, 20))),
              unavailable: s(r.unavailable, 2000), note: s(r.note, 300) };
      if (!out.name) throw new Error('กรุณากรอกชื่อครู');
      dupe('name', out.name, 'ชื่อครู');
      break;
    case 'subjects':
      out = { id: s(r.id), code: s(r.code, 30), name: s(r.name), department: s(r.department), color: s(r.color, 9) };
      if (!out.name) throw new Error('กรุณากรอกชื่อวิชา');
      if (!/^#[0-9a-fA-F]{6}$/.test(out.color)) out.color = SUBJECT_COLORS[existing.length % SUBJECT_COLORS.length];
      if (out.code) dupe('code', out.code, 'รหัสวิชา');
      break;
    case 'classes':
      out = { id: s(r.id), name: s(r.name, 40), level: s(r.level, 40), advisorId: s(r.advisorId), homeroom: s(r.homeroom, 40) };
      if (!out.name) throw new Error('กรุณากรอกชื่อชั้นเรียน');
      dupe('name', out.name, 'ชั้นเรียน');
      break;
    case 'rooms':
      out = { id: s(r.id), name: s(r.name, 60), type: s(r.type, 60), capacity: Math.max(0, n(r.capacity, 0)) };
      if (!out.name) throw new Error('กรุณากรอกชื่อห้อง');
      dupe('name', out.name, 'ห้อง');
      break;
    case 'periods':
      out = { id: s(r.id), order: n(r.order, existing.length + 1), label: s(r.label, 40), start: s(r.start, 5), end: s(r.end, 5), isBreak: !!r.isBreak };
      if (!out.label) throw new Error('กรุณากรอกชื่อคาบ');
      if (out.start && !/^\d{1,2}:\d{2}$/.test(out.start)) throw new Error('เวลาเริ่มต้องเป็นรูปแบบ HH:MM');
      if (out.end && !/^\d{1,2}:\d{2}$/.test(out.end)) throw new Error('เวลาสิ้นสุดต้องเป็นรูปแบบ HH:MM');
      break;
    case 'assignments':
      out = { id: s(r.id), teacherId: s(r.teacherId), subjectId: s(r.subjectId), classId: s(r.classId), roomId: s(r.roomId),
              periodsPerWeek: Math.round(n(r.periodsPerWeek, 1)), maxPerDay: Math.round(n(r.maxPerDay, 1)),
              fixedSlots: s(r.fixedSlots, 2000), takeFrom: s(r.takeFrom, 120) };
      if (!out.subjectId || !out.classId) throw new Error('กรุณาเลือกวิชาและชั้นเรียน');
      if (out.periodsPerWeek < 1 || out.periodsPerWeek > 40) throw new Error('จำนวนคาบต่อสัปดาห์ต้องอยู่ระหว่าง 1–40');
      if (out.maxPerDay < 1) out.maxPerDay = 1;
      if (existing.some(function (x) { return x.id !== out.id && x.subjectId === out.subjectId && x.classId === out.classId; })) {
        throw new Error('ชั้นนี้มีภาระงานสอนวิชานี้อยู่แล้ว (แก้ไขรายการเดิมแทน)');
      }
      break;
    default:
      throw new Error('ไม่รู้จักชนิดข้อมูล');
  }
  return out;
}

function checkPassword_(pw) {
  if (!pw || String(pw).length < 6) throw new Error('รหัสผ่านต้องยาวอย่างน้อย 6 ตัวอักษร');
}

/* =========================================================
 * Conflicts
 * ========================================================= */

function unavailableSet_(t) {
  var set = {};
  String((t && t.unavailable) || '').split(',').forEach(function (x) { x = x.trim(); if (x) set[x] = 1; });
  return set;
}

function conflictsFor_(s, others, st) {
  var out = [];
  var name = function (list, id) { var x = list.filter(function (i) { return i.id === id; })[0]; return x ? x.name : '-'; };
  others.forEach(function (e) {
    if (e.day !== s.day || e.periodId !== s.periodId) return;
    if (s.teacherId && e.teacherId === s.teacherId) {
      out.push('ครู' + name(st.teachers, s.teacherId).replace(/^ครู/, '') + ' สอน ' + name(st.classes, e.classId) + ' ในคาบนี้อยู่แล้ว');
    }
    if (s.roomId && e.roomId === s.roomId) {
      out.push('ห้อง ' + name(st.rooms, s.roomId) + ' ถูกใช้โดย ' + name(st.classes, e.classId) + ' ในคาบนี้แล้ว');
    }
  });
  var t = st.teachers.filter(function (x) { return x.id === s.teacherId; })[0];
  if (t && unavailableSet_(t)[s.day + '@' + s.periodId]) out.push(t.name + ' ระบุว่าไม่ว่างในคาบนี้');
  if (s.assignmentId) {
    var a = st.assignments.filter(function (x) { return x.id === s.assignmentId; })[0];
    var count = others.filter(function (e) { return e.assignmentId === s.assignmentId; }).length;
    if (a && count >= a.periodsPerWeek) out.push('วิชานี้จัดครบ ' + a.periodsPerWeek + ' คาบ/สัปดาห์แล้ว');
    var sameDay = others.filter(function (e) { return e.assignmentId === s.assignmentId && e.day === s.day; }).length;
    if (a && sameDay >= a.maxPerDay) out.push('วิชานี้มีในวันเดียวกันครบ ' + a.maxPerDay + ' คาบแล้ว');
  }
  return out;
}

/* =========================================================
 * Auto scheduler
 * ========================================================= */

function autoSchedule_(st, opts) {
  var days = Number(st.settings.days) || 5;
  var periods = st.periods.filter(function (p) { return !p.isBreak; }).sort(function (a, b) { return a.order - b.order; });
  var pIndex = {};
  periods.forEach(function (p, i) { pIndex[p.id] = i; });
  var scope = null;
  if (opts.classIds && opts.classIds.length) { scope = {}; opts.classIds.forEach(function (c) { scope[c] = 1; }); }
  var inScope = function (cid) { return !scope || !!scope[cid]; };

  var kept = st.timetable.filter(function (e) { return !(opts.mode === 'rebuild' && inScope(e.classId) && !e.locked); });

  var byId = function (list) { var m = {}; list.forEach(function (x) { m[x.id] = x; }); return m; };
  var T = byId(st.teachers), S = byId(st.subjects), C = byId(st.classes);
  var unavail = {};
  st.teachers.forEach(function (t) { unavail[t.id] = unavailableSet_(t); });

  var assigns = st.assignments.filter(function (a) { return inScope(a.classId) && (!a.teacherId || T[a.teacherId]) && S[a.subjectId] && C[a.classId]; });
  var aMap = byId(st.assignments);
  var have = {};
  kept.forEach(function (e) { if (e.assignmentId) have[e.assignmentId] = (have[e.assignmentId] || 0) + 1; });

  var demand = {};
  st.assignments.forEach(function (a) { if (a.teacherId) demand[a.teacherId] = (demand[a.teacherId] || 0) + a.periodsPerWeek; });

  // 1) คาบที่กำหนดตายตัว (fixedSlots) วางก่อน
  var validP = {};
  periods.forEach(function (p) { validP[p.id] = 1; });
  var occ = {};
  var mark = function (e) {
    occ['c|' + e.classId + '|' + e.day + '|' + e.periodId] = 1;
    if (e.teacherId) occ['t|' + e.teacherId + '|' + e.day + '|' + e.periodId] = 1;
    if (e.roomId) occ['r|' + e.roomId + '|' + e.day + '|' + e.periodId] = 1;
  };
  kept.forEach(mark);
  var fixedAdded = [], issues = {};
  var addIssue = function (a, reason, n) {
    var key = a.id + '|' + reason;
    if (!issues[key]) issues[key] = { assignmentId: a.id, missing: 0, reason: reason };
    issues[key].missing += n || 1;
  };
  assigns.forEach(function (a) {
    if (!a.fixedSlots) return;
    a.fixedSlots.split(',').forEach(function (k) {
      k = k.trim(); if (!k) return;
      var d = Number(k.split('@')[0]), pid = k.split('@')[1];
      if (!(d >= 1 && d <= days) || !validP[pid]) return;
      if ((have[a.id] || 0) >= a.periodsPerWeek) return;
      if (kept.some(function (e) { return e.assignmentId === a.id && e.day === d && e.periodId === pid; })) return;
      var busy = occ['c|' + a.classId + '|' + d + '|' + pid] || (a.teacherId && occ['t|' + a.teacherId + '|' + d + '|' + pid]) ||
                 (a.roomId && occ['r|' + a.roomId + '|' + d + '|' + pid]) || (unavail[a.teacherId] && unavail[a.teacherId][d + '@' + pid]);
      if (busy) { addIssue(a, 'fixed'); return; }
      var e = { id: newId_('E'), day: d, periodId: pid, classId: a.classId, subjectId: a.subjectId, teacherId: a.teacherId || '',
                roomId: a.roomId || '', assignmentId: a.id, locked: false, note: '' };
      mark(e); fixedAdded.push(e);
      have[a.id] = (have[a.id] || 0) + 1;
    });
  });

  // 2) คาบที่เหลือ: ต้องมีครูผู้สอนจึงจะจัดอัตโนมัติได้
  var units = [];
  assigns.forEach(function (a) {
    var need = Math.max(0, a.periodsPerWeek - (have[a.id] || 0));
    if (!need) return;
    if (!a.teacherId) { addIssue(a, 'noTeacher', need); return; }
    for (var i = 0; i < need; i++) units.push(a);
  });
  var base = kept.concat(fixedAdded);
  var subjName = {};
  st.subjects.forEach(function (x) { subjName[x.id] = x.name; });

  var best = null, attempts = 0, started = Date.now();
  var budget = opts.budgetMs || 20000;
  while (attempts < 80 && (attempts === 0 || Date.now() - started < budget)) {
    attempts++;
    var r = scheduleOnce_(base, units, { days: days, periods: periods, pIndex: pIndex, unavail: unavail, aMap: aMap, demand: demand, seed: attempts, subjName: subjName });
    if (!best || r.unplacedCount < best.unplacedCount) best = r;
    if (best.unplacedCount === 0) break;
  }
  best.unplaced.forEach(function (a) { addIssue(a, a.takeFrom ? 'noDonor' : 'full'); });
  var notRemoved = function (e) { return !best.removed[e.id]; };
  return {
    kept: kept.filter(notRemoved),
    added: fixedAdded.filter(notRemoved).concat(best.added),
    unplaced: Object.keys(issues).map(function (k) { return issues[k]; }),
    donorCount: best.donorCount,
    attempts: attempts
  };
}

function scheduleOnce_(kept, units, ctx) {
  var rnd = mulberry32_(ctx.seed * 7919 + units.length);
  var occT = {}, occC = {}, occR = {}, subjDay = {}, tDay = {}, cDay = {};
  var k = function () { return Array.prototype.join.call(arguments, '|'); };
  var validP = {};
  ctx.periods.forEach(function (p) { validP[p.id] = 1; });

  function add(e) {
    if (!validP[e.periodId]) return;
    occC[k(e.classId, e.day, e.periodId)] = e;
    if (e.teacherId) occT[k(e.teacherId, e.day, e.periodId)] = e;
    if (e.roomId) occR[k(e.roomId, e.day, e.periodId)] = e;
    var sk = k(e.classId, e.subjectId, e.day);
    subjDay[sk] = (subjDay[sk] || 0) + 1;
    tDay[k(e.teacherId, e.day)] = (tDay[k(e.teacherId, e.day)] || 0) + 1;
    cDay[k(e.classId, e.day)] = (cDay[k(e.classId, e.day)] || 0) + 1;
  }
  function remove(e) {
    delete occC[k(e.classId, e.day, e.periodId)];
    if (e.teacherId) delete occT[k(e.teacherId, e.day, e.periodId)];
    if (e.roomId) delete occR[k(e.roomId, e.day, e.periodId)];
    subjDay[k(e.classId, e.subjectId, e.day)]--;
    tDay[k(e.teacherId, e.day)]--;
    cDay[k(e.classId, e.day)]--;
  }
  function fits(a, d, pid) {
    if (occC[k(a.classId, d, pid)]) return false;
    if (occT[k(a.teacherId, d, pid)]) return false;
    if (a.roomId && occR[k(a.roomId, d, pid)]) return false;
    if (ctx.unavail[a.teacherId] && ctx.unavail[a.teacherId][d + '@' + pid]) return false;
    if ((subjDay[k(a.classId, a.subjectId, d)] || 0) >= Math.max(1, a.maxPerDay || 1)) return false;
    return true;
  }
  function score(a, d, pid) {
    var sd = subjDay[k(a.classId, a.subjectId, d)] || 0;
    var adj = 0;
    if (sd > 0) {
      // ถ้าวันเดียวกันมีวิชานี้แล้ว ให้ติดกันจะดีกว่ากระจาย
      var i = ctx.pIndex[pid];
      var prev = ctx.periods[i - 1], next = ctx.periods[i + 1];
      var pe = prev && occC[k(a.classId, d, prev.id)], ne = next && occC[k(a.classId, d, next.id)];
      if ((pe && pe.subjectId === a.subjectId) || (ne && ne.subjectId === a.subjectId)) adj = -3;
    }
    return sd * 8 + adj + (tDay[k(a.teacherId, d)] || 0) * 1.2 + (cDay[k(a.classId, d)] || 0) * 0.8 +
           ctx.pIndex[pid] * 0.12 + rnd() * 1.5;
  }
  function bestSlot(a, exclude) {
    var best = null, bs = Infinity;
    for (var d = 1; d <= ctx.days; d++) {
      for (var i = 0; i < ctx.periods.length; i++) {
        var pid = ctx.periods[i].id;
        if (exclude && exclude.day === d && exclude.periodId === pid) continue;
        if (!fits(a, d, pid)) continue;
        var sc = score(a, d, pid);
        if (sc < bs) { bs = sc; best = { day: d, periodId: pid }; }
      }
    }
    return best;
  }
  function mk(a, slot) {
    return { id: newId_('E'), day: slot.day, periodId: slot.periodId, classId: a.classId, subjectId: a.subjectId,
             teacherId: a.teacherId, roomId: a.roomId || '', assignmentId: a.id, locked: false, note: '' };
  }

  kept.forEach(add);

  var order = units.map(function (a) {
    return { a: a, key: -((ctx.demand[a.teacherId] || 0) + a.periodsPerWeek * 2 + (a.roomId ? 6 : 0)) + rnd() * 6 };
  }).sort(function (x, y) { return x.key - y.key; }).map(function (x) { return x.a; });

  var added = [], movable = {}, unplaced = [], removed = {}, donorCount = {};

  // ภาระงานที่ตั้งให้ "แทนคาบวิชาเดิม": เลือกคาบวิชาเดิมของห้องนั้นที่ครูผู้สอนใหม่ว่าง แล้ววางแทน
  // ใช้การจับคู่แบบ augmenting path: ถ้าช่องที่ต้องการถูกครูคนเดียวกันใช้ไปแล้ว ลองย้ายคาบนั้นไปช่องอื่นของห้องมันก่อน
  function donorCands(a, visited) {
    var out = [];
    for (var d = 1; d <= ctx.days; d++) {
      for (var i = 0; i < ctx.periods.length; i++) {
        var pid = ctx.periods[i].id;
        if (visited[d + '|' + pid]) continue;
        var e = occC[k(a.classId, d, pid)];
        if (!e || ctx.subjName[e.subjectId] !== a.takeFrom || e.assignmentId === a.id) continue;
        if (a.roomId) { var re = occR[k(a.roomId, d, pid)]; if (re && re !== e) continue; }
        if (ctx.unavail[a.teacherId] && ctx.unavail[a.teacherId][d + '@' + pid]) continue;
        if ((subjDay[k(a.classId, a.subjectId, d)] || 0) >= Math.max(1, a.maxPerDay || 1)) continue;
        // ชอบวันที่วิชาเดิมมีหลายคาบ จะได้ไม่หายไปทั้งวัน
        out.push({ e: e, day: d, periodId: pid, sc: score(a, d, pid) - (subjDay[k(a.classId, e.subjectId, d)] || 0) * 2 });
      }
    }
    return out.sort(function (x, y) { return x.sc - y.sc; });
  }
  function placeDonor(a, e, d, pid) {
    remove(e);
    if (movable[e.id]) { added.splice(added.indexOf(e), 1); delete movable[e.id]; } else removed[e.id] = 1;
    if (e.assignmentId) donorCount[e.assignmentId] = (donorCount[e.assignmentId] || 0) + 1;
    var ne = mk(a, { day: d, periodId: pid });
    ne._replaced = e;
    add(ne); added.push(ne);
    return ne;
  }
  function unplaceDonor(ne) {
    remove(ne);
    added.splice(added.indexOf(ne), 1);
    var e = ne._replaced;
    add(e);
    if (removed[e.id]) delete removed[e.id]; else { added.push(e); movable[e.id] = 1; }
    if (e.assignmentId) donorCount[e.assignmentId]--;
    return e;
  }
  function augment(a, visited) {
    var cands = donorCands(a, visited), i, c, te;
    for (i = 0; i < cands.length; i++) {
      c = cands[i]; te = occT[k(a.teacherId, c.day, c.periodId)];
      if (!te || te === c.e) { placeDonor(a, c.e, c.day, c.periodId); return true; }
    }
    for (i = 0; i < cands.length; i++) {
      c = cands[i]; te = occT[k(a.teacherId, c.day, c.periodId)];
      if (!te || !te._replaced || te.teacherId !== a.teacherId) continue;
      var key = c.day + '|' + c.periodId;
      if (visited[key]) continue;
      visited[key] = 1;
      var ta = ctx.aMap[te.assignmentId];
      if (!ta) continue;
      var od = te.day, op = te.periodId, orig = unplaceDonor(te);
      if (augment(ta, visited)) {
        if (occC[k(a.classId, c.day, c.periodId)] === c.e && !occT[k(a.teacherId, c.day, c.periodId)]) {
          placeDonor(a, c.e, c.day, c.periodId);
          return true;
        }
      } else {
        placeDonor(ta, orig, od, op);
      }
    }
    return false;
  }

  function tryRepair(a) {
    var cells = [];
    for (var d = 1; d <= ctx.days; d++) ctx.periods.forEach(function (p) { cells.push({ day: d, periodId: p.id }); });
    for (var i = cells.length - 1; i > 0; i--) { var j = Math.floor(rnd() * (i + 1)); var t = cells[i]; cells[i] = cells[j]; cells[j] = t; }
    for (var c = 0; c < cells.length; c++) {
      var d = cells[c].day, pid = cells[c].periodId;
      if (ctx.unavail[a.teacherId] && ctx.unavail[a.teacherId][d + '@' + pid]) continue;
      var blockers = [];
      [occC[k(a.classId, d, pid)], occT[k(a.teacherId, d, pid)], a.roomId ? occR[k(a.roomId, d, pid)] : null].forEach(function (b) {
        if (b && blockers.indexOf(b) < 0) blockers.push(b);
      });
      if (!blockers.length) continue;
      if (blockers.some(function (b) { return !movable[b.id]; })) continue;
      blockers.forEach(remove);
      if (!fits(a, d, pid)) { blockers.forEach(add); continue; }
      var ne = mk(a, { day: d, periodId: pid });
      add(ne);
      var moved = [], ok = true;
      for (var b = 0; b < blockers.length; b++) {
        var be = blockers[b], ba = ctx.aMap[be.assignmentId];
        var alt = ba ? bestSlot(ba, { day: be.day, periodId: be.periodId }) : null;
        if (!alt) { ok = false; break; }
        var old = { day: be.day, periodId: be.periodId };
        be.day = alt.day; be.periodId = alt.periodId;
        add(be);
        moved.push({ e: be, old: old });
      }
      if (ok) {
        added.push(ne); movable[ne.id] = 1;
        return true;
      }
      moved.forEach(function (m) { remove(m.e); m.e.day = m.old.day; m.e.periodId = m.old.periodId; });
      remove(ne);
      blockers.forEach(add);
    }
    return false;
  }

  order = order.filter(function (a) { return !a.takeFrom; }).concat(order.filter(function (a) { return !!a.takeFrom; }));
  order.forEach(function (a) {
    if (a.takeFrom) { if (!augment(a, {})) unplaced.push(a); return; }
    var slot = bestSlot(a);
    if (slot) {
      var e = mk(a, slot);
      add(e); added.push(e); movable[e.id] = 1;
    } else if (!tryRepair(a)) {
      unplaced.push(a);
    }
  });
  return { added: added, unplaced: unplaced, unplacedCount: unplaced.length, removed: removed, donorCount: donorCount };
}

function mulberry32_(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    var t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

/* =========================================================
 * Auth helpers
 * ========================================================= */

function requireUser_(token, roles) {
  if (!token) throw new Error('SESSION_EXPIRED: กรุณาเข้าสู่ระบบ');
  var props = PropertiesService.getScriptProperties();
  var raw = props.getProperty('s_' + token);
  if (!raw) throw new Error('SESSION_EXPIRED: เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่');
  var s = JSON.parse(raw);
  if (s.exp < Date.now()) {
    props.deleteProperty('s_' + token);
    throw new Error('SESSION_EXPIRED: เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่');
  }
  var u = readAll_('Users').filter(function (x) { return x.id === s.uid; })[0];
  if (!u || !u.active) throw new Error('SESSION_EXPIRED: บัญชีนี้ถูกปิดใช้งาน');
  if (roles && roles.indexOf(u.role) < 0) throw new Error('คุณไม่มีสิทธิ์ทำรายการนี้');
  return u;
}

function newSession_(uid, remember) {
  var token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  var exp = Date.now() + (remember ? SESSION_DAYS_REMEMBER * 864e5 : SESSION_HOURS_SHORT * 36e5);
  PropertiesService.getScriptProperties().setProperty('s_' + token, JSON.stringify({ uid: uid, exp: exp }));
  return token;
}

function cleanupSessions_() {
  var props = PropertiesService.getScriptProperties();
  var all = props.getProperties();
  var now = Date.now();
  Object.keys(all).forEach(function (key) {
    if (key.indexOf('s_') !== 0) return;
    try { if (JSON.parse(all[key]).exp < now) props.deleteProperty(key); } catch (e) { props.deleteProperty(key); }
  });
}

function newSalt_() {
  return Utilities.getUuid().replace(/-/g, '').slice(0, 16);
}

function hash_(pw, salt) {
  var h = String(salt) + '|' + String(pw);
  for (var i = 0; i < HASH_ROUNDS; i++) {
    var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, h, Utilities.Charset.UTF_8);
    h = bytes.map(function (b) { var v = (b < 0 ? b + 256 : b).toString(16); return v.length === 1 ? '0' + v : v; }).join('');
  }
  return h;
}

/* =========================================================
 * Sheet helpers
 * ========================================================= */

var _ss = null;
var _memo = {};

function db_() {
  if (_ss) return _ss;
  var id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  _ss = id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
  if (!_ss) throw new Error('ยังไม่ได้เชื่อมกับ Google Sheet กรุณารันฟังก์ชัน setup จาก editor ก่อน');
  return _ss;
}

function sheet_(name) {
  var ss = db_();
  var sh = ss.getSheetByName(name);
  var cols = SCHEMA[name];
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, cols.length).setValues([cols]).setFontWeight('bold').setBackground('#e8eaf6');
    sh.setFrozenRows(1);
    sh.getRange(1, 1, sh.getMaxRows(), cols.length).setNumberFormat('@');
  }
  return sh;
}

function norm_(col, v) {
  if (BOOL_COLS[col]) return v === true || v === 'TRUE' || v === 'true' || v === 1 || v === '1';
  if (NUM_COLS[col]) return v === '' || v === null || v === undefined ? 0 : (Number(v) || 0);
  if (v instanceof Date) {
    return TIME_COLS[col] ? Utilities.formatDate(v, Session.getScriptTimeZone(), 'HH:mm') : v.toISOString();
  }
  return v === null || v === undefined ? '' : String(v);
}

function readAll_(name) {
  if (_memo[name]) return _memo[name].map(function (o) { return JSON.parse(JSON.stringify(o)); });
  var sh = sheet_(name);
  var cols = SCHEMA[name];
  var last = sh.getLastRow();
  var rows = [];
  if (last >= 2) {
    var vals = sh.getRange(2, 1, last - 1, cols.length).getValues();
    vals.forEach(function (r) {
      if (r[0] === '' || r[0] === null) return;
      var o = {};
      cols.forEach(function (c, i) { o[c] = norm_(c, r[i]); });
      rows.push(o);
    });
  }
  _memo[name] = rows;
  return rows.map(function (o) { return JSON.parse(JSON.stringify(o)); });
}

function writeAll_(name, rows) {
  var sh = sheet_(name);
  var cols = SCHEMA[name];
  var last = sh.getLastRow();
  if (last > 1) sh.getRange(2, 1, last - 1, cols.length).clearContent();
  if (rows.length) {
    var need = rows.length + 1 - sh.getMaxRows();
    if (need > 0) sh.insertRowsAfter(sh.getMaxRows(), need);
    var range = sh.getRange(2, 1, rows.length, cols.length);
    range.setNumberFormat('@');
    range.setValues(rows.map(function (o) {
      return cols.map(function (c) {
        var v = o[c];
        if (v === undefined || v === null) return '';
        if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
        return String(v);
      });
    }));
  }
  _memo[name] = rows.map(function (o) { var c = {}; cols.forEach(function (k) { c[k] = norm_(k, o[k]); }); return c; });
}

function indexOf_(rows, id) {
  for (var i = 0; i < rows.length; i++) if (rows[i].id === id) return i;
  return -1;
}

function newId_(prefix) {
  return (prefix || 'X') + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

function withLock_(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw new Error('ระบบกำลังบันทึกข้อมูลจากผู้ใช้อื่น กรุณาลองใหม่อีกครั้ง');
  try {
    _memo = {};
    return fn();
  } finally {
    SpreadsheetApp.flush();
    lock.releaseLock();
  }
}
