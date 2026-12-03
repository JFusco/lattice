CREATE SCHEMA IF NOT EXISTS lattice;
CREATE TABLE IF NOT EXISTS lattice.documents (
  run_id text NOT NULL, kind text NOT NULL, record_key text NOT NULL, body jsonb NOT NULL,
  PRIMARY KEY (run_id,kind,record_key)
);
CREATE TABLE IF NOT EXISTS lattice.artifact_versions (
  run_id text NOT NULL, artifact_id text NOT NULL, revision text NOT NULL, body jsonb NOT NULL, original bytea,
  PRIMARY KEY(run_id,artifact_id,revision)
);
CREATE TABLE IF NOT EXISTS lattice.specifications (
  run_id text NOT NULL, module_id text NOT NULL, revision text NOT NULL, body jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(run_id,module_id,revision)
);
CREATE TABLE IF NOT EXISTS lattice.criteria (
  run_id text NOT NULL, module_id text NOT NULL, revision text NOT NULL, criterion_id text NOT NULL,
  behavior text NOT NULL, evidence jsonb NOT NULL, lanes text[] NOT NULL,
  PRIMARY KEY(run_id,module_id,revision,criterion_id),
  FOREIGN KEY(run_id,module_id,revision) REFERENCES lattice.specifications
);
CREATE TABLE IF NOT EXISTS lattice.check_evidence (
  run_id text NOT NULL, module_id text NOT NULL, revision text NOT NULL, criterion_id text NOT NULL,
  head text NOT NULL, lane text NOT NULL, title text NOT NULL, status text NOT NULL,
  PRIMARY KEY(run_id,module_id,revision,criterion_id,head,lane,title),
  FOREIGN KEY(run_id,module_id,revision,criterion_id) REFERENCES lattice.criteria
);
CREATE TABLE IF NOT EXISTS lattice.events (
  run_id text NOT NULL, event_id text NOT NULL, recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  body jsonb NOT NULL, PRIMARY KEY(run_id,event_id)
);
