-- Skema database D1 untuk aplikasi Absensi Pengajar
-- Dijalankan ke database Cloudflare D1 (remote) dengan:
--   wrangler d1 execute absensi_pengajar --remote --file=./schema.sql

DROP TABLE IF EXISTS attendance;
DROP TABLE IF EXISTS teachers;

-- Data pengajar / guru
CREATE TABLE teachers (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  nama       TEXT NOT NULL,
  nip        TEXT,
  mapel      TEXT,
  aktif      INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Catatan absensi harian per pengajar
CREATE TABLE attendance (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  teacher_id INTEGER NOT NULL,
  tanggal    TEXT NOT NULL,                       -- YYYY-MM-DD
  jam_masuk  TEXT,                                -- HH:MM
  jam_pulang TEXT,                                -- HH:MM
  status     TEXT NOT NULL DEFAULT 'hadir',       -- hadir|terlambat|izin|sakit|alpha
  keterangan TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (teacher_id) REFERENCES teachers(id) ON DELETE CASCADE,
  UNIQUE (teacher_id, tanggal)                    -- satu baris per guru per hari
);

CREATE INDEX idx_attendance_tanggal ON attendance (tanggal);
CREATE INDEX idx_attendance_teacher ON attendance (teacher_id);

-- Contoh data awal (opsional, bisa dihapus)
INSERT INTO teachers (nama, nip, mapel) VALUES
  ('Budi Santoso, S.Pd.',  '198501012010011001', 'Matematika'),
  ('Siti Aminah, M.Pd.',   '198703152011012002', 'Bahasa Indonesia'),
  ('Andi Pratama, S.Kom.', '199005202015031003', 'Informatika');
