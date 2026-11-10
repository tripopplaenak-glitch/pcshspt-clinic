// ============================================================
//  supabase-api.js — Supabase Real-time Database Client
//  ระบบตารางสอนเสริมคลินิกวิชาการ PCSHSPT
// ============================================================

const SupabaseAPI = {
  client: null,
  realtimeChannel: null,

  // รับค่าการตั้งค่า Supabase
  getConfig() {
    const saved = LocalDB.get('supabase_settings') || {};
    const defaultCfg = (typeof SUPABASE_CONFIG !== 'undefined') ? SUPABASE_CONFIG : {};
    return {
      url: saved.url || defaultCfg.url || 'https://tzxhffzlblkehyzmggdu.supabase.co',
      anonKey: saved.anonKey || defaultCfg.anonKey || 'sb_publishable_UnAxE0Dr5Z6fGf1zo-nd2g_QKqXOIc9'
    };
  },

  isConfigured() {
    const cfg = this.getConfig();
    return Boolean(cfg.url && cfg.anonKey && typeof supabase !== 'undefined');
  },

  // เริ่มต้นเชื่อมต่อ Supabase & ระบบ Real-time
  init(onChangeCallback) {
    const cfg = this.getConfig();
    if (!cfg.url || !cfg.anonKey || typeof supabase === 'undefined') {
      return null;
    }

    try {
      this.client = supabase.createClient(cfg.url, cfg.anonKey, {
        realtime: {
          params: {
            eventsPerSecond: 10
          }
        }
      });

      // ตั้งค่า Real-time WebSockets
      this.subscribeRealtime(onChangeCallback);
      return this.client;
    } catch (err) {
      console.warn('[SupabaseAPI] init error:', err);
      return null;
    }
  },

  // ดักจับการเปลี่ยนแปลงแบบ Real-time ทุกตาราง
  subscribeRealtime(onChangeCallback) {
    if (!this.client) return;
    if (this.realtimeChannel) {
      try { this.client.removeChannel(this.realtimeChannel); } catch (e) {}
    }

    this.realtimeChannel = this.client
      .channel('clinic-realtime')
      .on('postgres_changes', { event: '*', schema: 'public' }, async (payload) => {
        console.log('[Supabase Realtime] Change received:', payload.table, payload.eventType);
        // เมื่อมีการเปลี่ยนแปลงตารางใดๆ ให้ดึงข้อมูลมาอัปเดต LocalDB
        await this.handleRealtimeEvent(payload);
        if (typeof onChangeCallback === 'function') {
          onChangeCallback(payload);
        }
        window.dispatchEvent(new CustomEvent('supabase-data-changed', { detail: payload }));
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          console.log('[Supabase Realtime] Connected successfully! 🟢');
        }
      });
  },

  // จัดการข้อมูลที่ได้รับจาก Realtime Payload
  async handleRealtimeEvent(payload) {
    const table = payload.table;
    const eventType = payload.eventType; // INSERT, UPDATE, DELETE
    const newRecord = payload.new;
    const oldRecord = payload.old;

    if (table === 'clinics') {
      const clinics = LocalDB.getClinics();
      if (eventType === 'DELETE') {
        LocalDB.setList('clinics', clinics.filter(c => String(c.id) !== String(oldRecord.id)));
      } else {
        const mapped = this.mapClinicFromDb(newRecord);
        const customData = LocalDB.get('clinic_custom_data') || {};
        const custom = customData[String(mapped.id)] || {};
        if (custom.time) mapped.time = custom.time;
        if (custom.notes !== undefined && (!mapped.notes || custom.notes)) mapped.notes = custom.notes;
        if (custom.topic !== undefined) mapped.topic = custom.topic;
        if (custom.subject) { mapped.subject = custom.subject; mapped.subjectName = custom.subject; }
        mapped.mode = normalizeClinicMode(custom.mode);
        mapped.onlineLink = custom.onlineLink || '';
        const idx = clinics.findIndex(c => String(c.id) === String(mapped.id));
        if (idx >= 0) clinics[idx] = mapped;
        else clinics.push(mapped);
        LocalDB.setList('clinics', clinics);
      }
    } else if (table === 'weeks') {
      const weeks = LocalDB.getWeeks();
      if (eventType === 'DELETE') {
        LocalDB.setList('weeks', weeks.filter(w => String(w.id) !== String(oldRecord.id)));
      } else {
        const mapped = this.mapWeekFromDb(newRecord);
        const s = toYMD(mapped.startDate);
        const e = toYMD(mapped.endDate);
        if (String(mapped.id) !== 'w1' && s && e) {
          const idx = weeks.findIndex(w => String(w.id) === String(mapped.id) || (mapped.weekId && w.weekId === mapped.weekId));
          if (idx >= 0) weeks[idx] = mapped;
          else weeks.push(mapped);
          weeks.sort((a, b) => (toYMD(a.startDate) || '') > (toYMD(b.startDate) || '') ? 1 : -1);
          LocalDB.setList('weeks', weeks);
        }
      }
    } else if (table === 'teachers') {
      const teachers = LocalDB.getTeachers();
      if (eventType === 'DELETE') {
        LocalDB.setList('teachers', teachers.filter(t => String(t.id) !== String(oldRecord.id)));
      } else {
        const mapped = this.mapTeacherFromDb(newRecord);
        const idx = teachers.findIndex(t => String(t.id) === String(mapped.id));
        if (idx >= 0) teachers[idx] = mapped;
        else teachers.push(mapped);
        LocalDB.setList('teachers', teachers);
      }
    } else if (table === 'students') {
      const students = LocalDB.getStudents();
      if (eventType === 'DELETE') {
        LocalDB.setList('students', students.filter(s => String(s.id) !== String(oldRecord.id)));
      } else {
        const mapped = this.mapStudentFromDb(newRecord);
        const idx = students.findIndex(s => String(s.id) === String(mapped.id));
        if (idx >= 0) students[idx] = mapped;
        else students.push(mapped);
        LocalDB.setList('students', students);
      }
    } else if (table === 'staff') {
      const staff = LocalDB.getStaff();
      if (eventType === 'DELETE') {
        LocalDB.setList('staff', staff.filter(s => String(s.id) !== String(oldRecord.id)));
      } else {
        const mapped = this.mapStaffFromDb(newRecord);
        const idx = staff.findIndex(s => String(s.id) === String(mapped.id));
        if (idx >= 0) staff[idx] = mapped;
        else staff.push(mapped);
        LocalDB.setList('staff', staff);
      }
    } else if (table === 'duty_staff') {
      const dutyMap = LocalDB.getDutyStaffMap() || {};
      if (eventType === 'DELETE') {
        delete dutyMap[toYMD(oldRecord.date)];
      } else {
        dutyMap[toYMD(newRecord.date)] = newRecord.officer;
      }
      LocalDB.setDutyStaffMap(dutyMap);
    } else if (table === 'settings') {
      if (newRecord && newRecord.key) {
        if (newRecord.key === 'school_settings') LocalDB.set('school_settings', newRecord.value);
        if (newRecord.key === 'announcements_config') LocalDB.saveAnnouncementsConfig(newRecord.value);
        if (newRecord.key === 'clinic_templates') LocalDB.setList('clinic_templates', newRecord.value || []);
        if (newRecord.key === 'clinic_custom_data') {
          LocalDB.set('clinic_custom_data', newRecord.value || {});
          const customData = newRecord.value || {};
          const clinics = LocalDB.getClinics().map(c => {
            const custom = customData[String(c.id)] || {};
            if (custom.time) c.time = custom.time;
            if (custom.notes !== undefined && (!c.notes || custom.notes)) c.notes = custom.notes;
            if (custom.topic !== undefined) c.topic = custom.topic;
            if (custom.subject) { c.subject = custom.subject; c.subjectName = custom.subject; }
            c.mode = normalizeClinicMode(custom.mode);
            c.onlineLink = custom.onlineLink || '';
            return c;
          });
          LocalDB.setList('clinics', clinics);
        }
      }
    } else if (table === 'attendance') {
      const att = LocalDB.getAttendance();
      if (eventType === 'DELETE') {
        LocalDB.setList('attendance', att.filter(a => String(a.id) !== String(oldRecord.id)));
      } else {
        const mapped = this.mapAttendanceFromDb(newRecord);
        const idx = att.findIndex(a => String(a.id) === String(mapped.id));
        if (idx >= 0) att[idx] = mapped;
        else att.push(mapped);
        LocalDB.setList('attendance', att);
      }
    }
  },

  // นับจำนวนผู้ลงทะเบียนของคลินิกเดียว (ส่งกลับแค่ตัวเลข ใช้ข้อมูลน้อยมาก) — null ถ้าเชื่อมต่อไม่ได้
  async countClinicAttendance(clinicId) {
    if (!this.client) this.init();
    if (!this.client) return null;
    try {
      const { count, error } = await this.client.from('attendance')
        .select('id', { count: 'exact', head: true }).eq('clinic_id', String(clinicId));
      return error ? null : count;
    } catch (e) { return null; }
  },

  // ดึงทุกแถวของตาราง — Supabase ส่งได้สูงสุด 1,000 แถวต่อครั้ง ส่วนที่เกินจะถูกตัดทิ้งแบบเงียบ ๆ
  // (รายชื่อเข้าเรียนสะสมทั้งภาคเกิน 1,000 ได้) จึงดึงทีละ 1,000 แถวจนครบ
  async selectAll(table, orderBy, filter) {
    const pageSize = 1000;
    const rows = [];
    for (let from = 0; ; from += pageSize) {
      let q = this.client.from(table).select('*');
      if (filter) q = filter(q);
      const { data, error } = await q.order(orderBy).range(from, from + pageSize - 1);
      if (error) return { data: null, error };
      rows.push(...data);
      if (data.length < pageSize) return { data: rows, error: null };
    }
  },

  // รายชื่อครู/นักเรียน/เจ้าหน้าที่เปลี่ยนไม่บ่อย (และมีอัปเดตแบบเรียลไทม์อยู่แล้ว) → ดึงใหม่ทุก 10 นาที
  // ลดปริมาณข้อมูลที่ดึงซ้ำ (นักเรียน 700+ คนเป็นส่วนที่ใหญ่ที่สุด) ไม่ให้เกินโควตาฟรีของ Supabase
  ROSTER_TTL_MS: 10 * 60 * 1000,
  _rosterFetchedAt: 0,

  // หน้าที่ดูแค่ช่วงล่าสุด (ตารางสอน/หน้าครู) ตั้งค่านี้เป็นฟังก์ชันที่คืนวันที่ YYYY-MM-DD
  // → ดึงคลินิกและรายชื่อเข้าเรียนเฉพาะตั้งแต่วันนั้น ปริมาณข้อมูลจึงไม่โตขึ้นตลอดภาค
  // (null = ดึงทั้งหมด เช่น หน้าแอดมิน/สรุปการเข้าเรียน)
  dataSince: null,

  // ดึงข้อมูลทั้งหมดจาก Supabase ลงสู่ LocalDB
  // opts.forceRoster = true → ดึงรายชื่อครู/นักเรียน/เจ้าหน้าที่ใหม่ทันที (เช่น หลังนำเข้ารายชื่อ)
  async fetchAll(opts = {}) {
    if (!this.client) this.init();
    if (!this.client) return false;

    try {
      const needRoster = opts.forceRoster || !this._rosterFetchedAt ||
        Date.now() - this._rosterFetchedAt > this.ROSTER_TTL_MS || !LocalDB.getStudents().length;
      const skip = Promise.resolve({ data: null });
      const since = typeof this.dataSince === 'function' ? this.dataSince() : this.dataSince;
      const recent = since ? (q => q.or(`date.gte.${since},date.is.null`)) : null;
      const [
        { data: weeksData },
        { data: clinicsData },
        { data: teachersData },
        { data: studentsData },
        { data: staffData },
        { data: dutyData },
        { data: settingsData },
        { data: attendanceData }
      ] = await Promise.all([
        this.selectAll('weeks', 'id'),
        this.selectAll('clinics', 'id', recent),
        needRoster ? this.selectAll('teachers', 'id') : skip,
        needRoster ? this.selectAll('students', 'id') : skip,
        needRoster ? this.selectAll('staff', 'id') : skip,
        this.selectAll('duty_staff', 'date'),
        this.selectAll('settings', 'key'),
        this.selectAll('attendance', 'id', recent)
      ]);
      // ดึงแบบช่วงล่าสุด: เก็บข้อมูลเก่าในเครื่องไว้ตามเดิม (หน้าอื่นในเครื่องเดียวกัน เช่น หน้าสรุป ยังต้องใช้)
      // แทนที่เฉพาะส่วนตั้งแต่วันที่ since
      const keepOld = (list, fresh) => {
        if (!since || !Array.isArray(fresh)) return fresh;
        const ids = new Set(fresh.map(r => String(r.id)));
        return list.filter(r => { const d = toYMD(r.date); return d && d < since && !ids.has(String(r.id)); });
      };
      if (needRoster && Array.isArray(studentsData)) this._rosterFetchedAt = Date.now();

      if (Array.isArray(teachersData) && teachersData.length) {
        LocalDB.setList('teachers', teachersData.map(t => this.mapTeacherFromDb(t)));
      }
      if (Array.isArray(studentsData) && studentsData.length) {
        LocalDB.setList('students', studentsData.map(s => this.mapStudentFromDb(s)));
      }
      if (Array.isArray(staffData) && staffData.length) {
        LocalDB.setList('staff', staffData.map(s => this.mapStaffFromDb(s)));
      }
      if (Array.isArray(weeksData)) {
        const weeks = weeksData.map(w => this.mapWeekFromDb(w)).filter(w => {
          const idStr = String(w.id || w.weekId || '');
          const s = toYMD(w.startDate);
          const e = toYMD(w.endDate);
          return idStr !== 'w1' && idStr !== '1' && idStr !== 'week_2026-05-18' && s && e;
        });
        weeks.sort((a, b) => (toYMD(a.startDate) || '') > (toYMD(b.startDate) || '') ? 1 : -1);
        LocalDB.setList('weeks', weeks);
      }
      if (Array.isArray(dutyData)) {
        const dutyMap = LocalDB.getDutyStaffMap() || {};
        dutyData.forEach(d => {
          if (d && d.date) dutyMap[toYMD(d.date)] = d.officer;
        });
        LocalDB.setDutyStaffMap(dutyMap);
      }
      if (Array.isArray(settingsData)) {
        settingsData.forEach(row => {
          if (row.key === 'school_settings') LocalDB.set('school_settings', row.value);
          if (row.key === 'announcements_config') LocalDB.saveAnnouncementsConfig(row.value);
          if (row.key === 'clinic_templates') LocalDB.setList('clinic_templates', row.value || []);
          if (row.key === 'clinic_custom_data') LocalDB.set('clinic_custom_data', row.value || {});
        });
      }
      if (Array.isArray(clinicsData)) {
        const customData = LocalDB.get('clinic_custom_data') || {};
        const clinics = clinicsData.map(c => {
          const item = this.mapClinicFromDb(c);
          const custom = customData[String(item.id)] || {};
          if (custom.time) item.time = custom.time;
          if (custom.notes !== undefined && (!item.notes || custom.notes)) item.notes = custom.notes;
          if (custom.topic !== undefined) item.topic = custom.topic;
          if (custom.subject) { item.subject = custom.subject; item.subjectName = custom.subject; }
          item.mode = normalizeClinicMode(custom.mode);
          item.onlineLink = custom.onlineLink || '';
          if (custom.allowRegistration !== undefined) item.allowRegistration = custom.allowRegistration;
          if (custom.maxStudents !== undefined) item.maxStudents = custom.maxStudents;
          return item;
        });
        LocalDB.setList('clinics', since ? [...keepOld(LocalDB.getClinics(), clinics), ...clinics] : clinics);
      }
      if (Array.isArray(attendanceData)) {
        const clinicMap = Object.fromEntries((clinicsData || []).map(c => [String(c.id), c]));
        const cleanAtt = attendanceData.filter(a => {
          const c = clinicMap[String(a.clinic_id)];
          if (!c) return false;
          const cDate = toYMD(c.date);
          const aDate = toYMD(a.date);
          if (cDate && aDate && cDate !== aDate) return false;
          return true;
        });
        const mappedAtt = cleanAtt.map(a => this.mapAttendanceFromDb(a));
        LocalDB.setList('attendance', since ? [...keepOld(LocalDB.getAttendance(), mappedAtt), ...mappedAtt] : mappedAtt);
      }

      return true;
    } catch (err) {
      console.warn('[SupabaseAPI] fetchAll error:', err);
      return false;
    }
  },

  // อัปโหลดข้อมูลทั้งหมดจาก LocalDB ขึ้น Supabase (Initial Migration)
  async uploadAll() {
    if (!this.client) this.init();
    if (!this.client) return { success: false, message: 'ยังไม่ได้เชื่อมต่อ Supabase' };

    try {
      const teachers = (LocalDB.getTeachers() || []).map(t => this.mapTeacherToDb(t));
      const students = (LocalDB.getStudents() || []).map(s => this.mapStudentToDb(s));
      const staff = (LocalDB.getStaff() || []).map(s => this.mapStaffToDb(s));
      const weeks = (LocalDB.getWeeks() || []).map(w => this.mapWeekToDb(w));
      const clinics = (LocalDB.getClinics() || []).map(c => this.mapClinicToDb(c));
      const dutyMap = LocalDB.getDutyStaffMap() || {};
      const dutyRows = Object.entries(dutyMap).map(([date, officer]) => ({ date, officer }));

      const schoolSettings = LocalDB.get('school_settings') || { semester: '1', academicYear: '2569' };
      const annConfig = LocalDB.get('announcements_config') || {};
      const customData = LocalDB.get('clinic_custom_data') || {};
      (LocalDB.getClinics() || []).forEach(c => {
        if (c.id && (c.time || c.notes)) {
          // รวมกับค่าเดิม (เดิมเขียนทับทั้งรายการ → ล้างการเปิดรับลงทะเบียน/โควตา/หัวข้อของทุกคลินิก)
          customData[String(c.id)] = { ...(customData[String(c.id)] || {}), time: c.time || '18:30–20:30', notes: c.notes || '' };
        }
      });

      const errors = [];
      const step = async (what, req) => { const e = await this.write(what, req); if (e) errors.push(what); };
      if (teachers.length) await step('ครู', this.client.from('teachers').upsert(teachers));
      if (students.length) await step('นักเรียน', this.client.from('students').upsert(students));
      if (staff.length) await step('เจ้าหน้าที่', this.client.from('staff').upsert(staff));
      if (weeks.length) await step('สัปดาห์', this.client.from('weeks').upsert(weeks));
      if (clinics.length) {
        // ตาราง clinics ไม่มีคอลัมน์ time/notes/topic (เก็บใน clinic_custom_data)
        const safeClinics = clinics.map(c => { const sc = { ...c }; delete sc.time; delete sc.notes; delete sc.topic; return sc; });
        await step('คลินิก', this.client.from('clinics').upsert(safeClinics));
      }
      if (dutyRows.length) await step('เจ้าหน้าที่ประจำวัน', this.client.from('duty_staff').upsert(dutyRows));

      const attendance = (LocalDB.getAttendance() || []).map(a => this.mapAttendanceToDb(a));
      if (attendance.length) await step('รายชื่อเข้าเรียน', this.client.from('attendance').upsert(attendance));

      await step('ตั้งค่า', this.client.from('settings').upsert([
        { key: 'school_settings', value: schoolSettings, updated_at: new Date() },
        { key: 'announcements_config', value: annConfig, updated_at: new Date() },
        { key: 'clinic_custom_data', value: customData, updated_at: new Date() },
        { key: 'clinic_templates', value: LocalDB.getClinicTemplates(), updated_at: new Date() }
      ]));

      if (errors.length) return { success: false, message: 'ส่งข้อมูลไม่สำเร็จบางส่วน: ' + errors.join(', ') };
      return { success: true, message: 'ส่งข้อมูลทั้งหมดขึ้น Supabase เรียบร้อยแล้ว' };
    } catch (err) {
      console.error('[SupabaseAPI] uploadAll error:', err);
      return { success: false, message: err.message };
    }
  },

  // บันทึกหลายแถวพร้อมกัน (แบ่งชุดละ 500) — ถ้าฐานข้อมูลปฏิเสธจะ throw พร้อมข้อความ
  async upsertRows(table, rows) {
    if (!this.client) this.init();
    if (!this.client) throw new Error('ยังไม่ได้เชื่อมต่อฐานข้อมูล');
    // กันแถว id ซ้ำในชุดเดียวกัน (ฐานข้อมูลจะปฏิเสธทั้งชุด)
    const unique = [...new Map(rows.map(r => [String(r.id), r])).values()];
    for (let i = 0; i < unique.length; i += 500) {
      const { error } = await this.client.from(table).upsert(unique.slice(i, i + 500));
      if (error) throw new Error(error.message || 'บันทึกข้อมูลไม่สำเร็จ');
    }
    return unique.length;
  },

  // ─── แจ้งเตือนเมื่อบันทึกขึ้นฐานข้อมูลไม่สำเร็จ ───
  // เดิมล้มเหลวแบบเงียบ: หน้าจอขึ้น "บันทึกสำเร็จ" แต่ฐานข้อมูลไม่รับ → รีเฟรชแล้วข้อมูลหาย
  _lastWriteToastAt: 0,
  reportWriteError(what, error) {
    if (!error) return false;
    console.warn(`[SupabaseAPI] ${what} failed:`, error);
    const denied = error.code === '42501' || /row-level security|permission denied|JWT|not authorized/i.test(error.message || '');
    if (typeof showToast === 'function' && Date.now() - this._lastWriteToastAt > 3000) {
      this._lastWriteToastAt = Date.now();
      showToast('⚠️ บันทึกขึ้นระบบไม่สำเร็จ',
        denied
          ? `${what}: หมดเวลาเข้าสู่ระบบ — กรุณาออกจากระบบแล้วเข้าใหม่ แล้วทำรายการนี้อีกครั้ง`
          : `${what}: ${error.message || error} — กรุณาลองใหม่อีกครั้ง`,
        'error', 10000);
    }
    return true;
  },

  // ส่งคำสั่งเขียน แล้วแจ้งเตือนถ้าไม่สำเร็จ (คืนค่า error หรือ null)
  async write(what, request) {
    try {
      const { error } = await request;
      this.reportWriteError(what, error);
      return error || null;
    } catch (e) {
      this.reportWriteError(what, e);
      return e;
    }
  },

  // --- CRUD Operations ---
  async saveClinic(c) {
    if (!this.client) return;
    try {
      // 1. Sync custom time, notes, topic & subject to Supabase settings table (works 100% across all devices)
      const customData = LocalDB.get('clinic_custom_data') || {};
      const entry = {
        time: c.time || '18:30–20:30',
        notes: c.notes || '',
        topic: c.topic || '',
        subject: c.subject || c.subjectName || '',
        teacherId: String(c.teacherId || c.teacher_id || ''),
        teacherName: c.teacherName || c.teacher_name || '',
        allowRegistration: Boolean(c.allowRegistration),
        maxStudents: Number(c.maxStudents) || 0
      };
      // รูปแบบการสอน: ส่งเฉพาะเมื่อรู้ค่า — ถ้าไม่ส่ง ฐานข้อมูลจะเก็บค่าเดิมไว้ (set_clinic_custom รวมค่า ไม่ทับทั้งรายการ)
      if (c.mode !== undefined) entry.mode = normalizeClinicMode(c.mode);
      if (c.onlineLink !== undefined) entry.onlineLink = normalizeOnlineLink(c.onlineLink); // ลิงก์เข้าเรียนออนไลน์ (ไม่บังคับ)
      customData[String(c.id)] = { ...(customData[String(c.id)] || {}), ...entry };
      LocalDB.set('clinic_custom_data', customData);
      // แก้เฉพาะรายการของคลินิกนี้ที่ฐานข้อมูล (ไม่ส่งค่าของทุกคลินิกไปทับ — เครื่องที่ข้อมูลเก่าจะไม่ทับการแก้ของคนอื่น)
      const { error: customErr } = await this.client.rpc('set_clinic_custom', { p_clinic_id: String(c.id), p_data: entry });
      if (customErr) {
        // ยังไม่ได้รัน SQL ไฟล์ F → ใช้วิธีเดิม (ส่งทั้งก้อน)
        console.warn('[SupabaseAPI] set_clinic_custom unavailable, falling back:', customErr.message);
        await this.write('บันทึกการตั้งค่าคลินิก',
          this.client.from('settings').upsert({ key: 'clinic_custom_data', value: customData, updated_at: new Date() }));
      }

      // 2. Upsert to clinics table — ตาราง clinics ไม่มีคอลัมน์ time/notes/topic (เก็บใน clinic_custom_data แล้ว)
      //    จำไว้หลังลองครั้งแรก จะได้ไม่ต้องส่งคำขอที่ล้มเหลวทุกครั้ง
      const dbRow = this.mapClinicToDb(c);
      if (this._clinicExtraColsMissing) { delete dbRow.time; delete dbRow.notes; delete dbRow.topic; }
      const { error } = await this.client.from('clinics').upsert(dbRow);
      if (error && (error.code === '42703' || error.code === 'PGRST204' || /time|notes|topic/.test(String(error.message)))) {
        this._clinicExtraColsMissing = true;
        const safeRow = { ...dbRow };
        delete safeRow.time;
        delete safeRow.notes;
        delete safeRow.topic;
        await this.write('บันทึกคลินิก', this.client.from('clinics').upsert(safeRow));
      } else {
        this.reportWriteError('บันทึกคลินิก', error);
      }
    } catch (e) { this.reportWriteError('บันทึกคลินิก', e); }
  },

  async deleteClinic(id) {
    if (!this.client) return;
    try {
      const customData = LocalDB.get('clinic_custom_data') || {};
      if (customData[String(id)]) {
        delete customData[String(id)];
        LocalDB.set('clinic_custom_data', customData);
      }
      // ลบเฉพาะรายการของคลินิกนี้ที่ฐานข้อมูล
      const { error: customErr } = await this.client.rpc('delete_clinic_custom', { p_clinic_id: String(id) });
      if (customErr) {
        console.warn('[SupabaseAPI] delete_clinic_custom unavailable, falling back:', customErr.message);
        await this.write('ลบการตั้งค่าคลินิก',
          this.client.from('settings').upsert({ key: 'clinic_custom_data', value: customData, updated_at: new Date() }));
      }
      await this.write('ลบรายชื่อในคลินิก', this.client.from('attendance').delete().eq('clinic_id', String(id)));
      await this.write('ลบคลินิก', this.client.from('clinics').delete().eq('id', String(id)));
    } catch (e) { this.reportWriteError('ลบคลินิก', e); }
  },

  // ย้ายวันที่ของรายชื่อทั้งคลินิกตามวันใหม่ของคลินิก
  async moveClinicAttendanceDate(clinicId, newDate) {
    if (!this.client) return;
    await this.write('ย้ายวันที่ของรายชื่อนักเรียน',
      this.client.from('attendance').update({ date: newDate }).eq('clinic_id', String(clinicId)));
  },

  async saveWeek(w) {
    if (!this.client) return;
    await this.write('บันทึกสัปดาห์', this.client.from('weeks').upsert(this.mapWeekToDb(w)));
  },

  async deleteWeek(id) {
    if (!this.client) return;
    await this.write('ลบสัปดาห์', this.client.from('weeks').delete().eq('id', String(id)));
  },

  async saveTeacher(t) {
    if (!this.client) return;
    await this.write('บันทึกข้อมูลครู', this.client.from('teachers').upsert(this.mapTeacherToDb(t)));
  },

  async deleteTeacher(id) {
    if (!this.client) return;
    await this.write('ลบครู', this.client.from('teachers').delete().eq('id', String(id)));
  },

  async saveStudent(s) {
    if (!this.client) return;
    await this.write('บันทึกข้อมูลนักเรียน', this.client.from('students').upsert(this.mapStudentToDb(s)));
  },

  async deleteStudent(id) {
    if (!this.client) return;
    await this.write('ลบนักเรียน', this.client.from('students').delete().eq('id', String(id)));
  },

  async saveStaff(s) {
    if (!this.client) return;
    const rows = Array.isArray(s) ? s.map(x => this.mapStaffToDb(x)) : this.mapStaffToDb(s);
    await this.write('บันทึกเจ้าหน้าที่', this.client.from('staff').upsert(rows));
  },

  async deleteStaff(id) {
    if (!this.client) return;
    await this.write('ลบเจ้าหน้าที่', this.client.from('staff').delete().eq('id', String(id)));
  },

  async clearTable(tableName) {
    if (!this.client) this.init();
    if (!this.client) return;
    try {
      let res;
      if (tableName === 'duty_staff') {
        res = await this.client.from('duty_staff').delete().neq('date', '___none___');
      } else if (tableName === 'settings') {
        res = await this.client.from('settings').delete().neq('key', '___none___');
      } else {
        res = await this.client.from(tableName).delete().neq('id', '___none___');
      }
      this.reportWriteError(`ล้างข้อมูล (${tableName})`, res && res.error);
    } catch (e) {
      this.reportWriteError(`ล้างข้อมูล (${tableName})`, e);
    }
  },

  async saveDutyStaff(dutyMap, weeks) {
    if (!this.client) return;
    const dutyRows = Object.entries(dutyMap || {}).map(([date, officer]) => ({ date, officer }));
    if (dutyRows.length) {
      await this.write('บันทึกเจ้าหน้าที่ประจำวัน', this.client.from('duty_staff').upsert(dutyRows));
    }
    if (Array.isArray(weeks) && weeks.length) {
      await this.write('บันทึกเจ้าหน้าที่ประจำสัปดาห์', this.client.from('weeks').upsert(weeks.map(w => this.mapWeekToDb(w))));
    }
  },

  async saveSettings(settings) {
    if (!this.client) return;
    await this.write('บันทึกตั้งค่าปีการศึกษา',
      this.client.from('settings').upsert({ key: 'school_settings', value: settings, updated_at: new Date() }));
  },

  async saveAnnouncementsConfig(cfg) {
    if (!this.client) return;
    await this.write('บันทึกประกาศ',
      this.client.from('settings').upsert({ key: 'announcements_config', value: cfg, updated_at: new Date() }));
  },

  async saveClinicTemplates(templates) {
    if (!this.client) return;
    await this.write('บันทึก Template',
      this.client.from('settings').upsert({ key: 'clinic_templates', value: templates, updated_at: new Date() }));
  },

  // --- Mappers ---
  mapClinicToDb(c) {
    return {
      id: String(c.id),
      subject_id: String(c.subjectId || c.subject_id || ''),
      subject_name: c.subject || c.subjectName || c.subject_name || '',
      teacher_id: String(c.teacherId || c.teacher_id || ''),
      teacher_name: c.teacherName || c.teacher_name || '',
      room: c.room || '',
      grade: Number(c.grade) || 1,
      day_of_week: Number(c.dayOfWeek !== undefined ? c.dayOfWeek : c.day_of_week) || 0,
      date: toYMD(c.date) || '',
      week_id: c.weekId || c.week_id || '',
      status: c.status || 'active',
      time: c.time || '18:30–20:30',
      notes: c.notes || '',
      topic: c.topic || '',
      student_count: Number(c.studentCount || (c.studentList && c.studentList.length) || 0),
      student_list: c.studentList || []
    };
  },

  mapClinicFromDb(row) {
    return {
      id: row.id,
      subject: row.subject_name || row.subject || '',
      subjectName: row.subject_name || row.subject || '',
      subjectId: row.subject_id || '',
      teacherId: row.teacher_id || '',
      teacherName: row.teacher_name || '',
      room: row.room || '',
      grade: Number(row.grade) || 1,
      dayOfWeek: Number(row.day_of_week !== undefined ? row.day_of_week : row.dayOfWeek) || 0,
      date: toYMD(row.date) || '',
      weekId: row.week_id || row.weekId || '',
      status: row.status || 'active',
      time: row.time || '',
      notes: row.notes || '',
      topic: row.topic || '',
      studentCount: Number(row.student_count || (row.student_list && row.student_list.length) || 0),
      studentList: row.student_list || []
    };
  },

  mapWeekToDb(w) {
    return {
      id: String(w.id || w.weekId),
      week_id: String(w.weekId || w.id),
      week_num: Number(w.weekNum || w.week_num) || 1,
      start_date: toYMD(w.startDate || w.start_date),
      end_date: toYMD(w.endDate || w.end_date),
      label: w.label || '',
      no_classes: Boolean(w.noClasses || w.no_classes),
      duty_staff: w.dutyStaff || w.duty_staff || {}
    };
  },

  mapWeekFromDb(row) {
    return {
      id: row.id,
      weekId: row.week_id || row.id,
      weekNum: Number(row.week_num) || 1,
      startDate: toYMD(row.start_date),
      endDate: toYMD(row.end_date),
      label: row.label || '',
      noClasses: Boolean(row.no_classes),
      dutyStaff: row.duty_staff || {}
    };
  },

  mapTeacherToDb(t) {
    return {
      id: String(t.id),
      name: t.name || '',
      subject_group: t.subject_group || t.department || 'วิทยาศาสตร์และเทคโนโลยี',
      department: t.department || '',
      room: t.room || ''
    };
  },

  mapTeacherFromDb(row) {
    return {
      id: row.id,
      name: row.name || '',
      subject_group: row.subject_group || row.department || 'วิทยาศาสตร์และเทคโนโลยี',
      department: row.department || '',
      room: row.room || ''
    };
  },

  mapStudentToDb(s) {
    return {
      id: String(s.id),
      student_code: String(s.studentCode || s.student_code || ''),
      name: s.name || '',
      grade: Number(s.grade) || 1,
      room: Number(s.room) || 1,
      number: Number(s.number) || 1,
      dormitory: s.dormitory || 'D1'
    };
  },

  mapStudentFromDb(row) {
    return {
      id: row.id,
      studentCode: row.student_code || '',
      name: row.name || '',
      grade: Number(row.grade) || 1,
      room: Number(row.room) || 1,
      number: Number(row.number) || 1,
      dormitory: row.dormitory || 'D1'
    };
  },

  mapStaffToDb(s) {
    return {
      id: String(s.id),
      name: s.name || ''
    };
  },

  mapStaffFromDb(row) {
    return {
      id: row.id,
      name: row.name || ''
    };
  },

  mapAttendanceToDb(a) {
    return {
      id: String(a.id || `att_${a.clinicId || a.clinic_id}_${a.studentId || a.student_id}`),
      clinic_id: String(a.clinicId || a.clinic_id || ''),
      student_id: String(a.studentId || a.student_id || ''),
      student_code: String(a.studentCode || a.student_code || ''),
      date: toYMD(a.date),
      status: a.status || 'present',
      note: a.note || '',
      source: a.source || 'teacher'
    };
  },

  mapAttendanceFromDb(row) {
    return {
      id: row.id,
      clinicId: row.clinic_id,
      studentId: row.student_id,
      studentCode: row.student_code || '',
      date: toYMD(row.date),
      status: row.status || 'present',
      note: row.note || '',
      source: row.source || 'teacher'
    };
  },

  // บันทึกรายชื่อของคลินิก: ใส่/อัปเดตรายชื่อใหม่ก่อน แล้วค่อยลบเฉพาะคนที่ถูกเอาออก
  // (เดิมลบทั้งคลินิกก่อนแล้วค่อยใส่ใหม่ — ถ้าขั้นใส่ใหม่ล้มเหลว รายชื่อทั้งคลินิกหาย)
  async setAttendanceForClinic(clinicId, records) {
    if (!this.client) return;
    const rows = [...new Map((records || []).map(r => {
      const row = this.mapAttendanceToDb(r);
      return [row.id, row];
    })).values()];
    if (rows.length) {
      const upsertErr = await this.write('บันทึกรายชื่อนักเรียน', this.client.from('attendance').upsert(rows));
      if (upsertErr) return; // ไม่ลบอะไรถ้าบันทึกรายชื่อใหม่ไม่สำเร็จ
    }
    let del = this.client.from('attendance').delete().eq('clinic_id', String(clinicId));
    if (rows.length) del = del.not('id', 'in', `(${rows.map(r => `"${String(r.id).replace(/"/g, '')}"`).join(',')})`);
    await this.write('ลบรายชื่อที่ถูกเอาออก', del);
  }
};
