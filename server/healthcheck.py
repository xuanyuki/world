"""Docker health check. The internal port stays fixed under host remapping."""
from contextlib import closing
from http.client import HTTPConnection
import json
import sys

with closing(HTTPConnection("127.0.0.1", 8765, timeout=3)) as connection:
    connection.request("GET", "/health.json")
    response = connection.getresponse()
    if response.status != 200:
        sys.exit(f"HTTP {response.status}")
    report = json.load(response)
    if not report["ok"]:
        sys.exit("、".join(report["issues"]))
