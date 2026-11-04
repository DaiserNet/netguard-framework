"""Compiles the actual pure C core + TCP engine with Unity from installed IDF.
Socket calls are instrumented: these are unit tests, not physical network evidence.
"""
import os
from pathlib import Path
import subprocess
import sys

root = Path(__file__).resolve().parents[1]
idf = Path(os.environ.get("IDF_PATH", str(Path.home()/".espressif/v6.1/esp-idf")))
unity = idf / "components/unity/unity/src"
cjson = root / "managed_components/espressif__cjson/cJSON"
if not (cjson / "cJSON.c").exists():
    sys.exit("Run idf.py reconfigure/build first to resolve pinned cJSON dependency")
out = root / "tests/out"
out.mkdir(exist_ok=True)
binary = out / ("test_core.exe" if os.name == "nt" else "test_core")
cmd = [os.environ.get("CC", "gcc"), "-std=c11", "-Wall", "-Wextra", "-Werror",
       "-D_POSIX_C_SOURCE=200809L",
       "-Wno-unused-parameter", "-DNG_TCP_TEST", "-DUNITY_INCLUDE_DOUBLE",
       "-I" + str(unity), "-I" + str(cjson), "-I" + str(root / "components/ng_core"),
       "-I" + str(root / "tests"), str(unity / "unity.c"), str(cjson / "cJSON.c"),
       str(root / "components/ng_core/ng_core.c"), str(root / "components/ng_core/ng_tcp.c"),
       str(root / "components/ng_core/ng_presence.c"),
       str(root / "tests/test_core.c"), "-o", str(binary)]
subprocess.run(cmd, check=True)
subprocess.run([str(binary)], check=True)
