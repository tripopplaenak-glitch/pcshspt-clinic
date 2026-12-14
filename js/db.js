// ============================================================
//  db.js  — Firebase Firestore Database Service & Local Fallback
//  คลินิกวิชาการ PCSHSPT
// ============================================================

// ─── Firebase SDK imports (CDN via HTML, so globals are available)
let db = null;

function initDB() {
  if (typeof firebase !== 'undefined' && FIREBASE_CONFIG.apiKey !== 'YOUR_API_KEY') {
    firebase.initializeApp(FIREBASE_CONFIG);
    db = firebase.firestore();
    return true;
  }
  // Use localStorage fallback for demo / before Firebase setup
  console.warn('[DB] Firebase not configured. Using localStorage fallback.');
  return false;
}

// ─── รูปแบบการสอนของคลินิก: 'onsite' (มาเรียนที่โรงเรียน · ค่าเริ่มต้น) / 'online' (เรียนออนไลน์) ───
// เก็บใน clinic_custom_data[clinicId].mode — ไม่ต้องเพิ่มคอลัมน์ในฐานข้อมูล · คลินิกเดิมที่ไม่มีค่านี้ = ออนไซต์
function normalizeClinicMode(mode) { return mode === 'online' ? 'online' : 'onsite'; }
function isOnlineClinic(c) { return Boolean(c) && normalizeClinicMode(c.mode) === 'online'; }
// ข้อความสถานที่สำหรับแสดงผล: ออนไลน์ → "เรียนออนไลน์" (ไม่แสดงห้อง) · ออนไซต์ → ห้อง (ว่าง = '')
function clinicPlaceText(c) { return isOnlineClinic(c) ? 'เรียนออนไลน์' : ((c && c.room) || ''); }
const CLINIC_MODE_LABEL = { onsite: '🏫 ออนไซต์', online: '💻 ออนไลน์' };
// ฟอร์ม: เลือก "ออนไลน์" → ซ่อนช่องห้อง/สถานที่ และแสดงช่องลิงก์เข้าเรียน (ถ้ามี linkWrapId)
// ค่าที่ซ่อนยังเก็บไว้ทั้งคู่ — สลับกลับไปมาแล้วค่าเดิมกลับมา
function syncRoomFieldWithMode(selectId, roomWrapId, linkWrapId) {
  const sel = document.getElementById(selectId);
  const online = Boolean(sel) && sel.value === 'online';
  const wrap = document.getElementById(roomWrapId);
  if (sel && wrap) wrap.classList.toggle('hidden', online);
  const linkWrap = linkWrapId ? document.getElementById(linkWrapId) : null;
  if (sel && linkWrap) linkWrap.classList.toggle('hidden', !online);
}

// ลิงก์เข้าเรียนออนไลน์ (ไม่บังคับ) — เก็บใน clinic_custom_data[id].onlineLink
// รับเฉพาะ http/https · พิมพ์ "meet.google.com/xxx" โดยไม่มี https → เติมให้ · ค่าแปลก ๆ (เช่น javascript:) → ''
function normalizeOnlineLink(raw) {
  let s = String(raw || '').trim();
  if (!s) return '';
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = 'https://' + s.replace(/^\/+/, '');
  try {
    const u = new URL(s);
    return (u.protocol === 'https:' || u.protocol === 'http:') && u.hostname.includes('.') ? u.href : '';
  } catch (e) { return ''; }
}
// ลิงก์ที่ใช้แสดงจริง: เฉพาะคลินิกออนไลน์ที่มีลิงก์ถูกต้อง
function clinicJoinLink(c) { return isOnlineClinic(c) ? normalizeOnlineLink(c && c.onlineLink) : ''; }
// ปุ่ม "เข้าเรียนออนไลน์" (เปิดแท็บใหม่) — ไม่มีลิงก์ = ''
function joinLinkButtonHtml(url, label) {
  const href = normalizeOnlineLink(url);
  if (!href) return '';
  const esc = s => String(s).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  return `<a class="btn-join-online" href="${esc(href)}" target="_blank" rel="noopener noreferrer" onclick="event.stopPropagation()" title="${esc(href)}">${label || '🔗 เข้าเรียนออนไลน์'}</a>`;
}

// ชื่อคน (ครู/นักเรียน) สำหรับช่องแคบ: ขึ้นบรรทัดใหม่ได้เฉพาะระหว่างคำ (ชื่อ | นามสกุล)
// ไม่ให้ตัดกลางนามสกุล เช่น "เจริญรุ่งเรือง / กิจ" — คืนค่าเป็น HTML ที่ escape แล้ว
function nameHtml(name) {
  const esc = s => String(s).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  const words = String(name == null ? '' : name).trim().split(/\s+/).filter(Boolean);
  return words.length ? words.map(w => `<span class="nw">${esc(w)}</span>`).join(' ') : '–';
}

