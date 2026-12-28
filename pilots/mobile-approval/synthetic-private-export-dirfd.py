"""Synthetic POSIX dirfd primitive for an owner-local export qualification.
No CLI, networking, GitHub adapter, credential, or owner authorization.
A future reviewed host must own passkey approval and call the real sink only
after a consumed signed review. This fixture only accepts generated fake data.
"""
import hashlib
import json
import os
import stat
from contextlib import ExitStack
from pathlib import PurePosixPath

SLOT = "synthetic-dirfd-export"
CLAIM, ARTIFACT, RECEIPT = "claim.json", "projection.json", "complete.json"
LIMIT = 524288
PROJECT = "PVT_SYNTHETIC_EXPORT_FIXTURE"
OWNER = "SYNTHETIC_EXPORT_FIXTURE"
COLLECTIONS = ("fields", "views", "statusUpdates", "items")
DIRECTORY_FLAGS = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
FILE_FLAGS = os.O_NOFOLLOW | os.O_NONBLOCK

class Denied(RuntimeError):
    pass

def require(condition, reason):
    if not condition:
        raise Denied(reason)

def digest(data):
    return hashlib.sha256(data).hexdigest()

def encoded(data):
    return (json.dumps(data, sort_keys=True, separators=(",", ":"), ensure_ascii=False) + "\n").encode("utf-8")

def identity(info):
    return info.st_dev, info.st_ino

def private_dir(info):
    return stat.S_ISDIR(info.st_mode) and info.st_uid == os.getuid() and stat.S_IMODE(info.st_mode) == 0o700

def private_file(info):
    return stat.S_ISREG(info.st_mode) and info.st_uid == os.getuid() and stat.S_IMODE(info.st_mode) == 0o600 and info.st_nlink == 1

def full_guard_fixture():
    def col(nodes): return {"nodes":nodes,"totalCount":len(nodes),"complete":True}
    return {
      "project":{"id":PROJECT,"owner":OWNER,"number":9001,"title":"Synthetic owner export","url":"https://github.com/orgs/"+OWNER+"/projects/9001","closed":False,"updatedAt":"2026-01-01T00:00:00Z"},
      "scope":{"archive":"all","statusField":"Status","statusAvailable":True,"unavailableContent":0},
      "fields":col([{"id":"SYNTH_FIELD_STATUS","name":"Status","dataType":"SINGLE_SELECT","isIssueField":False,"__typename":"ProjectV2SingleSelectField","options":[{"id":"SYNTH_TODO","name":"Todo"}]}]),
      "views":col([{"id":"SYNTH_VIEW","number":1,"name":"Synthetic table","layout":"TABLE_LAYOUT","filter":""}]),
      "statusUpdates":col([]),
      "items":col([{"id":"SYNTH_ITEM","type":"DRAFT_ISSUE","isArchived":False,"content":{"__typename":"DraftIssue","id":"SYNTH_DRAFT","title":"Synthetic only"},"status":{"optionId":"SYNTH_TODO","name":"Todo"}}])
    }

def shape(payload):
    require(isinstance(payload, bytes) and 0 < len(payload) <= LIMIT, "LIMIT")
    def unique_pairs(pairs):
        obj={}
        for k,v in pairs:
            require(k not in obj, "DUPLICATE_JSON_KEY")
            obj[k]=v
        return obj
    try:
        value=json.loads(payload.decode("utf-8", errors="strict"), object_pairs_hook=unique_pairs,
                         parse_constant=lambda _: (_ for _ in ()).throw(Denied("INVALID_JSON")))
    except (ValueError, UnicodeError):
        raise Denied("INVALID_JSON") from None
    require(isinstance(value,dict) and set(value)=={"project","scope",*COLLECTIONS}, "SCOPE")
    if encoded(value)==encoded(full_guard_fixture()):
        return {name:value[name]["totalCount"] for name in COLLECTIONS}
    p=value["project"]
    require(isinstance(p,dict) and set(p)=={"id","owner","number"} and type(p["id"]) is str and p["id"]==PROJECT and type(p["owner"]) is str and p["owner"]==OWNER and type(p["number"]) is int and p["number"]==9001, "SCOPE")
    scope=value["scope"]
    require(type(scope) is dict and set(scope)=={"archive","statusField","statusAvailable","unavailableContent"} and type(scope["archive"]) is str and scope["archive"]=="all" and type(scope["statusField"]) is str and scope["statusField"]=="Status" and scope["statusAvailable"] is True and type(scope["unavailableContent"]) is int and scope["unavailableContent"]==0, "SCOPE")
    counts={}
    for name in COLLECTIONS:
        col=value[name]
        require(isinstance(col,dict) and set(col)=={"nodes","totalCount","complete"} and col["complete"] is True and type(col["totalCount"]) is int and isinstance(col["nodes"],list) and col["totalCount"]==len(col["nodes"]) and col["totalCount"]<100, "INCOMPLETE")
        ids=[row.get("id") for row in col["nodes"] if isinstance(row,dict)]
        require(len(ids)==len(col["nodes"]) and all(isinstance(i,str) and i.startswith("SYNTH_") for i in ids) and len(set(ids))==len(ids), "IDENTITY")
        require(col["nodes"]==[{"id":"SYNTH_"+name}], "FIXED_FIXTURE_ONLY")
        counts[name]=col["totalCount"]
    return counts

