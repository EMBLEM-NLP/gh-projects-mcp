"""Offline filesystem qualification tests; no actual owner, API or private data."""
import concurrent.futures
import importlib.util
import json
import os
from pathlib import Path
import tempfile
import unittest

spec=importlib.util.spec_from_file_location("synthetic_dirfd",Path(__file__).with_name("synthetic-private-export-dirfd.py"))
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)

def sample():
    p={"project":{"id":m.PROJECT,"owner":m.OWNER,"number":9001},
       "scope":{"archive":"all","statusField":"Status","statusAvailable":True,"unavailableContent":0}}
    for name in m.COLLECTIONS:
        p[name]={"nodes":[{"id":"SYNTH_"+name}],"totalCount":1,"complete":True}
    return p

class Tests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory(prefix="synthetic-dirfd-")
        self.base=Path(self.temp.name).resolve()
        self.root=self.base/"root";self.root.mkdir(mode=0o700)
        self.approved=m.inspect_synthetic_destination(str(self.root))
        self.payload=m.encoded(sample());self.sha=m.digest(self.payload);self.reads=0
    def tearDown(self):
        self.temp.cleanup()
    @property
    def slot(self):
        return self.root/m.SLOT
    def read(self):
        self.reads+=1
        self.assertTrue((self.slot/m.CLAIM).is_file())
        return self.payload
    def persist(self,checkpoint=lambda _:None,reader=None,sha=None,dest=None):
        return m.persist_synthetic_projection(str(self.root),reader or self.read,dest or self.approved,sha or self.sha,checkpoint)
    def deny(self,checkpoint=lambda _:None,**kw):
        with self.assertRaises((m.Denied,OSError)):self.persist(checkpoint,**kw)
    def test_one_exact_payload_and_independent_receipt(self):
        receipt=self.persist()
        self.assertEqual(self.reads,1)
        self.assertTrue(m.verify_synthetic_projection(str(self.root),receipt))
        self.assertEqual((self.slot/m.ARTIFACT).read_bytes(),self.payload)
        self.assertEqual(receipt["sha256"],self.sha)
        self.assertEqual([os.stat(self.slot/f).st_mode&0o777 for f in (m.CLAIM,m.ARTIFACT,m.RECEIPT)],[0o600]*3)
        self.assertEqual(os.stat(self.slot).st_mode&0o777,0o700)
        self.deny();self.assertEqual(self.reads,1)
    def test_wrong_approved_destination_no_claim(self):
        self.deny(dest="bad");self.assertFalse(self.slot.exists());self.assertEqual(self.reads,0)
    def test_wrong_expected_digest_consumes_claim_no_artifact(self):
        self.deny(sha="b"*64);self.assertTrue((self.slot/m.CLAIM).is_file());self.assertFalse((self.slot/m.ARTIFACT).exists());self.deny();self.assertEqual(self.reads,1)
    def test_incomplete_or_real_projection_denied(self):
        for field in ("scope","project","fields","items"):
            with self.subTest(field=field):
                p=sample()
                if field=="scope":p[field]["unavailableContent"]=1
                elif field=="project":p[field]["owner"]="REAL_OWNER"
                elif field=="fields":p[field]["totalCount"]=2
                else:p[field]["nodes"][0]["id"]="REAL_ITEM"
                with self.assertRaises(m.Denied):m.shape(m.encoded(p))
    def test_duplicate_json_and_nonfinite_denied(self):
        with self.assertRaises(m.Denied):m.shape(b'{"project":{},"project":{}}')
        with self.assertRaises(m.Denied):m.shape(b'{"x":NaN}')
    def test_symlink_ancestor_denied(self):
        alias=self.base/"alias";alias.symlink_to(self.root, target_is_directory=True)
        with self.assertRaises(m.Denied):m.inspect_synthetic_destination(str(alias))
    def test_mode_drift_before_claim(self):
        self.root.chmod(0o755);self.deny();self.assertEqual(self.reads,0)
    def test_root_replaced_before_claim_no_replacement_write(self):
        old=self.base/"old"
        def change(phase):
            if phase=="before_claim":self.root.rename(old);self.root.mkdir(mode=0o700)
        self.deny(change);self.assertFalse(self.slot.exists());self.assertFalse((old/m.SLOT).exists());self.assertEqual(self.reads,0)
    def test_root_replaced_after_claim_no_replacement_write(self):
        old=self.base/"old"
        def change(phase):
            if phase=="after_claim":self.root.rename(old);self.root.mkdir(mode=0o700)
        self.deny(change);self.assertFalse(self.slot.exists());self.assertTrue((old/m.SLOT/m.CLAIM).is_file());self.assertEqual(self.reads,0)
    def test_slot_replaced_after_claim_no_replacement_write(self):
        old=self.root/"old-slot"
        def change(phase):
            if phase=="after_claim":self.slot.rename(old);self.slot.mkdir(mode=0o700)
        self.deny(change);self.assertFalse((self.slot/m.ARTIFACT).exists());self.assertTrue((old/m.CLAIM).is_file());self.assertEqual(self.reads,0)
    def test_root_replaced_during_projection_read(self):
        old=self.base/"old"
        def reader():
            data=self.read();self.root.rename(old);self.root.mkdir(mode=0o700);return data
        self.deny(reader=reader);self.assertFalse(self.slot.exists());self.assertTrue((old/m.SLOT/m.CLAIM).exists())
    def test_artifact_symlink_created_in_slot_refused(self):
        target=self.base/"target";target.write_bytes(b"sentinel")
        def change(phase):
            if phase=="after_claim":(self.slot/m.ARTIFACT).symlink_to(target)
        self.deny(change);self.assertEqual(target.read_bytes(),b"sentinel");self.assertFalse((self.slot/m.RECEIPT).exists())
    def test_artifact_mode_drift_refused(self):
        def change(phase):
            if phase=="after_artifact":(self.slot/m.ARTIFACT).chmod(0o644)
        self.deny(change);self.assertFalse((self.slot/m.RECEIPT).exists())
    def test_file_replacement_same_bytes_refused(self):
        def change(phase):
            if phase=="before_receipt":
                p=self.slot/m.ARTIFACT;p.rename(self.slot/"old-artifact");p.write_bytes(self.payload);p.chmod(0o600)
        self.deny(change);self.assertFalse((self.slot/m.RECEIPT).exists())
    def test_hardlink_refused(self):
        def change(phase):
            if phase=="after_artifact":os.link(self.slot/m.ARTIFACT,self.base/"hardlink")
        self.deny(change);self.assertFalse((self.slot/m.RECEIPT).exists())
    def test_independent_verifier_replaced_receipt_same_bytes_refused(self):
        r=self.persist();p=self.slot/m.RECEIPT;old=p.read_bytes();p.rename(self.slot/"receipt-old");p.write_bytes(old);p.chmod(0o600)
        with self.assertRaises(m.Denied):m.verify_synthetic_projection(str(self.root),r)
    def test_independent_verifier_changed_artifact_refused(self):
        r=self.persist();(self.slot/m.ARTIFACT).write_bytes(b"changed")
        with self.assertRaises(m.Denied):m.verify_synthetic_projection(str(self.root),r)
    def test_unknown_read_failure_keeps_claim_no_retry(self):
        def reader():self.reads+=1;raise RuntimeError("synthetic uncertain")
        with self.assertRaises(RuntimeError):self.persist(reader=reader)
        self.assertTrue((self.slot/m.CLAIM).exists());self.deny();self.assertEqual(self.reads,1)
    def test_two_concurrent_claims_one_read(self):
        def invoke():
            try:return self.persist()
            except (m.Denied,OSError):return None
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            results=list(pool.map(lambda _:invoke(),range(2)))
        self.assertEqual(sum(r is not None for r in results),1);self.assertEqual(self.reads,1)
    def test_after_receipt_replacement_no_success_no_retry(self):
        def change(phase):
            if phase=="after_receipt":(self.slot/m.RECEIPT).write_bytes(b"changed")
        self.deny(change);self.assertTrue((self.slot/m.CLAIM).exists());self.deny();self.assertEqual(self.reads,1)

    def test_claim_same_inode_corruption_before_read_no_artifact(self):
        def change(phase):
            if phase=="after_claim":
                p=self.slot/m.CLAIM;before=p.stat().st_ino;p.write_bytes(b"{}")
                self.assertEqual(p.stat().st_ino,before)
        self.deny(change)
        self.assertEqual(self.reads,0)
        self.assertEqual((self.slot/m.CLAIM).read_bytes(),b"{}")
        self.assertFalse((self.slot/m.ARTIFACT).exists())
        self.assertFalse((self.slot/m.RECEIPT).exists())
        self.deny();self.assertEqual(self.reads,0)
    def test_claim_same_inode_corruption_inside_read_no_artifact(self):
        def reader():
            payload=self.read();p=self.slot/m.CLAIM;before=p.stat().st_ino;p.write_bytes(b"{}")
            self.assertEqual(p.stat().st_ino,before);return payload
        self.deny(reader=reader)
        self.assertEqual(self.reads,1);self.assertEqual((self.slot/m.CLAIM).read_bytes(),b"{}")
        self.assertFalse((self.slot/m.ARTIFACT).exists());self.assertFalse((self.slot/m.RECEIPT).exists())
        self.deny();self.assertEqual(self.reads,1)
    def test_claim_inode_replaced_same_bytes_before_read(self):
        def change(phase):
            if phase=="after_claim":
                p=self.slot/m.CLAIM;old=p.read_bytes();p.rename(self.slot/"claim-original")
                p.write_bytes(old);p.chmod(0o600)
        self.deny(change);self.assertEqual(self.reads,0);self.assertFalse((self.slot/m.ARTIFACT).exists())
    def test_claim_corrupted_late_refuses_receipt(self):
        def change(phase):
            if phase=="before_receipt":(self.slot/m.CLAIM).write_bytes(b"{}")
        self.deny(change);self.assertFalse((self.slot/m.RECEIPT).exists())
        # Original claim and already-written data are retained only as uncertain
        # evidence; no verified receipt nor automatic replay/deletion is issued.
        self.assertEqual((self.slot/m.CLAIM).read_bytes(),b"{}")
        self.deny();self.assertEqual(self.reads,1)
    def test_moved_canonical_destination_same_inode_denied(self):
        old=self.root.stat().st_ino;moved=self.base/"moved"
        self.root.rename(moved);self.assertEqual(moved.stat().st_ino,old)
        with self.assertRaises(m.Denied):
            m.persist_synthetic_projection(str(moved),self.read,self.approved,self.sha)
        self.assertFalse((moved/m.SLOT).exists());self.assertEqual(self.reads,0)
    def test_moved_canonical_destination_receipt_denied(self):
        receipt=self.persist();inode=self.root.stat().st_ino;moved=self.base/"moved"
        self.root.rename(moved);self.assertEqual(moved.stat().st_ino,inode)
        with self.assertRaises(m.Denied):m.verify_synthetic_projection(str(moved),receipt)
    def test_same_canonical_root_and_inode_changed_ancestor_denied(self):
        parent=self.base/"parent";parent.mkdir(mode=0o700)
        initial=self.root;self.root=parent/"root";initial.rename(self.root)
        self.approved=m.inspect_synthetic_destination(str(self.root))
        inode=self.root.stat().st_ino;old=self.base/"old-parent"
        parent.rename(old);parent.mkdir(mode=0o700);(old/"root").rename(self.root)
        self.assertEqual(self.root.stat().st_ino,inode)
        self.deny();self.assertFalse(self.slot.exists());self.assertEqual(self.reads,0)
    def test_strict_projection_primitive_types(self):
        for section,key,value in [("project","number",9001.0),("scope","statusAvailable",1),("scope","statusAvailable",1.0),("scope","unavailableContent",False),("scope","unavailableContent",0.0),("fields","totalCount",True),("items","totalCount",1.0),("views","complete",1)]:
            with self.subTest(section=section,key=key,value=value):
                data=sample();data[section][key]=value
                with self.assertRaises(m.Denied):m.shape(m.encoded(data))
    def test_strict_receipt_primitive_types(self):
        receipt=self.persist()
        for key,value in [("schema",True),("bytes",float(receipt["bytes"])),("syntheticOnly",1),("projectionOnly",1.0),("slotIdentity",[float(x) for x in receipt["slotIdentity"]]),("counts",{k:True for k in m.COLLECTIONS})]:
            with self.subTest(key=key):
                with self.assertRaises(m.Denied):m.verify_synthetic_projection(str(self.root),receipt|{key:value})

if __name__=="__main__":unittest.main(verbosity=2)