// ─── LOCALSTORAGE FALLBACK DB ─────────────────────────────
class LocalDB {
  static get(key)        { try { return JSON.parse(localStorage.getItem('pccpt_' + key)) || null; } catch { return null; } }
  static set(key, value) { localStorage.setItem('pccpt_' + key, JSON.stringify(value)); }
  static getList(key)    { return LocalDB.get(key) || []; }
  static setList(key, list) { LocalDB.set(key, list); }
  static nextId(key)     { const n = (LocalDB.get('__id_' + key) || 0) + 1; LocalDB.set('__id_' + key, n); return String(n); }
  // id ใหม่ที่ไม่ชนกับรายการที่มีอยู่ — ตัวนับในเบราว์เซอร์อย่างเดียวชนกับ id ที่สร้างจากเครื่องอื่นได้
  // (ทำให้บันทึกขึ้นฐานข้อมูลไม่สำเร็จทั้งชุด) จึงนับต่อจาก id ตัวเลขที่สูงที่สุดในรายการด้วย
  static nextFreeId(listKey, counterKey, list) {
    const items = list || LocalDB.getList(listKey);
    const maxInList = items.reduce((m, x) => (/^\d+$/.test(String(x.id)) ? Math.max(m, Number(x.id)) : m), 0);
    const n = Math.max(LocalDB.get('__id_' + counterKey) || 0, maxInList) + 1;
    LocalDB.set('__id_' + counterKey, n);
    return String(n);
  }

  // Teachers
  static getTeachers()            {
    const list = LocalDB.getList('teachers');
    // Ensure all have subject_group
    return list.map(t => ({
      ...t,
      subject_group: t.subject_group || t.department || 'วิทยาศาสตร์และเทคโนโลยี'
    }));
  }
  static saveTeacher(t)           {
    const list = LocalDB.getList('teachers');
    const idx = list.findIndex(x => String(x.id) === String(t.id));
    if (idx >= 0) list[idx] = t;
    else { t.id = LocalDB.nextFreeId('teachers', 'teacher', list); list.push(t); }
    LocalDB.setList('teachers', list);
    return t;
  }
  static deleteTeacher(id)        { LocalDB.setList('teachers', LocalDB.getList('teachers').filter(x => String(x.id) !== String(id))); }
  // คืนค่ารายการที่เพิ่ม/แก้ไข (ใช้ส่งขึ้นฐานข้อมูลเฉพาะส่วนที่เปลี่ยน)
  static importTeachers(arr)      {
    const cur = LocalDB.getList('teachers');
    const changed = [];
    arr.forEach(t => {
      const existing = cur.find(x => x.name === t.name);
      if (existing) {
        Object.assign(existing, t);
        changed.push(existing);
      } else {
        t.id = LocalDB.nextFreeId('teachers', 'teacher', cur);
        cur.push(t);
        changed.push(t);
      }
    });
    LocalDB.setList('teachers', cur);
    return changed;
  }

  // Staff (เจ้าหน้าที่)
  static getStaff()               { return LocalDB.getList('staff'); }
  static saveStaff(s)             {
    const list = LocalDB.getStaff();
    const idx = list.findIndex(x => String(x.id) === String(s.id));
    if (idx >= 0) list[idx] = s;
    else { s.id = LocalDB.nextFreeId('staff', 'staff', list); list.push(s); }
    LocalDB.setList('staff', list);
    return s;
  }
  static deleteStaff(id)          { LocalDB.setList('staff', LocalDB.getStaff().filter(x => String(x.id) !== String(id))); }

  // Students
  static normalizeStudentCode(code) {
    if (code === undefined || code === null) return '';
    let str = String(code).trim();
    if (!str) return '';
    if (/^\d+$/.test(str) && str.length < 5) {
      str = str.padStart(5, '0');
    }
    return str;
  }
  static getStudents()            {
    const list = LocalDB.getList('students');
    return list.map(s => ({
      ...s,
      dormitory: (!s.dormitory || s.dormitory === 'none') ? 'D1' : s.dormitory,
      studentCode: LocalDB.normalizeStudentCode(s.studentCode)
    }));
  }
  static saveStudent(s)           {
    if (s.studentCode !== undefined) s.studentCode = LocalDB.normalizeStudentCode(s.studentCode);
    const list = LocalDB.getStudents();
    const idx = list.findIndex(x => String(x.id) === String(s.id));
    if (idx >= 0) list[idx] = s;
    else { s.id = LocalDB.nextFreeId('students', 'student', list); list.push(s); }
    LocalDB.setList('students', list);
    return s;
  }
  static deleteStudent(id)        { LocalDB.setList('students', LocalDB.getStudents().filter(x => String(x.id) !== String(id))); }
  // คืนค่ารายการที่เพิ่ม/แก้ไข (ใช้ส่งขึ้นฐานข้อมูลเฉพาะส่วนที่เปลี่ยน)
  static importStudents(arr)      {
    const cur = LocalDB.getStudents();
    const changed = new Map();
    arr.forEach(s => {
      if (s.studentCode !== undefined) s.studentCode = LocalDB.normalizeStudentCode(s.studentCode);
      const idx = cur.findIndex(x => x.studentCode && x.studentCode === s.studentCode);
      if (idx >= 0) {
        cur[idx] = { ...cur[idx], ...s };
        changed.set(String(cur[idx].id), cur[idx]);
      } else {
        s.id = LocalDB.nextFreeId('students', 'student', cur);
        cur.push(s);
        changed.set(String(s.id), s);
      }
    });
    LocalDB.setList('students', cur);
    return [...changed.values()];
  }

