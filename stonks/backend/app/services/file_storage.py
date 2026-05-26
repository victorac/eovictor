"""Abstract file storage — local filesystem or S3, selected by config."""
import os
from abc import ABC, abstractmethod

from app.config import settings


class FileStorage(ABC):
    @abstractmethod
    def write(self, key: str, data: bytes) -> None: ...

    @abstractmethod
    def read(self, key: str) -> bytes: ...

    @abstractmethod
    def delete(self, key: str) -> None: ...

    @abstractmethod
    def exists(self, key: str) -> bool: ...


class LocalFileStorage(FileStorage):
    def __init__(self, base_dir: str):
        self._base = base_dir

    def _path(self, key: str) -> str:
        return os.path.join(self._base, key)

    def write(self, key: str, data: bytes) -> None:
        path = self._path(key)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "wb") as fh:
            fh.write(data)

    def read(self, key: str) -> bytes:
        with open(self._path(key), "rb") as fh:
            return fh.read()

    def delete(self, key: str) -> None:
        path = self._path(key)
        if os.path.exists(path):
            os.remove(path)

    def exists(self, key: str) -> bool:
        return os.path.exists(self._path(key))


class S3FileStorage(FileStorage):
    def __init__(self, bucket: str, region: str):
        import boto3
        self._bucket = bucket
        self._s3 = boto3.client("s3", region_name=region)

    def write(self, key: str, data: bytes) -> None:
        self._s3.put_object(Bucket=self._bucket, Key=key, Body=data)

    def read(self, key: str) -> bytes:
        response = self._s3.get_object(Bucket=self._bucket, Key=key)
        return response["Body"].read()

    def delete(self, key: str) -> None:
        self._s3.delete_object(Bucket=self._bucket, Key=key)

    def exists(self, key: str) -> bool:
        try:
            self._s3.head_object(Bucket=self._bucket, Key=key)
            return True
        except Exception:
            return False


_storage: FileStorage | None = None


def get_file_storage() -> FileStorage:
    global _storage
    if _storage is None:
        if settings.s3_files_bucket:
            _storage = S3FileStorage(settings.s3_files_bucket, settings.aws_region)
        else:
            os.makedirs(settings.notes_dir, exist_ok=True)
            _storage = LocalFileStorage(settings.notes_dir)
    return _storage
