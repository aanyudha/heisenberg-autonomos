import json
import sqlite3
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np
import mermaid as m
import worker as w


def closing(frame, count, end, value=1.1):
    """`count` closed bars on the frame grid ending before `end`."""
    ms = m.PERIOD[frame]
    at = (end // ms) * ms - ms
    rows = []
    for _ in range(count):
        rows.append([at, value, value + 0.01, value - 0.01, value + 0.005])
        at -= ms
    return list(reversed(rows))


def observed(rows, offset):
    """Give grid rows a raw broker stamp offset from the projected time."""
    return [[r[0], *r[1:], r[0] + offset] for r in rows]


def write_history(path, frames):
    con = sqlite3.connect(path)
    con.execute('CREATE TABLE bars(tf TEXT NOT NULL, raw INTEGER NOT NULL,'
                ' o REAL NOT NULL, h REAL NOT NULL, l REAL NOT NULL, c REAL NOT NULL,'
                ' PRIMARY KEY(tf, raw))')
    for tf, rows in frames.items():
        con.executemany('INSERT INTO bars VALUES(?,?,?,?,?,?)',
                        [(tf, r[0], r[1], r[2], r[3], r[4]) for r in rows])
    con.commit()
    con.close()


class MergeTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.data = Path(self.tmp.name)
        self.now = int(time.time() * 1000)
        patcher = patch.object(w, 'm', m, create=True)
        patcher.start()
        self.addCleanup(patcher.stop)

    def tearDown(self):
        self.tmp.cleanup()

    def test_history_projects_onto_observed_axis_and_observed_wins(self):
        offset = 7200000
        prior = {'H1': observed(closing('H1', 4, self.now), offset)}
        first, overlap = prior['H1'][0], prior['H1'][-1]
        old = closing('H1', 6, first[5] - 3600000, value=1.2)
        hist = {'H1': [[r[0], *r[1:]] for r in old]
                + [[overlap[5], 9.0, 9.0, 9.0, 9.0]]}
        rows = w.merge_history(prior, hist)['H1']
        self.assertEqual(len(rows), 10)
        self.assertEqual([r[5] for r in rows[:6]], [r[0] for r in old])
        self.assertEqual(rows[6][:5], first[:5])
        self.assertEqual(rows[9][:5], overlap[:5])
        self.assertNotIn(9.0, [r[1] for r in rows])
        self.assertTrue(all(rows[i + 1][0] - rows[i][0] >= m.HOUR
                            for i in range(len(rows) - 1)))
        m.check(np.asarray([r[:5] for r in rows], float), m.HOUR)
        self.assertIs(w.merge_history(prior, {}), prior)

    def test_observed_only_inputs_unchanged_without_history_db(self):
        rows = observed(closing('H1', 5, self.now), 7200000)
        (self.data / 'observed.json').write_text(
            json.dumps({'H1': rows}), 'utf-8')
        with patch.multiple(w, DATA=self.data, SOURCE='observed', REQ={},
                            create=True):
            raw, spec, clock, original = w.inputs()
        self.assertIsNone(spec)
        self.assertEqual(clock, 'terminal session projection')
        self.assertEqual(set(raw), {'H1'})
        self.assertEqual(raw['H1'], [r[:5] for r in rows])
        self.assertEqual(original['H1'], [r[5] for r in rows])

    def test_inputs_merges_disk_history_but_saves_observed_unmerged(self):
        prior_rows = observed(closing('H1', 5, self.now), 0)
        (self.data / 'observed.json').write_text(
            json.dumps({'H1': prior_rows}), 'utf-8')
        old = closing('H1', 8, prior_rows[0][5] - 3600000, value=1.3)
        write_history(self.data / 'history.db',
                      {'H1': [[r[0], *r[1:]] for r in old]})
        with patch.multiple(w, DATA=self.data, SOURCE='observed', REQ={},
                            create=True):
            raw, _, _, original = w.inputs()
            saved = w.read(self.data / 'observed.json')
        self.assertEqual(len(saved['H1']), 5)
        self.assertEqual(len(raw['H1']), 13)
        self.assertEqual(len(original['H1']), 13)
        self.assertEqual(raw['H1'][:8], [r[:5] for r in old])
        m.check(np.asarray(raw['H1'], float), m.HOUR)

    def test_dst_seam_row_is_dropped(self):
        ms = m.PERIOD['D1']
        start = (self.now // ms) * ms - 10 * ms
        raws = [start, start + ms, start + 2 * ms - 3600000, start + 3 * ms]
        hist = {'D1': [[r, 1.1, 1.2, 1.0, 1.15] for r in raws]}
        rows = w.merge_history({}, hist)['D1']
        self.assertEqual([r[5] for r in rows], [raws[0], raws[1], raws[3]])
        m.check(np.asarray([r[:5] for r in rows], float), ms)

    def test_conflicting_native_overlap_rejected(self):
        rows=closing('H1',3,self.now)
        (self.data/'observed.json').write_text(json.dumps({'H1':observed(rows,0)}))
        rows[-1][4]=1.1
        write_history(self.data/'history.db',{'H1':rows})
        with patch.multiple(w,DATA=self.data,SOURCE='observed',REQ={},create=True):
            with self.assertRaisesRegex(ValueError,'CONFLICTING_CANDLE'):
                w.inputs()

    def test_future_bar_fails_closed(self):
        ms = m.PERIOD['H1']
        future = (self.now // ms) * ms + ms
        hist = {'H1': [[future, 1.1, 1.2, 1.0, 1.15]]}
        rows = w.merge_history({}, hist)['H1']
        with self.assertRaises(ValueError):
            m.check(np.asarray([r[:5] for r in rows], float), ms)

    def test_caps_bound_history_but_never_drop_observed(self):
        prior = {'H1': observed(closing('H1', 10, self.now), 7200000)}
        oldest = prior['H1'][0][5] - 3600000
        plenty = closing('H1', 5200, oldest)
        merged = w.merge_history(
            prior, {'H1': [[r[0], *r[1:]] for r in plenty]})['H1']
        self.assertEqual(len(merged), 4900)
        for row in prior['H1']:
            self.assertIn(row, merged)
        dense = observed(closing('M15', 17000, self.now), 0)
        merged = w.merge_history(
            {'M15': dense},
            {'M15': closing('M15', 100, dense[0][0] - 900000)})['M15']
        self.assertEqual(len(merged), 17000)
        self.assertTrue({r[5] for r in dense} <= {r[5] for r in merged})

    def test_history_rows_reads_store_and_rejects_unknown_frames(self):
        stamp = self.now - 3600000
        write_history(self.data / 'history.db',
                      {'H1': [[stamp, 1.1, 1.2, 1.0, 1.15]]})
        with patch.multiple(w, DATA=self.data, create=True):
            rows = w.history_rows()
        self.assertEqual(rows['H1'], [[stamp, 1.1, 1.2, 1.0, 1.15]])
        bad = self.data / 'bad'
        bad.mkdir()
        write_history(bad / 'history.db',
                      {'M1': [[stamp, 1.1, 1.2, 1.0, 1.15]]})
        with patch.multiple(w, DATA=bad, create=True):
            with self.assertRaisesRegex(ValueError, 'INVALID_ROWS'):
                w.history_rows()

    def test_merged_features_have_no_look_ahead(self):
        prior = {'H1': observed(closing('H1', 300, self.now), 7200000)}
        old = closing('H1', 400, prior['H1'][0][5] - 3600000, value=1.25)
        rows = [r[:5] for r in w.merge_history(
            prior, {'H1': [[r[0], *r[1:]] for r in old]})['H1']]
        b = np.asarray(rows, float)
        m.check(b, m.HOUR)
        np.testing.assert_array_equal(m.features(b)[:200], m.features(b[:200]))

    def test_run_validate_reports_reasons_over_merged_data(self):
        prior = observed(closing('H1', 700, self.now), 0)
        (self.data / 'observed.json').write_text(
            json.dumps({'H1': prior}), 'utf-8')
        old = closing('H1', 300, prior[0][5] - 3600000, value=1.2)
        write_history(self.data / 'history.db',
                      {'H1': [[r[0], *r[1:]] for r in old]})
        req = dict(op='validate', workspace='w', id='a' * 36)
        with patch.multiple(w, DATA=self.data, SOURCE='observed', REQ=req,
                            m=m, np=np, create=True):
            info = w.run()['info']
        self.assertEqual(info['audit']['inventory'],300)
        self.assertEqual(info['usable']+info['rejected']+info['audit']['pending'],info['rows'])
        self.assertFalse(info['ready'])
        self.assertEqual(info['usable'],0)
        self.assertEqual(info['missingByFrame']['M5'],800)
        self.assertEqual(info['rows'], 1000)
        self.assertEqual(sorted(info['reasons']), ['frames', 'gap', 'path', 'warmup'])
        self.assertEqual(sum(info['reasons'].values()), info['rejected'])
        self.assertGreaterEqual(info['reasons']['warmup'], 199)
        self.assertGreaterEqual(info['reasons']['gap'], 1)


if __name__ == '__main__':
    unittest.main()