  // Clinics (schedule slots)
  static getClinics()             {
    const list = LocalDB.getList('clinics');
    const customData = LocalDB.get('clinic_custom_data') || {};
    return list.map(c => {
      const custom = customData[String(c.id)] || {};
      return {
        ...c,
        allowRegistration: custom.allowRegistration !== undefined ? custom.allowRegistration : Boolean(c.allowRegistration),
        maxStudents: custom.maxStudents !== undefined ? custom.maxStudents : (Number(c.maxStudents) || 0),
        subject: custom.subject || c.subject || c.subjectName || '',
        subjectName: custom.subject || c.subject || c.subjectName || '',
        teacherId: custom.teacherId !== undefined && custom.teacherId !== '' ? custom.teacherId : (c.teacherId || c.teacher_id || ''),
        teacherName: custom.teacherName !== undefined && custom.teacherName !== '' ? custom.teacherName : (c.teacherName || c.teacher_name || ''),
        time: c.time || custom.time || '18:30–20:30',
        notes: c.notes !== undefined && c.notes !== '' ? c.notes : (custom.notes || ''),
        topic: c.topic !== undefined && c.topic !== '' ? c.topic : (custom.topic || ''),
        // รูปแบบการสอน: ค่าในฐานข้อมูล (clinic_custom_data) เป็นหลัก · คลินิกเดิมที่ไม่เคยตั้ง = ออนไซต์
        mode: normalizeClinicMode(custom.mode || c.mode),
        onlineLink: custom.onlineLink !== undefined ? custom.onlineLink : (c.onlineLink || '')
      };
    });
  }
  static nextClinicId() {
    const clinics = LocalDB.getList('clinics');
    const att = LocalDB.getList('attendance');
    let maxId = Number(LocalDB.get('__id_clinic') || 0);
    clinics.forEach(c => {
      const num = parseInt(c.id, 10);
      if (!isNaN(num) && num > maxId) maxId = num;
    });
    att.forEach(a => {
      const num = parseInt(a.clinicId || a.clinic_id, 10);
      if (!isNaN(num) && num > maxId) maxId = num;
    });
    const nextId = maxId + 1;
    LocalDB.set('__id_clinic', nextId);
    return String(nextId);
  }
  static saveClinic(c)            {
    c.time = c.time || '18:30–20:30';
    const list = LocalDB.getList('clinics');
    let idx = list.findIndex(x => String(x.id) === String(c.id));
    if (idx < 0 && c.weekId && c.grade !== undefined && c.dayOfWeek !== undefined) {
      const cDate = toYMD(c.date);
      idx = list.findIndex(x =>
        (x.weekId === c.weekId || String(x.week_id) === String(c.weekId)) &&
        Number(x.grade) === Number(c.grade) &&
        (Number(x.dayOfWeek) === Number(c.dayOfWeek) || (cDate && toYMD(x.date) === cDate))
      );
      if (idx >= 0) {
        c.id = list[idx].id;
      }
    }
    if (idx >= 0) {
      const old = list[idx];
      if (c.studentCount === undefined && old.studentCount !== undefined) c.studentCount = old.studentCount;
      if (c.studentList === undefined && old.studentList !== undefined) c.studentList = old.studentList;
      if (c.attendanceIds === undefined && old.attendanceIds !== undefined) c.attendanceIds = old.attendanceIds;
      list[idx] = c;
    } else {
      if (!c.id) c.id = LocalDB.nextClinicId();
      c.studentCount = c.studentCount || 0;
      c.studentList = c.studentList || [];
      c.attendanceIds = c.attendanceIds || [];
      // Clean any stale attendance with this clinic ID
      LocalDB.setList('attendance', LocalDB.getList('attendance').filter(a => String(a.clinicId) !== String(c.id)));
      list.push(c);
    }
    LocalDB.setList('clinics', list);

    if (c.id) {
      const customData = LocalDB.get('clinic_custom_data') || {};
      customData[String(c.id)] = {
        ...(customData[String(c.id)] || {}), // เก็บค่าอื่นที่มีอยู่เดิมไว้ (ไม่ทับทั้งรายการ)
        mode: normalizeClinicMode(c.mode),
        ...(c.onlineLink !== undefined ? { onlineLink: normalizeOnlineLink(c.onlineLink) } : {}),
        time: c.time,
        notes: c.notes || '',
        topic: c.topic || '',
        subject: c.subject || c.subjectName || '',
        teacherId: String(c.teacherId || c.teacher_id || ''),
        teacherName: c.teacherName || c.teacher_name || '',
        allowRegistration: Boolean(c.allowRegistration),
        maxStudents: Number(c.maxStudents) || 0
      };
      LocalDB.set('clinic_custom_data', customData);
    }

    LocalDB.ensureWeeksForClinics();
    return c;
  }
  static deleteClinic(id)         {
    LocalDB.setList('clinics', LocalDB.getClinics().filter(x => String(x.id) !== String(id)));
    // Also remove attendance records for this deleted clinic
    LocalDB.setList('attendance', LocalDB.getList('attendance').filter(x => String(x.clinicId) !== String(id)));
    const customData = LocalDB.get('clinic_custom_data') || {};
    if (customData[String(id)]) {
      delete customData[String(id)];
      LocalDB.set('clinic_custom_data', customData);
    }
  }
  static getClinicsByWeek(weekId) {
    const weeks = LocalDB.getWeeks();
    const targetWeek = weeks.find(w => w.weekId === weekId || String(w.id) === String(weekId));
    return LocalDB.getClinics().filter(c => {
      if (c.weekId === weekId || String(c.weekId) === String(weekId)) return true;
      if (targetWeek && targetWeek.weekId && c.weekId === targetWeek.weekId) return true;
      if (targetWeek && c.date && targetWeek.startDate && targetWeek.endDate) {
        const cDate = String(c.date).slice(0, 10);
        const sDate = String(targetWeek.startDate).slice(0, 10);
        const eDate = String(targetWeek.endDate).slice(0, 10);
        return cDate >= sDate && cDate <= eDate;
      }
      return false;
    });
  }
  static getClinicsByGradeAndWeek(grade, weekId) {
    const list = LocalDB.getClinicsByWeek(weekId);
    return list.filter(c => Number(c.grade) === Number(grade));
  }

