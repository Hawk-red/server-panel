// Страховка для простого пульта (frontend/src/features/simple-remote/layouts.ts): каждый id кнопки в раскладках —
// это id из словаря кнопок своего устройства здесь, на сервере (REMOTE_DEFAULTS). Опечатка в id (скажем, ch-up
// вместо p-up) иначе всплыла бы только на живом пульте серой кнопкой «команда не назначена».
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'

// словари кнопок тянут settings → БД: как и остальные тесты, работаем во временной папке, не в живой panel.db
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), 'sp-simple-remote-'))
const receiverRemote = await import('./receiverRemote.js')
const tvRemote = await import('./tvRemote.js')
const ugoosRemote = await import('./ugoosRemote.js')

const src = readFileSync(new URL('../../../frontend/src/features/simple-remote/layouts.ts', import.meta.url), 'utf8')
// tv('id' / av('id' / ug('id' — помощники раскладок; стрелки и OK задаются через arrows(fn, { up: 'id', … })
const ids = (fn: string) => {
  const direct = [...src.matchAll(new RegExp(`\\b${fn}\\('([^'$]+)'`, 'g'))].map((m) => m[1])
  const arrows = [...src.matchAll(new RegExp(`arrows\\(${fn}, \\{([^}]+)\\}`, 'g'))].flatMap((m) => [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]))
  return [...new Set([...direct, ...arrows])]
}

describe('раскладки простого пульта ссылаются на существующие кнопки', () => {
  for (const [fn, dict, name] of [
    ['tv', tvRemote.REMOTE_DEFAULTS, 'tvRemote'],
    ['av', receiverRemote.REMOTE_DEFAULTS, 'receiverRemote'],
    ['ug', ugoosRemote.REMOTE_DEFAULTS, 'ugoosRemote'],
  ] as const) {
    it(`${fn}(…) → ${name}.REMOTE_DEFAULTS, у каждой кнопки есть команда по умолчанию`, () => {
      const list = ids(fn)
      assert.ok(list.length > 0, 'раскладки не найдены — поменялся формат layouts.ts?')
      for (const id of list) {
        assert.ok(Object.hasOwn(dict, id), `${name}: нет кнопки «${id}»`)
        assert.ok(dict[id] !== null, `${name}: у кнопки «${id}» нет команды по умолчанию`)
      }
    })
  }
  it('цифры Samsung (num-0…9) — тоже кнопки tvRemote', () => {
    for (let n = 0; n <= 9; n++) assert.ok(Object.hasOwn(tvRemote.REMOTE_DEFAULTS, `num-${n}`))
  })
})
