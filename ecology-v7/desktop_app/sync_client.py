"""Read-only R2 client; never queue or submit interventions."""
import json
import urllib.request

from world import SCHEMA, digest


class SyncClient:
    def __init__(self, base="http://127.0.0.1:8878"):
        self.base = base.rstrip("/")
        self.http = urllib.request.build_opener(urllib.request.ProxyHandler({}))

    def _req(self, path):
        req = urllib.request.Request(self.base + path, headers={"Accept": "application/json"})
        with self.http.open(req, timeout=3) as response:
            return json.load(response)

    def pull(self):
        state = self._req("/state")
        if state.get("schema") != SCHEMA or digest(state["ecology"]) != state["digest"]:
            raise ValueError("incompatible or corrupt authority response")
        return state
