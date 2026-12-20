"""Offline benchmark. Only the supplied sample is processed, no model API calls."""
import tempfile
import time
import json
from worker import ROOT, settings, transcribe, telemetry
from pathlib import Path
from shutil import copyfile

config = settings()
with tempfile.TemporaryDirectory() as tmp:
    video = Path(tmp)/'sample.mp4'
    copyfile(ROOT/'frontend/examples/课堂演示视频.mp4',video)
    results = []
    for mode in ['cold','cached']:
        start = time.perf_counter()
        result = telemetry.cached(video,config['VIDEO_WHISPER_MODEL'],Path(tmp)/'cache',lambda:transcribe(video,config))
        results.append(dict(mode=mode,seconds=round(time.perf_counter()-start,5),duration=result['durationSeconds'],chars=len(result['text'])))
        if mode == 'cold':
            original = result
    assert original == result and telemetry.VALUES['cache_hits_total']==1
    assert 0 <= telemetry.VALUES["extract_seconds_sum"] <= results[0]["seconds"]
    print(json.dumps(dict(runs=results,metrics=telemetry.VALUES),indent=2))
