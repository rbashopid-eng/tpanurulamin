-- ============================================================
--  Skema database D1 — Absensi Harian Pengajar
--  Jalankan:  wrangler d1 execute absensi-pengajar-db --remote --file=./schema.sql
-- ============================================================

DROP TABLE IF EXISTS attendance;
DROP TABLE IF EXISTS teachers;

CREATE TABLE teachers (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  nama       TEXT    NOT NULL,
  nip        TEXT,
  mapel      TEXT,
  aktif      INTEGER NOT NULL DEFAULT 1,           -- 1 = aktif, 0 = nonaktif
  created_at TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE attendance (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  teacher_id INTEGER NOT NULL,
  tanggal    TEXT    NOT NULL,                      -- format YYYY-MM-DD (zona Asia/Jakarta)
  jam_masuk  TEXT,                                  -- format HH:MM:SS
  jam_pulang TEXT,
  status     TEXT    NOT NULL DEFAULT 'hadir',      -- hadir | terlambat | izin | sakit | alpa
  keterangan TEXT,
  created_at TEXT    NOT NULL DEFAULT (datetime('now')),
  UNIQUE (teacher_id, tanggal),
  FOREIGN KEY (teacher_id) REFERENCES teachers(id) ON DELETE CASCADE
);

CREATE INDEX idx_attendance_tanggal ON attendance (tanggal);
CREATE INDEX idx_attendance_teacher ON attendance (teacher_id);

-- Contoh data awal (opsional, hapus tanda komentar jika ingin mencoba cepat):
-- INSERT INTO teachers (nama, nip, mapel) VALUES
--   ('Budi Santoso', '198701012010011001', 'Matematika'),
--   ('Siti Aminah',  '199002152012012002', 'Bahasa Indonesia'),
--   ('Andi Pratama', '199205102015011003', 'IPA');
