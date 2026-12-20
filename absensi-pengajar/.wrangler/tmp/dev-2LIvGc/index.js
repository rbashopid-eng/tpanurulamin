var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// src/index.js
var JSON_HEADERS = { "content-type": "application/json; charset=utf-8" };
var json = /* @__PURE__ */ __name((data, status = 200) => new Response(JSON.stringify(data), { status, headers: JSON_HEADERS }), "json");
function jakartaDate(offsetDays = 0) {
  const now = new Date(Date.now() + offsetDays * 864e5);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(now);
}
__name(jakartaDate, "jakartaDate");
var src_default = {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      return handleApi(request, env, url);
    }
    return env.ASSETS.fetch(request);
  }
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
        return json({ ok: true, time: (/* @__PURE__ */ new Date()).toISOString() });
      default:
        return json({ error: "Endpoint tidak ditemukan" }, 404);
    }
  } catch (err) {
    return json({ error: err.message || String(err) }, 500);
  }
}
__name(handleApi, "handleApi");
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
    ).bind(body.nama.trim(), body.nip || null, body.mapel || null).run();
    return json({ id: res.meta.last_row_id }, 201);
  }
  if (method === "PUT") {
    if (!id) return json({ error: "id wajib" }, 400);
    await env.DB.prepare(
      "UPDATE teachers SET nama=?1, nip=?2, mapel=?3, aktif=?4 WHERE id=?5"
    ).bind(body.nama, body.nip ?? null, body.mapel ?? null, body.aktif ?? 1, id).run();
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
__name(teachersApi, "teachersApi");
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
    ).bind(tanggal).all();
    return json({ tanggal, data: results });
  }
  const body = ["POST", "PUT"].includes(method) ? await safeJson(request) : {};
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
    ).bind(
      body.teacher_id,
      tgl,
      body.jam_masuk || null,
      body.jam_pulang || null,
      body.status || "hadir",
      body.keterangan ?? null
    ).run();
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
    ).bind(
      body.jam_masuk ?? null,
      body.jam_pulang ?? null,
      body.status ?? null,
      body.keterangan ?? null,
      id
    ).run();
    return json({ ok: true });
  }
  if (method === "DELETE") {
    if (!id) return json({ error: "id wajib" }, 400);
    await env.DB.prepare("DELETE FROM attendance WHERE id=?1").bind(id).run();
    return json({ ok: true });
  }
  return json({ error: "Method not allowed" }, 405);
}
__name(attendanceApi, "attendanceApi");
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
  ).bind(dari, sampai).all();
  return json(results);
}
__name(rekapApi, "rekapApi");
async function safeJson(request) {
  try {
    return await request.json();
  } catch {
    return {};
  }
}
__name(safeJson, "safeJson");

// node_modules/wrangler/templates/middleware/middleware-ensure-req-body-drained.ts
var drainBody = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } finally {
    try {
      if (request.body !== null && !request.bodyUsed) {
        const reader = request.body.getReader();
        while (!(await reader.read()).done) {
        }
      }
    } catch (e) {
      console.error("Failed to drain the unused request body.", e);
    }
  }
}, "drainBody");
var middleware_ensure_req_body_drained_default = drainBody;

// node_modules/wrangler/templates/middleware/middleware-miniflare3-json-error.ts
function reduceError(e) {
  return {
    name: e?.name,
    message: e?.message ?? String(e),
    stack: e?.stack,
    cause: e?.cause === void 0 ? void 0 : reduceError(e.cause)
  };
}
__name(reduceError, "reduceError");
var jsonError = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } catch (e) {
    const error = reduceError(e);
    const body = JSON.stringify(error);
    const headers = {
      "Content-Type": "application/json",
      "MF-Experimental-Error-Stack": "true"
    };
    const encoded = encodeURIComponent(body);
    if (encoded.length <= 8192) {
      headers["MF-Experimental-Error-Stack-Payload"] = encoded;
    }
    return new Response(body, { status: 500, headers });
  }
}, "jsonError");
var middleware_miniflare3_json_error_default = jsonError;

// .wrangler/tmp/bundle-e3FRcj/middleware-insertion-facade.js
var __INTERNAL_WRANGLER_MIDDLEWARE__ = [
  middleware_ensure_req_body_drained_default,
  middleware_miniflare3_json_error_default
];
var middleware_insertion_facade_default = src_default;

