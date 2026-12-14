-- Kör efter 0054. Personkolumner i planeringen följer användarkontot:
-- tas användaren bort, eller får en annan roll än Administratör/Instruktör, döljs kolumnen
-- från och med innevarande år. Tidigare år visas som förut och inga celler raderas.
-- Blir personen Administratör/Instruktör igen kommer kolumnen tillbaka med sin planering.
-- Omkörbar.
BEGIN;
CREATE OR REPLACE FUNCTION tc_sync_planning_user_column() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE first_name text; slot integer; now_ms bigint := (extract(epoch FROM now())*1000)::bigint;
BEGIN
 IF NEW.disabled_at IS NULL AND NEW.role IN ('Administratör','Instruktör') THEN
  first_name := split_part(lower(NEW.name),' ',1);
  slot := array_position(ARRAY['linnea','gustav','sarah','olle','elin','lisa'],first_name);
  INSERT INTO planning_columns(id,title,kind,user_email,position)
   VALUES('person:'||NEW.email,NEW.name,'person',NEW.email,CASE WHEN slot IS NULL THEN 110 ELSE 9+slot END)
   ON CONFLICT(user_email) DO UPDATE SET title=EXCLUDED.title,deleted_at=NULL,revision=planning_columns.revision+1
   WHERE planning_columns.title IS DISTINCT FROM EXCLUDED.title OR planning_columns.deleted_at IS NOT NULL;
 ELSE
  -- Hide the column; cells and earlier years are kept (planning_column_versions per year).
  UPDATE planning_columns SET title=NEW.name,deleted_at=now_ms,revision=revision+1
   WHERE user_email=NEW.email AND kind='person' AND deleted_at IS NULL;
  UPDATE planning_columns SET title=NEW.name
   WHERE user_email=NEW.email AND kind='person' AND title IS DISTINCT FROM NEW.name;
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS tc_planning_user_column ON users;
CREATE TRIGGER tc_planning_user_column AFTER INSERT OR UPDATE OF name,role,disabled_at ON users
 FOR EACH ROW EXECUTE FUNCTION tc_sync_planning_user_column();
-- Users already removed or without a planning role.
UPDATE planning_columns c SET deleted_at=(extract(epoch FROM now())*1000)::bigint,revision=c.revision+1
 WHERE c.kind='person' AND c.deleted_at IS NULL
 AND NOT EXISTS(SELECT 1 FROM users u WHERE u.email=c.user_email AND u.disabled_at IS NULL AND u.role IN ('Administratör','Instruktör'));
INSERT INTO tc_schema_versions(id,applied_at) VALUES('0055_hide_removed_planning_users',(extract(epoch FROM now())*1000)::bigint) ON CONFLICT (id) DO NOTHING;
COMMIT;
