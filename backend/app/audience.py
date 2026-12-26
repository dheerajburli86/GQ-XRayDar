"""GLOCOM / LOCOM is for in-house members only. Same rule as engine/audienceFilter.js, applied to the data route."""
import re
from pathlib import Path
from typing import Any

import orjson

KEY = re.compile(r"glocom|locom|rankjump|^band(code|move)?$|^prev(code|label)$", re.IGNORECASE)
WORD = re.compile(r"\b(?:GLOCOM|LOCOM)\b", re.IGNORECASE)
BAND = re.compile(r"\b(?:US 80 80|US 60 60|LTS 80|LTS 60|UW 30 30|UW 40 40|LTW 30|LTW 40|Neutral 40 60)\b")
_LISTS = orjson.loads((Path(__file__).parent / "glocom_positions.json").read_bytes())
SCREEN_KEYS: int = _LISTS["screenKeys"]
POSITIONS: list[int] = _LISTS["glocomPositions"]
PLAIN = (int, float, bool, type(None))
_hidden: dict[str, bool] = {}  # the same few hundred keys come back in every row


def names_glocom(text: str) -> bool:
    return bool(re.search(r"glocom|locom|rankjump", text, re.IGNORECASE))


def hidden(key: str) -> bool:
    h = _hidden.get(key)
    if h is None:
        h = bool(KEY.search(key))
        if len(_hidden) < 20_000:
            _hidden[key] = h
    return h


def strip(v: Any, depth: int = 0) -> Any:
    if isinstance(v, PLAIN):
        return v
    if isinstance(v, str):
        return "" if WORD.search(v) or BAND.search(v) else v
    if depth > 40:
        return None  # deeper than anything we write: not checked, so not shown
    if isinstance(v, list):
        return [x if isinstance(x, PLAIN) else strip(x, depth + 1) for x in v]
    out = {}
    for k, x in v.items():
        if hidden(k):
            continue
        if k == "flat" and isinstance(x, list):
            # the screen row is an array by position. A row of another length cannot be read by position, so it is withheld
            if len(x) != SCREEN_KEYS:
                out[k] = []
                continue
            x = list(x)
            for i in POSITIONS:
                x[i] = None
        out[k] = x if isinstance(x, PLAIN) else strip(x, depth + 1)
    return out


def strip_json(body: bytes) -> bytes:
    return orjson.dumps(strip(orjson.loads(body)))
