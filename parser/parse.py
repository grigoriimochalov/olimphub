#!/usr/bin/env python3
"""Парсер данных о перечневых олимпиадах.

Читает список источников из parser/sources.yaml, скачивает страницы
и извлекает данные по CSS-селекторам. Найденные значения обновляют
поля соответствующих записей в data/olympiads.json (совпадение по имени).
Записи, которых на сайте не нашлось, остаются без изменений.

Запуск:
    python parser/parse.py            # обновить data/olympiads.json
    python parser/parse.py --dry-run  # только показать, что изменится
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

import requests
import yaml
from bs4 import BeautifulSoup

if sys.platform == "win32":
    sys.stdout.reconfigure(encoding="utf-8")

ROOT = Path(__file__).resolve().parent.parent
DATA_FILE = ROOT / "data" / "olympiads.json"
SOURCES_FILE = Path(__file__).resolve().parent / "sources.yaml"

HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/120.0 Safari/537.36 olimphub-parser/1.0"
    )
}

# Поля, которые парсеру разрешено перезаписывать у существующей записи.
UPDATABLE_FIELDS = ("level", "gradesLabel", "registration", "format", "website")


def normalize_name(name: str) -> str:
    """Приводит название олимпиады к виду, удобному для сравнения."""
    text = name.lower().replace("ё", "е")
    text = re.sub(r"olimpiada шkольников|олимпиада школьников", "", text)
    return re.sub(r"[^а-яa-z0-9]+", " ", text).strip()


def fetch(url: str) -> BeautifulSoup | None:
    try:
        response = requests.get(url, headers=HEADERS, timeout=30)
        response.raise_for_status()
    except requests.RequestException as exc:
        print(f"  ! не удалось загрузить {url}: {exc}")
        return None
    return BeautifulSoup(response.text, "html.parser")


def extract_field(item, rule):
    """Извлекает одно поле из HTML-элемента по правилу из sources.yaml."""
    node = item.select_one(rule["selector"]) if "selector" in rule else item
    if node is None:
        return None
    if "attr" in rule:
        value = node.get(rule["attr"])
    else:
        value = node.get_text(" ", strip=True)
    if value is None:
        return None
    if "regex" in rule:
        match = re.search(rule["regex"], str(value))
        if not match:
            return None
        value = match.group(1)
    return str(value).strip()


def parse_source(source: dict) -> list[dict]:
    print(f"Источник: {source['name']} ({source['url']})")
    soup = fetch(source["url"])
    if soup is None:
        return []

    items = soup.select(source["item_selector"])
    print(f"  найдено элементов: {len(items)}")

    results = []
    for item in items:
        entry = {}
        for field, rule in source.get("fields", {}).items():
            value = extract_field(item, rule)
            if value:
                if field == "level":
                    digits = re.sub(r"\D", "", value)
                    entry[field] = int(digits) if digits else None
                else:
                    entry[field] = value
        if entry.get("name"):
            results.append(entry)
    return results


def merge(existing: list[dict], parsed: list[dict]) -> tuple[list[dict], int]:
    """Обновляет существующие записи найденными значениями."""
    index = {normalize_name(o["name"]): o for o in existing}
    updated = 0
    for entry in parsed:
        key = normalize_name(entry.pop("name"))
        target = index.get(key)
        if target is None:
            # Точного совпадения нет — пробуем частичное (имя одной записи
            # содержится в другой).
            target = next(
                (o for k, o in index.items() if k and (k in key or key in k)),
                None,
            )
        if target is None:
            print(f"  ? не найдена в данных: «{key}»")
            continue
        for field in UPDATABLE_FIELDS:
            if entry.get(field) and entry[field] != target.get(field):
                print(f"  ~ {target['name']}: {field}: {target.get(field)!r} -> {entry[field]!r}")
                target[field] = entry[field]
                updated += 1
    return existing, updated


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dry-run", action="store_true", help="не записывать файл")
    args = parser.parse_args()

    data = json.loads(DATA_FILE.read_text(encoding="utf-8"))
    sources = yaml.safe_load(SOURCES_FILE.read_text(encoding="utf-8"))["sources"]

    parsed: list[dict] = []
    for source in sources:
        if source.get("enabled", True):
            parsed.extend(parse_source(source))

    if not parsed:
        print("Парсер ничего не извлёк — данные оставлены без изменений.")
        return 0

    olympiads, changed = merge(data["olympiads"], parsed)
    print(f"Обновлено полей: {changed}")

    if args.dry_run:
        print("Режим --dry-run: файл не изменён.")
        return 0

    data["olympiads"] = olympiads
    data["updated"] = datetime.now(timezone.utc).isoformat(timespec="seconds")
    DATA_FILE.write_text(
        json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    print(f"Записано в {DATA_FILE}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
