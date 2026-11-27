CREATE TABLE IF NOT EXISTS peers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  device_type TEXT NOT NULL,
  network_id TEXT NOT NULL,
  room_id TEXT,
  last_seen INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_peers_network ON peers(network_id, last_seen);
CREATE INDEX IF NOT EXISTS idx_peers_room ON peers(room_id, last_seen);

CREATE TABLE IF NOT EXISTS signals (
  id TEXT PRIMARY KEY,
  from_id TEXT NOT NULL,
  from_name TEXT NOT NULL,
  from_device_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  signal_type TEXT NOT NULL,
  payload TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_signals_target ON signals(target_id, created_at);
CREATE INDEX IF NOT EXISTS idx_signals_expires ON signals(expires_at);
