// ============================================================
//  Absensi Harian Pengajar — Cloudflare Worker
//  Backend API (Workers) + Database (D1) + Aset statis
// ============================================================

const encoder = new TextEncoder();
const COOKIE_NAME = "session";
const TOKEN_TTL_MS = 12 * 60 * 60 * 1000; // sesi berlaku 12 jam

const VALID_STATUS = ["hadir", "terlambat", "izin", "sakit", "alpa"];

/* ---------------------------- utilitas ---------------------------- */

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...extraHeaders },
  });
}

function raw(body, status = 200, extraHeaders = {}) {
  return new Response(body, { status, headers: extraHeaders });
}

async function safeJson(request) {
  try {
    return await request.json();
  } catch {
    return {};
  }
}

function str(value) {
  const s = (value ?? "").toString().trim();
  return s === "" ? null : s;
}

// Waktu lokal zona Asia/Jakarta (WIB, UTC+7) — Worker berjalan di UTC
function jakartaNow() {
  const parts = {};
  const fmt = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  for (const { type, value } of fmt.formatToParts(new Date())) parts[type] = value;
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${parts.hour}:${parts.minute}:${parts.second}`,
  };
}

function todayJakarta() {
  return jakartaNow().date;
}

/* --------------------------- autentikasi --------------------------- */

function secretOf(env) {
  return env.AUTH_SECRET || "absensi-dev-secret-ganti-di-produksi";
}

async function hmac(secret, message) {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(message));
  return btoa(String.fromCharCode(...new Uint8Array(sig))).replace(/=+$/, "");
}

async function makeToken(env) {
  const exp = Date.now() + TOKEN_TTL_MS;
  const sig = await hmac(secretOf(env), String(exp));
  return `${exp}.${sig}`;
}

async function verifyToken(env, token) {
  if (!token || !token.includes(".")) return false;
  const [expStr, sig] = token.split(".");
  const exp = Number(expStr);
  if (!exp || exp < Date.now()) return false;
  const expected = await hmac(secretOf(env), expStr);
  return sig === expected;
}

function getCookie(request, name) {
  const header = request.headers.get("Cookie") || "";
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() === name) return part.slice(idx + 1).trim();
  }
  return null;
}

async function isAuthenticated(request, env) {
  return verifyToken(env, getCookie(request, COOKIE_NAME));
}

/* ---------------------------- rentang tanggal ---------------------------- */

function dateRange(url) {
  const today = todayJakarta();
  const from = url.searchParams.get("from") || today;
  const to = url.searchParams.get("to") || from;
  return { from, to };
}

function monthRange(monthParam) {
  const month = /^\d{4}-\d{2}$/.test(monthParam || "")
    ? monthParam
    : todayJakarta().slice(0, 7);
  // "-31" aman untuk perbandingan string ISO (semua tanggal <= 31)
  return { from: `${month}-01`, to: `${month}-31`, month };
}

function csvCell(value) {
  const s = String(value ?? "");
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/* ------------------------------ router API ------------------------------ */

async function handleApi(request, env, url) {
  const path = url.pathname;
  const method = request.method;

  // ---------- rute publik ----------
  if (path === "/api/login" && method === "POST") {
    const body = await safeJson(request);
    const password = String(body.password ?? "");
    const expected = env.APP_PASSWORD || "admin123";
    if (password !== expected) return json({ error: "Password salah" }, 401);
    const token = await makeToken(env);
    return json({ ok: true }, 200, {
      "Set-Cookie": `${COOKIE_NAME}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${TOKEN_TTL_MS / 1000}`,
    });
  }

  if (path === "/api/logout" && method === "POST") {
    return json({ ok: true }, 200, {
      "Set-Cookie": `${COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`,
    });
  }

  // ---------- rute terproteksi ----------
  if (!(await isAuthenticated(request, env))) {
    return json({ error: "Tidak terautentikasi" }, 401);
  }

  if (path === "/api/session" && method === "GET") {
    return json({ authenticated: true });
  }

  // --- Pengajar: daftar & tambah ---
  if (path === "/api/teachers" && method === "GET") {
    const { results } = await env.DB.prepare(
      "SELECT * FROM teachers ORDER BY aktif DESC, nama ASC",
    ).all();
    return json(results ?? []);
  }

  if (path === "/api/teachers" && method === "POST") {
    const b = await safeJson(request);
    const nama = String(b.nama ?? "").trim();
    if (!nama) return json({ error: "Nama pengajar wajib diisi" }, 400);
    const res = await env.DB.prepare(
      "INSERT INTO teachers (nama, nip, mapel, aktif) VALUES (?, ?, ?, ?)",
    )
      .bind(nama, str(b.nip), str(b.mapel), b.aktif === 0 ? 0 : 1)
      .run();
    return json({ ok: true, id: res.meta.last_row_id }, 201);
  }

  // --- Pengajar: ubah & hapus ---
  const teacherMatch = path.match(/^\/api\/teachers\/(\d+)$/);
  if (teacherMatch) {
    const id = Number(teacherMatch[1]);
    if (method === "PUT") {
      const b = await safeJson(request);
      const nama = String(b.nama ?? "").trim();
      if (!nama) return json({ error: "Nama pengajar wajib diisi" }, 400);
      await env.DB.prepare(
        "UPDATE teachers SET nama = ?, nip = ?, mapel = ?, aktif = ? WHERE id = ?",
      )
        .bind(nama, str(b.nip), str(b.mapel), b.aktif === 0 ? 0 : 1, id)
        .run();
      return json({ ok: true });
    }
    if (method === "DELETE") {
      await env.DB.prepare("DELETE FROM teachers WHERE id = ?").bind(id).run();
      return json({ ok: true });
    }
  }

  // --- Dashboard: rekap absensi satu hari ---
  if (path === "/api/dashboard" && method === "GET") {
    const date = url.searchParams.get("date") || todayJakarta();
    const { results } = await env.DB.prepare(
      `SELECT t.id, t.nama, t.nip, t.mapel, t.aktif,
              a.id AS attendance_id, a.jam_masuk, a.jam_pulang, a.status, a.keterangan
         FROM teachers t
         LEFT JOIN attendance a ON a.teacher_id = t.id AND a.tanggal = ?
        WHERE t.aktif = 1
        ORDER BY t.nama ASC`,
    )
      .bind(date)
      .all();
    const teachers = results ?? [];
    const stats = { total: teachers.length, hadir: 0, terlambat: 0, izin: 0, sakit: 0, alpa: 0, belum: 0 };
    for (const r of teachers) {
      if (!r.status) stats.belum++;
      else if (stats[r.status] !== undefined) stats[r.status]++;
    }
    stats.masuk = stats.hadir + stats.terlambat;
    return json({ date, teachers, stats });
  }

  // --- Absen masuk ---
  if (path === "/api/attendance/checkin" && method === "POST") {
    const b = await safeJson(request);
    const teacherId = Number(b.teacher_id);
    if (!teacherId) return json({ error: "Pengajar tidak valid" }, 400);

    const { date, time } = jakartaNow();
    const existing = await env.DB.prepare(
      "SELECT * FROM attendance WHERE teacher_id = ? AND tanggal = ?",
    )
      .bind(teacherId, date)
      .first();
    if (existing && existing.jam_masuk) {
      return json({ error: "Pengajar sudah absen masuk hari ini" }, 400);
    }

    const threshold = `${env.JAM_MASUK || "07:30"}:00`;
    const status = time > threshold ? "terlambat" : "hadir";

    if (existing) {
      await env.DB.prepare(
        "UPDATE attendance SET jam_masuk = ?, status = ?, keterangan = NULL WHERE id = ?",
      )
        .bind(time, status, existing.id)
        .run();
    } else {
      await env.DB.prepare(
        "INSERT INTO attendance (teacher_id, tanggal, jam_masuk, status) VALUES (?, ?, ?, ?)",
      )
        .bind(teacherId, date, time, status)
        .run();
    }
    return json({ ok: true, date, time, status });
  }

  // --- Absen pulang ---
  if (path === "/api/attendance/checkout" && method === "POST") {
    const b = await safeJson(request);
    const teacherId = Number(b.teacher_id);
    if (!teacherId) return json({ error: "Pengajar tidak valid" }, 400);

    const { date, time } = jakartaNow();
    const existing = await env.DB.prepare(
      "SELECT * FROM attendance WHERE teacher_id = ? AND tanggal = ?",
    )
      .bind(teacherId, date)
      .first();
    if (!existing || !existing.jam_masuk) {
      return json({ error: "Pengajar belum absen masuk" }, 400);
    }
    if (existing.jam_pulang) {
      return json({ error: "Pengajar sudah absen pulang" }, 400);
    }
    await env.DB.prepare("UPDATE attendance SET jam_pulang = ? WHERE id = ?")
      .bind(time, existing.id)
      .run();
    return json({ ok: true, date, time });
  }

  // --- Set status manual (izin/sakit/alpa/dll) ---
  if (path === "/api/attendance/status" && method === "POST") {
    const b = await safeJson(request);
    const teacherId = Number(b.teacher_id);
    const status = String(b.status || "");
    const date = b.date || todayJakarta();
    if (!teacherId) return json({ error: "Pengajar tidak valid" }, 400);
    if (!VALID_STATUS.includes(status)) return json({ error: "Status tidak valid" }, 400);

    const keterangan = str(b.keterangan);
    const existing = await env.DB.prepare(
      "SELECT * FROM attendance WHERE teacher_id = ? AND tanggal = ?",
    )
      .bind(teacherId, date)
      .first();

    const autoMasuk = ["hadir", "terlambat"].includes(status) ? jakartaNow().time : null;
    if (existing) {
      await env.DB.prepare(
        "UPDATE attendance SET status = ?, keterangan = ?, jam_masuk = ? WHERE id = ?",
      )
        .bind(status, keterangan, existing.jam_masuk ?? autoMasuk, existing.id)
        .run();
    } else {
      await env.DB.prepare(
        "INSERT INTO attendance (teacher_id, tanggal, jam_masuk, status, keterangan) VALUES (?, ?, ?, ?, ?)",
      )
        .bind(teacherId, date, autoMasuk, status, keterangan)
        .run();
    }
    return json({ ok: true });
  }

  // --- Riwayat absensi (rentang tanggal) ---
  if (path === "/api/history" && method === "GET") {
    const { from, to } = dateRange(url);
    const { results } = await env.DB.prepare(
      `SELECT a.id, a.tanggal, a.jam_masuk, a.jam_pulang, a.status, a.keterangan,
              t.nama, t.nip, t.mapel
         FROM attendance a
         JOIN teachers t ON t.id = a.teacher_id
        WHERE a.tanggal BETWEEN ? AND ?
        ORDER BY a.tanggal DESC, t.nama ASC`,
    )
      .bind(from, to)
      .all();
    return json({ from, to, records: results ?? [] });
  }

  // --- Laporan rekap per pengajar (bulanan / rentang) ---
  if (path === "/api/report" && method === "GET") {
    const monthParam = url.searchParams.get("month");
    let from, to, month;
    if (monthParam) {
      ({ from, to, month } = monthRange(monthParam));
    } else {
      ({ from, to } = dateRange(url));
      month = from.slice(0, 7);
    }
    const { results } = await env.DB.prepare(
      `SELECT t.id, t.nama, t.nip, t.mapel,
              COUNT(a.id) AS total_absen,
              SUM(CASE WHEN a.status = 'hadir'     THEN 1 ELSE 0 END) AS hadir,
              SUM(CASE WHEN a.status = 'terlambat' THEN 1 ELSE 0 END) AS terlambat,
              SUM(CASE WHEN a.status = 'izin'      THEN 1 ELSE 0 END) AS izin,
              SUM(CASE WHEN a.status = 'sakit'     THEN 1 ELSE 0 END) AS sakit,
              SUM(CASE WHEN a.status = 'alpa'      THEN 1 ELSE 0 END) AS alpa
         FROM teachers t
         LEFT JOIN attendance a ON a.teacher_id = t.id AND a.tanggal BETWEEN ? AND ?
        GROUP BY t.id
        ORDER BY t.nama ASC`,
    )
      .bind(from, to)
      .all();
    return json({ from, to, month, rows: results ?? [] });
  }

  // --- Export CSV detail absensi ---
  if (path === "/api/export.csv" && method === "GET") {
    const monthParam = url.searchParams.get("month");
    let from, to;
    if (monthParam) {
      ({ from, to } = monthRange(monthParam));
    } else {
      ({ from, to } = dateRange(url));
    }
    const { results } = await env.DB.prepare(
      `SELECT a.tanggal, t.nama, t.nip, t.mapel, a.jam_masuk, a.jam_pulang, a.status, a.keterangan
         FROM attendance a
         JOIN teachers t ON t.id = a.teacher_id
        WHERE a.tanggal BETWEEN ? AND ?
        ORDER BY a.tanggal ASC, t.nama ASC`,
    )
      .bind(from, to)
      .all();

    const header = ["Tanggal", "Nama", "NIP", "Mapel", "Jam Masuk", "Jam Pulang", "Status", "Keterangan"];
    const lines = [header.join(",")];
    for (const r of results ?? []) {
      lines.push(
        [r.tanggal, r.nama, r.nip, r.mapel, r.jam_masuk, r.jam_pulang, r.status, r.keterangan]
          .map(csvCell)
          .join(","),
      );
    }
    const csv = `\uFEFF${lines.join("\r\n")}`; // BOM agar Excel membaca UTF-8
    return raw(csv, 200, {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="absensi_${from}_${to}.csv"`,
    });
  }

  return json({ error: "Endpoint tidak ditemukan" }, 404);
}

/* -------------------------------- entry -------------------------------- */

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      try {
        return await handleApi(request, env, url);
      } catch (err) {
        return json({ error: "Terjadi kesalahan server", detail: String(err?.message || err) }, 500);
      }
    }
    // Rute non-API dilayani aset statis dari folder ./public
    return env.ASSETS.fetch(request);
  },
};
