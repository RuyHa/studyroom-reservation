-- Local seed assets. Neither table participates in upload expiry or discard.
CREATE TABLE seed_photo_originals (
  digest text PRIMARY KEY, bytes bytea NOT NULL
);
CREATE TABLE seed_photo_sets (
  batch uuid NOT NULL, branch text REFERENCES branches NOT NULL,
  applied timestamptz DEFAULT clock_timestamp() NOT NULL,
  rolled_back timestamptz,
  previous jsonb, manifest jsonb NOT NULL,
  PRIMARY KEY(batch,branch)
);
CREATE UNIQUE INDEX one_active_seed_set ON seed_photo_sets(branch) WHERE rolled_back IS NULL;
