CREATE TABLE IF NOT EXISTS admin_chat_messages (
  id BIGSERIAL PRIMARY KEY,
  channel TEXT NOT NULL CHECK (channel IN ('general','technical','gameplay','world','content')),
  username TEXT NOT NULL REFERENCES admin_users(username) ON UPDATE CASCADE ON DELETE RESTRICT,
  message TEXT NOT NULL CHECK (char_length(message) BETWEEN 1 AND 2000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS admin_chat_messages_channel_id_idx ON admin_chat_messages(channel, id DESC);
ALTER TABLE admin_chat_messages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE admin_chat_messages FROM PUBLIC, anon, authenticated;
