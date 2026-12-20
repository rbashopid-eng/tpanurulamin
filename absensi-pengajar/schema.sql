-- Skema database absensi pengajar (Cloudflare D1 / SQLite)

CREATE TABLE IF NOT EXISTS teachers (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  nama       TEXT    NOT NULL,
  nip        TEXT,
  mapel      TEXT,
  aktif      INTEGER NOT NULL DEFAULT 1,
  created_at TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS attendance (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  teacher_id INTEGER NOT NULL REFERENCES teachers(id),
  tanggal    TEXT    NOT NULL,           -- format YYYY-MM-DD (zona WIB)
  jam_masuk  TEXT,                       -- format HH:MM
  jam_pulang TEXT,                       -- format HH:MM
  status     TEXT    NOT NULL DEFAULT 'Hadir', -- Hadir|Terlambat|Izin|Sakit|Alpa
  keterangan TEXT,
  created_at TEXT,
  updated_at TEXT,
  UNIQUE (teacher_id, tanggal)
);

CREATE INDEX IF NOT EXISTS idx_attendance_tanggal ON attendance(tanggal);
CREATE INDEX IF NOT EXISTS idx_attendance_teacher ON attendance(teacher_id);

-- Contoh data awal (opsional). Hapus jika tidak diperlukan.
INSERT INTO teachers (nama, nip, mapel, aktif) VALUES
  ('Budi Santoso', '19850101', 'Matematika', 1),
  ('Siti Aminah',  '19870202', 'Bahasa Indonesia', 1),
  ('Andi Pratama', '19900303', 'IPA', 1);
