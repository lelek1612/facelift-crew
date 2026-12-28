"""Language pack for content detection. SITE_LANG = pack name in locales/ (default "en") or a path to a .json file."""
import json, os

_DIR = os.path.join(os.path.dirname(os.path.realpath(__file__)), "..", "locales")
_name = os.environ.get("SITE_LANG") or "en"
with open(_name if _name.endswith(".json") else os.path.join(_DIR, _name + ".json"), encoding="utf-8") as f:
    L = json.load(f)
