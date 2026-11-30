import asyncio
import gzip
import hashlib
import shutil
import sqlite3
import subprocess
from contextlib import closing
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

import httpx

from app.core.config import Settings


@dataclass(slots=True)
class BackupRunResult:
    status: str
    size_mb: float
    note: str
    archive_path: Path | None = None
    reported_to_cockpit: bool = False


def _prune_old_backups(backup_dir: Path, keep_count: int) -> None:
    if keep_count <= 0:
        return
    archives = sorted(
        backup_dir.glob("backup-*.gz"),
        key=lambda p: p.stat().st_mtime,
        reverse=True,
    )
    for stale in archives[keep_count:]:
        stale.unlink(missing_ok=True)


def _sqlite_safe_dump(db_path: Path, archive_path: Path) -> None:
    if not db_path.exists():
        raise FileNotFoundError(f"Database file not found: {db_path}")

    temp_copy = archive_path.with_suffix(".tmp.sqlite")
    try:
        with (
            closing(sqlite3.connect(str(db_path))) as src_conn,
            closing(sqlite3.connect(str(temp_copy))) as dst_conn,
        ):
            src_conn.backup(dst_conn)
        with temp_copy.open("rb") as src_file, gzip.open(archive_path, "wb") as gz_file:
            shutil.copyfileobj(src_file, gz_file)
    finally:
        temp_copy.unlink(missing_ok=True)


def execute_local_backup(settings: Settings) -> BackupRunResult:
    backup_dir = Path(settings.BACKUP_DIR)
    backup_dir.mkdir(parents=True, exist_ok=True)
    timestamp = datetime.now(UTC).strftime("%Y%m%d-%H%M%S")
    archive_path = backup_dir / f"backup-{timestamp}.sql.gz"

    try:
        db_url = settings.DATABASE_URL
        if db_url.startswith("postgresql+asyncpg://") or db_url.startswith("postgresql://"):
            pg_url = db_url.replace("postgresql+asyncpg://", "postgresql://", 1)
            raw_dump = subprocess.check_output(["pg_dump", pg_url], stderr=subprocess.STDOUT)
            with gzip.open(archive_path, "wb") as gz_file:
                gz_file.write(raw_dump)
        elif "sqlite" in db_url:
            raw_path = db_url.split(":///", 1)[-1]
            if not raw_path or raw_path == ":memory:":
                raise ValueError("Cannot create file backup for in-memory SQLite database")
            _sqlite_safe_dump(Path(raw_path), archive_path)
        else:
            raise ValueError("Unsupported database scheme for automated backup")

        size_bytes = archive_path.stat().st_size
        if size_bytes <= 0:
            raise ValueError("Generated backup archive is empty")

        sha_prefix = hashlib.sha256(archive_path.read_bytes()).hexdigest()[:12]
        size_mb = max(0.0001, round(size_bytes / (1024 * 1024), 4))
        _prune_old_backups(backup_dir, settings.BACKUP_RETENTION_COUNT)
        return BackupRunResult(
            status="ok",
            size_mb=size_mb,
            note=f"Automated backup {archive_path.name} (sha256:{sha_prefix})",
            archive_path=archive_path,
        )
    except Exception as exc:
        archive_path.unlink(missing_ok=True)
        return BackupRunResult(
            status="failed",
            size_mb=0.0,
            note=str(exc)[:450],
            archive_path=None,
        )


def run_database_backup_sync(
    settings: Settings,
    http_client: httpx.Client | None = None,
) -> BackupRunResult:
    result = execute_local_backup(settings)
    if settings.COCKPIT_INGEST_URL and settings.COCKPIT_INGEST_KEY:
        target = f"{settings.COCKPIT_INGEST_URL.rstrip('/')}/api/v1/ingest/backup"
        payload = {"status": result.status, "size_mb": result.size_mb, "note": result.note}
        headers = {"X-Ingest-Key": settings.COCKPIT_INGEST_KEY}
        try:
            if http_client is not None:
                res = http_client.post(target, headers=headers, json=payload)
                res.raise_for_status()
            else:
                with httpx.Client(timeout=10.0) as client:
                    res = client.post(target, headers=headers, json=payload)
                    res.raise_for_status()
            result.reported_to_cockpit = True
        except Exception:
            result.reported_to_cockpit = False
    return result


async def run_database_backup_async(settings: Settings) -> BackupRunResult:
    result = await asyncio.to_thread(execute_local_backup, settings)
    if settings.COCKPIT_INGEST_URL and settings.COCKPIT_INGEST_KEY:
        target = f"{settings.COCKPIT_INGEST_URL.rstrip('/')}/api/v1/ingest/backup"
        payload = {"status": result.status, "size_mb": result.size_mb, "note": result.note}
        headers = {"X-Ingest-Key": settings.COCKPIT_INGEST_KEY}
        try:
            async with httpx.AsyncClient(timeout=10.0) as client:
                res = await client.post(target, headers=headers, json=payload)
                res.raise_for_status()
            result.reported_to_cockpit = True
        except Exception:
            result.reported_to_cockpit = False
    return result