  // Attendance
  static getAttendance() {
    const raw = LocalDB.getList('attendance').filter(x => !String(x.id || '').startsWith('demo_'));
    const students = LocalDB.getStudents();
    const clinics = LocalDB.getClinics();
    const stuMap = Object.fromEntries(students.map(s => [String(s.id), s]));
    const cliMap = Object.fromEntries(clinics.map(c => [String(c.id), c]));

    return raw.map(a => {
      const s = stuMap[String(a.studentId)] || {};
      const c = cliMap[String(a.clinicId)] || {};
      return {
        ...a,
        studentName: a.studentName || s.name || '–',
        studentCode: a.studentCode || s.studentCode || '',
        grade: a.grade || s.grade || c.grade || 1,
        room: a.room || s.room || '–',
        number: a.number || s.number || '–',
        dormitory: a.dormitory || s.dormitory || 'D1',
        subject: a.subject || c.subject || c.subjectName || '–',
        teacherId: a.teacherId || c.teacherId || '',
        mode: normalizeClinicMode(c.mode) // รูปแบบการสอนของคลินิกที่นักเรียนคนนี้ลงไว้
      };
    });
  }
  static saveAttendance(a) {
    const list = LocalDB.getList('attendance');
    const idx = list.findIndex(x => String(x.id) === String(a.id));
    if (idx >= 0) list[idx] = a;
    else { a.id = LocalDB.nextId('att'); list.push(a); }
    LocalDB.setList('attendance', list);
    return a;
  }
  static deleteAttendance(id) {
    LocalDB.setList('attendance', LocalDB.getList('attendance').filter(x => String(x.id) !== String(id)));
  }
  static getAttByDate(date) {
    const dStr = toYMD(date);
    return LocalDB.getAttendance().filter(x => toYMD(x.date) === dStr);
  }
  static getAttByClinic(clinicId) {
    const c = LocalDB.getClinics().find(x => String(x.id) === String(clinicId));
    const cDate = c ? toYMD(c.date) : null;
    const fromAtt = LocalDB.getAttendance().filter(a => {
      if (String(a.clinicId) !== String(clinicId)) return false;
      if (cDate && a.date && toYMD(a.date) !== cDate) return false;
      return true;
    });
    if (fromAtt.length) return fromAtt;
    if (c && Array.isArray(c.studentList) && c.studentList.length) {
      return c.studentList;
    }
    return [];
  }
  static setAttendanceForClinic(clinicId, records) {
    const all = LocalDB.getList('attendance');
    const existing = all.filter(x => String(x.clinicId) === String(clinicId));
    const list = all.filter(x => String(x.clinicId) !== String(clinicId));
    let nextIdNum = (LocalDB.get('__id_att') || 0);
    records.forEach(r => {
      // id = คลินิก + นักเรียน → ไม่ชนกันเมื่อครูบันทึกจากคนละเครื่อง (ตัวนับในเบราว์เซอร์ทำให้ id ซ้ำข้ามคลินิกได้)
      if (r.studentId !== undefined && r.studentId !== null && r.studentId !== '') {
        r.id = `att_${clinicId}_${r.studentId}`;
      } else if (!r.id) {
        nextIdNum++;
        r.id = 'att_' + nextIdNum;
      }
      // รักษาว่าใครเป็นคนลงทะเบียน (นักเรียนลงเอง / ครูลงให้) เมื่อครูบันทึกรายชื่อซ้ำ
      if (!r.source) {
        const prev = existing.find(x => String(x.studentId) === String(r.studentId));
        r.source = (prev && prev.source) || 'teacher';
      }
      list.push(r);
    });
    LocalDB.set('__id_att', nextIdNum);
    LocalDB.setList('attendance', list);
    return records;
  }

  // Duty Staff (เจ้าหน้าที่ประจำวัน)
  static getDutyStaffMap() {
    return LocalDB.get('duty_by_date') || {};
  }
  static setDutyStaffMap(map) {
    LocalDB.set('duty_by_date', map);
  }
  static getDutyStaffForWeek(weekId) {
    const w = LocalDB.getWeeks().find(x => x.weekId === weekId || String(x.id) === String(weekId));
    return w?.dutyStaff || {};
  }
  static saveDutyStaffForWeek(weekId, dutyObj) {
    const weeks = LocalDB.getWeeks();
    const idx = weeks.findIndex(x => x.weekId === weekId || String(x.id) === String(weekId));
    if (idx >= 0) {
      weeks[idx].dutyStaff = dutyObj;
      LocalDB.setList('weeks', weeks);
      if (weeks[idx].startDate) {
        const dutyMap = LocalDB.getDutyStaffMap();
        for (let i = 0; i < 5; i++) {
          const baseD = (typeof parseDateSafe === 'function' ? parseDateSafe(weeks[idx].startDate) : null) || new Date(weeks[idx].startDate);
          const d = new Date(baseD);
          d.setDate(d.getDate() + i);
          const dStr = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
          if (dutyObj[i] !== undefined) {
            dutyMap[dStr] = dutyObj[i];
          }
        }
        LocalDB.setDutyStaffMap(dutyMap);
      }
    }
    return dutyObj;
  }

