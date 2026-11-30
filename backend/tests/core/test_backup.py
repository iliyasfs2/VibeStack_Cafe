import gzip
import sqlite3
from contextlib import closing
from pathlib import Path

import httpx

from app.core.backup import run_database_backup_sync
from app.core.config import Environment, Settings


def test_sqlite_backup_and_cockpit_ingest_and_retention(tmp_path: Path) -> None:
    db_file = tmp_path / "sample.db"
    with closing(sqlite3.connect(str(db_file))) as conn:
        conn.execute("CREATE TABLE items (id INTEGER PRIMARY KEY, title TEXT)")
        conn.execute("INSERT INTO items (title) VALUES ('hello')")
        conn.commit()

    backup_dir = tmp_path / "backups"
    # Create 2 older archives to verify retention=2 removes oldest once new one lands
    old_1 = backup_dir / "backup-20250101-000001.sql.gz"
    old_2 = backup_dir / "backup-20250101-000002.sql.gz"
    backup_dir.mkdir(parents=True, exist_ok=True)
    old_1.write_bytes(b"old1")
    old_2.write_bytes(b"old2")

    captured: list[tuple[str, dict[str, object]]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.headers["X-Ingest-Key"] == "vs_backup_test"
        captured.append((str(request.url), {"raw": request.content.decode("utf-8")}))
        return httpx.Response(201, json={"status": "ok"})

    settings = Settings(
        ENVIRONMENT=Environment.TEST,
        DATABASE_URL=f"sqlite+aiosqlite:///{db_file.as_posix()}",
        BACKUP_DIR=str(backup_dir),
        BACKUP_RETENTION_COUNT=2,
        COCKPIT_INGEST_URL="http://cockpit.local:8001",
        COCKPIT_INGEST_KEY="vs_backup_test",
    )

    with httpx.Client(transport=httpx.MockTransport(handler)) as mock_client:
        result = run_database_backup_sync(settings, http_client=mock_client)

    assert result.status == "ok", result.note
    assert result.size_mb > 0
    assert result.archive_path is not None
    assert result.archive_path.exists()
    assert result.reported_to_cockpit is True
    assert len(captured) == 1
    assert "sha256:" in result.note

    # Verify gzipped SQLite header is valid inside the archive
    with gzip.open(result.archive_path, "rb") as gz:
        header = gz.read(16)
        assert header.startswith(b"SQLite format 3")

    remaining = list(backup_dir.glob("backup-*.gz"))
    assert len(remaining) == 2
