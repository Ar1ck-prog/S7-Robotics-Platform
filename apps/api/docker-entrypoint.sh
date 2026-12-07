#!/bin/sh
set -e
echo "[entrypoint] running migrations"
node ../../node_modules/typeorm/cli.js -d dist/database/data-source.js migration:run
if [ "$SEED_DEMO" = "true" ]; then
  echo "[entrypoint] seeding demo data (skipped if already seeded)"
  node dist/database/seed/run-seed.js --if-empty || echo "[entrypoint] seed failed, continuing"
fi
exec node dist/main.js
