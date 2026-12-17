#!/usr/bin/env python3
"""Экспорт истории TOWER из КОПИИ базы Home Assistant в JSON для backend/src/scripts/tower-backfill.ts.

Только чтение: база открывается как file:...?mode=ro. Саму живую базу HA не открывать — сначала скопировать
(вместе с -wal), см. README рядом.

Источники:
  * temperature / humidity / eco2 — 5-минутная статистика HA (statistics_short_term, интеграция wellbeing);
  * pm1 / pm25 / pm10 / tvoc (electrolux), filter (wellbeing), power / speed (fan.tower_fan) — сырые состояния:
    ступенчатая функция, замер раз в минуту (как живой опрос панели), затем среднее/мин/макс за 5 минут.
unavailable / unknown — разрыв, точек нет.

  python3 ha-export.py /путь/к/копии/home-assistant_v2.db /путь/к/tower-backfill.json
"""
import json
import sqlite3
import sys
import time

BUCKET = 300  # секунды
STATS = {
    'sensor.wellbeing_tower_temp': 'temperature',
    'sensor.wellbeing_tower_humidity': 'humidity',
    'sensor.wellbeing_tower_eco2': 'eco2',
}
STATES = {
    'sensor.tower_pm1': 'pm1',
    'sensor.tower_pm2_5': 'pm25',
    'sensor.tower_pm10': 'pm10',
    'sensor.tower_volatile_organic_compounds_parts': 'tvoc',
    'sensor.wellbeing_tower_filterlife': 'filter',
}
FAN = 'fan.tower_fan'
STEPS = 9


def r1(v):
    return round(v * 10) / 10


def buckets_from_steps(steps, end_ts):
    """steps: [(ts, value|None)] по возрастанию → {bucket_ts: [samples]} с замером раз в минуту"""
    out = {}
    for i, (ts, v) in enumerate(steps):
        nxt = steps[i + 1][0] if i + 1 < len(steps) else end_ts
        if v is None:
            continue
        m = -(-int(ts) // 60) * 60  # первая целая минута не раньше ts
        while m < nxt:
            out.setdefault(m // BUCKET * BUCKET, []).append(v)
            m += 60
    return out


def num(state):
    try:
        v = float(state)
    except (TypeError, ValueError):
        return None
    return v if v == v and abs(v) != float('inf') else None


def main(db_path, out_path):
    c = sqlite3.connect(f'file:{db_path}?mode=ro', uri=True)
    end_ts = c.execute('SELECT MAX(last_updated_ts) FROM states').fetchone()[0] or time.time()
    rows = []

    for entity, metric in STATS.items():
        for start, mean, mn, mx in c.execute(
            '''SELECT s.start_ts, s.mean, s.min, s.max FROM statistics_short_term s
               JOIN statistics_meta m ON m.id = s.metadata_id WHERE m.statistic_id = ? ORDER BY s.start_ts''', (entity,)):
            if mean is None:
                continue
            rows.append({'metric': metric, 'ts': int(start) * 1000, 'avg': r1(mean), 'min': r1(mn if mn is not None else mean), 'max': r1(mx if mx is not None else mean)})

    def states_of(entity, with_attrs=False):
        return c.execute(
            f'''SELECT s.last_updated_ts, s.state{', a.shared_attrs' if with_attrs else ''} FROM states s
                JOIN states_meta m ON m.metadata_id = s.metadata_id
                {'LEFT JOIN state_attributes a ON a.attributes_id = s.attributes_id' if with_attrs else ''}
                WHERE m.entity_id = ? ORDER BY s.last_updated_ts''', (entity,)).fetchall()

    def push(metric, steps):
        for b, vals in sorted(buckets_from_steps(steps, end_ts).items()):
            rows.append({'metric': metric, 'ts': b * 1000, 'avg': r1(sum(vals) / len(vals)), 'min': r1(min(vals)), 'max': r1(max(vals))})

    for entity, metric in STATES.items():
        push(metric, [(ts, num(st)) for ts, st in states_of(entity)])

    power, speed = [], []
    for ts, st, attrs in states_of(FAN, True):
        if st not in ('on', 'off'):
            power.append((ts, None))
            speed.append((ts, None))
            continue
        power.append((ts, 1.0 if st == 'on' else 0.0))
        p = None
        try:
            p = float(json.loads(attrs or '{}').get('percentage'))
        except (TypeError, ValueError):
            pass
        speed.append((ts, float(max(1, min(STEPS, round(p / 100 * STEPS)))) if st == 'on' and p is not None else None))
    push('power', power)
    push('speed', speed)

    with open(out_path, 'w') as f:
        json.dump(rows, f)
    by = {}
    for r in rows:
        by.setdefault(r['metric'], []).append(r['ts'])
    for m, ts in sorted(by.items()):
        print(f'{m:12} {len(ts):6}  {time.strftime("%F %H:%M", time.localtime(min(ts) / 1000))} … {time.strftime("%F %H:%M", time.localtime(max(ts) / 1000))}')
    print(f'всего строк: {len(rows)} → {out_path}')


if __name__ == '__main__':
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])
