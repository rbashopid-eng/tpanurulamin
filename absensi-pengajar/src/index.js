// Cloudflare Worker: API absensi harian pengajar + penyaji file statis (folder ./public)

const COOKIE = "absensi_session";
const SESSION_TTL = 12 * 60 * 60; // masa berlaku sesi: 12 jam (detik)
const STATUS_VALID = ["Hadir", "Terlambat", "Izin", "Sakit", "Alpa"];

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      try {
        return await handleApi(request, env, url);
      } catch (err) {
        return json({ ok: false, error: err.message || "Terjadi kesalahan server" }, err.status || 500);
      }
    }
    // Selain /api/* -> sajikan file statis dari ./public
    return env.ASSETS.fetch(request);
  },
};

/* ------------------------- helper respons & body ------------------------- */

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...headers },
  });
}

async function readBody(request) {
  try {
    return await request.json();
  } catch {
    return {};
  }
}

/* ------------------------------- waktu WIB ------------------------------- */

// Mengembalikan waktu sekarang menurut zona Asia/Jakarta (WIB)
function jakartaNow() {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
    hour12: false,
  });
  const p = Object.fromEntries(fmt.formatToParts(new Date()).map((x) => [x.type, x.value]));
  const hh = p.hour === "24" ? "00" : p.hour;
  return {
    date: `${p.year}-${p.month}-${p.day}`,
    hm: `${hh}:${p.minute}`,
    hms: `${hh}:${p.minute}:${p.second}`,
    minutes: Number(hh) * 60 + Number(p.minute),
  };
}

function toMinutes(hm) {
  if (!hm) return null;
  const [h, m] = String(hm).split(":").map(Number);
  return h * 60 + m;
}

// Rentang tanggal default: awal bulan s/d hari ini (WIB)
function rangeParams(url) {
  const today = jakartaNow().date;
  const firstOfMonth = today.slice(0, 8) + "01";
  const from = url.searchParams.get("from") || firstOfMonth;
  const to = url.searchParams.get("to") || today;
  return { from, to };
}

/* -------------------------------- auth ---------------------------------- */

function b64urlEncode(bytes) {
  const arr = new Uint8Array(bytes);
  let s = "";
  for (let i = 0; i < arr.length; i++) s += String.fromCharCode(arr[i]);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function b64urlFromString(str) {
  return b64urlEncode(new TextEncoder().encode(str));
}

function b64urlToString(str) {
  let s = str.replace(/-/g, "+").replace(/_/g, "/");
  while (s.length % 4) s += "=";
  const bin = atob(s);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

async function hmac(secret, msg) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(msg));
  return b64urlEncode(sig);
}

function secretOf(env) {
  return env.AUTH_SECRET || "dev-secret-ganti-di-produksi";
}

async function createToken(env) {
  const payload = b64urlFromString(
    JSON.stringify({ u: "admin", exp: Math.floor(Date.now() / 1000) + SESSION_TTL })
  );
  const sig = await hmac(secretOf(env), payload);
  return `${payload}.${sig}`;
}

async function verifyToken(env, token) {
  if (!token || token.indexOf(".") === -1) return null;
  const [payload, sig] = token.split(".");
  const expect = await hmac(secretOf(env), payload);
  if (sig !== expect) return null;
  try {
    const data = JSON.parse(b64urlToString(payload));
    if (!data.exp || data.exp < Date.now() / 1000) return null;
    return data;
  } catch {
    return null;
  }
}

function getCookie(request, name) {
  const c = request.headers.get("Cookie") || "";
  const m = c.match(new RegExp("(?:^|; )" + name + "=([^;]*)"));
  return m ? decodeURIComponent(m[1]) : null;
}

async function requireAuth(request, env) {
  const sess = await verifyToken(env, getCookie(request, COOKIE));
  if (!sess) {
    const err = new Error("Sesi tidak valid. Silakan login kembali.");
    err.status = 401;
    throw err;
  }
  return sess;
}