def open_chain(path, stack):
    require(isinstance(path,str) and path.startswith("/") and path==str(PurePosixPath(path)) and "/"!=path and ".." not in PurePosixPath(path).parts, "DESTINATION")
    require(os.path.realpath(path)==path, "DESTINATION")
    fd=os.open("/",DIRECTORY_FLAGS);stack.callback(os.close,fd)
    chain=[]
    for part in PurePosixPath(path).parts[1:]:
        parent=fd
        entry=os.stat(part,dir_fd=parent,follow_symlinks=False)
        fd=os.open(part,DIRECTORY_FLAGS,dir_fd=parent);stack.callback(os.close,fd)
        info=os.fstat(fd)
        require(stat.S_ISDIR(info.st_mode) and identity(entry)==identity(info), "DESTINATION")
        chain.append((parent,part,fd,identity(info)))
    require(private_dir(os.fstat(fd)), "DESTINATION")
    return fd,chain

def verify_chain(chain):
    for parent,name,child,pinned in chain:
        entry=os.stat(name,dir_fd=parent,follow_symlinks=False)
        require(stat.S_ISDIR(entry.st_mode) and identity(entry)==pinned and identity(os.fstat(child))==pinned, "DESTINATION")
    require(private_dir(os.fstat(chain[-1][2])), "DESTINATION")

def check_slot(rootfd, slotfd, slot_id):
    current=os.stat(SLOT,dir_fd=rootfd,follow_symlinks=False)
    opened=os.fstat(slotfd)
    require(private_dir(current) and private_dir(opened) and identity(current)==slot_id==identity(opened), "DESTINATION")

def exclusive(slotfd,name,data,checkpoint=lambda _:None):
    require(name in (CLAIM,ARTIFACT,RECEIPT) and 0<len(data)<=LIMIT, "LIMIT")
    checkpoint("exclusive_open")
    fd=os.open(name,os.O_WRONLY|os.O_CREAT|os.O_EXCL|FILE_FLAGS,0o600,dir_fd=slotfd)
    try:
        info=os.fstat(fd)
        require(private_file(info), "ARTIFACT")
        # Write loop handles short writes.
        view=memoryview(data)
        while view:
            checkpoint("exclusive_write")
            n=os.write(fd,view)
            require(n>0,"ARTIFACT")
            view=view[n:]
        checkpoint("exclusive_sync")
        os.fsync(fd)
        checkpoint("exclusive_done")
        return identity(info)
    finally:
        os.close(fd)

