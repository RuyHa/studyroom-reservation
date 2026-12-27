CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE TABLE accounts(
 id text PRIMARY KEY, email text UNIQUE NOT NULL, password text NOT NULL,
 role text NOT NULL CHECK(role IN ('ADMIN','MEMBER')), verified boolean NOT NULL DEFAULT false,
 balance bigint NOT NULL DEFAULT 0 CHECK(balance BETWEEN 0 AND 9007199254740991),
 consent jsonb, created timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX one_admin ON accounts(role) WHERE role='ADMIN';
CREATE TABLE sessions(hash text PRIMARY KEY, uid text NOT NULL REFERENCES accounts, issued timestamptz NOT NULL, touched timestamptz NOT NULL);
CREATE TABLE attempts(subject text NOT NULL, at_time timestamptz NOT NULL);
CREATE INDEX attempts_window ON attempts(subject,at_time);
CREATE TABLE links(hash text PRIMARY KEY, uid text NOT NULL REFERENCES accounts, purpose text NOT NULL, expires timestamptz NOT NULL, UNIQUE(uid,purpose));
CREATE TABLE branches(id text PRIMARY KEY, data jsonb NOT NULL, created timestamptz DEFAULT now());
CREATE TABLE branch_versions(seq bigserial PRIMARY KEY, branch text REFERENCES branches, since timestamptz NOT NULL, config jsonb NOT NULL);
CREATE TABLE photos(id text PRIMARY KEY, branch text NOT NULL REFERENCES branches, file text NOT NULL, linked boolean NOT NULL DEFAULT false, created timestamptz NOT NULL, request_id text, digest text);
CREATE TABLE passes(id text PRIMARY KEY, uid text NOT NULL REFERENCES accounts, seq bigserial UNIQUE, data jsonb NOT NULL);
CREATE TABLE bookings(
 id text PRIMARY KEY, uid text NOT NULL REFERENCES accounts, branch text NOT NULL REFERENCES branches, seat text NOT NULL,
 starts timestamptz NOT NULL, ends timestamptz NOT NULL, occupied_from timestamptz NOT NULL,
 cancelled boolean NOT NULL, ended timestamptz, pass text REFERENCES passes,
 charged bigint NOT NULL, refunded bigint NOT NULL, data jsonb NOT NULL,
 CHECK(starts < ends AND occupied_from>=starts AND occupied_from<=ends),
 CHECK(ended IS NULL OR (ended BETWEEN occupied_from AND ends AND NOT cancelled)),
 CHECK(refunded BETWEEN 0 AND charged AND ((pass IS NULL AND charged>0) OR (pass IS NOT NULL AND charged=0))),
 EXCLUDE USING gist (branch WITH =, seat WITH =, tstzrange(occupied_from,coalesce(ended,ends),'[)') WITH &&) WHERE (NOT cancelled),
 EXCLUDE USING gist (uid WITH =, tstzrange(starts,coalesce(ended,ends),'[)') WITH &&) WHERE (NOT cancelled)
);
CREATE TABLE ledger(
 id text PRIMARY KEY, uid text NOT NULL REFERENCES accounts, booking text REFERENCES bookings, pass text REFERENCES passes, kind text NOT NULL,
 delta bigint NOT NULL CHECK(delta<>0), balance bigint NOT NULL CHECK(balance>=0), at_time timestamptz NOT NULL, branch text REFERENCES branches,
 CHECK((kind='TOPUP' AND delta>0 AND booking IS NULL AND pass IS NULL AND branch IS NULL)
 OR (kind IN ('BOOK','BOOK_RETURN') AND (kind='BOOK')=(delta<0) AND booking IS NOT NULL AND branch IS NOT NULL AND pass IS NULL)
 OR (kind IN ('BUY_PASS','PASS_RETURN') AND (kind='BUY_PASS')=(delta<0) AND pass IS NOT NULL AND booking IS NULL))
);
CREATE UNIQUE INDEX one_pass_event ON ledger(pass,kind) WHERE pass IS NOT NULL;
CREATE UNIQUE INDEX one_charge ON ledger(booking) WHERE kind='BOOK';
CREATE FUNCTION check_return() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE original bigint;
BEGIN
 IF NEW.kind='BOOK_RETURN' THEN
 SELECT charged INTO STRICT original FROM bookings WHERE id=NEW.booking AND uid=NEW.uid FOR UPDATE;
 IF NEW.delta + (SELECT coalesce(sum(delta),0) FROM ledger WHERE booking=NEW.booking AND kind='BOOK_RETURN')>original THEN RAISE EXCEPTION 'return limit'; END IF;
 ELSIF NEW.kind='PASS_RETURN' AND NOT EXISTS (SELECT 1 FROM ledger WHERE pass=NEW.pass AND uid=NEW.uid AND kind='BUY_PASS' AND delta=-NEW.delta)
 THEN RAISE EXCEPTION 'pass return limit'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER limit_return BEFORE INSERT ON ledger FOR EACH ROW EXECUTE FUNCTION check_return();
CREATE TABLE snapshots(id text PRIMARY KEY, uid text NOT NULL REFERENCES accounts, task text NOT NULL, target text NOT NULL, payload jsonb NOT NULL, expires timestamptz NOT NULL);
CREATE TABLE outcomes(hash text PRIMARY KEY, fingerprint text, status int, result jsonb, rid text, finished timestamptz NOT NULL);
CREATE TABLE audit(seq bigserial PRIMARY KEY, actor text NOT NULL, task text NOT NULL, target jsonb NOT NULL, rid text NOT NULL, at_time timestamptz NOT NULL, evidence jsonb);
CREATE TABLE mail(id text PRIMARY KEY, uid text NOT NULL REFERENCES accounts, kind text NOT NULL, event text UNIQUE NOT NULL, payload jsonb NOT NULL, attempts int NOT NULL DEFAULT 0, due timestamptz NOT NULL, state text NOT NULL DEFAULT 'PENDING', failed timestamptz, rev text NOT NULL);
