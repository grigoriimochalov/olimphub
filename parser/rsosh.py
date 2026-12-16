#!/usr/bin/env python3
"""Загружает официальный перечень олимпиад школьников с rsr-olymp.ru
и формирует data/olympiads.json.

Перечень на сайте РСОШ — это таблица: название олимпиады, профили,
предметы и уровень по каждому профилю. Строки одной олимпиады объединены
rowspan'ом, поэтому строки-продолжения не содержат названия.

Поля, заполненные вручную (организатор, сайт, описание, этапы и льготы),
сохраняются: записи сопоставляются по названию с предыдущей версией
data/olympiads.json.

Запуск:
    python parser/rsosh.py            # обновить data/olympiads.json
    python parser/rsosh.py --dry-run  # только показать результат
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

import requests
from bs4 import BeautifulSoup

sys.path.insert(0, str(Path(__file__).resolve().parent))
from parse import HEADERS, normalize_name  # noqa: E402

if sys.platform == "win32":
    sys.stdout.reconfigure(encoding="utf-8")

ROOT = Path(__file__).resolve().parent.parent
DATA_FILE = ROOT / "data" / "olympiads.json"
LIST_URL = "https://rsr-olymp.ru/"

# Поля, которые переносятся из старой версии файла, если название совпало.
CURATED_FIELDS = (
    "organizer", "website", "description", "registration",
    "stages", "benefits", "format", "grades", "gradesLabel",
    "schedules", "scheduleNote", "registrationStatus", "registrationNote",
)

# Точные соответствия для записей, чьи названия в перечне отличаются
# от привычных коротких (нормализованный фрагмент нового названия).
ALIASES = {
    "spbgu": "санкт петербургского государственного",
    "mosh": "московская",
    "kurchatov": "курчатов",
    "phystech": "физтех",
    "rosatom": "росатом",
}

TRANSLIT = {
    "а": "a", "б": "b", "в": "v", "г": "g", "д": "d", "е": "e", "ё": "e",
    "ж": "zh", "з": "z", "и": "i", "й": "j", "к": "k", "л": "l", "м": "m",
    "н": "n", "о": "o", "п": "p", "р": "r", "с": "s", "т": "t", "у": "u",
    "ф": "f", "х": "h", "ц": "c", "ч": "ch", "ш": "sh", "щ": "sch",
    "ъ": "", "ы": "y", "ь": "", "э": "e", "ю": "yu", "я": "ya",
}


def slugify(name: str) -> str:
    text = "".join(TRANSLIT.get(c, c) for c in name.lower())
    return re.sub(r"[^a-z0-9]+", "-", text).strip("-")[:60]


def fetch_table() -> list[dict]:
    """Скачивает страницу перечня и разбирает таблицу."""
    response = requests.get(LIST_URL, headers=HEADERS, timeout=30)
    response.raise_for_status()
    soup = BeautifulSoup(response.text, "html.parser")

    tables = soup.select("table")
    if not tables:
        raise RuntimeError(f"На {LIST_URL} не найдена таблица перечня")
    # На странице есть служебные таблицы (меню) — перечень в самой большой.
    table = max(tables, key=lambda t: len(t.select("tr")))

    olympiads: list[dict] = []
    current: dict | None = None
    for row in table.select("tr"):
        cells = [c.get_text(" ", strip=True) for c in row.select("td")]
        if not cells:
            continue
        if len(cells) >= 5 and cells[0].strip().isdigit():
            link = row.select_one("td:nth-of-type(2) a[href]")
            website = link["href"].strip() if link else None
            current = {"name": cells[1].strip(), "website": website, "profiles": []}
            olympiads.append(current)
            profile, subjects, level = cells[2], cells[3], cells[4]
        elif len(cells) == 3 and current is not None:
            profile, subjects, level = cells
        else:
            continue
        digits = re.sub(r"\D", "", level)
        current["profiles"].append(
            {
                "profile": profile.strip(),
                "subjects": subjects.strip(),
                "level": int(digits) if digits else None,
            }
        )
    return olympiads


def merge_duplicates(olympiads: list[dict]) -> list[dict]:
    """Объединяет строки-дубликаты одной олимпиады (в перечне они
    встречаются, когда уровни указаны в разных частях таблицы)."""
    merged: dict[str, dict] = {}
    for item in olympiads:
        key = normalize_name(item["name"])
        if key in merged:
            if not merged[key].get("website") and item.get("website"):
                merged[key]["website"] = item["website"]
            existing_profiles = {
                (p["profile"], p["level"]) for p in merged[key]["profiles"]
            }
            for profile in item["profiles"]:
                if (profile["profile"], profile["level"]) not in existing_profiles:
                    merged[key]["profiles"].append(profile)
        else:
            merged[key] = item
    return list(merged.values())


def find_match(key: str, by_key: dict, alias: str | None) -> dict | None:
    """Ищет запись перечня, соответствующую старой записи."""
    if key in by_key:
        return by_key[key]
    # Частичное совпадение — только если короткий вариант достаточно
    # специфичен (два и более слов), иначе «всероссийская» совпала бы
    # с любой всероссийской олимпиадой.
    for other_key, item in by_key.items():
        shorter, longer = sorted((key, other_key), key=len)
        if len(shorter.split()) >= 2 and shorter in longer:
            return item
    if alias:
        for other_key, item in by_key.items():
            if alias == other_key or alias in other_key:
                return item
    return None


def merge_curated(olympiads: list[dict], previous: list[dict]) -> list[dict]:
    """Переносит вручную заполненные поля из предыдущей версии данных
    и сохраняет записи, которых нет в перечне (например, ВсОШ)."""
    by_key = {normalize_name(o["name"]): o for o in olympiads}
    for old in previous:
        key = normalize_name(old["name"])
        target = find_match(key, by_key, ALIASES.get(old.get("id")))
        if target is None:
            # Олимпиады нет в перечне (ВсОШ) — сохраняем как есть,
            # превращая предметы в профили без уровня.
            old["profiles"] = [
                {"profile": s, "subjects": "", "level": None}
                for s in old.get("subjects", [])
            ]
            old.pop("subjects", None)
            olympiads.insert(0, old)
            continue
        target["id"] = old.get("id", target.get("id"))
        official_website = target.get("website")
        for field in CURATED_FIELDS:
            if old.get(field):
                target[field] = old[field]
        if official_website:
            target["website"] = official_website
    return olympiads


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dry-run", action="store_true", help="не записывать файл")
    args = parser.parse_args()

    print(f"Загружаю перечень с {LIST_URL}")
    olympiads = merge_duplicates(fetch_table())
    print(f"Олимпиад в перечне: {len(olympiads)}")

    previous = []
    if DATA_FILE.exists():
        previous = json.loads(DATA_FILE.read_text(encoding="utf-8"))["olympiads"]
    olympiads = merge_curated(olympiads, previous)

    for item in olympiads:
        item.setdefault("id", slugify(item["name"]))
        levels = [p["level"] for p in item["profiles"] if p["level"]]
        if levels:
            item["level"] = min(levels)

    data = {
        "updated": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "listTitle": "Перечень олимпиад школьников РСОШ на 2026/27 учебный год",
        "listSource": LIST_URL,
        "olympiads": olympiads,
    }

    if args.dry_run:
        print(json.dumps(data, ensure_ascii=False, indent=2)[:2000])
        print("...\nРежим --dry-run: файл не изменён.")
        return 0

    DATA_FILE.write_text(
        json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    print(f"Записано {len(olympiads)} олимпиад в {DATA_FILE}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