  // Weeks
  static getWeeks()               {
    LocalDB.ensureWeeksForClinics();
    const list = LocalDB.getList('weeks') || [];
    const clean = list.filter(w => {
      const idStr = String(w.id || w.weekId || '');
      const s = toYMD(w.startDate || w.start_date);
      const e = toYMD(w.endDate || w.end_date);
      return idStr !== 'w1' && idStr !== '1' && idStr !== 'week_2026-05-18' && s && e;
    });
    if (clean.length !== list.length) {
      LocalDB.setList('weeks', clean);
    }
    return clean;
  }
  static saveWeek(w)              {
    const list = LocalDB.getWeeks();
    const idx = list.findIndex(x => String(x.id) === String(w.id));
    if (idx >= 0) list[idx] = w;
    else { w.id = LocalDB.nextFreeId('weeks', 'week', LocalDB.getList('weeks')); list.push(w); }
    LocalDB.setList('weeks', list);
    return w;
  }
  static deleteWeek(id)           { LocalDB.setList('weeks', LocalDB.getWeeks().filter(x => String(x.id) !== String(id))); }

  // Auto-create/sync missing weeks if clinics exist for future/other dates
  static ensureWeeksForClinics() {
    const clinics = LocalDB.getList('clinics');
    if (!clinics || !clinics.length) return;
    const weeks = LocalDB.getList('weeks') || [];
    let updated = false;

    clinics.forEach(c => {
      if (!c.date) return;
      const cDate = toYMD(c.date);
      if (!cDate) return;
      c.date = cDate; // normalize to YYYY-MM-DD
      let match = weeks.find(w => {
        if (c.weekId && (w.weekId === c.weekId || String(w.id) === String(c.weekId))) return true;
        const s = toYMD(w.startDate);
        const e = toYMD(w.endDate);
        return s && e && cDate >= s && cDate <= e;
      });

      if (!match) {
        const d = parseDateSafe(cDate) || new Date(cDate);
        if (isNaN(d.getTime())) return;
        const day = d.getDay();
        const diff = d.getDate() - day + (day === 0 ? -6 : 1);
        const mon = new Date(d); mon.setDate(diff);
        const fri = new Date(mon); fri.setDate(mon.getDate() + 4);

        const monStr = toYMD(mon);
        const friStr = toYMD(fri);

        const existingMon = weeks.find(w => toYMD(w.startDate) === monStr);
        if (existingMon) {
          c.weekId = existingMon.weekId;
          updated = true;
        } else {
          const nextWeekNum = weeks.length + 1;
          const thaiStart = typeof formatDateThai === 'function' ? formatDateThai(monStr) : monStr;
          const thaiEnd = typeof formatDateThai === 'function' ? formatDateThai(friStr) : friStr;
          const newWeek = {
            id: LocalDB.nextFreeId('weeks', 'week', weeks),
            weekId: 'week_' + monStr,
            weekNum: nextWeekNum,
            startDate: monStr,
            endDate: friStr,
            label: `สัปดาห์ที่ ${nextWeekNum} (${thaiStart} – ${thaiEnd})`,
            noClasses: false
          };
          weeks.push(newWeek);
          c.weekId = newWeek.weekId;
          updated = true;
        }
      } else if (!c.weekId) {
        c.weekId = match.weekId;
        updated = true;
      }
    });

    if (updated) {
      weeks.sort((a, b) => (toYMD(a.startDate) || '') > (toYMD(b.startDate) || '') ? 1 : -1);
      weeks.forEach((w, idx) => { w.weekNum = cleanWeekNum(w.weekNum, w.label, idx + 1); });
      LocalDB.setList('weeks', weeks);
      LocalDB.setList('clinics', clinics);
      if (typeof SupabaseAPI !== 'undefined' && SupabaseAPI.isConfigured()) {
        SupabaseAPI.saveDutyStaff(LocalDB.getDutyStaffMap(), weeks);
      }
    }
  }

  // Dual-position announcements: top and bottom
  static getAnnouncementsConfig() {
    const defaultCfg = {
      top: {
        active: false,
        badge: '📢 ประกาศ:',
        text: ''
      },
      bottom: {
        active: false,
        title: '📌 หมายเหตุ:',
        text: ''
      }
    };
    const stored = LocalDB.get('announcements_config');
    if (!stored) return defaultCfg;
    return {
      top: {
        active: stored.top ? (stored.top.active !== false && stored.top.active !== 'false') : defaultCfg.top.active,
        badge: (stored.top && stored.top.badge !== undefined) ? stored.top.badge : defaultCfg.top.badge,
        text: (stored.top && stored.top.text !== undefined) ? stored.top.text : defaultCfg.top.text
      },
      bottom: {
        active: stored.bottom ? (stored.bottom.active !== false && stored.bottom.active !== 'false') : defaultCfg.bottom.active,
        title: (stored.bottom && stored.bottom.title !== undefined) ? stored.bottom.title : defaultCfg.bottom.title,
        text: (stored.bottom && stored.bottom.text !== undefined) ? stored.bottom.text : defaultCfg.bottom.text
      }
    };
  }
  static saveAnnouncementsConfig(cfg) {
    LocalDB.set('announcements_config', cfg);
    return cfg;
  }

