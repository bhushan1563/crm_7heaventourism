import os
import pathlib
import tempfile

import pytest

# Must happen before the first `from app...` import anywhere (app.config reads the environment at import time).
_tmp_db = tempfile.NamedTemporaryFile(prefix="flight_service_test_", suffix=".db", delete=False)
_tmp_db.close()
os.environ["SQLITE_PATH"] = _tmp_db.name
os.environ.pop("REDIS_URL", None)  # tests always use SQLite, never a real Redis
os.environ["FLIGHTS_RATE_LIMIT_SECONDS"] = "0"  # don't slow down the test suite with the production pacing
os.environ["ALERT_CHECK_INTERVAL_HOURS"] = "6"

FIXTURES = pathlib.Path(__file__).parent / "fixtures"


def read_fixture(name: str) -> str:
    return (FIXTURES / name).read_text(encoding="utf-8")


@pytest.fixture(autouse=True, scope="session")
def _cleanup_tmp_db():
    yield
    try:
        os.unlink(_tmp_db.name)
    except OSError:
        pass
