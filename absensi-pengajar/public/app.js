/* ============================================================
   Absensi Harian Pengajar — logika frontend (SPA)
   ============================================================ */

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const STATUS_LABEL = { hadir: "Hadir", terlambat: "Terlambat", izin: "Izin", sakit: "Sakit", alpa: "Alpa" };
const STATUS_CLASS = { hadir: "ok", terlambat: "warn", izin: "info", sakit: "info", alpa: "danger" };

const state = { teachers: [], dashboard: null };

/* ---------------------------- utilitas ---------------------------- */

async function api(path, options = {}) {
  const res = await fetch(path, {
    method: options.method || "GET",
    headers: { "content-type": "application/json" },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  if (res.status === 401 && !path.endsWith("/login")) {
    showLogin();
    throw new Error("Sesi berakhir, silakan masuk lagi");
  }
  const isJson = (res.headers.get("content-type") || "").includes("application/json");
  const data = isJson ? await res.json() : null;
  if (!res.ok) throw new Error((data && data.error) || "Terjadi kesalahan");
  return data;
}

function todayISO() {
  // Format YYYY-MM-DD menurut zona Asia/Jakarta
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date());
}
function monthISO() { return todayISO().slice(0, 7); }

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function emptyRow(cols, msg) {
  return `<tr><td colspan="${cols}" class="empty">${esc(msg)}</td></tr>`;
}
function formatDateLong(iso) {
  return new Date(`${iso}T00:00:00`).toLocaleDateString("id-ID", {
    weekday: "long", day: "numeric", month: "long", year: "numeric",
  });
}
function formatDateShort(iso) {
  return new Date(`${iso}T00:00:00`).toLocaleDateString("id-ID", {
    day: "2-digit", month: "short", year: "numeric",
  });
}
function hhmm(t) { return t ? t.slice(0, 5) : "-"; }

let toastTimer;
function toast(msg, type = "ok") {
  const el = $("#toast");
  el.textContent = msg;
  el.className = `toast ${type}`;
  el.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add("hidden"), 2800);
}

function openModal() { $("#modal").classList.remove("hidden"); }
function closeModal() {
  $("#modal").classList.add("hidden");
  $("#modal-body").innerHTML = "";
}

/* ---------------------------- navigasi ---------------------------- */

function showLogin() {
  $("#login-view").classList.remove("hidden");
  $("#app-view").classList.add("hidden");
}

async function showApp() {
  $("#login-view").classList.add("hidden");
  $("#app-view").classList.remove("hidden");
  $("#today-label").textContent = formatDateLong(todayISO());
  if (!$("#dash-date").value) $("#dash-date").value = todayISO();
  if (!$("#report-month").value) $("#report-month").value = monthISO();
  if (!$("#hist-from").value) $("#hist-from").value = todayISO();
  if (!$("#hist-to").value) $("#hist-to").value = todayISO();
  await loadTeachers();
  await setTab("dashboard");
}

async function setTab(name) {
  $$(".tab").forEach((t) => t.classList.toggle("active", t.dataset.tab === name));
  $$(".tab-panel").forEach((p) => p.classList.toggle("hidden", p.id !== `tab-${name}`));
  if (name === "dashboard") await loadDashboard();
  if (name === "teachers") await loadTeachers();
  if (name === "history") await loadHistory();
  if (name === "report") await loadReport();
}

/* ---------------------------- pengajar ---------------------------- */

async function loadTeachers() {
  state.teachers = await api("/api/teachers");
  renderTeachers();
}

function renderTeachers() {
  const body = $("#teachers-body");
  if (!state.teachers.length) {
    body.innerHTML = emptyRow(5, "Belum ada data pengajar. Klik “Tambah Pengajar”.");
    return;
  }
  body.innerHTML = state.teachers.map((t) => `
    <tr>
      <td><strong>${esc(t.nama)}</strong></td>
      <td>${esc(t.nip || "-")}</td>
      <td>${esc(t.mapel || "-")}</td>
      <td>${t.aktif ? '<span class="badge ok">Aktif</span>' : '<span class="badge muted">Nonaktif</span>'}</td>
      <td class="actions">
        <button class="btn btn-sm" data-edit="${t.id}">Edit</button>
        <button class="btn btn-sm btn-danger" data-del="${t.id}">Hapus</button>
      </td>
    </tr>`).join("");
}

