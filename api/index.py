"""Vercel entry point. Vercel runs this FastAPI app for every /api/* request
(see the rewrite in vercel.json) and serves web/ as static files itself."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from server.app import app  # noqa: E402,F401  (Vercel looks for "app")
