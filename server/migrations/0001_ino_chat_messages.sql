-- Ino's saved conversations: one thread per user per recipe (recipe_key is
-- the recipe name in lowercase, or "general" when Ino is opened without a
-- recipe). Lets a chat continue when the user reopens the recipe.
CREATE TABLE IF NOT EXISTS ino_chat_messages (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  recipe_key TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  text TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ino_chat_messages_thread_idx
  ON ino_chat_messages (user_id, recipe_key, created_at);
