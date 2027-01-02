"""python3 -m unittest tools/supplier-whatsapp/test_samsung_sender.py
Runs the sender against a pretend phone (fake_adb.py) and a pretend Office. No real phone or Office is touched."""
import fcntl, hashlib, json, os, subprocess, sys, tempfile, threading, unittest
from http.server import BaseHTTPRequestHandler, HTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
GROUP = "Celsius Coffee x Kedai’s"
TEXT = "Hi Ju,\n\nIt's \"fine\" & $HOME `x` 100% ok.\n\nThank you.\nCelsius Coffee Procurement"


class Office(BaseHTTPRequestHandler):
    def log_message(self, *a): pass

    def reply(self, code, body):
        self.send_response(code); self.end_headers(); self.wfile.write(json.dumps(body).encode())

    def do_GET(self):
        o = self.server.o
        o["keys"].append(self.headers["Authorization"])
        self.reply(200, {"sending": o["on"], "messages": [m for m in o["queue"] if o["status"].get(m["id"]) is None] if o["on"] else []})

    def do_POST(self):
        o, b = self.server.o, json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        was, ok = o["status"].get(b["id"]), o.get("claims", True)
        if (b["status"] == "SENDING" and (was or not ok)) or (b["status"] != "SENDING" and was != "SENDING"):
            return self.reply(409, {"error": "no"})
        o["status"][b["id"]] = b["status"]; o["log"].append((b["id"], b["status"], b.get("note")))
        self.reply(200, {"ok": True})