function openTeacherModal(teacher) {
  const isEdit = !!teacher;
  $("#modal-title").textContent = isEdit ? "Edit Pengajar" : "Tambah Pengajar";
  $("#modal-body").innerHTML = `
    <form id="teacher-form" class="form">
      <label class="field"><span>Nama <em>*</em></span>
        <input name="nama" required value="${esc(teacher?.nama || "")}" placeholder="Nama lengkap" />
      </label>
      <label class="field"><span>NIP</span>
        <input name="nip" value="${esc(teacher?.nip || "")}" placeholder="Opsional" />
      </label>
      <label class="field"><span>Mata Pelajaran</span>
        <input name="mapel" value="${esc(teacher?.mapel || "")}" placeholder="Opsional" />
      </label>
      <label class="field checkbox">
        <input type="checkbox" name="aktif" style="width:auto" ${teacher?.aktif === 0 ? "" : "checked"} />
        <span>Aktif (muncul di daftar absensi)</span>
      </label>
      <div class="form-actions">
        <button type="button" class="btn btn-ghost" data-close>Batal</button>
        <button type="submit" class="btn btn-primary">Simpan</button>
      </div>
    </form>`;
  openModal();

  $("#teacher-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const payload = {
      nama: fd.get("nama"),
      nip: fd.get("nip"),
      mapel: fd.get("mapel"),
      aktif: fd.get("aktif") ? 1 : 0,
    };
    try {
      if (isEdit) await api(`/api/teachers/${teacher.id}`, { method: "PUT", body: payload });
      else await api("/api/teachers", { method: "POST", body: payload });
      closeModal();
      toast(isEdit ? "Data pengajar diperbarui" : "Pengajar berhasil ditambahkan");
      await loadTeachers();
      if (!$("#tab-dashboard").classList.contains("hidden")) await loadDashboard();
    } catch (err) {
      toast(err.message, "error");
    }
  });
}

function openStatusModal(teacher, date) {
  $("#modal-title").textContent = `Status — ${teacher.nama}`;
  $("#modal-body").innerHTML = `
    <form id="status-form" class="form">
      <label class="field"><span>Status</span>
        <select name="status">
          ${["hadir", "terlambat", "izin", "sakit", "alpa"].map((s) =>
            `<option value="${s}" ${teacher.status === s ? "selected" : ""}>${STATUS_LABEL[s]}</option>`).join("")}
        </select>
      </label>
      <label class="field"><span>Keterangan</span>
        <input name="keterangan" value="${esc(teacher.keterangan || "")}" placeholder="Opsional" />
      </label>
      <div class="form-actions">
        <button type="button" class="btn btn-ghost" data-close>Batal</button>
        <button type="submit" class="btn btn-primary">Simpan</button>
      </div>
    </form>`;
  openModal();

  $("#status-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await api("/api/attendance/status", {
        method: "POST",
        body: {
          teacher_id: teacher.id,
          date,
          status: fd.get("status"),
          keterangan: fd.get("keterangan"),
        },
      });
      closeModal();
      toast("Status absensi disimpan");
      await loadDashboard();
    } catch (err) {
      toast(err.message, "error");
    }
  });
}

/* ---------------------------- dashboard ---------------------------- */

async function loadDashboard() {
  const date = $("#dash-date").value || todayISO();
  $("#dash-date").value = date;
  const data = await api(`/api/dashboard?date=${date}`);
  state.dashboard = data;
  $("#dash-date-label").textContent = formatDateLong(date);
  renderStats(data.stats);
  renderDashboardRows(data.teachers, date);
}

