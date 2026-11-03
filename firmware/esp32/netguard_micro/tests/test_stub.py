import json
from pathlib import Path
import sys
import threading
import unittest
import urllib.error
import urllib.request

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))
from register_stub import RegisterServer


class StubContract(unittest.TestCase):
    def setUp(self):
        self.server = RegisterServer(("127.0.0.1", 0))
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.url = f"http://127.0.0.1:{self.server.server_port}/api/v1/nodes/register"
        self.data = dict(nodeId="esp32-stub-test", firmwareVersion="1.0.0", ipAddress="192.168.50.15", logicalSegment="lab-b")

    def tearDown(self):
        self.server.shutdown()
        self.thread.join()
        self.server.server_close()

    def post(self, body=None):
        request = urllib.request.Request(self.url, json.dumps(body or self.data).encode(), headers={"Content-Type": "application/json"})
        with urllib.request.urlopen(request, timeout=2) as response:
            self.assertEqual(200, response.status)
            return json.load(response)

    def test_upsert_preserves_creation(self):
        first = self.post()
        self.data["ipAddress"] = "192.168.50.16"
        second = self.post()
        self.assertEqual(first["registeredAt"], second["registeredAt"])
        self.assertEqual("192.168.50.16", second["ip"])
        self.assertEqual(1, len(self.server.nodes))

    def test_400_and_strict_fields(self):
        with self.assertRaises(urllib.error.HTTPError) as err:
            self.post({**self.data, "operatorJwt": "forbidden"})
        self.assertEqual(400, err.exception.code)
        err.exception.close()
        self.server.mode = "400"
        with self.assertRaises(urllib.error.HTTPError) as err:
            self.post()
        self.assertEqual(400, err.exception.code)
        err.exception.close()

    def test_transient_outage(self):
        self.server.fail_first = 2
        for _ in range(2):
            with self.assertRaises(urllib.error.HTTPError) as err:
                self.post()
            self.assertEqual(503, err.exception.code)
            err.exception.close()
        self.assertEqual("ACTIVE", self.post()["status"])


if __name__ == "__main__":
    unittest.main()
