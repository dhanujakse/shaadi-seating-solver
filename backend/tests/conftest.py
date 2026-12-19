import os
import tempfile

os.environ["LOCAL_DATA_DIR"] = tempfile.mkdtemp(prefix="shaadi-test-")
os.environ["STORAGE_BACKEND"] = "local"
os.environ["IGNORE_ENV_FILE"] = "1"  # tests never use real Google or mail settings