function renderStats(s) {
  const cards = [
    { label: "Total Aktif", value: s.total, cls: "" },
    { label: "Hadir", value: s.hadir, cls: "ok" },
    { label: "Terlambat", value: s.terlambat, cls: "warn" },
    { label: "Izin", value: s.izin, cls: "info" },
    { label: "Sakit", value: s.sakit, cls: "info" },
    { label: "Alpa", value: s.alpa, cls: "danger" },
    { label: "Belum Absen", value: s.belum, cls: "muted" },
  ];
  $("#dash-stats").innerHTML = cards.map((c) => `
    <div class="stat ${c.cls}">
      <div class="stat-value">${c.value ?? 0}</div>
      <div class="stat-label">${c.label}</div>
    </div>`).join("");
}

function renderDashboardRows(teachers, date) {
  const body = $("#dash-body");
  if (!teachers.length) {
    body.innerHTML = emptyRow(6, "Belum ada pengajar aktif. Tambahkan di menu “Data Pengajar”.");
    return;
  }
  body.innerHTML = teachers.map((t) => {
    const statusBadge = t.status
      ? `<span class="badge ${STATUS_CLASS[t.status] || ""}">${STATUS_LABEL[t.status] || t.status}</span>`
      : '<span class="badge muted">Belum absen</span>';
    let actions = "";
    if (!t.jam_masuk) {
      actions += `<button class="btn btn-sm btn-primary" data-checkin="${t.id}">Absen Masuk</button>`;
    } else if (!t.jam_pulang) {
      actions += `<button class="btn btn-sm btn-primary" data-checkout="${t.id}">Absen Pulang</button>`;
    }
    actions += `<button class="btn btn-sm btn-ghost" data-status="${t.id}">Status</button>`;
    return `
      <tr>
        <td><strong>${esc(t.nama)}</strong>${t.nip ? `<div class="muted small">${esc(t.nip)}</div>` : ""}</td>
        <td>${esc(t.mapel || "-")}</td>
        <td>${hhmm(t.jam_masuk)}</td>
        <td>${hhmm(t.jam_pulang)}</td>
        <td>${statusBadge}${t.keterangan ? `<div class="muted small">${esc(t.keterangan)}</div>` : ""}</td>
        <td class="actions">${actions}</td>
      </tr>`;
  }).join("");
}

/* ---------------------------- riwayat ---------------------------- */

async function loadHistory() {
  const from = $("#hist-from").value || todayISO();
  const to = $("#hist-to").value || from;
  const { records } = await api(`/api/history?from=${from}&to=${to}`);
  const body = $("#hist-body");
  if (!records.length) {
    body.innerHTML = emptyRow(7, "Tidak ada data pada rentang tanggal ini.");
    return;
  }
  body.innerHTML = records.map((r) => `
    <tr>
      <td>${formatDateShort(r.tanggal)}</td>
      <td><strong>${esc(r.nama)}</strong></td>
      <td>${esc(r.mapel || "-")}</td>
      <td>${hhmm(r.jam_masuk)}</td>
      <td>${hhmm(r.jam_pulang)}</td>
      <td><span class="badge ${STATUS_CLASS[r.status] || ""}">${STATUS_LABEL[r.status] || r.status}</span></td>
      <td>${esc(r.keterangan || "-")}</td>
    </tr>`).join("");
}

/* ---------------------------- laporan ---------------------------- */

async function loadReport() {
  const month = $("#report-month").value || monthISO();
  $("#report-month").value = month;
  const { rows } = await api(`/api/report?month=${month}`);
  const body = $("#report-body");
  if (!rows.length) {
    body.innerHTML = emptyRow(8, "Belum ada data pengajar.");
    return;
  }
  body.innerHTML = rows.map((r) => `
    <tr>
      <td><strong>${esc(r.nama)}</strong></td>
      <td>${esc(r.mapel || "-")}</td>
      <td>${r.hadir || 0}</td>
      <td>${r.terlambat || 0}</td>
      <td>${r.izin || 0}</td>
      <td>${r.sakit || 0}</td>
      <td>${r.alpa || 0}</td>
      <td><strong>${r.total_absen || 0}</strong></td>
    </tr>`).join("");
}

