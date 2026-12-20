// Cloudflare Worker: API + penyajian static assets untuk web app Absensi Pengajar.
// Database: Cloudflare D1 (binding "DB").
// Catatan: penulisan kode memakai async/await non-blocking (ctx.waitUntil tidak diperlukan).

const JSON_HEADERS = { "content-type": "application/json; charset=utf-8" };
const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: JSON_HEADERS });

// Tanggal hari ini menurut zona waktu Asia/Jakarta, format YYYY-MM-DD.
function jakartaDate(offsetDays = 0) {
  const now = new Date(Date.now() + offsetDays * 86400000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(now);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      return handleApi(request, env, url);
    }
    // Selain /api/ → layani file dari folder ./public
    return env.ASSETS.fetch(request);
  },
};

async function handleApi(request, env, url) {
  const parts = url.pathname.replace(/^\/api\/?/, "").split("/").filter(Boolean);
  const resource = parts[0];
  const id = parts[1] ? Number(parts[1]) : null;

  try {
    switch (resource) {
      case "teachers":
        return await teachersApi(request, env, id);
      case "attendance":
        return await attendanceApi(request, env, id, url);
      case "rekap":
        return await rekapApi(request, env, url);
      case "health":
        return json({ ok: true, time: new Date().toISOString() });
      default:
        return json({ error: "Endpoint tidak ditemukan" }, 404);
    }
  } catch (err) {
    return json({ error: err.message || String(err) }, 500);
  }
}

// ---- Pengajar ------------------------------------------------------------
async function teachersApi(request, env, id) {
  const method = request.method;

  if (method === "GET") {
    const { results } = await env.DB.prepare(
      "SELECT id, nama, nip, mapel, aktif, created_at FROM teachers ORDER BY nama"
    ).all();
    return json(results);
  }

  const body = ["POST", "PUT"].includes(method) ? await safeJson(request) : {};

  if (method === "POST") {
    if (!body.nama?.trim()) return json({ error: "Nama wajib diisi" }, 400);
    const res = await env.DB.prepare(
      "INSERT INTO teachers (nama, nip, mapel) VALUES (?1, ?2, ?3)"
    )
      .bind(body.nama.trim(), body.nip || null, body.mapel || null)
      .run();
    return json({ id: res.meta.last_row_id }, 201);
  }

  if (method === "PUT") {
    if (!id) return json({ error: "id wajib" }, 400);
    await env.DB.prepare(
      "UPDATE teachers SET nama=?1, nip=?2, mapel=?3, aktif=?4 WHERE id=?5"
    )
      .bind(body.nama, body.nip ?? null, body.mapel ?? null, body.aktif ?? 1, id)
      .run();
    return json({ ok: true });
  }

  if (method === "DELETE") {
    if (!id) return json({ error: "id wajib" }, 400);
    await env.DB.prepare("DELETE FROM attendance WHERE teacher_id=?1").bind(id).run();
    await env.DB.prepare("DELETE FROM teachers WHERE id=?1").bind(id).run();
    return json({ ok: true });
  }

  return json({ error: "Method not allowed" }, 405);
}

// ---- Absensi -------------------------------------------------------------
async function attendanceApi(request, env, id, url) {
  const method = request.method;

  if (method === "GET") {
    const tanggal = url.searchParams.get("tanggal") || jakartaDate();
    const { results } = await env.DB.prepare(
      `SELECT t.id AS teacher_id, t.nama, t.nip, t.mapel,
              a.id AS attendance_id, a.tanggal, a.jam_masuk, a.jam_pulang,
              a.status, a.keterangan
       FROM teachers t
       LEFT JOIN attendance a
              ON a.teacher_id = t.id AND a.tanggal = ?1
       WHERE t.aktif = 1
       ORDER BY t.nama`
    )
      .bind(tanggal)
      .all();
    return json({ tanggal, data: results });
  }

  const body = ["POST", "PUT"].includes(method) ? await safeJson(request) : {};

  // Simpan absensi (insert atau update jika sudah ada).
  if (method === "POST") {
    if (!body.teacher_id) return json({ error: "teacher_id wajib" }, 400);
    const tgl = body.tanggal || jakartaDate();
    await env.DB.prepare(
      `INSERT INTO attendance (teacher_id, tanggal, jam_masuk, jam_pulang, status, keterangan)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6)
       ON CONFLICT(teacher_id, tanggal) DO UPDATE SET
         jam_masuk  = COALESCE(excluded.jam_masuk, attendance.jam_masuk),
         jam_pulang = COALESCE(excluded.jam_pulang, attendance.jam_pulang),
         status     = excluded.status,
         keterangan = excluded.keterangan`
    )
      .bind(
        body.teacher_id,
        tgl,
        body.jam_masuk || null,
        body.jam_pulang || null,
        body.status || "hadir",
        body.keterangan ?? null
      )
      .run();
    return json({ ok: true });
  }

  if (method === "PUT") {
    if (!id) return json({ error: "id wajib" }, 400);
    await env.DB.prepare(
      `UPDATE attendance SET
         jam_masuk  = COALESCE(?1, jam_masuk),
         jam_pulang = COALESCE(?2, jam_pulang),
         status     = COALESCE(?3, status),
         keterangan = COALESCE(?4, keterangan)
       WHERE id = ?5`
    )
      .bind(
        body.jam_masuk ?? null,
        body.jam_pulang ?? null,
        body.status ?? null,
        body.keterangan ?? null,
        id
      )
      .run();
    return json({ ok: true });
  }

  if (method === "DELETE") {
    if (!id) return json({ error: "id wajib" }, 400);
    await env.DB.prepare("DELETE FROM attendance WHERE id=?1").bind(id).run();
    return json({ ok: true });
  }

  return json({ error: "Method not allowed" }, 405);
}

// ---- Rekap ---------------------------------------------------------------
async function rekapApi(request, env, url) {
  const dari = url.searchParams.get("dari") || null;
  const sampai = url.searchParams.get("sampai") || null;
  const { results } = await env.DB.prepare(
    `SELECT t.id, t.nama, t.nip, t.mapel,
       SUM(CASE WHEN a.status='hadir'     THEN 1 ELSE 0 END) AS hadir,
       SUM(CASE WHEN a.status='terlambat' THEN 1 ELSE 0 END) AS terlambat,
       SUM(CASE WHEN a.status='izin'      THEN 1 ELSE 0 END) AS izin,
       SUM(CASE WHEN a.status='sakit'     THEN 1 ELSE 0 END) AS sakit,
       SUM(CASE WHEN a.status='alpha'     THEN 1 ELSE 0 END) AS alpha,
       COUNT(a.id) AS total
     FROM teachers t
     LEFT JOIN attendance a
            ON a.teacher_id = t.id
           AND (?1 IS NULL OR a.tanggal >= ?1)
           AND (?2 IS NULL OR a.tanggal <= ?2)
     WHERE t.aktif = 1
     GROUP BY t.id
     ORDER BY t.nama`
  )
    .bind(dari, sampai)
    .all();
  return json(results);
}

async function safeJson(request) {
  try {
    return await request.json();
  } catch {
    return {};
  }
}