// node_modules/wrangler/templates/middleware/common.ts
var __facade_middleware__ = [];
function __facade_register__(...args) {
  __facade_middleware__.push(...args.flat());
}
__name(__facade_register__, "__facade_register__");
function __facade_invokeChain__(request, env, ctx, dispatch, middlewareChain) {
  const [head, ...tail] = middlewareChain;
  const middlewareCtx = {
    dispatch,
    next(newRequest, newEnv) {
      return __facade_invokeChain__(newRequest, newEnv, ctx, dispatch, tail);
    }
  };
  return head(request, env, ctx, middlewareCtx);
}
__name(__facade_invokeChain__, "__facade_invokeChain__");
function __facade_invoke__(request, env, ctx, dispatch, finalMiddleware) {
  return __facade_invokeChain__(request, env, ctx, dispatch, [
    ...__facade_middleware__,
    finalMiddleware
  ]);
}
__name(__facade_invoke__, "__facade_invoke__");

// .wrangler/tmp/bundle-e3FRcj/middleware-loader.entry.ts
var __Facade_ScheduledController__ = class ___Facade_ScheduledController__ {
  constructor(scheduledTime, cron, noRetry) {
    this.scheduledTime = scheduledTime;
    this.cron = cron;
    this.#noRetry = noRetry;
  }
  scheduledTime;
  cron;
  static {
    __name(this, "__Facade_ScheduledController__");
  }
  #noRetry;
  noRetry() {
    if (!(this instanceof ___Facade_ScheduledController__)) {
      throw new TypeError("Illegal invocation");
    }
    this.#noRetry();
  }
};
function wrapExportedHandler(worker) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return worker;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  const fetchDispatcher = /* @__PURE__ */ __name(function(request, env, ctx) {
    if (worker.fetch === void 0) {
      throw new Error("Handler does not export a fetch() function.");
    }
    return worker.fetch(request, env, ctx);
  }, "fetchDispatcher");
  return {
    ...worker,
    fetch(request, env, ctx) {
      const dispatcher = /* @__PURE__ */ __name(function(type, init) {
        if (type === "scheduled" && worker.scheduled !== void 0) {
          const controller = new __Facade_ScheduledController__(
            Date.now(),
            init.cron ?? "",
            () => {
            }
          );
          return worker.scheduled(controller, env, ctx);
        }
      }, "dispatcher");
      return __facade_invoke__(request, env, ctx, dispatcher, fetchDispatcher);
    }
  };
}
__name(wrapExportedHandler, "wrapExportedHandler");
function wrapWorkerEntrypoint(klass) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return klass;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  return class extends klass {
    #fetchDispatcher = /* @__PURE__ */ __name((request, env, ctx) => {
      this.env = env;
      this.ctx = ctx;
      if (super.fetch === void 0) {
        throw new Error("Entrypoint class does not define a fetch() function.");
      }
      return super.fetch(request);
    }, "#fetchDispatcher");
    #dispatcher = /* @__PURE__ */ __name((type, init) => {
      if (type === "scheduled" && super.scheduled !== void 0) {
        const controller = new __Facade_ScheduledController__(
          Date.now(),
          init.cron ?? "",
          () => {
          }
        );
        return super.scheduled(controller);
      }
    }, "#dispatcher");
    fetch(request) {
      return __facade_invoke__(
        request,
        this.env,
        this.ctx,
        this.#dispatcher,
        this.#fetchDispatcher
      );
    }
  };
}
__name(wrapWorkerEntrypoint, "wrapWorkerEntrypoint");
var WRAPPED_ENTRY;
if (typeof middleware_insertion_facade_default === "object") {
  WRAPPED_ENTRY = wrapExportedHandler(middleware_insertion_facade_default);
} else if (typeof middleware_insertion_facade_default === "function") {
  WRAPPED_ENTRY = wrapWorkerEntrypoint(middleware_insertion_facade_default);
}
var middleware_loader_entry_default = WRAPPED_ENTRY;
export {
  __INTERNAL_WRANGLER_MIDDLEWARE__,
  middleware_loader_entry_default as default
};
//# sourceMappingURL=index.js.map
