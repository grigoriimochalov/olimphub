#!/usr/bin/env python3
"""Добавляет структурированные даты этапов и регистрации в олимпиады."""

from __future__ import annotations

import argparse
import json
import re
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urljoin

import requests
from bs4 import BeautifulSoup

from parse import HEADERS

if sys.platform == "win32":
    sys.stdout.reconfigure(encoding="utf-8")

ROOT = Path(__file__).resolve().parent.parent
DATA_FILE = ROOT / "data" / "olympiads.json"
BASE_URL = "https://olimpiada.ru"

SOURCES = {
    "mosh": ["/activity/130"],
    "kurchatov": ["/activity/388", "/activity/389"],
    "lomonosov": ["/activity/146"],
    "nadezhda-energetiki": ["/activity/191"],
    "phystech": ["/activity/123"],
    "shag-v-budushchee": ["/activity/196"],
    "spbgu": ["/activity/233"],
    "rosatom": ["/activity/201"],
}

EXCLUDE = {
    "mosh": ("математический праздник", "московская математическая олимпиада"),
    "rosatom": ("kids",),
}

OFFICIAL_SCHEDULES = {
    "xix-yuzhno-rossijskaya-mezhregionalnaya-olimpiada-shkolnikov": [{
        "name": "Архитектура и искусство",
        "url": "https://aai.sfedu.ru/olympiad",
        "source": "Официальный сайт ЮФУ",
        "registration": [{"name": "Регистрация на муниципальный этап", "start": "2026-10-15", "end": "2026-12-06"}],
        "stages": [
            {"name": "Отборочный муниципальный этап", "start": "2026-10-15", "end": "2026-12-13"},
            {"name": "Отборочный региональный этап", "start": "2026-12-25", "end": "2027-01-25"},
            {"name": "Заключительный этап", "start": "2027-02-25", "end": "2027-02-28"},
        ],
    }],
    "ommo": [{
        "name": "Московская математическая олимпиада",
        "url": "https://olimpiada.ru/activity/1",
        "source": "Олимпиада.ру",
        "registration": [],
        "stages": [
            {"name": "Олимпиада для 8–10 классов и первый день для 11 класса", "start": "2027-03-14", "end": "2027-03-14"},
            {"name": "Второй день финала для 11 класса", "start": "2027-03-27", "end": "2027-03-27"},
        ],
    }],
    "pokori-vorobyovy-gory": [{
        "name": "Все профили",
        "url": "https://pvg.mk.ru/",
        "source": "Официальный сайт олимпиады",
        "registration": [],
        "stages": [{"name": "Отборочный этап", "start": "2026-12-15", "end": None}],
    }],
    "vysshaya-proba": [{
        "name": "Все профили, кроме отдельных календарных планов",
        "url": "https://olymp.hse.ru/mmo/",
        "source": "Официальный сайт НИУ ВШЭ",
        "registration": [{"name": "Регистрация на отборочный этап", "start": "2026-08-20", "end": "2026-09-22"}],
        "stages": [
            {"name": "Первый тур отборочного этапа", "start": "2026-09-25", "end": "2026-10-11"},
            {"name": "Второй тур отборочного этапа", "start": "2026-11-13", "end": "2026-11-22"},
            {"name": "Заключительный этап", "start": "2027-02-05", "end": "2027-02-15"},
        ],
    }],
    "vsoch": [
        {
            "name": profile,
            "url": "https://sesc.nsu.ru/olymp-vsesib/stages/",
            "source": "Официальный сайт Всесибирской олимпиады",
            "registration": [{"name": "Регистрация на заключительный этап", "start": "2027-02-01", "end": final_reg_end}],
            "stages": [
                {"name": "Отборочный этап", "start": qualifying, "end": qualifying},
                {"name": "Заключительный этап", "start": final, "end": final},
            ],
        }
        for profile, qualifying, final, final_reg_end in (
            ("Математика", "2026-10-18", "2027-02-14", "2027-02-12"),
            ("Биология", "2026-11-01", "2027-03-07", "2027-03-05"),
            ("Информатика", "2026-11-08", "2027-02-21", "2027-02-19"),
            ("Физика", "2026-11-15", "2027-03-14", "2027-03-12"),
            ("Химия", "2026-11-22", "2027-02-28", "2027-02-26"),
        )
    ],
}

