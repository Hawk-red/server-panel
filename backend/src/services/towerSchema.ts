// История показаний очистителя TOWER (вкладка «TOWER»): своя, в panel.db, потому что HA держит 5-минутную
// статистику только 10 дней, а у сенсоров интеграции electrolux (PM, TVOC) её нет вовсе.
// Схема как у deye-monitor: сырые точки (опрос раз в минуту) — 48 ч, средние/мин/макс за 5 минут — 90 дней.
// Ретеншн — в services/towerHistory.ts (pruneTowerHistory), раз в час.
export const TOWER_HISTORY_DDL = `
  CREATE TABLE tower_raw (
    metric TEXT NOT NULL,
    ts     INTEGER NOT NULL,
    value  REAL NOT NULL,
    PRIMARY KEY (metric, ts)
  ) WITHOUT ROWID;
  CREATE TABLE tower_5m (
    metric TEXT NOT NULL,
    ts     INTEGER NOT NULL,   -- начало 5-минутного интервала, мс
    avg    REAL NOT NULL,
    min    REAL NOT NULL,
    max    REAL NOT NULL,
    n      INTEGER NOT NULL,   -- сколько сырых точек в интервале (0 — подтянуто из истории HA)
    PRIMARY KEY (metric, ts)
  ) WITHOUT ROWID;
`
