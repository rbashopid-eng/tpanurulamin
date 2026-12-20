// Aplikasi depan (SPA) absensi pengajar — vanilla JS, tanpa framework.

const app = document.getElementById("app");
const modalRoot = document.getElementById("modal-root");
const toastRoot = document.getElementById("toast-root");

const STATUS = ["Hadir", "Terlambat", "Izin", "Sakit", "Alpa"];

const state = {
  view: "absensi",
  today: null,
  date: null,
  jamMasuk: "07:30",
  attendance: [],
  teachers: [],
};

/* ------------------------------- util ---------------------------------- */

function esc(v) {
  return String(v ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])
  );
}

function toast(msg, isError = false) {
  const el = document.createElement("div");
  el.className = "toast" + (isError ? " error" : "");
  el.textContent = msg;
  toastRoot.appendChild(el);
  setTimeout(() => el.remove(), 2600);
}

async function api(path, opts = {}) {
  const init = { method: opts.method || "GET", credentials: "same-origin", headers: {} };
  if (opts.body !== undefined) {
    init.headers["content-type"] = "application/json";
    init.body = JSON.stringify(opts.body);
  }
  const res = await fetch("/api" + path, init);
  if (res.status === 401 && path !== "/login") {
    renderLogin("Sesi berakhir. Silakan login kembali.");
    throw new Error("unauthorized");
  }
  const data = await res.json().catch(() => ({ ok: false, error: "Respons tidak valid" }));
  if (!data.ok) throw new Error(data.error || "Terjadi kesalahan");
  return data.data;
}

function badge(status) {
  if (!status) return `<span class="badge kosong">Belum</span>`;
  return `<span class="badge ${esc(status)}">${esc(status)}</span>`;
}

/* ------------------------------- login --------------------------------- */

function renderLogin(message) {
  app.innerHTML = `
    <div class="login-wrap">
      <form class="card login-card" data-action="login">
        <h1>Absensi Pengajar</h1>
        <p class="muted small" style="margin-top:0">Masuk untuk mengelola absensi harian.</p>
        ${message ? `<div class="alert">${esc(message)}</div>` : ""}
        <label>Password
          <input type="password" name="password" autocomplete="current-password" required autofocus />
        </label>
        <button class="btn primary" type="submit" style="width:100%">Masuk</button>
      </form>
    </div>`;
}

/* ------------------------------- shell --------------------------------- */

function navBtn(view, label) {
  return `<button class="nav-btn ${state.view === view ? "active" : ""}" data-action="nav" data-view="${view}">${label}</button>`;
}

function renderShell() {
  app.innerHTML = `
    <header class="topbar">
      <div class="brand">Absensi Pengajar</div>
      <nav class="nav">
        ${navBtn("absensi", "Absensi Hari Ini")}
        ${navBtn("pengajar", "Pengajar")}
        ${navBtn("riwayat", "Riwayat")}
        ${navBtn("laporan", "Laporan")}
      </nav>
      <button class="btn ghost" data-action="logout">Keluar</button>
    </header>
    <main class="content" id="content"></main>`;
}

function renderView() {
  const fn = { absensi: renderAbsensi, pengajar: renderPengajar, riwayat: renderRiwayat, laporan: renderLaporan }[state.view];
  document.querySelectorAll(".nav-btn").forEach((b) =>
    b.classList.toggle("active", b.dataset.view === state.view)
  );
  fn();
}

/* ---------------------------- absensi harian --------------------------- */

