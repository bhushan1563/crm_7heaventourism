"""Tiny shared state for GET /health: the last successful Google fetch time and the last fetch error, if any.
Single-process, in-memory - fine for this service's deployment shape (see README)."""

_state = {"last_successful_fetch_at": None, "last_fetch_error": None}


def record_success(when: str) -> None:
    _state["last_successful_fetch_at"] = when
    _state["last_fetch_error"] = None


def record_error(message: str) -> None:
    _state["last_fetch_error"] = message


def snapshot() -> dict:
    return dict(_state)
