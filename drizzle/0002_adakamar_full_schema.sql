DROP TABLE IF EXISTS entries;
--> statement-breakpoint
CREATE TABLE users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  phone TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'aktif',
  verified INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE user_profiles (
  user_id INTEGER PRIMARY KEY REFERENCES users(id),
  bio TEXT NOT NULL DEFAULT '',
  whatsapp TEXT NOT NULL DEFAULT '',
  photo_blob_key TEXT,
  shop_name TEXT NOT NULL DEFAULT ''
);
--> statement-breakpoint
CREATE TABLE user_roles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  role TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE owner_profiles (
  user_id INTEGER PRIMARY KEY REFERENCES users(id),
  tier TEXT NOT NULL DEFAULT 'biasa',
  agent_id INTEGER REFERENCES users(id)
);
--> statement-breakpoint
CREATE TABLE sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE cities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE
);
--> statement-breakpoint
CREATE TABLE districts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  city_id INTEGER NOT NULL REFERENCES cities(id),
  name TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE place_keywords (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  keyword TEXT NOT NULL,
  city_id INTEGER REFERENCES cities(id)
);
--> statement-breakpoint
CREATE TABLE item_categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE properties (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id INTEGER NOT NULL REFERENCES users(id),
  agent_id INTEGER REFERENCES users(id),
  title TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  property_type TEXT NOT NULL,
  gender_type TEXT NOT NULL DEFAULT 'campur',
  address TEXT NOT NULL DEFAULT '',
  city_id INTEGER REFERENCES cities(id),
  district_id INTEGER REFERENCES districts(id),
  latitude REAL,
  longitude REAL,
  monthly_price INTEGER,
  daily_price INTEGER,
  yearly_price INTEGER,
  total_rooms INTEGER NOT NULL DEFAULT 0,
  available_rooms INTEGER NOT NULL DEFAULT 0,
  description TEXT NOT NULL DEFAULT '',
  extra_fees TEXT NOT NULL DEFAULT '',
  whatsapp TEXT NOT NULL DEFAULT '',
  tier TEXT NOT NULL DEFAULT 'biasa',
  status TEXT NOT NULL DEFAULT 'menunggu',
  moderation_note TEXT NOT NULL DEFAULT '',
  views INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE property_facilities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  property_id INTEGER NOT NULL REFERENCES properties(id),
  facility TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE property_photos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  property_id INTEGER NOT NULL REFERENCES properties(id),
  blob_key TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE TABLE items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  seller_id INTEGER NOT NULL REFERENCES users(id),
  title TEXT NOT NULL,
  category_id INTEGER REFERENCES item_categories(id),
  price INTEGER NOT NULL DEFAULT 0,
  condition TEXT NOT NULL DEFAULT 'bekas',
  city_id INTEGER REFERENCES cities(id),
  district_id INTEGER REFERENCES districts(id),
  description TEXT NOT NULL DEFAULT '',
  whatsapp TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'menunggu',
  moderation_note TEXT NOT NULL DEFAULT '',
  views INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE item_photos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  item_id INTEGER NOT NULL REFERENCES items(id),
  blob_key TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE TABLE service_providers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  city_id INTEGER REFERENCES cities(id),
  district_id INTEGER REFERENCES districts(id),
  service_area TEXT NOT NULL DEFAULT '',
  hours TEXT NOT NULL DEFAULT '',
  whatsapp TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'aktif',
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE services (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  provider_id INTEGER NOT NULL REFERENCES service_providers(id),
  name TEXT NOT NULL,
  price INTEGER NOT NULL DEFAULT 0,
  unit TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1
);
--> statement-breakpoint
CREATE TABLE provider_photos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  provider_id INTEGER NOT NULL REFERENCES service_providers(id),
  blob_key TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE TABLE favorites (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  target_type TEXT NOT NULL,
  target_id INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE leads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  target_type TEXT NOT NULL,
  target_id INTEGER NOT NULL,
  owner_user_id INTEGER NOT NULL REFERENCES users(id),
  clicker_user_id INTEGER REFERENCES users(id),
  channel TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE conversations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_a_id INTEGER NOT NULL REFERENCES users(id),
  user_b_id INTEGER NOT NULL REFERENCES users(id),
  context_type TEXT NOT NULL,
  context_id INTEGER NOT NULL,
  context_label TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id INTEGER NOT NULL REFERENCES conversations(id),
  sender_id INTEGER NOT NULL REFERENCES users(id),
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE bookings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  property_id INTEGER NOT NULL REFERENCES properties(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  check_in_date TEXT NOT NULL DEFAULT '',
  months INTEGER NOT NULL DEFAULT 1,
  note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'menunggu',
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE service_orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER NOT NULL REFERENCES users(id),
  provider_id INTEGER NOT NULL REFERENCES service_providers(id),
  service_id INTEGER REFERENCES services(id),
  service_name TEXT NOT NULL,
  qty INTEGER NOT NULL DEFAULT 1,
  unit_price INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL DEFAULT 0,
  commission INTEGER NOT NULL DEFAULT 0,
  schedule_date TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'menunggu',
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  provider_id INTEGER NOT NULL REFERENCES service_providers(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  order_id INTEGER REFERENCES service_orders(id),
  rating INTEGER NOT NULL,
  comment TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE payment_transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  user_id INTEGER NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL,
  package_name TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id INTEGER NOT NULL,
  amount INTEGER NOT NULL DEFAULT 0,
  method TEXT NOT NULL DEFAULT 'transfer',
  status TEXT NOT NULL DEFAULT 'menunggu',
  proof_blob_key TEXT,
  created_at INTEGER NOT NULL,
  verified_at INTEGER
);
--> statement-breakpoint
CREATE TABLE promotions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  transaction_id INTEGER REFERENCES payment_transactions(id),
  target_type TEXT NOT NULL,
  target_id INTEGER NOT NULL,
  kind TEXT NOT NULL,
  starts_at INTEGER NOT NULL,
  ends_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE revenue_shares (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  property_id INTEGER NOT NULL REFERENCES properties(id),
  owner_id INTEGER NOT NULL REFERENCES users(id),
  agent_id INTEGER REFERENCES users(id),
  booking_id INTEGER REFERENCES bookings(id),
  rent_amount INTEGER NOT NULL DEFAULT 0,
  platform_percent INTEGER NOT NULL DEFAULT 10,
  platform_amount INTEGER NOT NULL DEFAULT 0,
  agent_percent INTEGER NOT NULL DEFAULT 0,
  agent_amount INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'tercatat',
  note TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE coupons (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  discount_percent INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reporter_id INTEGER REFERENCES users(id),
  target_type TEXT NOT NULL,
  target_id INTEGER NOT NULL,
  reason TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'baru',
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE verification_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  doc_type TEXT NOT NULL DEFAULT 'KTP',
  doc_blob_key TEXT NOT NULL,
  selfie_blob_key TEXT,
  status TEXT NOT NULL DEFAULT 'menunggu',
  note TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'info',
  read_at INTEGER,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_id INTEGER REFERENCES users(id),
  action TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
INSERT INTO item_categories (name, sort_order) VALUES
  ('Kasur dan spring bed', 1),
  ('Lemari pakaian', 2),
  ('Meja belajar', 3),
  ('Kursi', 4),
  ('Kulkas', 5),
  ('Mesin cuci', 6),
  ('Kompor', 7),
  ('Rice cooker', 8),
  ('Kipas angin', 9),
  ('AC', 10),
  ('Peralatan dapur', 11),
  ('Barang elektronik', 12),
  ('Perlengkapan dekorasi kamar', 13);
--> statement-breakpoint
INSERT INTO settings (key, value) VALUES
  ('harga_highlight_7', '25000'),
  ('harga_highlight_30', '75000'),
  ('harga_premium_30', '150000'),
  ('harga_homepage_kos_7', '100000'),
  ('harga_boost_7', '10000'),
  ('harga_boost_30', '25000'),
  ('harga_homepage_barang', '50000'),
  ('harga_paket_10_boost', '150000'),
  ('komisi_jasa_persen', '10'),
  ('bagi_hasil_persen', '10'),
  ('bagi_hasil_agen_persen', '0'),
  ('batas_listing_gratis', '5'),
  ('batas_posting_barang_gratis', '10'),
  ('maks_foto_kos', '10'),
  ('maks_foto_barang', '8');
