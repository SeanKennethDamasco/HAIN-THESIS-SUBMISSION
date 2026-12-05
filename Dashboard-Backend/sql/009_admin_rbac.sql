ALTER TABLE admins
ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE admins
ADD COLUMN IF NOT EXISTS deactivated_at TIMESTAMPTZ;

ALTER TABLE admins
ADD COLUMN IF NOT EXISTS deactivated_by INTEGER REFERENCES admins(id) ON DELETE SET NULL;

UPDATE admins
SET role = 'super_admin'
WHERE role IS NULL
   OR role = 'System Administrator'
   OR role NOT IN ('super_admin', 'admin', 'moderator');

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'admins_role_check'
      AND conrelid = 'public.admins'::regclass
  ) THEN
    ALTER TABLE admins
    ADD CONSTRAINT admins_role_check
    CHECK (role IN ('super_admin', 'admin', 'moderator'));
  END IF;
END $$;
