import os
import tempfile

os.environ["LOCAL_DATA_DIR"] = tempfile.mkdtemp(prefix="shaadi-test-")
os.environ["STORAGE_BACKEND"] = "local"
