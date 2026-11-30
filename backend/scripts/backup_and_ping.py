import sys

from app.core.backup import run_database_backup_sync
from app.core.config import get_settings


def run_backup() -> None:
    settings = get_settings()
    result = run_database_backup_sync(settings)
    print(
        f"backup status={result.status} size_mb={result.size_mb} "
        f"cockpit_reported={result.reported_to_cockpit} note={result.note}"
    )
    if result.status != "ok":
        sys.exit(1)


if __name__ == "__main__":
    run_backup()
