from pathlib import Path
from typing import Protocol

from app.core.exceptions import BadRequestError


class MediaStorage(Protocol):
    async def save(self, file_key: str, data: bytes) -> str: ...

    async def delete(self, file_key: str) -> None: ...


class LocalMediaStorage:
    def __init__(self, base_dir: Path, url_prefix: str) -> None:
        self.base_dir = base_dir.resolve()
        self.url_prefix = url_prefix.rstrip("/")

    def _safe_path(self, file_key: str) -> Path:
        target = (self.base_dir / file_key).resolve()
        if not target.is_relative_to(self.base_dir):
            raise BadRequestError("Invalid file path")
        return target

    async def save(self, file_key: str, data: bytes) -> str:
        target = self._safe_path(file_key)
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)
        return f"{self.url_prefix}/{file_key}"

    async def delete(self, file_key: str) -> None:
        target = self._safe_path(file_key)
        if target.exists() and target.is_file():
            target.unlink()
