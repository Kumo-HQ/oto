"""Oto's optional, offline Music2Emo adapter. Input is the original audio on stdin."""
import contextlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

root = Path.cwd() / "Music2Emotion"
os.environ.update(HF_HUB_OFFLINE="1", OMP_NUM_THREADS="4", OPENBLAS_NUM_THREADS="2")
sys.path.insert(0, str(root))

def analyze():
    import torch
    import numpy as np
    import imageio_ffmpeg
    torch.serialization.add_safe_globals([np.core.multiarray.scalar, np.dtype,
        np.dtypes.Float64DType, np.dtypes.Float32DType, np.core.multiarray._reconstruct, np.ndarray])
    # The upstream demo uses relative paths and clears its output folders.
    # Give each invocation its own scratch directory and keep model data read-only.
    src = (root / "music2emo.py").read_text("utf8")
    src = src.replace("import gradio as gr", "").replace("weights_only=False","weights_only=True")
    src = src.replace("'m-a-p/MERT-v1-95M'", "str(ROOT / 'mert95')")
    src = src.replace('"saved_models/J_all.ckpt"', 'str(ROOT / "saved_models/J_all.ckpt")')
    src = src.replace("'inference/data/", "'./inference/data/")
    for quote in ["'", '"']:
        src = src.replace(quote+"./inference/data/", "DATA + "+quote)
    src = src.replace("return model_output_dic",
        'model_output_dic["scores"]=dict(zip(mood_list,probs.squeeze().tolist()))\n        return model_output_dic')
    namespace = dict(ROOT=root, DATA=(root / "inference/data").as_posix()+"/",__name__="oto_worker")
    exec(compile(src, "music2emo.py", "exec"), namespace)
    model = namespace["Music2emo"]()
    with torch.no_grad():
        result = model.predict("track.wav")
    return {"valence":round(result["valence"],2), "energy":round(result["arousal"],2),
            "scores":{k:round(v,4) for k,v in result["scores"].items()},"model":"music2emo-J_all"}

with contextlib.redirect_stdout(sys.stderr), tempfile.TemporaryDirectory(prefix="oto-mood-") as scratch:
    old = Path.cwd()
    try:
        os.chdir(scratch)
        import imageio_ffmpeg
        subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(),"-nostdin","-loglevel","error",
            "-protocol_whitelist","pipe","-i","pipe:0","-vn","-ac","1","-ar","24000","track.wav"],
            stdin=sys.stdin.buffer,check=True,timeout=120,creationflags=getattr(subprocess,"CREATE_NO_WINDOW",0))
        result = analyze()
    finally:
        os.chdir(old)
print(json.dumps(result,allow_nan=False))