NOTES = {
    "vsosh": {
        "scheduleNote": "Даты этапов зависят от региона и предмета",
        "registrationStatus": "school",
    },
    "mosh": {
        "scheduleNote": "Даты зависят от профиля",
        "registrationStatus": "varies",
    },
    "kurchatov": {
        "scheduleNote": "Организатор опубликует расписание позже",
        "registrationStatus": "pending",
        "registrationNote": "Регистрация откроется позже",
    },
    "rosatom": {"registrationStatus": "varies"},
    "ommo": {"registrationStatus": "varies"},
    "pokori-vorobyovy-gory": {
        "registrationStatus": "open",
        "registrationNote": "Регистрация на отборочный этап открыта",
    },
}


def clean(text: str) -> str:
    return re.sub(r"\s+", " ", text.replace("\xa0", " ")).strip()


def parse_event(node) -> dict | None:
    start = node.get("date")
    if not start:
        return None
    try:
        start_date = date.fromisoformat(start)
        length = max(1, int(node.get("length", 1)))
    except (ValueError, TypeError):
        return None
    label = node.select_one(".tl_cont_f font")
    if label:
        name = clean(label.get_text(" ", strip=True))
    else:
        full = node.select_one(".tl_cont_f")
        short = node.select_one(".tl_cont_s")
        name = clean(full.get_text(" ", strip=True) if full else "")
        if short:
            name = name.replace(clean(short.get_text(" ", strip=True)), "").strip()
    if not name:
        return None
    return {
        "name": name,
        "start": start_date.isoformat(),
        "end": (start_date + timedelta(days=length - 1)).isoformat(),
    }


def fetch_schedules(path: str) -> list[dict]:
    url = urljoin(BASE_URL, path)
    response = requests.get(url, headers=HEADERS, timeout=30)
    response.raise_for_status()
    soup = BeautifulSoup(response.text, "html.parser")
    schedules = []

    for block in soup.select(".olimpiada"):
        title_node = block.select_one(".o-info a[href*='/activity/'] .headline")
        if not title_node:
            continue
        link = title_node.find_parent("a")
        name = clean(title_node.get_text(" ", strip=True))
        events = [event for node in block.select(".tl_event") if (event := parse_event(node))]
        if not events:
            continue
        schedules.append({
            "name": name,
            "url": urljoin(BASE_URL, link.get("href", path)),
            "source": "Олимпиада.ру",
            "registration": [e for e in events if "регистрац" in e["name"].lower()],
            "stages": [e for e in events if "регистрац" not in e["name"].lower()],
        })

    if schedules:
        return schedules

    title = soup.select_one("h1")
    events = [event for node in soup.select(".tl_event") if (event := parse_event(node))]
    if not events:
        return []
    return [{
        "name": clean(title.get_text(" ", strip=True)) if title else "Основное расписание",
        "url": url,
        "source": "Олимпиада.ру",
        "registration": [e for e in events if "регистрац" in e["name"].lower()],
        "stages": [e for e in events if "регистрац" not in e["name"].lower()],
    }]


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    payload = json.loads(DATA_FILE.read_text(encoding="utf-8"))
    by_id = {item["id"]: item for item in payload["olympiads"]}

    for olympiad_id, item in by_id.items():
        if olympiad_id in OFFICIAL_SCHEDULES:
            item["schedules"] = OFFICIAL_SCHEDULES[olympiad_id]
        item.update(NOTES.get(olympiad_id, {}))

    for olympiad_id, paths in SOURCES.items():
        item = by_id.get(olympiad_id)
        if not item:
            continue
        try:
            schedules = []
            for path in paths:
                schedules.extend(fetch_schedules(path))
            schedules = [
                schedule for schedule in schedules
                if not any(word in schedule["name"].lower() for word in EXCLUDE.get(olympiad_id, ()))
            ]
            if schedules:
                item["schedules"] = schedules
            print(f"{olympiad_id}: {len(schedules)} расписаний")
        except requests.RequestException as error:
            print(f"{olympiad_id}: источник недоступен, сохранены прежние даты ({error})")

    payload["schedulesUpdated"] = datetime.now(timezone.utc).isoformat(timespec="seconds")
    if args.dry_run:
        print("Режим --dry-run: файл не изменён")
        return 0
    DATA_FILE.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return 0


if __name__ == "__main__":
    sys.exit(main())
