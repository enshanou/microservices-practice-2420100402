"""Bounded, per-process stage counters and a content-addressed transcript cache."""
import hashlib
import json
from pathlib import Path
import threading
import time
import urllib.request
import os

LOCK = threading.Lock()
VALUES = dict(jobs_total=0, failures_total=0, cache_hits_total=0, busy=0,
              download_seconds_sum=0, download_seconds_count=0,
              extract_seconds_sum=0, extract_seconds_count=0,
              whisper_seconds_sum=0, whisper_seconds_count=0,
              processing_seconds_sum=0, processing_seconds_count=0)

def add(**deltas):
    with LOCK:
        for name, delta in deltas.items():
            VALUES[name] += delta

def observe(name, seconds):
    add(**{name+'_seconds_sum':seconds, name+'_seconds_count':1})

def heartbeat(url, token):
    http = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    while True:
        with LOCK:
            body = ''.join(f'courselens_media_{k} {v:.6f}\n' for k,v in VALUES.items()).encode()
        req = urllib.request.Request(url+'/snapshot', data=body, headers={'X-Video-Worker-Token':token})
        try:
            with http.open(req, timeout=4):
                pass
        except OSError:
            pass
        time.sleep(5)

def cached(video, model, directory, generate):
    directory.mkdir(parents=True, exist_ok=True)
    digest = hashlib.sha256(b'cl-whisper-beam3-v1')
    for name in ('model.bin','tokenizer.json'):
        file = Path(model)/name
        digest.update(str((file.resolve(),file.stat().st_mtime_ns,file.stat().st_size)).encode())
    with video.open('rb') as source:
        for block in iter(lambda:source.read(1024*1024), b''):
            digest.update(block)
    target = directory/(digest.hexdigest()+'.json')
    try:
        result = json.loads(target.read_text(encoding='utf-8'))
        if result['text'].strip() and 0 < result['durationSeconds'] <= 3600:
            add(cache_hits_total=1)
            return result
    except (OSError, ValueError, TypeError, AttributeError, KeyError):
        pass
    result = generate()
    observe('extract', result.pop('extract'))
    observe('whisper', result.pop('whisper'))
    temp = target.with_suffix('.'+str(os.getpid())+'.tmp')
    try:
        temp.write_text(json.dumps(result, ensure_ascii=False), encoding='utf-8')
        temp.replace(target)
        for old in sorted(directory.glob('*.json'),key=lambda p:p.stat().st_mtime,reverse=True)[128:]:
            old.unlink(missing_ok=True)
    except OSError:
        # Cache errors must not discard a successful transcription.
        pass
    return result
