// Разовая подкачка истории TOWER из Home Assistant в panel.db (таблица tower_5m), чтобы график «30 д»
// не начинался с нуля. Файл готовится отдельно, только чтением копии базы HA (deploy/tower/ha-export.py):
//   [{ "metric": "pm25", "ts": 1765000000000, "avg": 5, "min": 4, "max": 6 }, ...]
// Пишет только туда, где своих 5-минутных данных ещё нет (INSERT OR IGNORE): живой опрос важнее.
// Запуск (папка data/ принадлежит panel):
//   sudo -u panel node /opt/server-panel/backend/dist/scripts/tower-backfill.js /путь/к/tower-backfill.json
import { readFileSync } from 'node:fs'
import { db } from '../db.js'
import { importTowerBackfill } from '../services/towerHistory.js'

const file = process.argv[2]
if (!file) {
  console.error('Укажите путь к JSON с точками')
  process.exit(2)
}
const rows = JSON.parse(readFileSync(file, 'utf8')) as unknown
if (!Array.isArray(rows)) {
  console.error('Ожидался массив точек')
  process.exit(2)
}
const added = importTowerBackfill(rows as Parameters<typeof importTowerBackfill>[0])
const stats = db.prepare('SELECT metric, COUNT(*) AS n, MIN(ts) AS first FROM tower_5m GROUP BY metric ORDER BY metric').all() as { metric: string; n: number; first: number }[]
console.log(`Добавлено строк: ${added} из ${rows.length}`)
for (const s of stats) console.log(`${s.metric.padEnd(12)} ${String(s.n).padStart(6)} с ${new Date(s.first).toISOString()}`)
db.close()
