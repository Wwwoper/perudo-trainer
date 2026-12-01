// make_profile.test.js — тестовый профиль из tools/make_profile.py укладывается в схему приложения и не устаревает.
import { describe, it } from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { parseBackup, BACKUP_KEYS } from '../src/backup.js';
import { MAX_GAMES, MAX_QUEUE, MAX_KEYS, MAX_COUNT, QUEUE_MODES } from '../src/data_schema.js';
import { MAX_MOMENTS } from '../src/moments.js';
import { MAX_ROUNDS, MAX_ROUND_BIDS } from '../src/rounds.js';
import { decisionTags, ENDGAME_TOTAL } from '../src/moments.js';
import { MODES } from '../src/ui/modes.js';

const ROOT = new URL('..', import.meta.url);
const text = readFileSync(new URL('../tools/profiles/perudo-backup-max.json', import.meta.url), 'utf8');
const raw = JSON.parse(text);
const parsed = parseBackup(text);

describe('тестовый профиль «max»', () => {
  it('пределы в генераторе совпадают с кодом приложения', () => {
    const py = execFileSync('python3', ['-I', '-c',
      'import sys,json;sys.path.insert(0,"tools");import make_profile as m;print(json.dumps(m.LIMITS))'],
    { cwd: ROOT, encoding: 'utf8' });
    assert.deepEqual(JSON.parse(py), {
      MAX_GAMES, MAX_MOMENTS, MAX_ROUNDS, MAX_QUEUE, MAX_KEYS, MAX_ROUND_BIDS, MAX_COUNT,
    });
  });

  it('проходит parseBackup без отброшенных записей и пропущенных разделов', () => {
    assert.equal(parsed.ok, true);
    assert.equal(parsed.dropped, 0);
    assert.deepEqual(parsed.skipped, []);
  });

  it('проверка ничего не меняет: файл уже в том виде, который хранит приложение', () => {
    assert.deepEqual(parsed.data, raw.data);
  });

  it('есть все разделы копии, кроме служебных, которые приложение не читает', () => {
    const opaque = ['perudo.tutorialProgress', 'perudo.characters', 'perudo.characterMemories'];
    assert.deepEqual(BACKUP_KEYS.filter((k) => !(k in raw.data)).sort(), opaque.sort());
  });

  it('списки и таблицы доведены до предела', () => {
    const d = raw.data;
    assert.equal(d['perudo.games'].length, MAX_GAMES);
    assert.equal(d['perudo.reviews'].length, MAX_MOMENTS);
    assert.equal(d['perudo.rounds'].length, MAX_ROUNDS);
    assert.equal(d['perudo.trainingQueue'].length, MAX_QUEUE);
    assert.equal(Object.keys(d['perudo.userProfile'].byMode).length, MAX_KEYS);
    assert.equal(Object.keys(d['perudo.userProfile'].byTag).length, MAX_KEYS);
    assert.equal(Math.max(...d['perudo.rounds'].map((r) => r.bids.length)), MAX_ROUND_BIDS);
    assert.ok(Object.keys(d['perudo.userProfile'].byMode).some((k) => k.length === 64), 'есть ключ предельной длины');
  });

  it('разные виды записей представлены', () => {
    const d = raw.data;
    assert.deepEqual([...new Set(d['perudo.reviews'].map((m) => m.kind))].sort(), ['calza', 'dudo', 'raise']);
    assert.deepEqual([...new Set(d['perudo.rounds'].map((r) => r.end.kind))].sort(), ['calza', 'dudo']);
    assert.deepEqual([...new Set(d['perudo.trainingQueue'].map((q) => q.mode))].sort(),
      ['big', 'classic', 'endgame', 'ladder', 'nowild', 'solo']);
  });

  it('правила режимов в генераторе совпадают с MODES из приложения', () => {
    const py = execFileSync('python3', ['-I', '-c',
      'import sys,json;sys.path.insert(0,"tools");import make_profile as m;print(json.dumps(m.MODE_RULES))'],
    { cwd: ROOT, encoding: 'utf8' });
    const rules = JSON.parse(py);
    for (const [mode, r] of Object.entries(rules)) {
      assert.deepEqual(r.n, MODES[mode].n, `n у режима ${mode}`);
    }
    assert.deepEqual(Object.keys(rules).sort(), [...QUEUE_MODES].sort());
  });

  it('очередь повторов: число кубиков и рука соответствуют режиму', () => {
    for (const q of raw.data['perudo.trainingQueue']) {
      const [lo, hi] = MODES[q.mode].n;
      assert.ok(q.n >= lo && q.n <= hi, `${q.mode}: на столе ${q.n}, должно быть ${lo}–${hi}`);
      assert.ok(q.h.length >= 1 && q.h.length <= q.n, `${q.mode}: рука ${q.h.length} из ${q.n}`);
      assert.ok(q.q <= q.n, `${q.mode}: ставка ${q.q} больше числа кубиков ${q.n}`);
      if (q.mode === 'ladder') assert.equal(q.h.length + q.ks.reduce((a, b) => a + b, 0), q.n);
      if (q.mode === 'endgame') assert.ok(q.n <= ENDGAME_TOTAL);
    }
  });

  it('моменты: кубиков на столе столько, сколько в контексте, а метки такие, как посчитает приложение', () => {
    const moments = raw.data['perudo.reviews'];
    for (const m of moments) {
      assert.equal(m.n, m.ctx.dice.reduce((a, b) => a + b, 0), `${m.id}: n и сумма кубиков`);
      assert.equal(m.h.length, m.myDice, `${m.id}: рука и myDice`);
      assert.equal(m.ctx.dice[m.ctx.me], m.myDice, `${m.id}: кубики игрока в контексте`);
      const face = m.kind === 'raise' ? m.played.f : m.bid?.f;
      assert.deepEqual(m.tags, decisionTags({ kind: m.kind, total: m.n, myDice: m.myDice, face, palifico: !m.wild }),
        `${m.id}: метки`);
    }
    assert.ok(moments.some((m) => m.tags.includes('endgame')), 'есть эндшпиль');
    assert.ok(moments.some((m) => m.tags.includes('bigTable')), 'есть большой стол');
    assert.ok(moments.some((m) => m.tags.includes('lastDie')), 'есть последний кубик');
  });

  it('ставки возможны по правилам: каждая следующая строго выше предыдущей и не больше кубиков на столе', () => {
    const higher = (a, b) => b.q > a.q || (b.q === a.q && b.f > a.f);
    const check = (bids, where, total) => {
      bids.forEach((b, k) => {
        if (k) assert.ok(higher(bids[k - 1], b), `${where}: ставка ${k + 1} (${b.q}×${b.f}) не выше ${bids[k - 1].q}×${bids[k - 1].f}`);
        if (total) assert.ok(b.q <= total, `${where}: ставка ${b.q} больше ${total} кубиков`);
      });
    };
    for (const r of raw.data['perudo.rounds']) check(r.bids, r.id, r.dice.reduce((a, b) => a + b, 0));
    for (const m of raw.data['perudo.reviews']) check(m.ctx.bids, m.id);
    raw.data['perudo.trainingQueue'].filter((q) => q.bids).forEach((q, k) => check(q.bids, `лестница ${k}`, q.n));
  });

  it('файл в репозитории совпадает с генератором (после правок схемы: python3 tools/make_profile.py)', () => {
    const out = execFileSync('python3', ['-I', 'tools/make_profile.py', '--check'], { cwd: ROOT, encoding: 'utf8' });
    assert.match(out, /актуален/);
  });

  it('размер в пределах, которые принимает импорт', () => {
    assert.ok(text.length < 1024 * 1024, `размер ${text.length}`);
  });
});