/* ---------------------------- event ---------------------------- */

function bindEvents() {
  // Login / logout
  $("#login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    $("#login-error").textContent = "";
    try {
      await api("/api/login", { method: "POST", body: { password: $("#login-password").value } });
      $("#login-password").value = "";
      await showApp();
    } catch (err) {
      $("#login-error").textContent = err.message;
    }
  });

  $("#logout-btn").addEventListener("click", async () => {
    try { await api("/api/logout", { method: "POST" }); } catch { /* abaikan */ }
    showLogin();
  });

  // Tab
  $$(".tab").forEach((t) => t.addEventListener("click", () => setTab(t.dataset.tab)));

  // Dashboard
  $("#dash-refresh").addEventListener("click", loadDashboard);
  $("#dash-date").addEventListener("change", loadDashboard);
  $("#dash-stats").addEventListener("click", () => {});

  $("#dash-body").addEventListener("click", async (e) => {
    const btn = e.target.closest("button");
    if (!btn) return;
    const date = $("#dash-date").value || todayISO();
    try {
      if (btn.dataset.checkin) {
        const r = await api("/api/attendance/checkin", {
          method: "POST", body: { teacher_id: Number(btn.dataset.checkin) },
        });
        toast(r.status === "terlambat" ? `Absen masuk (terlambat) pukul ${hhmm(r.time)}` : `Absen masuk pukul ${hhmm(r.time)}`);
        await loadDashboard();
      } else if (btn.dataset.checkout) {
        const r = await api("/api/attendance/checkout", {
          method: "POST", body: { teacher_id: Number(btn.dataset.checkout) },
        });
        toast(`Absen pulang pukul ${hhmm(r.time)}`);
        await loadDashboard();
      } else if (btn.dataset.status) {
        const t = state.dashboard.teachers.find((x) => x.id === Number(btn.dataset.status));
        openStatusModal(t, date);
      }
    } catch (err) {
      toast(err.message, "error");
    }
  });

  // Pengajar
  $("#add-teacher-btn").addEventListener("click", () => openTeacherModal(null));
  $("#teachers-body").addEventListener("click", async (e) => {
    const btn = e.target.closest("button");
    if (!btn) return;
    if (btn.dataset.edit) {
      const t = state.teachers.find((x) => x.id === Number(btn.dataset.edit));
      openTeacherModal(t);
    } else if (btn.dataset.del) {
      const t = state.teachers.find((x) => x.id === Number(btn.dataset.del));
      if (!confirm(`Hapus pengajar "${t.nama}"? Semua data absensinya juga akan terhapus.`)) return;
      try {
        await api(`/api/teachers/${t.id}`, { method: "DELETE" });
        toast("Pengajar dihapus");
        await loadTeachers();
      } catch (err) {
        toast(err.message, "error");
      }
    }
  });

  // Riwayat
  $("#hist-load").addEventListener("click", loadHistory);
  $("#hist-export").addEventListener("click", () => {
    const from = $("#hist-from").value || todayISO();
    const to = $("#hist-to").value || from;
    window.location.href = `/api/export.csv?from=${from}&to=${to}`;
  });

  // Laporan
  $("#report-load").addEventListener("click", loadReport);
  $("#report-export").addEventListener("click", () => {
    window.location.href = `/api/export.csv?month=${$("#report-month").value || monthISO()}`;
  });

  // Modal
  $("#modal").addEventListener("click", (e) => {
    if (e.target.id === "modal" || e.target.id === "modal-close" || e.target.dataset.close !== undefined) {
      closeModal();
    }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeModal();
  });
}

/* ---------------------------- boot ---------------------------- */

async function boot() {
  bindEvents();
  try {
    await api("/api/session");
    await showApp();
  } catch {
    showLogin();
  }
}

document.addEventListener("DOMContentLoaded", boot);
