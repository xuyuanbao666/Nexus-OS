BEGIN IMMEDIATE;
ALTER TABLE workspace ADD COLUMN root_identity TEXT;
PRAGMA user_version = 2;
COMMIT;