async function renderAbsensi() {
  const c = document.getElementById("content");
  c.innerHTML = `<div class="empty">Memuat…</div>`;
  let rows;
  try {
    rows = await api(`/attendance?date=${state.date}`);
  } catch (e) {
    if (e.message !== "unauthorized") c.innerHTML = `<div class="alert">${esc(e.message)}</div>`;
    return;
  }
  state.attendance = rows;

  const count = (s) => rows.filter((r) => r.status === s).length;
  const belum = rows.filter((r) => !r.attendance_id).length;

  const rowsHtml = rows
    .map((r) => {
      const sudahMasuk = !!r.jam_masuk;
      const bisaPulang = sudahMasuk && !r.jam_pulang && (r.status === "Hadir" || r.status === "Terlambat");
      return `
        <tr>
          <td>${esc(r.nama)}<div class="muted small">${esc(r.mapel || "-")}</div></td>
          <td>${r.jam_masuk ? esc(r.jam_masuk) : "-"}</td>
          <td>${r.jam_pulang ? esc(r.jam_pulang) : "-"}</td>
          <td>${badge(r.status)}</td>
          <td class="actions">
            <button class="btn xs" data-action="checkin" data-id="${r.teacher_id}" ${sudahMasuk ? "disabled" : ""}>Masuk</button>
            <button class="btn xs" data-action="checkout" data-id="${r.teacher_id}" ${bisaPulang ? "" : "disabled"}>Pulang</button>
            <select data-action="manual" data-id="${r.teacher_id}" data-tanggal="${state.date}">
              <option value="">Status…</option>
              ${STATUS.map((s) => `<option value="${s}" ${r.status === s ? "selected" : ""}>${s}</option>`).join("")}
            </select>
            ${r.attendance_id ? `<button class="btn xs danger" data-action="del-att" data-id="${r.attendance_id}">Reset</button>` : ""}
          </td>
        </tr>`;
    })
    .join("");

  c.innerHTML = `
    <div class="toolbar">
      <label>Tanggal <input type="date" id="absDate" value="${state.date}" /></label>
      <span class="muted small">Jam masuk standar: ${esc(state.jamMasuk)} WIB</span>
    </div>
    <div class="stats">
      ${statCard("Hadir", count("Hadir"))}
      ${statCard("Terlambat", count("Terlambat"))}
      ${statCard("Izin", count("Izin"))}
      ${statCard("Sakit", count("Sakit"))}
      ${statCard("Alpa", count("Alpa"))}
      ${statCard("Belum absen", belum)}
    </div>
    <div class="card">
      <div class="row-between"><h2>Daftar Pengajar Aktif</h2><span class="muted small">${rows.length} orang</span></div>
      ${
        rows.length
          ? `<table><thead><tr><th>Nama</th><th>Masuk</th><th>Pulang</th><th>Status</th><th>Aksi</th></tr></thead><tbody>${rowsHtml}</tbody></table>`
          : `<div class="empty">Belum ada pengajar aktif. Tambahkan di tab “Pengajar”.</div>`
      }
    </div>`;

  document.getElementById("absDate").addEventListener("change", (e) => {
    state.date = e.target.value;
    renderAbsensi();
  });
}

function statCard(label, num) {
  return `<div class="stat"><div class="num">${num}</div><div class="lbl">${esc(label)}</div></div>`;
}

/* ------------------------------ pengajar ------------------------------- */

async function renderPengajar() {
  const c = document.getElementById("content");
  c.innerHTML = `<div class="empty">Memuat…</div>`;
  let list;
  try {
    list = await api("/teachers");
  } catch (e) {
    if (e.message !== "unauthorized") c.innerHTML = `<div class="alert">${esc(e.message)}</div>`;
    return;
  }
  state.teachers = list;

  c.innerHTML = `
    <div class="card">
      <div class="row-between">
        <h2>Data Pengajar</h2>
        <button class="btn primary" data-action="add-teacher">+ Tambah Pengajar</button>
      </div>
      ${
        list.length
          ? `<table><thead><tr><th>Nama</th><th>NIP</th><th>Mapel</th><th>Status</th><th>Aksi</th></tr></thead><tbody>
              ${list
                .map(
                  (t) => `<tr>
                    <td>${esc(t.nama)}</td>
                    <td>${esc(t.nip || "-")}</td>
                    <td>${esc(t.mapel || "-")}</td>
                    <td>${t.aktif ? `<span class="badge Hadir">Aktif</span>` : `<span class="badge kosong">Nonaktif</span>`}</td>
                    <td class="actions">
                      <button class="btn xs" data-action="edit-teacher" data-id="${t.id}">Ubah</button>
                      <button class="btn xs danger" data-action="delete-teacher" data-id="${t.id}" data-nama="${esc(t.nama)}">Hapus</button>
                    </td>
                  </tr>`
                )
                .join("")}
             </tbody></table>`
          : `<div class="empty">Belum ada data pengajar.</div>`
      }
    </div>`;
}

function openTeacherModal(teacher) {
  const isEdit = !!teacher;
  const t = teacher || { nama: "", nip: "", mapel: "", aktif: 1 };
  modalRoot.innerHTML = `
    <div class="overlay" data-action="close-modal-bg">
      <form class="modal" data-action="save-teacher" data-id="${t.id || ""}">
        <h3>${isEdit ? "Ubah" : "Tambah"} Pengajar</h3>
        <label>Nama <input name="nama" value="${esc(t.nama)}" required /></label>
        <label>NIP <input name="nip" value="${esc(t.nip || "")}" /></label>
        <label>Mata Pelajaran <input name="mapel" value="${esc(t.mapel || "")}" /></label>
        <label style="display:flex;align-items:center;gap:8px">
          <input type="checkbox" name="aktif" style="width:auto;margin:0" ${t.aktif ? "checked" : ""} /> Aktif
        </label>
        <div class="modal-actions">
          <button type="button" class="btn ghost" data-action="close-modal">Batal</button>
          <button type="submit" class="btn primary">Simpan</button>
        </div>
      </form>
    </div>`;
}

