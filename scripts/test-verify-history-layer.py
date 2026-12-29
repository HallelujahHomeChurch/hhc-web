import importlib.util
import io
import json
from pathlib import Path
import tarfile
import unittest

spec = importlib.util.spec_from_file_location("verify", Path(__file__).with_name("verify-history-layer.py"))
verify = importlib.util.module_from_spec(spec)
spec.loader.exec_module(verify)


class HistoryLayerTests(unittest.TestCase):
    def exercise(self, asset='chunks/fixture123456.js', existing=(), metadata=None, kind=tarfile.REGTYPE):
        output = io.BytesIO()
        with tarfile.open(fileobj=output, mode='w') as layer:
            member = tarfile.TarInfo('app/.next/static/' + asset)
            member.type, member.size = kind, 3
            layer.addfile(member, io.BytesIO(b'old'))
            manifest = json.dumps([asset] if metadata is None else metadata).encode()
            member = tarfile.TarInfo('app/retained-static.json')
            member.size = len(manifest)
            layer.addfile(member, io.BytesIO(manifest))
        output.seek(0)
        with tarfile.open(fileobj=output) as layer:
            return verify.verify_layer(layer, set(existing))

    def test_layer_is_additive(self):
        self.assertEqual(self.exercise(), (1, 3))
        for kwargs in ({'existing': ['chunks/fixture123456.js']}, {'asset': '../../server.js'},
                       {'asset': 'chunks/fixture123456.js.map'}, {'metadata': []}, {'kind': tarfile.SYMTYPE}):
            with self.subTest(kwargs=kwargs), self.assertRaises(ValueError):
                self.exercise(**kwargs)


if __name__ == '__main__':
    unittest.main()
