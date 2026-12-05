-- Profile cover photo (the wide image behind the profile picture).
ALTER TABLE users ADD COLUMN IF NOT EXISTS cover_image_url TEXT;
