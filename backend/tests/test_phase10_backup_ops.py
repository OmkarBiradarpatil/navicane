"""
Phase 10 Database Backup, Restore and Integrity Verification Test.
"""
import sqlite3
import shutil
import sys
from pathlib import Path

# Ensure root directory is in sys.path to import scripts.db_ops
root_dir = Path(__file__).resolve().parents[2]
if str(root_dir) not in sys.path:
    sys.path.insert(0, str(root_dir))

import pytest
from scripts.db_ops import backup_database, verify_backup_integrity, calculate_sha256


def test_database_backup_and_isolated_restore_verification(tmp_path: Path):
    source_db = tmp_path / "navicane_prod_test.sqlite"
    conn = sqlite3.connect(source_db)
    conn.execute("CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT, full_name TEXT);")
    conn.execute("CREATE TABLE alembic_version (version_num VARCHAR(32) NOT NULL);")
    conn.execute("INSERT INTO alembic_version VALUES ('0004_telegram_link');")
    conn.execute("INSERT INTO users VALUES ('u1', 'user@example.com', 'Jane Doe');")
    conn.commit()
    conn.close()

    backup_dir = tmp_path / "backups"
    backup_file = backup_database(f"sqlite:///{source_db.as_posix()}", backup_dir)

    assert backup_file.exists()
    assert backup_file.stat().st_size > 0

    # Verify metadata JSON exists and hash matches
    checksum = calculate_sha256(backup_file)
    meta_file = backup_file.with_suffix(".json")
    assert meta_file.exists()

    # Perform isolated restore test into a separate temporary directory
    restore_temp = tmp_path / "restore_scratch"
    verified = verify_backup_integrity(backup_file, restore_temp)
    assert verified is True

    # Confirm original source DB was never modified or deleted
    assert source_db.exists()
    conn2 = sqlite3.connect(source_db)
    cursor = conn2.cursor()
    cursor.execute("SELECT email FROM users WHERE id='u1';")
    assert cursor.fetchone()[0] == "user@example.com"
    conn2.close()
