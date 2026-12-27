-- One real review per booking. Synthetic rows never require fake members or bookings.
CREATE TABLE reviews (
 id uuid PRIMARY KEY,
 branch text NOT NULL REFERENCES branches(id),
 booking text UNIQUE REFERENCES bookings(id),
 local_seed text UNIQUE,
 rating smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
 keywords text[] NOT NULL CHECK (cardinality(keywords) <= 3 AND array_position(keywords,NULL) IS NULL),
 nickname text NOT NULL CHECK (length(trim(nickname)) > 0),
 body text NOT NULL CHECK (length(trim(body)) BETWEEN 1 AND 1000),
 created_at timestamptz NOT NULL,
 CHECK ((booking IS NULL) <> (local_seed IS NULL))
);
CREATE INDEX reviews_latest ON reviews(branch, created_at DESC, id DESC);
