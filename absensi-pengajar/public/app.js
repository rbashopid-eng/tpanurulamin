// Logika frontend: panggil API Worker, render tabel absensi/pengajar/rekap.

const $ = (sel) => document.querySelector(sel);

const STATUS = ["hadir", "terlambat", "izin", "sakit", "alpha"];

function todayLocal() {
  // YYYY-MM-DD menurut zona waktu lokal browser
  const d = new Date();
  const off = d.getTimezoneOffset();
  return new Date(d.getTime() - off * 60000).toISOString().slice(0, 10);
}

function nowHHMM() {
  const d = new Date();
  return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
}

async function api(path, options = {}) {
  const res = await fetch(`/api${path}`, {
    headers: { "content-type": "application/json" },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

function toast(msg, isError = false) {
  const el = $("#toast");
  el.textContent = msg;
  el.className = "toast" + (isError ? " error" : "");
  setTimeout(() => (el.className = "toast hidden"), 2500);
}

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])
  );
}

// ---- Tab switch ----------------------------------------------------------
document.querySelectorAll(".tab").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach((b) => b.classList.toggle("active", b === btn));
    ["harian", "pengajar", "rekap"].forEach((t) =>
      $(`#tab-${t}`).classList.toggle("hidden", t !== btn.dataset.tab)
    );
    if (btn.dataset.tab === "pengajar") loadPengajar();
    if (btn.dataset.tab === "rekap") loadRekap();
  });
});

// ---- Absensi Harian ------------------------------------------------------
async function loadHarian() {
  const tanggal = $("#tgl").value || todayLocal();
  $("#tgl").value = tanggal;
  try {
    const { data } = await api(`/attendance?tanggal=${tanggal}`);
    const tbody = $("#tbody-harian");
    if (!data.length) {
      tbody.innerHTML = `<tr><td colspan="7" class="empty">Belum ada pengajar. Tambahkan di tab "Data Pengajar".</td></tr>`;
      return;
    }
    tbody.innerHTML = data
      .map(
        (r) => `
      <tr data-teacher="${r.teacher_id}">
        <td>${esc(r.nama)}</td>
        <td>${esc(r.mapel || "-")}</td>
        <td><input type="time" class="in-masuk" value="${esc(r.jam_masuk || "")}" /></td>
        <td><input type="time" class="in-pulang" value="${esc(r.jam_pulang || "")}" /></td>
        <td>
          <select class="in-status">
            ${STATUS.map(
              (s) => `<option value="${s}" ${r.status === s ? "selected" : ""}>${s}</option>`
            ).join("")}
          </select>
        </td>
        <td><input type="text" class="in-ket" value="${esc(r.keterangan || "")}" placeholder="-" /></td>
        <td class="nowrap">
          <button class="btn small primary btn-save">Simpan</button>
          <button class="btn small btn-masuk" title="Isi jam masuk = sekarang">Masuk</button>
        </td>
      </tr>`
      )
      .join("");
  } catch (e) {
    toast(e.message, true);
  }
}

$("#tbody-harian").addEventListener("click", async (e) => {
  const tr = e.target.closest("tr[data-teacher]");
  if (!tr) return;
  const teacherId = Number(tr.dataset.teacher);
  const tanggal = $("#tgl").value || todayLocal();

  if (e.target.classList.contains("btn-masuk")) {
    tr.querySelector(".in-masuk").value = nowHHMM();
    tr.querySelector(".in-status").value = "hadir";
    return;
  }

  if (e.target.classList.contains("btn-save")) {
    const payload = {
      teacher_id: teacherId,
      tanggal,
      jam_masuk: tr.querySelector(".in-masuk").value || null,
      jam_pulang: tr.querySelector(".in-pulang").value || null,
      status: tr.querySelector(".in-status").value,
      keterangan: tr.querySelector(".in-ket").value,
    };
    try {
      await api("/attendance", { method: "POST", body: JSON.stringify(payload) });
      toast("Absensi tersimpan");
    } catch (err) {
      toast(err.message, true);
    }
  }
});

// ---- Data Pengajar -------------------------------------------------------
async function loadPengajar() {
  try {
    const list = await api("/teachers");
    const tbody = $("#tbody-pengajar");
    tbody.innerHTML = list.length
      ? list
          .map(
            (t) => `
        <tr>
          <td>${esc(t.nama)}</td>
          <td>${esc(t.nip || "-")}</td>
          <td>${esc(t.mapel || "-")}</td>
          <td><button class="btn small danger btn-del" data-id="${t.id}">Hapus</button></td>
        </tr>`
          )
          .join("")
      : `<tr><td colspan="4" class="empty">Belum ada data pengajar.</td></tr>`;
  } catch (e) {
    toast(e.message, true);
  }
}

$("#form-pengajar").addEventListener("submit", async (e) => {
  e.preventDefault();
  const payload = {
    nama: $("#p-nama").value,
    nip: $("#p-nip").value,
    mapel: $("#p-mapel").value,
  };
  try {
    await api("/teachers", { method: "POST", body: JSON.stringify(payload) });
    $("#form-pengajar").reset();
    toast("Pengajar ditambahkan");
    loadPengajar();
  } catch (err) {
    toast(err.message, true);
  }
});

$("#tbody-pengajar").addEventListener("click", async (e) => {
  if (!e.target.classList.contains("btn-del")) return;
  if (!confirm("Hapus pengajar ini beserta data absensinya?")) return;
  try {
    await api(`/teachers/${e.target.dataset.id}`, { method: "DELETE" });
    toast("Pengajar dihapus");
    loadPengajar();
  } catch (err) {
    toast(err.message, true);
  }
});

// ---- Rekap ---------------------------------------------------------------
async function loadRekap() {
  const dari = $("#r-dari").value;
  const sampai = $("#r-sampai").value;
  const qs = new URLSearchParams();
  if (dari) qs.set("dari", dari);
  if (sampai) qs.set("sampai", sampai);
  try {
    const list = await api(`/rekap?${qs.toString()}`);
    const tbody = $("#tbody-rekap");
    tbody.innerHTML = list.length
      ? list
          .map(
            (r) => `
        <tr>
          <td>${esc(r.nama)}</td>
          <td>${r.hadir ?? 0}</td>
          <td>${r.terlambat ?? 0}</td>
          <td>${r.izin ?? 0}</td>
          <td>${r.sakit ?? 0}</td>
          <td>${r.alpha ?? 0}</td>
          <td>${r.total ?? 0}</td>
        </tr>`
          )
          .join("")
      : `<tr><td colspan="7" class="empty">Tidak ada data.</td></tr>`;
  } catch (e) {
    toast(e.message, true);
  }
}

// ---- Init ----------------------------------------------------------------
$("#tgl").value = todayLocal();
$("#btn-refresh").addEventListener("click", loadHarian);
$("#tgl").addEventListener("change", loadHarian);
$("#btn-rekap").addEventListener("click", loadRekap);

(async function init() {
  try {
    await api("/health");
    $("#conn").textContent = "Terhubung";
    $("#conn").classList.add("ok");
  } catch {
    $("#conn").textContent = "Gagal terhubung";
    $("#conn").classList.add("bad");
  }
  loadHarian();
})();
