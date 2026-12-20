import os
from pathlib import Path

# Store model, secrets and incident history outside the checkout.
root = Path(os.environ.get('WATCH_DATA', '~/Library/Application Support/S7Watch')).expanduser()
root.mkdir(mode=0o700, parents=True, exist_ok=True)
