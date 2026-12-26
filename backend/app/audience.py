"""GLOCOM / LOCOM is for in-house members only. Same rule as engine/audienceFilter.js, applied to the data route."""
import json
import re
from pathlib import Path
from typing import Any

KEY = re.compile(r"glocom|locom|rankjump|^band(code|move)?$|^prev(code|label)$", re.I)
WORD = re.compile(r"\b(GLOCOM|LOCOM)\b", re.I)
_LISTS = json.loads((Path(__file__).parent / "glocom_positions.json").read_text())
SCREEN_KEYS: int = _LISTS["screenKeys"]
POSITIONS: list[int] = _LISTS["glocomPositions"]


def names_glocom(text: str) -> bool:
    return bool(re.search(r"glocom|locom|rankjump", text, re.I))


def strip(v: Any, depth: int = 0) -> Any:
    if depth > 40 or v is None or isinstance(v, (int, float, bool)):
        return v
    if isinstance(v, str):
        return "" if WORD.search(v) else v
    if isinstance(v, list):
        return [strip(x, depth + 1) for x in v]
    out = {}
    for k, x in v.items():
        if KEY.search(k):
            continue
        if k == "flat" and isinstance(x, list):
            # the screen row is an array by position. A row of another length cannot be read by position, so it is withheld
            if len(x) != SCREEN_KEYS:
                out[k] = []
                continue
            x = list(x)
            for i in POSITIONS:
                x[i] = None
        out[k] = strip(x, depth + 1)
    return out


def strip_json(body: bytes) -> bytes:
    return json.dumps(strip(json.loads(body)), separators=(",", ":"), ensure_ascii=False).encode()
