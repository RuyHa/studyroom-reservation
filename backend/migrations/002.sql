CREATE TABLE photo_log(
 photo text PRIMARY KEY, actor text NOT NULL, branch text NOT NULL, request_id text NOT NULL, digest text NOT NULL,
 registered timestamptz NOT NULL, connected timestamptz, removed timestamptz, cleanup text
);
CREATE TABLE discarded_files(file text PRIMARY KEY);
CREATE FUNCTION discard_photo() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.file LIKE '.local/%' THEN INSERT INTO discarded_files VALUES(OLD.file) ON CONFLICT DO NOTHING; END IF;
 RETURN OLD;
END $$;
CREATE TRIGGER queue_discard AFTER DELETE ON photos FOR EACH ROW EXECUTE FUNCTION discard_photo();
