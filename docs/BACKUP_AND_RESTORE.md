# NAVICANE — Backup & Disaster Recovery Procedures (Phase 8)

**Specification:** `NAVICANE_Unified_Implementation_Plan_v1.1.md` §8.9  
**Software Cost:** ₹0 (Native PostgreSQL open-source tools: `pg_dump`, `pg_restore`, `psql`)

---

## 1. Overview & Policy

- **Target Database:** PostgreSQL 16 (production)
- **Backup Strategy:** Logical full dump (`pg_dump` custom format `.dump` or `.sql.gz`)
- **Retention Schedule:**
  - Daily backups retained for 7 days
  - Weekly backups retained for 4 weeks
  - Monthly backups retained for 3 months
- **Security Invariant:** Backup archives contain sensitive personal and location data. They must NEVER be stored in public cloud buckets or committed to version control (`.gitignore` enforces `*.dump`, `*.sql`, `*.bak`).

---

## 2. Backup Execution Procedures

### 2.1 Using Docker Compose (Recommended Deployment)

To perform an on-demand consistent logical backup from the running `postgres` container:

```bash
# Set timestamp variable
TIMESTAMP=$(date +"%Y%m%d_%H%M%S")
BACKUP_DIR="./backups"
mkdir -p "$BACKUP_DIR"

# Run pg_dump inside container using standard pg_dump custom format (-Fc)
docker compose exec -T postgres pg_dump \
  -U "${POSTGRES_USER:-navicane}" \
  -d "${POSTGRES_DB:-navicane}" \
  -Fc \
  -Z 6 \
  > "${BACKUP_DIR}/navicane_backup_${TIMESTAMP}.dump"

# Verify backup file size
ls -lh "${BACKUP_DIR}/navicane_backup_${TIMESTAMP}.dump"
```

### 2.2 Direct Host Execution (where `pg_dump` is installed)

```bash
PGPASSWORD="${POSTGRES_PASSWORD}" pg_dump \
  -h "${PGHOST:-127.0.0.1}" \
  -p "${PGPORT:-5432}" \
  -U "${POSTGRES_USER:-navicane}" \
  -d "${POSTGRES_DB:-navicane}" \
  -Fc \
  -f "navicane_backup_${TIMESTAMP}.dump"
```

---

## 3. Disaster Recovery & Restore Procedures

### 3.1 Verification on a Disposable Database

> [!CAUTION]
> Never restore directly into a live production database without taking a pre-restore snapshot. Always verify against a separate test database first.

```bash
# 1. Create a clean disposable test database
docker compose exec -T postgres createdb \
  -U "${POSTGRES_USER:-navicane}" \
  "navicane_test_restore"

# 2. Restore the backup archive
docker compose exec -T postgres pg_restore \
  -U "${POSTGRES_USER:-navicane}" \
  -d "navicane_test_restore" \
  --clean \
  --if-exists \
  --no-owner \
  < "${BACKUP_DIR}/navicane_backup_${TIMESTAMP}.dump"

# 3. Verify table counts and data integrity
docker compose exec -T postgres psql \
  -U "${POSTGRES_USER:-navicane}" \
  -d "navicane_test_restore" \
  -c "SELECT table_name, (xpath('/row/cnt/text()', xml_count))[1]::text::int as count FROM (SELECT table_name, query_to_xml(format('select count(*) as cnt from %I', table_name), false, true, '') as xml_count FROM information_schema.tables WHERE table_schema = 'public') t;"

# 4. Clean up the test database
docker compose exec -T postgres dropdb \
  -U "${POSTGRES_USER:-navicane}" \
  "navicane_test_restore"
```

---

## 4. Verification Boundary (Honest Reporting)

- **Local Host Status:** Docker, `pg_dump`, and `psql` are not installed on this Windows development workstation (`docker: command not found`).
- **Status:** **BLOCKED ON HOST (Live Container Execution)** — Scripts, commands, and schemas are defined and validated against SQLAlchemy/Alembic models. Live execution of `pg_dump` and `pg_restore` is tracked as deferred item **D-06** in `docs/DEFERRED_INTEGRATION_REGISTER.md`.