def read_exact(slotfd,name,pinned=None):
    before=os.stat(name,dir_fd=slotfd,follow_symlinks=False)
    require(private_file(before) and 0<before.st_size<=LIMIT, "ARTIFACT")
    if pinned is not None:
        require(identity(before)==pinned,"ARTIFACT")
    fd=os.open(name,os.O_RDONLY|FILE_FLAGS,dir_fd=slotfd)
    try:
        opened=os.fstat(fd)
        require(private_file(opened) and identity(opened)==identity(before) and opened.st_size==before.st_size,"ARTIFACT")
        parts=[];length=0
        while length<=LIMIT:
            chunk=os.read(fd,min(65536,LIMIT+1-length))
            if not chunk:break
            parts.append(chunk);length+=len(chunk)
        after_fd=os.fstat(fd)
        require(private_file(after_fd) and identity(after_fd)==identity(before) and after_fd.st_size==length==before.st_size<=LIMIT,"ARTIFACT")
    finally:
        os.close(fd)
    entry=os.stat(name,dir_fd=slotfd,follow_symlinks=False)
    require(private_file(entry) and identity(entry)==identity(before) and entry.st_size==length,"ARTIFACT")
    return b"".join(parts),identity(before)

def destination_fingerprint(path, rootfd, chain):
    uid=os.getuid()
    # Canonical pathname and ordered ancestor identities are part of approval.
    # A rename to a different canonical path does not preserve authorization,
    # even when the directory object itself keeps the same device and inode.
    return digest(encoded({"path":path,"ancestors":[{"name":name,"identity":list(pinned)} for _,name,_,pinned in chain],"dev":identity(os.fstat(rootfd))[0],"ino":identity(os.fstat(rootfd))[1],"uid":uid,"mode":"0700","syntheticOnly":True}))

def inspect_synthetic_destination(path):
    """Read-only synthetic preflight: caller cannot use result as authorization."""
    with ExitStack() as stack:
        root,chain=open_chain(path,stack)
        verify_chain(chain)
        return destination_fingerprint(path,root,chain)

def persist_synthetic_projection(path, read_projection, expected_destination, expected_sha, checkpoint=lambda _:None):
    """Low-level synthetic sink only, not an approval authority or live launcher.
    Real owner gate must bind approved scope/dataset/destination/deadline and
    consume a signed decision BEFORE invoking the future real equivalent.
    """
    require(callable(read_projection) and isinstance(expected_sha,str) and len(expected_sha)==64 and all(c in '0123456789abcdef' for c in expected_sha),"PAYLOAD_DIGEST")
    with ExitStack() as stack:
        root,chain=open_chain(path,stack)
        verify_chain(chain)
        require(destination_fingerprint(path,root,chain)==expected_destination,"DESTINATION")
        checkpoint("before_claim")
        verify_chain(chain)
        # mkdir is the durable one-shot claim, never delete/recreate on error.
        checkpoint("claim_mkdir")
        os.mkdir(SLOT,0o700,dir_fd=root)
        slot=os.open(SLOT,DIRECTORY_FLAGS,dir_fd=root);stack.callback(os.close,slot)
        slot_id=identity(os.fstat(slot))
        check_slot(root,slot,slot_id)
        claim={"schema":1,"state":"CLAIMED","syntheticOnly":True,"destination":expected_destination,"sha256":expected_sha,"slotIdentity":list(slot_id)}
        claim_bytes=encoded(claim)
        claim_id=exclusive(slot,CLAIM,claim_bytes,checkpoint);os.fsync(slot);os.fsync(root)
        checkpoint("after_claim")
        verify_chain(chain);check_slot(root,slot,slot_id)
        require(read_exact(slot,CLAIM,claim_id)[0]==claim_bytes,"CLAIM_CHANGED")
        payload=read_projection() # generated synthetic data only; claim precedes read
        counts=shape(payload)
        require(expected_sha==digest(payload),"PAYLOAD_DIGEST")
        verify_chain(chain);check_slot(root,slot,slot_id)
        require(read_exact(slot,CLAIM,claim_id)[0]==claim_bytes,"CLAIM_CHANGED")
        checkpoint("before_artifact")
        artifact_id=exclusive(slot,ARTIFACT,payload,checkpoint);os.fsync(slot)
        checkpoint("after_artifact")
        verify_chain(chain);check_slot(root,slot,slot_id)
        readback,_=read_exact(slot,ARTIFACT,artifact_id)
        require(readback==payload and shape(readback)==counts and digest(readback)==expected_sha,"ARTIFACT")
        receipt={"schema":1,"state":"VERIFIED","syntheticOnly":True,"projectionOnly":True,"destination":expected_destination,"slotIdentity":list(slot_id),"claimIdentity":list(claim_id),"artifactIdentity":list(artifact_id),"sha256":expected_sha,"bytes":len(payload),"counts":counts}
        checkpoint("before_receipt")
        verify_chain(chain);check_slot(root,slot,slot_id)
        require(read_exact(slot,CLAIM,claim_id)[0]==claim_bytes,"CLAIM_CHANGED")
        require(read_exact(slot,ARTIFACT,artifact_id)[0]==payload,"ARTIFACT")
        receipt_bytes=encoded(receipt)
        checkpoint("before_receipt_write")
        receipt_id=exclusive(slot,RECEIPT,receipt_bytes,checkpoint);os.fsync(slot)
        checkpoint("after_receipt")
        verify_chain(chain);check_slot(root,slot,slot_id)
        require(read_exact(slot,CLAIM,claim_id)[0]==claim_bytes and read_exact(slot,ARTIFACT,artifact_id)[0]==payload and read_exact(slot,RECEIPT,receipt_id)[0]==receipt_bytes,"ARTIFACT")
        # No deletion, no fallback. The observed receipt must be retained by the
        # trusted caller; even if a late failure leaves a file it is not delivered.
        return receipt|{"receiptIdentity":list(receipt_id)}

