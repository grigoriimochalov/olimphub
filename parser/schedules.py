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

# Идентификаторы активностей olimpiada.ru, чьи расписания на 2026/27
# публикуются только в каталоге (на страницах /activity/{id} таймлайна нет).
OLIMPIADA_RU_ACTIVITIES = {
    "xix-yuzhno-rossijskaya-mezhregionalnaya-olimpiada-shkolnikov": ["177"],
    "vserossijskaya-olimpiada-po-agrogenetike-innagrika": ["5854"],
    "vserossijskaya-olimpiada-po-iskusstvennomu-intellektu-s-vozm": ["5825"],
    "vserossijskaya-olimpiada-shkolnikov-yuridicheskie-vysoty": ["5864"],
    "gercenovskaya-olimpiada-shkolnikov": ["5028", "5029", "5215", "5217", "5601"],
    "internet-olimpiada-shkolnikov-po-fizike": ["57"],
    "mezhdunarodnaya-olimpiada-innopolisa": ["5283", "5367", "5698"],
    "moskovskaya-otkrytaya-olimpiada-shkolnikov-po-geologii": ["58"],
    "obscherossijskaya-olimpiada-shkolnikov-osnovy-pravoslavnoj-k": ["194"],
    "ommo": ["1"],
    "olimpiada-mgimo-mid-rossii-dlya-shkolnikov": ["5005"],
    "olimpiada-rggu-dlya-shkolnikov": ["391", "392", "393"],
    "olimpiada-shkolnikov-granit-nauki": ["5477", "5480", "5481"],
    "olimpiada-shkolnikov-po-informatike-i-programmirovaniyu": ["4337"],
    "olimpiada-shkolnikov-po-programmirovaniyu-tehnokubok": ["5371"],
    "olimpiada-shkolnikov-rossijskoj-akademii-narodnogo-hozyajstv": ["5008", "5009", "5412"],
    "otraslevaya-olimpiada-shkolnikov-gazprom": ["5516"],
    "sankt-peterburgskaya-olimpiada-shkolnikov": ["241", "246", "247"],
    "severo-vostochnaya-olimpiada-shkolnikov": ["5118", "5312", "5453"],
    "televizionnaya-gumanitarnaya-olimpiada-shkolnikov-umnicy-i-u": ["206"],
    "universitetskaya-olimpiada-shkolnikov-belchonok": ["396", "398", "5159"],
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
        "registration": [{"name": "Регистрация на отборочный этап", "start": "2026-12-15", "end": "2027-01-15"}],
        "stages": [{"name": "Отборочный этап", "start": "2026-12-15", "end": "2027-01-15"}],
    }],
    "kurchatov": [{
        "name": "Физика и математика",
        "url": "https://olimpiadakurchatov.ru/tpost/oyj1dpvdt1-dostupna-registratsiya-na-otborochnii-et",
        "source": "Официальный сайт олимпиады «Курчатов»",
        "registration": [{"name": "Регистрация на отборочный этап (платформа «Сириус»)", "start": "2026-12-11", "end": None}],
        "stages": [
            {"name": "Отборочный этап", "start": "2027-01-09", "end": "2027-01-16"},
            {"name": "Заключительный этап по физике", "start": "2027-03-13", "end": "2027-03-13"},
            {"name": "Заключительный этап по математике", "start": "2027-03-14", "end": "2027-03-14"},
        ],
    }],
    "rosatom": [{
        "name": "Физика и математика",
        "url": "https://olymp.mephi.ru/rosatom/stages/qualification",
        "source": "Официальный сайт олимпиады «Росатом» (НИЯУ МИФИ)",
        "registration": [
            {"name": "Регистрация и участие в дистанционном отборочном туре", "start": "2026-12-10", "end": "2026-12-25"},
        ],
        "stages": [
            {"name": "Очный отборочный тур по физике в Москве", "start": "2026-09-27", "end": "2026-09-27"},
            {"name": "Очные отборочные туры по физике и математике в регионах", "start": "2026-11-28", "end": "2026-11-29"},
            {"name": "Дистанционный отборочный тур", "start": "2026-12-10", "end": "2026-12-25"},
            {"name": "Заключительный этап", "start": "2027-02-06", "end": "2027-02-07"},
        ],
    }],
    "vserossijskaya-mezhdisciplinarnaya-olimpiada-shkolnikov-8-11": [{
        "name": "Старший трек (8–11 классы)",
        "url": "https://ntcontest.ru/participants/schedule/",
        "source": "Официальный сайт НТО",
        "registration": [
            {"name": "Регистрация старшего трека", "start": "2026-08-26", "end": "2026-11-03"},
            {"name": "Регистрация юниоров (5–7 классы)", "start": "2026-08-26", "end": "2026-11-10"},
        ],
        "stages": [
            {"name": "Этап I — индивидуальный", "start": "2026-09-17", "end": "2026-11-03"},
            {"name": "Этап II — командный", "start": "2026-11-10", "end": "2026-12-07"},
            {"name": "Заключительный этап (финалы профилей)", "start": "2027-02-08", "end": "2027-04-17"},
        ],
    }],
    "vserossijskaya-tolstovskaya-olimpiada": [{
        "name": "Все профили",
        "url": "https://olymp.tsput.ru/",
        "source": "Официальный сайт Толстовской олимпиады",
        "registration": [{"name": "Регистрация участников", "start": "2026-12-01", "end": "2027-01-26"}],
        "stages": [
            {"name": "Отборочный этап", "start": "2026-12-01", "end": "2027-01-26"},
            {"name": "Заключительный этап: литература", "start": "2027-01-31", "end": "2027-01-31"},
            {"name": "Заключительный этап: обществознание, биология", "start": "2027-02-14", "end": "2027-02-14"},
            {"name": "Заключительный этап: право", "start": "2027-02-21", "end": "2027-02-21"},
        ],
    }],
    "mnogopredmetnaya-olimpiada-yunye-talanty": [
        {
            "name": "География",
            "url": "https://psu.ru/for-applicants/olymp/",
            "source": "Официальный сайт ПГНИУ",
            "registration": [{"name": "Регистрация участников", "start": "2026-12-01", "end": "2027-02-02"}],
            "stages": [
                {"name": "Отборочный этап", "start": "2027-01-30", "end": "2027-02-02"},
                {"name": "Заключительный этап", "start": "2027-03-19", "end": "2027-03-20"},
            ],
        },
        {
            "name": "Геология",
            "url": "https://psu.ru/for-applicants/olymp/",
            "source": "Официальный сайт ПГНИУ",
            "registration": [{"name": "Регистрация участников", "start": "2026-12-01", "end": "2027-01-24"}],
            "stages": [{"name": "Отборочный этап", "start": "2027-01-21", "end": "2027-01-24"}],
        },
        {
            "name": "Химия",
            "url": "https://psu.ru/for-applicants/olymp/",
            "source": "Официальный сайт ПГНИУ",
            "registration": [{"name": "Регистрация участников", "start": "2026-11-10", "end": "2026-12-04"}],
            "stages": [],
        },
    ],
    "olimpiada-shkolnikov-granit-nauki": [{
        "name": "Все профили",
        "url": "http://ogn.spmi.ru/",
        "source": "Официальный сайт олимпиады «Гранит науки» (СПбПУ)",
        "registration": [{"name": "Регистрация на отборочный тур", "start": "2026-10-05", "end": "2027-01-13"}],
        "stages": [{"name": "Отборочный тур", "start": "2026-10-05", "end": "2027-01-13"}],
    }],
    "otkrytaya-himicheskaya-olimpiada": [{
        "name": "Все профили",
        "url": "https://misis.ru/applicants/school-leavers/competitions/oho/",
        "source": "Официальный сайт Университета МИСИС",
        "registration": [{"name": "Регистрация и выполнение заданий онлайн-этапа", "start": "2026-10-22", "end": "2027-01-22"}],
        "stages": [
            {"name": "Онлайн-этап", "start": "2026-10-22", "end": "2027-01-22"},
            {"name": "Заключительный этап", "start": "2027-02-07", "end": "2027-02-07"},
        ],
    }],
    "mnogoprofilnaya-inzhenernaya-olimpiada-zvezda": [{
        "name": "Профили перечня РСОШ",
        "url": "https://zv.susu.ru/index.php/mnogoprofilnaya-inzhenernaya-olimpiada-zvezda/otborochnyj-etap",
        "source": "Официальный сайт МИО «Звезда» (ЮУрГУ)",
        "registration": [{"name": "Участие в интернет-туре (регистрация в личном кабинете)", "start": "2026-11-09", "end": "2026-12-20"}],
        "stages": [
            {"name": "Очный отборочный этап", "start": "2026-10-26", "end": "2026-12-20"},
            {"name": "Интернет-тур отборочного этапа", "start": "2026-11-09", "end": "2026-12-20"},
        ],
    }],
    "vysshaya-proba": [{
        "name": "Все профили, кроме отдельных календарных планов",
        "url": "https://olymp.hse.ru/mmo/",
        "source": "Официальный сайт НИУ ВШЭ",
        "registration": [
            {"name": "Регистрация на отборочный этап", "start": "2026-08-20", "end": "2026-09-22"},
            {"name": "Регистрация на профиль «Анализ данных» (продлена)", "start": "2026-08-20", "end": "2026-11-02"},
        ],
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
    "turnir-imeni-m-v-lomonosova": {
        "registrationStatus": "pending",
        "registrationNote": "Регистрация на осенний тур закрылась 4 октября; на следующий тур откроется позже",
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


def dedupe_events(events: list[dict]) -> list[dict]:
    seen = set()
    result = []
    for event in events:
        key = (event["name"], event["start"], event["end"])
        if key not in seen:
            seen.add(key)
            result.append(event)
    return result


def split_events(events: list[dict]) -> tuple[list[dict], list[dict]]:
    unique = dedupe_events(events)
    registration = [e for e in unique if "регистрац" in e["name"].lower()]
    stages = [e for e in unique if "регистрац" not in e["name"].lower()]
    return registration, stages


def parse_schedule_blocks(soup: BeautifulSoup, fallback_url: str) -> list[dict]:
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
        registration, stages = split_events(events)
        schedules.append({
            "name": name,
            "url": urljoin(BASE_URL, link.get("href", fallback_url)),
            "source": "Олимпиада.ру",
            "registration": registration,
            "stages": stages,
        })
    return schedules


def fetch_schedules(path: str) -> list[dict]:
    url = urljoin(BASE_URL, path)
    response = requests.get(url, headers=HEADERS, timeout=30)
    response.raise_for_status()
    soup = BeautifulSoup(response.text, "html.parser")
    schedules = parse_schedule_blocks(soup, path)
    if schedules:
        return schedules

    title = soup.select_one("h1")
    events = [event for node in soup.select(".tl_event") if (event := parse_event(node))]
    if not events:
        return []
    registration, stages = split_events(events)
    return [{
        "name": clean(title.get_text(" ", strip=True)) if title else "Основное расписание",
        "url": url,
        "source": "Олимпиада.ру",
        "registration": registration,
        "stages": stages,
    }]


def fetch_catalog_schedules() -> dict[str, list[dict]]:
    """Собирает расписания перечневых олимпиад из каталога olimpiada.ru."""
    by_activity: dict[str, list[dict]] = {}
    cnow = 0
    for _ in range(15):
        url = f"{BASE_URL}/include/activity/megalist.php?perechen=on&cnow={cnow}"
        response = requests.get(url, headers=HEADERS, timeout=30)
        response.raise_for_status()
        if response.text.strip() == "stop":
            break
        soup = BeautifulSoup(response.text, "html.parser")
        blocks = soup.select(".olimpiada")
        if not blocks:
            break
        cnow += len(blocks)
        for schedule in parse_schedule_blocks(soup, "/activities"):
            activity_id = schedule["url"].rstrip("/").rsplit("/", 1)[-1]
            merge_schedules(by_activity.setdefault(activity_id, []), [schedule])
    return by_activity


def merge_schedules(base: list[dict], extra: list[dict]) -> list[dict]:
    """Объединяет расписания по названию профиля, убирая повторы событий."""
    index = {schedule["name"].lower(): schedule for schedule in base}
    for schedule in extra:
        key = schedule["name"].lower()
        target = index.get(key)
        if target is None:
            base.append(schedule)
            index[key] = schedule
            continue
        target["registration"] = dedupe_events(target["registration"] + schedule["registration"])
        target["stages"] = dedupe_events(target["stages"] + schedule["stages"])
    return base


def filter_excluded(olympiad_id: str, schedules: list[dict]) -> list[dict]:
    excluded = EXCLUDE.get(olympiad_id, ())
    return [s for s in schedules if not any(word in s["name"].lower() for word in excluded)]


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    payload = json.loads(DATA_FILE.read_text(encoding="utf-8"))
    by_id = {item["id"]: item for item in payload["olympiads"]}

    for olympiad_id, item in by_id.items():
        if olympiad_id in OFFICIAL_SCHEDULES:
            item["schedules"] = json.loads(json.dumps(OFFICIAL_SCHEDULES[olympiad_id], ensure_ascii=False))
        item.update(NOTES.get(olympiad_id, {}))

    try:
        catalog = fetch_catalog_schedules()
        print(f"Каталог Олимпиада.ру: {len(catalog)} активностей")
    except requests.RequestException as error:
        catalog = {}
        print(f"Каталог Олимпиада.ру недоступен ({error})")

    activity_to_olympiad = {
        activity_id: olympiad_id
        for olympiad_id, activity_ids in OLIMPIADA_RU_ACTIVITIES.items()
        for activity_id in activity_ids
    }
    catalog_by_olympiad: dict[str, list[dict]] = {}
    for activity_id, schedules in catalog.items():
        olympiad_id = activity_to_olympiad.get(activity_id)
        if olympiad_id:
            merge_schedules(catalog_by_olympiad.setdefault(olympiad_id, []), schedules)

    targets = set(SOURCES) | set(catalog_by_olympiad)
    for olympiad_id in sorted(targets):
        item = by_id.get(olympiad_id)
        if not item:
            continue
        try:
            fetched = list(catalog_by_olympiad.get(olympiad_id, []))
            for path in SOURCES.get(olympiad_id, []):
                merge_schedules(fetched, fetch_schedules(path))
            fetched = filter_excluded(olympiad_id, fetched)
            if fetched:
                if olympiad_id in OFFICIAL_SCHEDULES:
                    merge_schedules(item["schedules"], fetched)
                else:
                    item["schedules"] = fetched
            regs = sum(len(s["registration"]) for s in item.get("schedules", []))
            print(f"{olympiad_id}: {len(fetched)} расписаний, сроков регистрации: {regs}")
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