function closeModal() {
  modalRoot.innerHTML = "";
}

/* ------------------------------- riwayat ------------------------------- */

async function renderRiwayat() {
  const c = document.getElementById("content");
  const from = state.historyFrom || state.today.slice(0, 8) + "01";
  const to = state.historyTo || state.today;
  state.historyFrom = from;
  state.historyTo = to;

  c.innerHTML = `
    <div class="toolbar">
      <label>Dari <input type="date" id="hFrom" value="${from}" /></label>
      <label>Sampai <input type="date" id="hTo" value="${to}" /></label>
      <button class="btn" data-action="load-history">Tampilkan</button>
    </div>
    <div class="card" id="historyCard"><div class="empty">Memuat…</div></div>`;

  document.getElementById("hFrom").addEventListener("change", (e) => (state.historyFrom = e.target.value));
  document.getElementById("hTo").addEventListener("change", (e) => (state.historyTo = e.target.value));
  loadHistory();
}

async function loadHistory() {
  const card = document.getElementById("historyCard");
  if (!card) return;
  card.innerHTML = `<div class="empty">Memuat…</div>`;
  try {
    const rows = await api(`/history?from=${state.historyFrom}&to=${state.historyTo}`);
    card.innerHTML = rows.length
      ? `<table><thead><tr><th>Tanggal</th><th>Nama</th><th>Masuk</th><th>Pulang</th><th>Status</th><th>Keterangan</th></tr></thead><tbody>
          ${rows
            .map(
              (r) => `<tr>
                <td>${esc(r.tanggal)}</td>
                <td>${esc(r.nama)}</td>
                <td>${r.jam_masuk ? esc(r.jam_masuk) : "-"}</td>
                <td>${r.jam_pulang ? esc(r.jam_pulang) : "-"}</td>
                <td>${badge(r.status)}</td>
                <td>${esc(r.keterangan || "-")}</td>
              </tr>`
            )
            .join("")}
         </tbody></table>`
      : `<div class="empty">Tidak ada data pada rentang tanggal ini.</div>`;
  } catch (e) {
    if (e.message !== "unauthorized") card.innerHTML = `<div class="alert">${esc(e.message)}</div>`;
  }
}

/* ------------------------------- laporan ------------------------------- */

async function renderLaporan() {
  const c = document.getElementById("content");
  const from = state.reportFrom || state.today.slice(0, 8) + "01";
  const to = state.reportTo || state.today;
  state.reportFrom = from;
  state.reportTo = to;

  c.innerHTML = `
    <div class="toolbar">
      <label>Dari <input type="date" id="rFrom" value="${from}" /></label>
      <label>Sampai <input type="date" id="rTo" value="${to}" /></label>
      <button class="btn" data-action="load-report">Tampilkan</button>
      <button class="btn primary" data-action="export">Export CSV</button>
    </div>
    <div id="reportCard"><div class="empty">Memuat…</div></div>`;

  document.getElementById("rFrom").addEventListener("change", (e) => (state.reportFrom = e.target.value));
  document.getElementById("rTo").addEventListener("change", (e) => (state.reportTo = e.target.value));
  loadReport();
}

async function loadReport() {
  const card = document.getElementById("reportCard");
  if (!card) return;
  card.innerHTML = `<div class="empty">Memuat…</div>`;
  try {
    const { summary, perTeacher, from, to } = await api(`/report?from=${state.reportFrom}&to=${state.reportTo}`);
    const get = (s) => (summary.find((x) => x.status === s) || {}).jumlah || 0;
    card.innerHTML = `
      <div class="stats">
        ${statCard("Hadir", get("Hadir"))}
        ${statCard("Terlambat", get("Terlambat"))}
        ${statCard("Izin", get("Izin"))}
        ${statCard("Sakit", get("Sakit"))}
        ${statCard("Alpa", get("Alpa"))}
      </div>
      <div class="card">
        <div class="row-between"><h2>Rekap per Pengajar</h2><span class="muted small">${from} s/d ${to}</span></div>
        <table><thead><tr><th>Nama</th><th>Hadir</th><th>Terlambat</th><th>Izin</th><th>Sakit</th><th>Alpa</th></tr></thead><tbody>
          ${perTeacher
            .map(
              (t) => `<tr>
                <td>${esc(t.nama)}</td>
                <td>${t.hadir}</td><td>${t.terlambat}</td><td>${t.izin}</td><td>${t.sakit}</td><td>${t.alpa}</td>
              </tr>`
            )
            .join("")}
        </tbody></table>
      </div>`;
  } catch (e) {
    if (e.message !== "unauthorized") card.innerHTML = `<div class="alert">${esc(e.message)}</div>`;
  }
}