def verify_synthetic_projection(path, expected_receipt, checkpoint=lambda _:None):
    """Separate fd-anchored read-only receipt check; rejects inode replacement."""
    checkpoint("before_verify")
    require(type(expected_receipt) is dict and set(expected_receipt)=={"schema","state","syntheticOnly","projectionOnly","destination","slotIdentity","claimIdentity","artifactIdentity","receiptIdentity","sha256","bytes","counts"},"RECEIPT")
    for k in ("slotIdentity","claimIdentity","artifactIdentity","receiptIdentity"):
        v=expected_receipt[k];require(type(v) is list and len(v)==2 and all(type(x) is int and x>=0 for x in v),"RECEIPT")
    for k in ("destination","sha256"):
        v=expected_receipt[k];require(type(v) is str and len(v)==64 and all(c in "0123456789abcdef" for c in v),"RECEIPT")
    require(type(expected_receipt["schema"]) is int and expected_receipt["schema"]==1 and expected_receipt["state"]=="VERIFIED" and expected_receipt["syntheticOnly"] is True and expected_receipt["projectionOnly"] is True and type(expected_receipt["bytes"]) is int and 0<expected_receipt["bytes"]<=LIMIT and type(expected_receipt["counts"]) is dict and set(expected_receipt["counts"])==set(COLLECTIONS) and all(type(x) is int and x>=0 for x in expected_receipt["counts"].values()),"RECEIPT")
    with ExitStack() as stack:
        root,chain=open_chain(path,stack);verify_chain(chain)
        require(destination_fingerprint(path,root,chain)==expected_receipt["destination"],"DESTINATION")
        slot=os.open(SLOT,DIRECTORY_FLAGS,dir_fd=root);stack.callback(os.close,slot)
        slot_id=tuple(expected_receipt["slotIdentity"]);check_slot(root,slot,slot_id)
        payload,_=read_exact(slot,ARTIFACT,tuple(expected_receipt["artifactIdentity"]))
        claim,_=read_exact(slot,CLAIM,tuple(expected_receipt["claimIdentity"]))
        record,_=read_exact(slot,RECEIPT,tuple(expected_receipt["receiptIdentity"]))
        require(encoded({k:v for k,v in expected_receipt.items() if k!="receiptIdentity"})==record,"RECEIPT")
        wanted_claim={"schema":1,"state":"CLAIMED","syntheticOnly":True,"destination":expected_receipt["destination"],"sha256":expected_receipt["sha256"],"slotIdentity":list(slot_id)}
        require(claim==encoded(wanted_claim) and expected_receipt["schema"]==1 and expected_receipt["state"]=="VERIFIED" and expected_receipt["syntheticOnly"] is True and expected_receipt["projectionOnly"] is True and digest(payload)==expected_receipt["sha256"] and len(payload)==expected_receipt["bytes"] and shape(payload)==expected_receipt["counts"],"RECEIPT")
        verify_chain(chain);check_slot(root,slot,slot_id)
        checkpoint("after_verify")
        return True