function sessionCookie(url, token) {
  const secure = url.protocol === "https:" ? " Secure;" : "";
  return `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax;${secure} Max-Age=${SESSION_TTL}`;
}

/* ------------------------------- router --------------------------------- */

async function handleApi(request, env, url) {
  const path = url.pathname;
  const method = request.method;

  // ---- endpoint publik ----
  if (path === "/api/login" && method === "POST") {
    const body = await readBody(request);
    const expected = env.APP_PASSWORD || "admin123";
    if (String(body.password || "") !== expected) {
      return json({ ok: false, error: "Password salah" }, 401);
    }
    const token = await createToken(env);
    return json({ ok: true, data: { user: "admin" } }, 200, {
      "Set-Cookie": sessionCookie(url, token),
    });
  }

  if (path === "/api/logout" && method === "POST") {
    return json({ ok: true }, 200, {
      "Set-Cookie": `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`,
    });
  }

  // ---- mulai dari sini wajib login ----
  await requireAuth(request, env);

  if (path === "/api/me" && method === "GET") {
    const now = jakartaNow();
    return json({ ok: true, data: { user: "admin", today: now.date, jamMasuk: env.JAM_MASUK || "07:30" } });
  }

  // ---- pengajar ----
  if (path === "/api/teachers" && method === "GET") {
    const { results } = await env.DB.prepare(
      "SELECT * FROM teachers ORDER BY nama COLLATE NOCASE"
    ).all();
    return json({ ok: true, data: results });
  }

  if (path === "/api/teachers" && method === "POST") {
    const b = await readBody(request);
    if (!b.nama || !String(b.nama).trim()) return json({ ok: false, error: "Nama wajib diisi" }, 400);
    const r = await env.DB.prepare(
      "INSERT INTO teachers (nama, nip, mapel, aktif) VALUES (?, ?, ?, ?)"
    )
      .bind(String(b.nama).trim(), b.nip || null, b.mapel || null, b.aktif === false ? 0 : 1)
      .run();
    return json({ ok: true, data: { id: r.meta.last_row_id } });
  }

  const teacherMatch = path.match(/^\/api\/teachers\/(\d+)$/);
  if (teacherMatch && method === "PUT") {
    const id = Number(teacherMatch[1]);
    const b = await readBody(request);
    if (!b.nama || !String(b.nama).trim()) return json({ ok: false, error: "Nama wajib diisi" }, 400);
    await env.DB.prepare(
      "UPDATE teachers SET nama = ?, nip = ?, mapel = ?, aktif = ? WHERE id = ?"
    )
      .bind(String(b.nama).trim(), b.nip || null, b.mapel || null, b.aktif === false ? 0 : 1, id)
      .run();
    return json({ ok: true });
  }

  if (teacherMatch && method === "DELETE") {
    const id = Number(teacherMatch[1]);
    await env.DB.prepare("DELETE FROM attendance WHERE teacher_id = ?").bind(id).run();
    await env.DB.prepare("DELETE FROM teachers WHERE id = ?").bind(id).run();
    return json({ ok: true });
  }

  // ---- absensi harian ----
  if (path === "/api/attendance" && method === "GET") {
    const date = url.searchParams.get("date") || jakartaNow().date;
    const { results } = await env.DB.prepare(
      `SELECT t.id AS teacher_id, t.nama, t.nip, t.mapel,
              a.id AS attendance_id, a.tanggal, a.jam_masuk, a.jam_pulang, a.status, a.keterangan
         FROM teachers t
         LEFT JOIN attendance a ON a.teacher_id = t.id AND a.tanggal = ?
        WHERE t.aktif = 1
        ORDER BY t.nama COLLATE NOCASE`
    )
      .bind(date)
      .all();
    return json({ ok: true, data: results, date });
  }

  // Absen masuk (jam otomatis, status Hadir/Terlambat)
  if (path === "/api/attendance/checkin" && method === "POST") {
    const b = await readBody(request);
    if (!b.teacher_id) return json({ ok: false, error: "teacher_id wajib" }, 400);
    const teacher = await env.DB.prepare("SELECT id FROM teachers WHERE id = ?").bind(b.teacher_id).first();
    if (!teacher) return json({ ok: false, error: "Pengajar tidak ditemukan" }, 404);

    const now = jakartaNow();
    const jamMasuk = env.JAM_MASUK || "07:30";
    const status = now.minutes > toMinutes(jamMasuk) ? "Terlambat" : "Hadir";

    const existing = await env.DB.prepare(
      "SELECT id FROM attendance WHERE teacher_id = ? AND tanggal = ?"
    )
      .bind(teacher.id, now.date)
      .first();

    if (existing) {
      await env.DB.prepare(
        "UPDATE attendance SET jam_masuk = ?, status = ?, keterangan = NULL, updated_at = ? WHERE id = ?"
      )
        .bind(now.hm, status, now.hms, existing.id)
        .run();
    } else {
      await env.DB.prepare(
        `INSERT INTO attendance (teacher_id, tanggal, jam_masuk, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
        .bind(teacher.id, now.date, now.hm, status, now.hms, now.hms)
        .run();
    }
    return json({ ok: true, data: { tanggal: now.date, jam_masuk: now.hm, status } });
  }

  // Absen pulang
  if (path === "/api/attendance/checkout" && method === "POST") {
    const b = await readBody(request);
    if (!b.teacher_id) return json({ ok: false, error: "teacher_id wajib" }, 400);
    const now = jakartaNow();
    const existing = await env.DB.prepare(
      "SELECT id, jam_masuk FROM attendance WHERE teacher_id = ? AND tanggal = ?"
    )
      .bind(b.teacher_id, now.date)
      .first();
    if (!existing) return json({ ok: false, error: "Belum absen masuk hari ini" }, 400);
    await env.DB.prepare(
      "UPDATE attendance SET jam_pulang = ?, updated_at = ? WHERE id = ?"
    )
      .bind(now.hm, now.hms, existing.id)
      .run();
    return json({ ok: true, data: { jam_pulang: now.hm } });
  }

  // Set status manual (Hadir/Terlambat/Izin/Sakit/Alpa)
  if (path === "/api/attendance/manual" && method === "POST") {
    const b = await readBody(request);
    if (!b.teacher_id) return json({ ok: false, error: "teacher_id wajib" }, 400);
    if (!STATUS_VALID.includes(b.status)) return json({ ok: false, error: "Status tidak valid" }, 400);

    const tanggal = b.tanggal || jakartaNow().date;
    const now = jakartaNow();
    const teacher = await env.DB.prepare("SELECT id FROM teachers WHERE id = ?").bind(b.teacher_id).first();
    if (!teacher) return json({ ok: false, error: "Pengajar tidak ditemukan" }, 404);

    const existing = await env.DB.prepare(
      "SELECT id FROM attendance WHERE teacher_id = ? AND tanggal = ?"
    )
      .bind(teacher.id, tanggal)
      .first();

    // Untuk Izin/Sakit/Alpa, jam masuk & pulang dikosongkan
    const clearJam = ["Izin", "Sakit", "Alpa"].includes(b.status);

    if (existing) {
      if (clearJam) {
        await env.DB.prepare(
          "UPDATE attendance SET status = ?, keterangan = ?, jam_masuk = NULL, jam_pulang = NULL, updated_at = ? WHERE id = ?"
        )
          .bind(b.status, b.keterangan || null, now.hms, existing.id)
          .run();
      } else {
        await env.DB.prepare(
          "UPDATE attendance SET status = ?, keterangan = ?, updated_at = ? WHERE id = ?"
        )
          .bind(b.status, b.keterangan || null, now.hms, existing.id)
          .run();
      }
    } else {
      await env.DB.prepare(
        `INSERT INTO attendance (teacher_id, tanggal, jam_masuk, jam_pulang, status, keterangan, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(teacher.id, tanggal, null, null, b.status, b.keterangan || null, now.hms, now.hms)
        .run();
    }
    return json({ ok: true });
  }

  // Hapus catatan absensi (reset 1 hari)
  const attMatch = path.match(/^\/api\/attendance\/(\d+)$/);
  if (attMatch && method === "DELETE") {
    await env.DB.prepare("DELETE FROM attendance WHERE id = ?").bind(Number(attMatch[1])).run();
    return json({ ok: true });
  }

  // ---- riwayat ----
  if (path === "/api/history" && method === "GET") {
    const { from, to } = rangeParams(url);
    const teacherId = url.searchParams.get("teacher_id");
    let sql = `SELECT a.*, t.nama, t.nip, t.mapel
                 FROM attendance a
                 JOIN teachers t ON t.id = a.teacher_id
                WHERE a.tanggal BETWEEN ? AND ?`;
    const binds = [from, to];
    if (teacherId) {
      sql += " AND a.teacher_id = ?";
      binds.push(Number(teacherId));
    }
    sql += " ORDER BY a.tanggal DESC, t.nama COLLATE NOCASE";
    const { results } = await env.DB.prepare(sql).bind(...binds).all();
    return json({ ok: true, data: results, from, to });
  }

  // ---- laporan ----
  if (path === "/api/report" && method === "GET") {
    const { from, to } = rangeParams(url);
    const summary = await env.DB.prepare(
      "SELECT status, COUNT(*) AS jumlah FROM attendance WHERE tanggal BETWEEN ? AND ? GROUP BY status"
    )
      .bind(from, to)
      .all();
    const perTeacher = await env.DB.prepare(
      `SELECT t.id, t.nama,
              SUM(CASE WHEN a.status = 'Hadir' THEN 1 ELSE 0 END)     AS hadir,
              SUM(CASE WHEN a.status = 'Terlambat' THEN 1 ELSE 0 END) AS terlambat,
              SUM(CASE WHEN a.status = 'Izin' THEN 1 ELSE 0 END)      AS izin,
              SUM(CASE WHEN a.status = 'Sakit' THEN 1 ELSE 0 END)     AS sakit,
              SUM(CASE WHEN a.status = 'Alpa' THEN 1 ELSE 0 END)      AS alpa
         FROM teachers t
         LEFT JOIN attendance a ON a.teacher_id = t.id AND a.tanggal BETWEEN ? AND ?
        GROUP BY t.id
        ORDER BY t.nama COLLATE NOCASE`
    )
      .bind(from, to)
      .all();
    return json({ ok: true, data: { summary: summary.results, perTeacher: perTeacher.results }, from, to });
  }

  // ---- export CSV ----
  if (path === "/api/export" && method === "GET") {
    const { from, to } = rangeParams(url);
    const { results } = await env.DB.prepare(
      `SELECT a.tanggal, t.nama, t.nip, t.mapel, a.jam_masuk, a.jam_pulang, a.status, a.keterangan
         FROM attendance a
         JOIN teachers t ON t.id = a.teacher_id
        WHERE a.tanggal BETWEEN ? AND ?
        ORDER BY a.tanggal DESC, t.nama COLLATE NOCASE`
    )
      .bind(from, to)
      .all();

    const header = ["Tanggal", "Nama", "NIP", "Mapel", "Jam Masuk", "Jam Pulang", "Status", "Keterangan"];
    const lines = [header.join(",")];
    for (const r of results) {
      lines.push(
        [r.tanggal, r.nama, r.nip, r.mapel, r.jam_masuk, r.jam_pulang, r.status, r.keterangan]
          .map(csvCell)
          .join(",")
      );
    }
    // \ufeff (BOM) agar Excel membaca encoding dengan benar
    const csv = "\ufeff" + lines.join("\r\n");
    return new Response(csv, {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="absensi_${from}_${to}.csv"`,
      },
    });
  }

  return json({ ok: false, error: "Endpoint tidak ditemukan" }, 404);
}

function csvCell(v) {
  const s = v === null || v === undefined ? "" : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
