"""VivahSthan backend package. On your own computer, settings can be kept in a file called .env."""
import os
from pathlib import Path


def _read_settings(path: Path) -> None:
    for line in path.read_text(encoding="utf-8-sig").splitlines():
        key, found, value = line.strip().partition("=")
        if found and not key.startswith("#") and value.strip():
            os.environ.setdefault(key.strip(), value.strip().strip("\"'"))


# Kept outside backend/, because everything in that folder is uploaded to AWS
_env = Path(__file__).resolve().parents[2] / ".env"
if not os.getenv("AWS_LAMBDA_FUNCTION_NAME") and not os.getenv("IGNORE_ENV_FILE") and _env.exists():
    _read_settings(_env)