  // Announcements (legacy list support)
  static getAnnouncements()       { return LocalDB.getList('announcements'); }
  static saveAnnouncement(a)      { const list = LocalDB.getAnnouncements(); const idx = list.findIndex(x => String(x.id) === String(a.id)); if (idx >= 0) list[idx] = a; else { a.id = LocalDB.nextId('ann'); list.push(a); } LocalDB.setList('announcements', list); return a; }
  static deleteAnnouncement(id)   { LocalDB.setList('announcements', LocalDB.getAnnouncements().filter(x => String(x.id) !== String(id))); }

  // Clinic Templates (เทมเพลตตารางคลินิกประจำสัปดาห์ 4 วัน)
  static getClinicTemplates() {
    return LocalDB.getList('clinic_templates');
  }
  static saveClinicTemplate(tpl) {
    const list = LocalDB.getList('clinic_templates');
    if (!tpl.id) tpl.id = 'tpl_' + Date.now() + '_' + Math.random().toString(36).substr(2, 4);
    tpl.updatedAt = new Date().toISOString();
    const idx = list.findIndex(x => String(x.id) === String(tpl.id));
    if (idx >= 0) list[idx] = tpl;
    else list.push(tpl);
    LocalDB.setList('clinic_templates', list);
    return tpl;
  }
  static deleteClinicTemplate(id) {
    const list = LocalDB.getList('clinic_templates').filter(x => String(x.id) !== String(id));
    LocalDB.setList('clinic_templates', list);
  }

  // Clear all personnel (ครู, นักเรียน, เจ้าหน้าที่ และเวร)
  static clearAllPersonnel() {
    LocalDB.setList('teachers', []);
    LocalDB.setList('students', []);
    LocalDB.setList('staff', []);
    LocalDB.set('duty_by_date', {});
    LocalDB.set('duty_staff_map', {});
    const weeks = LocalDB.getWeeks();
    weeks.forEach(w => { delete w.dutyStaff; });
    LocalDB.setList('weeks', weeks);
  }

  // Clear schedule and weeks (คลินิก, สัปดาห์, การเช็คชื่อ และเวรประจำวัน)
  static clearScheduleAndWeeks() {
    LocalDB.setList('clinics', []);
    LocalDB.setList('weeks', []);
    LocalDB.setList('attendance', []);
    LocalDB.set('clinic_custom_data', {});
    LocalDB.set('duty_by_date', {});
    LocalDB.set('duty_staff_map', {});
    LocalDB.set('duty_staff_by_week', {});
    LocalDB.set('_cleared_all_demo_data_v4', true);
    LocalDB.set('_seeded_v4', true);
    LocalDB.set('_seeded_v3', true);
    LocalDB.set('_seeded_v2', true);
  }
}

// ─── SEED DEMO DATA (for first run) ──────────────────────
function seedDemoData() {
  LocalDB.set('_cleared_all_demo_data_v4', true);
  LocalDB.set('_seeded_v2', true);
  LocalDB.set('_seeded_v3', true);
  LocalDB.set('_seeded_v4', true);
}