class Sender(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.TemporaryDirectory(); d = self.d.name
        self.srv = HTTPServer(("127.0.0.1", 0), Office)
        self.o = self.srv.o = {"on": True, "queue": [{"id": "1", "supplier": "Kedai", "group": GROUP, "text": TEXT}], "status": {}, "log": [], "keys": []}
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()
        adb = d + "/adb"
        with open(adb, "w") as f: f.write("#!/bin/sh\nexec %s %s/fake_adb.py \"$@\"\n" % (sys.executable, HERE))
        os.chmod(adb, 0o755)
        with open(d + "/c.json", "w") as f: json.dump({"adb": adb, "serial": "X", "android_user": 95}, f)
        self.env = dict(os.environ, OFFICE_URL="http://127.0.0.1:%d" % self.srv.server_port, no_proxy="127.0.0.1", KEY_FILE=d + "/key", SENDER_CONFIG=d + "/c.json",
                        PHONE_LOCK=d + "/lock", SCREEN_WAIT="0.001", FAKE_PHONE=d + "/phone.json")
        self.set_phone()
        self.fingerprint = self.run_it("--make-key").stdout.strip()

    def tearDown(self): self.srv.shutdown(); self.srv.server_close(); self.d.cleanup()

    def set_phone(self, **k):
        with open(self.env["FAKE_PHONE"], "w") as f:
            json.dump(dict({"view": "home", "user": 0, "number": "+60 19-785 1512", "groups": ["Celsius Coffee x Kedai’s (old)", GROUP, "Gosamē x Kedai"], "sent": [], "boxes": {}}, **k), f)

    def sent(self):
        with open(self.env["FAKE_PHONE"]) as f: return json.load(f)["sent"]

    def boxes(self):
        with open(self.env["FAKE_PHONE"]) as f: return json.load(f)["boxes"]

    def run_it(self, *a): return subprocess.run([sys.executable, HERE + "/samsung_sender.py", *a], env=self.env, capture_output=True, text=True, timeout=60)

    def test_sends_the_exact_text_once_to_the_exact_group(self):
        r = self.run_it()
        self.assertEqual(self.sent(), [{"to": GROUP, "text": TEXT, "user": 95}], r.stdout + r.stderr)
        self.assertEqual([x[1] for x in self.o["log"]], ["SENDING", "SENT"])
        self.run_it()
        self.assertEqual(len(self.sent()), 1)

    def test_key_stays_on_the_mac(self):
        with open(self.env["KEY_FILE"]) as f: key = f.read()
        self.assertEqual(self.fingerprint, hashlib.sha256(key.encode()).hexdigest())
        self.assertEqual(os.stat(self.env["KEY_FILE"]).st_mode & 0o777, 0o600)
        self.run_it(); self.assertEqual(self.o["keys"][0], "Bearer " + key)

    def test_does_nothing_while_off(self):
        self.o["on"] = False
        os.remove(self.env["SENDER_CONFIG"])  # the phone is not even looked up
        self.assertIn("switched off", self.run_it().stdout)
        self.assertEqual((self.sent(), self.o["log"]), ([], []))

    def test_stops_and_keeps_the_message_waiting(self):
        for bad in [{"number": "+60 12-345 6789"}, {"locked": True}, {"awake": False}, {"force_user": 0}, {"app": "com.android.chrome"}, {"blank": 10 ** 6}]:
            with self.subTest(bad):
                self.set_phone(**bad); r = self.run_it()
                self.assertEqual((r.returncode, self.sent(), self.o["log"]), (1, [], []), r.stdout + r.stderr)

    def test_asks_again_while_android_switches_screens(self):
        self.set_phone(blank=4); r = self.run_it()
        self.assertEqual(len(self.sent()), 1, r.stdout + r.stderr)

    def test_waits_while_another_program_has_the_phone(self):
        with open(self.env["PHONE_LOCK"], "a") as f:
            fcntl.flock(f, fcntl.LOCK_EX); r = self.run_it()
        self.assertIn("in use", r.stdout); self.assertEqual((self.sent(), self.o["log"]), ([], []))

    def test_tells_office_when_the_group_or_text_is_wrong(self):
        for bad in [{"groups": ["Celsius Coffee x Kedai’s (old)"]}, {"groups": [GROUP, GROUP]}, {"garble": " extra"}]:
            with self.subTest(bad):
                self.o["status"].clear(); self.o["log"].clear(); self.set_phone(**bad); r = self.run_it()
                self.assertEqual((self.sent(), [x[1] for x in self.o["log"]]), ([], ["SENDING", "FAILED"]), r.stdout + r.stderr)

    def test_does_not_send_what_office_no_longer_allows(self):
        self.o["claims"] = False; self.run_it(); self.assertEqual((self.sent(), self.boxes()), ([], {}))

    def test_leaves_a_persons_draft_alone_and_says_so(self):
        self.set_phone(garble=" and my own words")
        self.assertIn("CHECK THE PHONE", self.run_it().stdout)
        self.assertEqual((self.sent(), self.boxes()), ([], {GROUP: TEXT + " and my own words"}))

    def test_says_when_its_text_could_not_be_cleared(self):
        self.set_phone(stuck=True)
        r = self.run_it("--rehearse", GROUP)
        self.assertIn("CHECK THE PHONE", r.stdout); self.assertEqual((r.returncode, self.sent()), (1, []))

    def test_never_sends_again_when_unsure(self):
        for odd in [{"after": "home"}, {"tick": "Pending"}]:
            with self.subTest(odd):
                self.o["status"].clear(); self.o["log"].clear(); self.set_phone(**odd)
                self.assertIn("UNSURE", self.run_it().stdout); self.run_it()
                self.assertEqual((len(self.sent()), [x[1] for x in self.o["log"]]), (1, ["SENDING"]))

    def test_check_and_rehearsal_send_nothing(self):
        self.assertIn("Ready", self.run_it("--check").stdout)
        r = self.run_it("--rehearse", GROUP)
        self.assertIn("Nothing was sent", r.stdout, r.stdout + r.stderr); self.assertEqual((self.sent(), self.o["log"], self.boxes()), ([], [], {}))

    def test_send_test_goes_once_to_the_test_chat_only_without_office(self):
        self.o["on"] = False
        r = self.run_it("--send-test")
        self.assertIn("No test_chat", r.stdout); self.assertEqual(self.sent(), [])
        with open(self.env["SENDER_CONFIG"]) as f: c = json.load(f)
        with open(self.env["SENDER_CONFIG"], "w") as f: json.dump(dict(c, test_chat="Our Own"), f)
        self.assertIn("0 chats named", self.run_it("--send-test").stdout); self.assertEqual(self.sent(), [])
        self.set_phone(groups=["Our Own", "Our Own 2"])
        r = self.run_it("--send-test")
        self.assertIn("sent once", r.stdout, r.stdout + r.stderr)
        self.assertEqual([x["to"] for x in self.sent()], ["Our Own"]); self.assertIn("This is a test", self.sent()[0]["text"]); self.assertEqual(self.o["log"], [])
        self.set_phone(groups=["Our Own"], tick="")
        r = self.run_it("--send-test")
        self.assertIn("UNSURE", r.stdout); self.assertEqual(len(self.sent()), 1)


if __name__ == "__main__": unittest.main()
