import tempfile
import unittest
from pathlib import Path

from demo.serve import GazeTail


class GazeTailTest(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.path = Path(directory.name) / "gaze.csv"

    def test_live_connection_skips_old_rows_and_waits_for_complete_new_rows(self):
        self.path.write_bytes(b"old\npart")
        tail = GazeTail(self.path)
        self.assertEqual(tail.read(), (False, []))
        with self.path.open("ab") as data:
            data.write(b"ial\nnew\n")
        self.assertEqual(tail.read(), (False, ["partial", "new"]))
        self.assertEqual(tail.read(), (False, []))

    def test_rewritten_log_breaks_continuity_even_if_larger(self):
        self.path.write_bytes(b"one\ntwo\n")
        tail = GazeTail(self.path)
        self.path.write_bytes(b"other and longer\n")
        self.assertEqual(tail.read(), (True, ["other and longer"]))

    def test_log_can_appear_after_connection(self):
        tail = GazeTail(self.path)
        self.assertEqual(tail.read(), (False, []))
        self.path.write_bytes(b"first\n")
        self.assertEqual(tail.read(), (False, ["first"]))


if __name__ == "__main__":
    unittest.main()