/* --------------------------- event delegation -------------------------- */

document.addEventListener("click", async (e) => {
  const el = e.target.closest("[data-action]");
  if (!el) return;
  const action = el.dataset.action;
  const id = el.dataset.id ? Number(el.dataset.id) : null;

  try {
    if (action === "nav") {
      state.view = el.dataset.view;
      renderView();
    } else if (action === "logout") {
      await api("/logout", { method: "POST", body: {} });
      renderLogin();
    } else if (action === "checkin") {
      await api("/attendance/checkin", { method: "POST", body: { teacher_id: id } });
      toast("Absen masuk tersimpan");
      renderAbsensi();
    } else if (action === "checkout") {
      await api("/attendance/checkout", { method: "POST", body: { teacher_id: id } });
      toast("Absen pulang tersimpan");
      renderAbsensi();
    } else if (action === "del-att") {
      if (confirm("Hapus catatan absensi ini?")) {
        await api(`/attendance/${id}`, { method: "DELETE" });
        toast("Catatan dihapus");
        renderAbsensi();
      }
    } else if (action === "add-teacher") {
      openTeacherModal(null);
    } else if (action === "edit-teacher") {
      openTeacherModal(state.teachers.find((t) => t.id === id));
    } else if (action === "delete-teacher") {
      if (confirm(`Hapus pengajar "${el.dataset.nama}" beserta riwayat absensinya?`)) {
        await api(`/teachers/${id}`, { method: "DELETE" });
        toast("Pengajar dihapus");
        renderPengajar();
      }
    } else if (action === "close-modal" || action === "close-modal-bg") {
      if (action === "close-modal-bg" && e.target !== el) return;
      closeModal();
    } else if (action === "load-history") {
      loadHistory();
    } else if (action === "load-report") {
      loadReport();
    } else if (action === "export") {
      window.open(`/api/export?from=${state.reportFrom}&to=${state.reportTo}`, "_blank");
    }
  } catch (err) {
    if (err.message !== "unauthorized") toast(err.message, true);
  }
});

document.addEventListener("change", async (e) => {
  const el = e.target.closest('[data-action="manual"]');
  if (!el) return;
  const status = el.value;
  if (!status) return;
  try {
    let keterangan = "";
    if (["Izin", "Sakit", "Alpa"].includes(status)) {
      keterangan = window.prompt(`Keterangan untuk status ${status} (opsional):`, "") || "";
    }
    await api("/attendance/manual", {
      method: "POST",
      body: { teacher_id: Number(el.dataset.id), tanggal: el.dataset.tanggal, status, keterangan },
    });
    toast(`Status ${status} disimpan`);
    renderAbsensi();
  } catch (err) {
    if (err.message !== "unauthorized") toast(err.message, true);
  }
});

document.addEventListener("submit", async (e) => {
  const form = e.target.closest("[data-action]");
  if (!form) return;
  const action = form.dataset.action;
  e.preventDefault();

  try {
    if (action === "login") {
      const password = form.password.value;
      await api("/login", { method: "POST", body: { password } });
      await boot();
    } else if (action === "save-teacher") {
      const fd = new FormData(form);
      const body = {
        nama: fd.get("nama"),
        nip: fd.get("nip"),
        mapel: fd.get("mapel"),
        aktif: fd.get("aktif") === "on",
      };
      const id = form.dataset.id;
      if (id) await api(`/teachers/${id}`, { method: "PUT", body });
      else await api("/teachers", { method: "POST", body });
      closeModal();
      toast("Data pengajar disimpan");
      renderPengajar();
    }
  } catch (err) {
    if (err.message !== "unauthorized") toast(err.message, true);
  }
});

/* ------------------------------- start --------------------------------- */

async function boot() {
  try {
    const me = await api("/me");
    state.today = me.today;
    state.date = state.date || me.today;
    state.jamMasuk = me.jamMasuk;
    renderShell();
    renderView();
  } catch (err) {
    if (err.message !== "unauthorized") renderLogin(err.message);
  }
}

boot();