// ─── UNIFIED DATA API ─────────────────────────────────────
const DataService = {
  // --- Teachers ---
  async getTeachers()       { return LocalDB.getTeachers(); },
  async saveTeacher(t)      {
    const res = LocalDB.saveTeacher(t);
    if (typeof SupabaseAPI !== 'undefined' && SupabaseAPI.isConfigured()) SupabaseAPI.saveTeacher(res);
    return res;
  },
  async deleteTeacher(id)   {
    LocalDB.deleteTeacher(id);
    if (typeof SupabaseAPI !== 'undefined' && SupabaseAPI.isConfigured()) SupabaseAPI.deleteTeacher(id);
  },
  // ส่งขึ้นฐานข้อมูลเฉพาะรายชื่อที่นำเข้า (ไม่ส่งข้อมูลทั้งเครื่องไปทับ) — ถ้าไม่สำเร็จจะ throw ให้หน้าเว็บแจ้งผู้ใช้
  async importTeachers(arr) {
    const changed = LocalDB.importTeachers(arr);
    if (typeof SupabaseAPI !== 'undefined' && SupabaseAPI.isConfigured()) {
      await SupabaseAPI.upsertRows('teachers', changed.map(t => SupabaseAPI.mapTeacherToDb(t)));
    }
  },

  // --- Staff (เจ้าหน้าที่) ---
  async getStaff()          { return LocalDB.getStaff(); },
  async saveStaff(s)        {
    const res = LocalDB.saveStaff(s);
    if (typeof SupabaseAPI !== 'undefined' && SupabaseAPI.isConfigured()) SupabaseAPI.saveStaff(res);
    return res;
  },
  async deleteStaff(id)     {
    LocalDB.deleteStaff(id);
    if (typeof SupabaseAPI !== 'undefined' && SupabaseAPI.isConfigured()) SupabaseAPI.deleteStaff(id);
  },

  // --- Duty Staff (เจ้าหน้าที่ประจำวัน) ---
  async getDutyStaffMap()               { return LocalDB.getDutyStaffMap(); },
  async getDutyStaffForWeek(weekId)     { return LocalDB.getDutyStaffForWeek(weekId); },
  async saveDutyStaffForWeek(weekId, d) {
    const res = LocalDB.saveDutyStaffForWeek(weekId, d);
    if (typeof SupabaseAPI !== 'undefined' && SupabaseAPI.isConfigured()) {
      SupabaseAPI.saveDutyStaff(LocalDB.getDutyStaffMap(), LocalDB.getWeeks());
    }
    return res;
  },

  // --- Students ---
  async getStudents()       { return LocalDB.getStudents(); },
  async saveStudent(s)      {
    const res = LocalDB.saveStudent(s);
    if (typeof SupabaseAPI !== 'undefined' && SupabaseAPI.isConfigured()) SupabaseAPI.saveStudent(res);
    return res;
  },
  async deleteStudent(id)   {
    LocalDB.deleteStudent(id);
    if (typeof SupabaseAPI !== 'undefined' && SupabaseAPI.isConfigured()) SupabaseAPI.deleteStudent(id);
  },
  // ส่งขึ้นฐานข้อมูลเฉพาะรายชื่อที่นำเข้า (ไม่ส่งข้อมูลทั้งเครื่องไปทับ) — ถ้าไม่สำเร็จจะ throw ให้หน้าเว็บแจ้งผู้ใช้
  async importStudents(arr) {
    const changed = LocalDB.importStudents(arr);
    if (typeof SupabaseAPI !== 'undefined' && SupabaseAPI.isConfigured()) {
      await SupabaseAPI.upsertRows('students', changed.map(s => SupabaseAPI.mapStudentToDb(s)));
    }
    return changed.length;
  },
  async getStudentsByGrade(grade) {
    const cleanG = String(grade).replace(/\D/g, '');
    return LocalDB.getStudents().filter(s => {
      const sG = String(s.grade).replace(/\D/g, '');
      return (sG && sG === cleanG) || Number(s.grade) === Number(grade);
    });
  },

  // --- Clinics ---
  async getClinics()        { return LocalDB.getClinics(); },
  async getClinicsByWeek(weekId) { return LocalDB.getClinicsByWeek(weekId); },
  async getClinicsByGradeAndWeek(grade, weekId) {
    return LocalDB.getClinicsByGradeAndWeek(grade, weekId);
  },
  async saveClinic(c)       {
    // ย้ายวันที่คลินิก → ย้ายวันที่ของรายชื่อที่ลงทะเบียนไว้ด้วย
    // (รายชื่อที่วันที่ไม่ตรงกับคลินิกจะถูกตัดทิ้งตอนดึงข้อมูล → หน้าสรุปการเข้าเรียนไม่แสดงนักเรียนเหล่านั้น)
    const prev = c.id ? LocalDB.getClinics().find(x => String(x.id) === String(c.id)) : null;
    const oldDate = prev ? toYMD(prev.date) : '';
    const newDate = toYMD(c.date);
    const moved = Boolean(oldDate && newDate && oldDate !== newDate);
    if (moved && Array.isArray(c.studentList)) c.studentList = c.studentList.map(s => ({ ...s, date: newDate }));

    const res = LocalDB.saveClinic(c);
    if (moved) {
      LocalDB.setList('attendance', LocalDB.getList('attendance').map(a =>
        String(a.clinicId) === String(res.id) ? { ...a, date: newDate } : a));
    }
    if (typeof SupabaseAPI !== 'undefined' && SupabaseAPI.isConfigured()) {
      await SupabaseAPI.saveClinic(res);
      if (moved) await SupabaseAPI.moveClinicAttendanceDate(res.id, newDate);
    }
    return res;
  },
  async deleteClinic(id)    {
    LocalDB.deleteClinic(id);
    if (typeof SupabaseAPI !== 'undefined' && SupabaseAPI.isConfigured()) SupabaseAPI.deleteClinic(id);
  },

  // --- Weeks ---
  async getWeeks()          { return LocalDB.getWeeks().sort((a, b) => a.startDate > b.startDate ? 1 : -1); },
  async saveWeek(w)         {
    const res = LocalDB.saveWeek(w);
    if (typeof SupabaseAPI !== 'undefined' && SupabaseAPI.isConfigured()) SupabaseAPI.saveWeek(res);
    return res;
  },
  async deleteWeek(id)      {
    LocalDB.deleteWeek(id);
    if (typeof SupabaseAPI !== 'undefined' && SupabaseAPI.isConfigured()) SupabaseAPI.deleteWeek(id);
  },
  async getCurrentWeek() {
    const today = (typeof toYMD === 'function' ? toYMD(new Date()) : new Date().toISOString().split('T')[0]);
    const weeks = LocalDB.getWeeks().sort((a, b) => (toYMD(a.startDate) || '') > (toYMD(b.startDate) || '') ? 1 : -1);
    if (!weeks || !weeks.length) return null;

    // 1. ค้นหาสัปดาห์ปัจจุบันตามวันที่จริง (startDate <= today <= endDate)
    const match = weeks.find(w => {
      const s = toYMD(w.startDate);
      const e = toYMD(w.endDate);
      return s && e && today >= s && today <= e;
    });
    if (match) return match;

    // 2. ถ้ายังไม่มีสัปดาห์ที่ตรงกับวันที่จริง ให้ตั้งค่าเริ่มต้นเป็นสัปดาห์ที่ 1 เสมอ
    const week1 = weeks.find(w => Number(w.weekNum) === 1 || String(w.weekId).includes('_1') || (w.label && w.label.includes('สัปดาห์ที่ 1')));
    return week1 || weeks[0] || null;
  },

  // --- Attendance ---
  async getAttendance()     { return LocalDB.getAttendance(); },
  async getAttByDate(date)  { return LocalDB.getAttByDate(date); },
  async getAttByClinic(clinicId) { return LocalDB.getAttByClinic(clinicId); },
  async saveAttendance(a)   {
    const res = LocalDB.saveAttendance(a);
    if (typeof SupabaseAPI !== 'undefined' && SupabaseAPI.isConfigured()) {
      SupabaseAPI.client?.from('attendance').upsert(SupabaseAPI.mapAttendanceToDb(res));
    }
    return res;
  },
  async deleteAttendance(id){
    const res = LocalDB.deleteAttendance(id);
    if (typeof SupabaseAPI !== 'undefined' && SupabaseAPI.isConfigured()) {
      SupabaseAPI.client?.from('attendance').delete().eq('id', String(id));
    }
    return res;
  },
  async setAttendanceForClinic(clinicId, records) {
    const res = LocalDB.setAttendanceForClinic(clinicId, records);
    if (typeof SupabaseAPI !== 'undefined' && SupabaseAPI.isConfigured()) {
      await SupabaseAPI.setAttendanceForClinic(clinicId, res || records);
    }
    return res;
  },

  // --- Announcements ---
  async getAnnouncementsConfig()  { return LocalDB.getAnnouncementsConfig(); },
  async saveAnnouncementsConfig(cfg) {
    const res = LocalDB.saveAnnouncementsConfig(cfg);
    if (typeof SupabaseAPI !== 'undefined' && SupabaseAPI.isConfigured()) SupabaseAPI.saveAnnouncementsConfig(cfg);
    return res;
  },
  async getAnnouncements()  { return LocalDB.getAnnouncements().sort((a, b) => b.date > a.date ? 1 : -1); },
  async saveAnnouncement(a) { return LocalDB.saveAnnouncement(a); },
  async deleteAnnouncement(id){ return LocalDB.deleteAnnouncement(id); },

  // --- Clinic Templates ---
  async getClinicTemplates() {
    return LocalDB.getClinicTemplates();
  },
  async saveClinicTemplate(tpl) {
    const res = LocalDB.saveClinicTemplate(tpl);
    if (typeof SupabaseAPI !== 'undefined' && SupabaseAPI.isConfigured()) {
      await SupabaseAPI.saveClinicTemplates(LocalDB.getClinicTemplates());
    }
    return res;
  },
  async deleteClinicTemplate(id) {
    LocalDB.deleteClinicTemplate(id);
    if (typeof SupabaseAPI !== 'undefined' && SupabaseAPI.isConfigured()) {
      await SupabaseAPI.saveClinicTemplates(LocalDB.getClinicTemplates());
    }
  },

  // --- Cloud Sync Helpers ---
  // ดึงข้อมูลใหม่จากระบบ — สลับแท็บ/กลับมาที่หน้าจอบ่อย ๆ จะไม่ดึงซ้ำถี่กว่าทุก 20 วินาที
  // (การแก้ไขของคนอื่นมาถึงทันทีผ่านระบบเรียลไทม์อยู่แล้ว) · force = true → ดึงทันทีรวมรายชื่อนักเรียน/ครู
  _lastSyncAt: 0,
  async initSync(force = false) {
    if (typeof SupabaseAPI !== 'undefined' && SupabaseAPI.isConfigured()) {
      if (!force && Date.now() - this._lastSyncAt < 20000) return false;
      this._lastSyncAt = Date.now();
      const ok = await SupabaseAPI.fetchAll({ forceRoster: force });
      if (ok) return true;
    }
    return false;
  },

  // Clear all schedule data (ทั้ง LocalDB และ Supabase Cloud)
  async clearScheduleAndWeeks() {
    // 1. ล้างข้อมูลใน LocalDB ก่อนทันที
    LocalDB.clearScheduleAndWeeks();
    try { sessionStorage.removeItem('teacher_selected_week'); } catch {}

    // 2. ล้างข้อมูลบน Supabase Cloud Database แบบหมดจด
    if (typeof SupabaseAPI !== 'undefined' && SupabaseAPI.isConfigured()) {
      if (!SupabaseAPI.client) SupabaseAPI.init();
      if (SupabaseAPI.client) {
        try {
          await SupabaseAPI.client.from('attendance').delete().neq('id', '___none___');
        } catch (e) { console.warn('Clear attendance error:', e); }

        try {
          await SupabaseAPI.client.from('clinics').delete().neq('id', '___none___');
        } catch (e) { console.warn('Clear clinics error:', e); }

        try {
          await SupabaseAPI.client.from('weeks').delete().neq('id', '___none___');
          await SupabaseAPI.client.from('weeks').delete().neq('week_id', '___none___');
        } catch (e) { console.warn('Clear weeks error:', e); }

        try {
          await SupabaseAPI.client.from('duty_staff').delete().neq('date', '___none___');
        } catch (e) { console.warn('Clear duty_staff error:', e); }

        try {
          await SupabaseAPI.client.from('settings').upsert({ key: 'clinic_custom_data', value: {} });
        } catch (e) { console.warn('Clear clinic_custom_data error:', e); }
      }
    }

    // 3. ย้ำ LocalDB ให้ว่าง 100%
    LocalDB.setList('clinics', []);
    LocalDB.setList('weeks', []);
    LocalDB.setList('attendance', []);
    LocalDB.set('clinic_custom_data', {});
    LocalDB.set('duty_by_date', {});
    LocalDB.set('duty_staff_map', {});
    LocalDB.set('duty_staff_by_week', {});
  }
};
