from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from scout import changes, stage, activate, verify

class ScoutTest(unittest.TestCase):
    def test_inventory(self):
        old={'ofl/a':dict(family='A',files=['x'],tags=[]),'ofl/b':{}}
        new={'ofl/a':dict(family='A2',files=['x'],tags=['light']),'ofl/c':{}}
        diff=changes(old,new)
        self.assertEqual([d['changes'] for d in diff],[['family','tags'],['removed'],['added']])
        with TemporaryDirectory() as path:
            root=Path(path)
            a=stage(root,'rev1',old)['manifest']
            activate(root,a)
            self.assertEqual(stage(root,'rev1',old),dict(manifest=a,diff=[]))
            b=stage(root,'rev2',new)['manifest']
            activate(root,b)
            activate(root,a)
            (root/(b+'.json')).write_text('broken')
            with self.assertRaises(ValueError):
                activate(root,b)
            self.assertEqual(verify(root,(root/'current').read_text().strip()),old)
if __name__=='__main__':
    unittest.main()
