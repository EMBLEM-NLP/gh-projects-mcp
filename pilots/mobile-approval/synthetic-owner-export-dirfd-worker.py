"""Synthetic local IPC bridge; never an owner approval or live launcher."""
import base64
import importlib.util
import json
from pathlib import Path
import sys
import time

spec=importlib.util.spec_from_file_location("synthetic_export_sink",Path(__file__).with_name("synthetic-private-export-dirfd.py"))
sink=importlib.util.module_from_spec(spec);spec.loader.exec_module(sink)

def message(limit):
    line=sys.stdin.buffer.readline(limit+1)
    if not line or len(line)>limit or not line.endswith(b"\n"):
        raise ValueError("bounded IPC")
    return json.loads(line.decode("utf-8",errors="strict"))

def reply(record):
    sys.stdout.write(json.dumps(record,separators=(",",":"))+"\n");sys.stdout.flush()

class Lease:
    """Bounded child-local deadline derived from the original host review.
    Payload can tighten, never extend either wall or monotonic limit.
    """
    def __init__(self, lease, delay):
        self.wall_stop = None
        self.mono_stop = None
        self.last_wall = None
        self.last_mono = None
        self.delay = delay
        self.tighten(lease)

    def tighten(self, lease):
        if type(lease) is not dict or set(lease) != {"issuedWallMs","deadlineWallMs","budgetMs"} or any(type(v) is not int for v in lease.values()):
            raise ValueError("deadline")
        budget = lease["budgetMs"]
        issued = lease["issuedWallMs"]
        stop = lease["deadlineWallMs"]
        wall = time.time_ns() // 1_000_000
        mono = time.monotonic_ns()
        if not 0 < budget <= 120000 or stop != issued + budget or wall < issued or wall >= stop:
            raise ValueError("deadline")
        if self.wall_stop is not None:
            self.check()
        self.wall_stop = stop if self.wall_stop is None else min(self.wall_stop, stop)
        proposed = mono + budget * 1_000_000
        self.mono_stop = proposed if self.mono_stop is None else min(self.mono_stop, proposed)
        self.last_wall, self.last_mono = wall, mono
        self.check()

    def check(self, stage=None):
        if self.delay is not None and stage == self.delay["stage"]:
            ms = self.delay["ms"]
            self.delay = None
            time.sleep(ms / 1000)
        wall, mono = time.time_ns() // 1_000_000, time.monotonic_ns()
        if wall < self.last_wall or mono < self.last_mono or wall >= self.wall_stop or mono >= self.mono_stop:
            raise ValueError("deadline")
        self.last_wall, self.last_mono = wall, mono

def main():
    config=message(16384)
    if type(config) is not dict or config.get("syntheticOnly") is not True:
        raise ValueError("fixture only")
    delay=config.pop("fixtureDelay",None)
    if delay is not None and (type(delay) is not dict or set(delay)!={"stage","ms"} or delay["stage"] not in ("after_payload","before_artifact","before_receipt_write","before_verify","after_verify") or type(delay["ms"]) is not int or not 0 < delay["ms"] <= 1000):
        raise ValueError("fixture delay")
    lease=Lease(config.pop("lease"),delay)
    mode=config.get("mode")
    if mode=="inspect" and set(config)=={"mode","syntheticOnly","path"}:
        result=sink.inspect_synthetic_destination(config["path"])
        lease.check()
        reply({"state":"INSPECTED","destination":result})
    elif mode=="persist" and set(config)=={"mode","syntheticOnly","path","destination","sha256"}:
        def reader():
            lease.check()
            reply({"state":"CLAIMED"})
            r=message(700000)
            if type(r) is not dict or set(r)!={"payload","lease"} or type(r["payload"]) is not str:
                raise ValueError("bounded fixture")
            lease.tighten(r["lease"])
            payload=base64.b64decode(r["payload"],validate=True)
            lease.check("after_payload")
            return payload
        receipt=sink.persist_synthetic_projection(config["path"],reader,config["destination"],config["sha256"],lease.check)
        lease.check()
        reply({"state":"VERIFIED","receipt":receipt})
    elif mode=="verify" and set(config)=={"mode","syntheticOnly","path","receipt"}:
        if sink.verify_synthetic_projection(config["path"],config["receipt"],lease.check) is not True:
            raise ValueError("readback")
        lease.check()
        reply({"state":"VERIFIED"})
    else:
        raise ValueError("mode")
try:
    main()
except (Exception,):
    # Never return path, payload, errors or stack trace across the seam.
    reply({"state":"DENIED"})
    sys.exit(1)
