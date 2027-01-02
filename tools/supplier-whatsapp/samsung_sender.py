#!/usr/bin/env python3
"""Sends approved supplier messages from 019-785 1512 on the USB-connected Samsung.

Office decides what may go out: this asks Office for messages a person approved
and gets none while sending is switched off. Then, for one message at a time:
  1. take the phone's shared lock, and check that it is awake and unlocked;
  2. open the WhatsApp copy that holds 019-785 1512 and read the number on its
     own profile page;
  3. hand the exact text to the one group with exactly that name: WhatsApp opens
     the chat with the text in the message box, not sent;
  4. read the group and the text back from the screen, claim the message in
     Office, read the screen again, and tap Send once.
Anything unexpected stops it before Send, and our text is taken out of the
message box again. After Send it never tries again: a
message it cannot see in the group stays "being sent" in Office for a person to
check on the phone.

  samsung_sender.py --make-key          make this Mac's key; prints only its fingerprint
  samsung_sender.py --check             check the lock, the phone and the number; opens no chat
  samsung_sender.py --rehearse GROUP    go as far as the Send button with the test message, then clear it and back out
  samsung_sender.py --send-test         really send one fixed test message to "test_chat" in the settings, nobody else
  samsung_sender.py                     send what Office has approved (launchd runs this)

Settings: ~/.celsius-supplier-sender.json {"serial": "...", "android_user": 95, "adb": "/path/to/adb"}
For --send-test, add "test_chat": the exact name of our own chat on the phone.
"""
import fcntl
import hashlib
import json
import os
import re
import secrets
import shlex
import subprocess
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET

OFFICE = os.environ.get("OFFICE_URL", "https://backoffice.celsiuscoffee.com")
KEY_FILE = os.path.expanduser(os.environ.get("KEY_FILE", "~/.celsius-supplier-sender-key"))
CONFIG = os.path.expanduser(os.environ.get("SENDER_CONFIG", "~/.celsius-supplier-sender.json"))
# The same lock the other program on this phone takes: held for the whole job.
LOCK = os.environ.get("PHONE_LOCK", "/Users/Shared/samsung-whatsapp.lock")
WAIT = float(os.environ.get("SCREEN_WAIT", "1.0"))
NUMBER = "60197851512"
PKG = "com.whatsapp"
DUMP = "/data/local/tmp/celsius-sender.xml"
# written like a real message: several lines, an apostrophe and the sign-off
TEST_MESSAGE = "Hi,\n\nThis is a test from the Celsius supplier messages. Please ignore, there's nothing to do.\n\nThanks,\nTito, Celsius Coffee"


class Stop(Exception):
    """The phone, the account or Office is not as it must be: nothing was sent, and messages keep waiting."""


class Refuse(Exception):
    """This one message can't be sent as it is: nothing was sent, and Office is told why."""


def same(a, b):
    """Equal text, whatever way the phone writes spaces, line ends and invisible direction marks."""
    def flat(s):
        s = unicodedata.normalize("NFC", s or "").replace("\r", "")
        return re.sub(r"\s+", " ", re.sub("[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]", "", s)).strip()
    return flat(a) == flat(b)


class Phone:
    def __init__(self, adb, serial, user):
        self.adb, self.serial, self.user = adb, serial, int(user)
        self.typed = False  # our text may be in a chat's message box

    def shell(self, command, timeout=30):
        try:
            p = subprocess.run([self.adb, "-s", self.serial, "shell", command], capture_output=True, timeout=timeout)
        except (OSError, subprocess.TimeoutExpired) as e:
            raise Stop("The phone did not answer: %s" % type(e).__name__)
        if p.returncode != 0:
            raise Stop("The phone refused a step: %s" % p.stderr.decode("utf-8", "replace").strip()[:200])
        return p.stdout.decode("utf-8", "replace")

    def ready(self):
        if "mWakefulness=Awake" not in self.shell("dumpsys power"):
            raise Stop("The phone is asleep. Someone must wake and unlock it.")
        if re.search(r"(isKeyguardShowing|mShowingLockscreen|mDreamingLockscreen|showing)=true", self.shell("dumpsys window policy")):
            raise Stop("The phone is locked. Someone must unlock it.")

    def foreground(self):
        """The screen on top must be WhatsApp of the right user, before anything is read or tapped."""
        for _ in range(6):
            top = re.findall(r"topResumedActivity=.*", self.shell("dumpsys activity activities"))
            if top:
                break
            # between two screens Android names no app for a moment: ask again, never go on without an answer
            time.sleep(WAIT)
        if not top or not all(re.search(r"\bu%d %s/" % (self.user, re.escape(PKG)), t) for t in top):
            raise Stop("WhatsApp of user %d is not on top: %s" % (self.user, (top or ["nothing"])[0][:120]))
        return top[0]

    def screen(self):
        self.foreground()
        # the old file goes first: a dump that fails must not leave an old screen to read
        self.shell("rm -f %s" % DUMP)
        xml = self.shell("uiautomator dump %s >/dev/null 2>&1; cat %s && rm -f %s" % (DUMP, DUMP, DUMP))
        try:
            nodes = list(ET.fromstring(xml[xml.index("<"):]).iter("node"))
        except (ValueError, ET.ParseError):
            raise Stop("The phone's screen could not be read")
        self.foreground()
        return nodes

    def wait_for(self, what, test, tries=8):
        for _ in range(tries):
            found = test(self.screen())
            # an element with nothing inside it counts as false, so ask for None
            if found is not None:
                return found
            time.sleep(WAIT)
        raise Stop("The phone did not show %s" % what)

    def tap(self, node):
        m = re.match(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]$", node.get("bounds", ""))
        if not m:
            raise Stop("A button had no place on the screen")
        x1, y1, x2, y2 = map(int, m.groups())
        if x2 <= x1 or y2 <= y1:
            raise Stop("A button had no size on the screen")
        self.foreground()
        self.shell("input tap %d %d" % ((x1 + x2) // 2, (y1 + y2) // 2))

    def back(self, times=1):
        for _ in range(times):
            self.shell("input keyevent KEYCODE_BACK")
            time.sleep(WAIT / 2)

    def type_ascii(self, text):
        self.foreground()
        self.shell("input text %s" % shlex.quote(text.replace(" ", "%s")))


def by_id(nodes, *ids):
    want = {"%s:id/%s" % (PKG, i) for i in ids}
    return [n for n in nodes if n.get("resource-id") in want]


def one(nodes, *ids):
    found = by_id(nodes, *ids)
    return found[0] if len(found) == 1 else None


def open_home(phone):
    phone.shell("am start --user %d -n %s/.Main" % (phone.user, PKG))
    for _ in range(5):
        time.sleep(WAIT)
        nodes = phone.screen()
        if one(nodes, "menuitem_overflow") is not None and not by_id(nodes, "entry"):
            return nodes
        phone.back()
        phone.shell("am start --user %d -n %s/.Main" % (phone.user, PKG))
    raise Stop("WhatsApp's chat list did not open")


PHONE_TEXT = re.compile(r"^\+?\d[\d\s()\-\u2010-\u2015]{7,}\d$")


def check_number(phone):
    """Read the number on the account's own profile page. Every send depends on it."""
    phone.tap(one(open_home(phone), "menuitem_overflow"))
    phone.tap(phone.wait_for("the menu", lambda ns: next((n for n in ns if n.get("text") == "Settings"), None)))
    phone.tap(phone.wait_for("Settings", lambda ns: one(ns, "menuitem_edit_profile")))

    def numbers(nodes):
        if "ProfileInfoActivity" not in phone.foreground():
            return None
        clean = [re.sub("[\u200b-\u200f\u202a-\u202e\u2060-\u2069]", "", n.get("text") or "").strip() for n in nodes]
        return {re.sub(r"\D", "", t) for t in clean if PHONE_TEXT.match(t)} or None
    found = phone.wait_for("the profile page", numbers)
    if found != {NUMBER}:
        raise Stop("The open WhatsApp account is not 019-785 1512. Nothing was sent.")
    phone.back(2)


def search_words(name):
    """The start of the group's name the phone can type: plain letters, numbers and spaces."""
    words = re.match(r"[A-Za-z0-9 ]*", name).group(0).strip()
    if len(words) < 4:
        raise Refuse("The group's name can't be typed on the phone")
    return words


def prepare(phone, group, text):
    """Hand the text to the one group with this exact name, up to the chat's own Send button."""
    # A share (ACTION_SEND) makes Samsung ask which WhatsApp copy to use; this link opens the right user's copy directly.
    link = "whatsapp://send?text=" + urllib.parse.quote(text, safe="")
    phone.shell("am start --user %d -a android.intent.action.VIEW -p %s -d %s" % (phone.user, PKG, shlex.quote(link)))
    time.sleep(WAIT)
    phone.tap(phone.wait_for("the list of chats to send to", lambda ns: one(ns, "menuitem_search")))
    time.sleep(WAIT)
    phone.type_ascii(search_words(group))
    time.sleep(WAIT * 2)
    rows = [n for n in by_id(phone.screen(), "contactpicker_row_name") if same(n.get("text"), group)]
    if len(rows) != 1:
        raise Refuse("The phone shows %d chats named exactly \"%s\"" % (len(rows), group))
    phone.tap(rows[0])
    time.sleep(WAIT)

    def chosen(nodes):
        r = one(nodes, "recipients")
        return r if r is not None and same(r.get("text"), group) else None
    phone.wait_for("only this group as chosen", chosen)
    # this button sends nothing: it opens the chat with the text in the message box
    button = phone.wait_for("the next button", lambda ns: one(ns, "send") if chosen(ns) is not None else None)
    phone.typed = True
    phone.tap(button)
    try:
        phone.wait_for("the text in the chat", lambda ns: message_box(ns, group, text))
    except Stop:
        pass  # verified_send says what is wrong
    return verified_send(phone, group, text)


def message_box(nodes, group, text):
    """The chat's message box, only in exactly this chat and holding exactly this text."""
    who, box = one(nodes, "conversation_contact_name"), one(nodes, "entry")
    return box if who is not None and same(who.get("text"), group) and box is not None and same(box.get("text"), text) else None


def verified_send(phone, group, text):
    """The Send button, only when the screen shows exactly this group and exactly this text."""
    nodes = phone.screen()
    who, send = one(nodes, "conversation_contact_name"), one(nodes, "send")
    if who is None or not same(who.get("text"), group):
        raise Refuse("The phone did not open this group")
    if message_box(nodes, group, text) is None:
        raise Refuse("The text on the phone is not the approved text. Someone may have left a draft there")
    if send is None:
        raise Stop("The Send button was not found. Seen: %s" % ", ".join(
            "%s (%s)" % (n.get("resource-id"), n.get("content-desc")) for n in nodes if n.get("clickable") == "true" and n.get("content-desc"))[:600])
    return send


def discard(phone, group, text):
    """Before Send only: take our text out of the message box, so nobody sends it by accident, and go back."""
    if phone.typed:
        try:
            # only our own text: a person's draft is never touched
            box = message_box(phone.screen(), group, text)
            if box is None:
                raise Stop("The message box does not hold exactly our text")
            phone.tap(box)
            time.sleep(WAIT)
            if message_box(phone.screen(), group, text) is None:
                raise Stop("The message box changed")
            phone.shell("input keycombination KEYCODE_CTRL_LEFT KEYCODE_A")
            phone.shell("input keyevent KEYCODE_DEL")
            phone.wait_for("an empty message box", lambda ns: next((n for n in by_id(ns, "entry") if same(n.get("text"), "") or same(n.get("text"), "Message")), None))
            phone.typed = False
        except Stop as e:
            print("CHECK THE PHONE: unsent text may be left in the message box of \"%s\". %s" % (group, e))
    phone.back(4)


def was_sent(phone, group, text):
    """Seen in the group as our newest message, with a sent tick. False means unsure, never "not sent"."""
    for _ in range(10):
        time.sleep(WAIT)
        try:
            nodes = phone.screen()
        except Stop:
            continue
        title = one(nodes, "conversation_contact_name")
        if title is None or not same(title.get("text"), group):
            continue
        if message_box(nodes, group, text) is not None:
            continue  # still in the box: an older message with the same words proves nothing
        bubbles, ticks = by_id(nodes, "message_text"), by_id(nodes, "status")
        if bubbles and ticks and same(bubbles[-1].get("text"), text) and (ticks[-1].get("content-desc") or "") in ("Sent", "Delivered", "Read"):
            return True
    return False


def office(method, body=None):
    with open(KEY_FILE) as f:
        key = f.read().strip()
    req = urllib.request.Request(OFFICE + "/api/inventory/supplier-outbox/phone", method=method, data=json.dumps(body).encode() if body else None,
                                 headers={"Authorization": "Bearer " + key, "Content-Type": "application/json", "User-Agent": "celsius-supplier-sender"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status, json.load(r)
    except urllib.error.HTTPError as e:
        try:
            return e.code, json.load(e)
        except ValueError:
            return e.code, {}
    except (OSError, ValueError) as e:
        raise Stop("Office did not answer: %s" % type(e).__name__)


def claim(mid):
    code, out = office("POST", {"id": mid, "status": "SENDING"})
    if code != 200:
        print("Office said not to send %s: %s" % (mid, out.get("error", code)))
    return code == 200


def close(mid, status, note=None):
    # the phone has done its part: only the report is tried again
    for n in range(4):
        try:
            code, _ = office("POST", {"id": mid, "status": status, "note": note})
            if code in (200, 409):
                return
        except Stop:
            pass
        time.sleep(WAIT * 2 ** n)
    print("Office could not be told that %s is %s" % (mid, status))


def send(phone, m):
    """One message. True when it is in the group; stops the run when that is unsure."""
    try:
        phone.ready()
        check_number(phone)
        prepare(phone, m["group"], m["text"])
    except Refuse as e:
        discard(phone, m["group"], m["text"])
        if claim(m["id"]):
            close(m["id"], "FAILED", "Not sent. %s" % e)
        print("Not sent: %s" % e)
        return False
    except Stop:
        discard(phone, m["group"], m["text"])
        raise
    try:
        claimed = claim(m["id"])
    except Stop:
        discard(phone, m["group"], m["text"])
        raise
    if not claimed:
        discard(phone, m["group"], m["text"])
        return False
    try:
        button = verified_send(phone, m["group"], m["text"])
    except (Refuse, Stop) as e:
        close(m["id"], "FAILED", "Not sent. The phone's screen changed: %s" % e)
        discard(phone, m["group"], m["text"])
        raise Stop("The screen changed just before sending. Nothing was sent.")
    # From here it may have gone out, whatever happens next: never tapped twice.
    try:
        phone.tap(button)
        sent = was_sent(phone, m["group"], m["text"])
    except Stop:
        sent = False
    if not sent:
        raise Stop("UNSURE: message %s to \"%s\" may have gone out. Check the group on the phone." % (m["id"], m["group"]))
    phone.typed = False
    close(m["id"], "SENT")
    print("Sent to %s" % m["group"])
    return True


def send_test(phone, chat):
    """The same steps as a real message, without Office: one fixed text to our own chat, tapped once."""
    try:
        phone.ready()
        check_number(phone)
        prepare(phone, chat, TEST_MESSAGE)
        button = verified_send(phone, chat, TEST_MESSAGE)
    except (Refuse, Stop):
        discard(phone, chat, TEST_MESSAGE)
        raise
    try:
        phone.tap(button)
        sent = was_sent(phone, chat, TEST_MESSAGE)
    except Stop:
        sent = False
    if not sent:
        raise Stop("UNSURE: the test may have gone out. Check the chat on the phone, don't run it again.")
    phone.shell("input keyevent KEYCODE_HOME")


def connect():
    try:
        with open(CONFIG) as f:
            c = json.load(f)
        return Phone(c["adb"], c["serial"], c["android_user"])
    except (OSError, ValueError, KeyError, TypeError):
        raise Stop("No phone settings in %s" % CONFIG)


class PhoneLock:
    def __enter__(self):
        try:
            self.f = open(LOCK, "a")
            fcntl.flock(self.f, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise Stop("The phone is in use by another program. Trying again next time.")
        except OSError as e:
            raise Stop("The phone's lock could not be taken: %s" % e)

    def __exit__(self, *_):
        self.f.close()


def main(args):
    if args == ["--make-key"]:
        if not os.path.exists(KEY_FILE):
            with os.fdopen(os.open(KEY_FILE, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w") as f:
                f.write(secrets.token_hex(32))
        with open(KEY_FILE) as f:
            print(hashlib.sha256(f.read().strip().encode()).hexdigest())
        return 0
    if args == ["--check"]:
        phone = connect()
        with PhoneLock():
            phone.ready()
            check_number(phone)
            phone.shell("input keyevent KEYCODE_HOME")  # the phone is shared: don't leave WhatsApp open
        print("Ready: 019-785 1512 is open on the phone. No chat was opened.")
        return 0
    if len(args) == 2 and args[0] == "--rehearse":
        phone = connect()
        with PhoneLock():
            phone.ready()
            check_number(phone)
            try:
                prepare(phone, args[1], TEST_MESSAGE)
            finally:
                discard(phone, args[1], TEST_MESSAGE)
            if phone.typed:
                return 1
        print("The group and the text were right, up to the Send button. Nothing was sent.")
        return 0
    if args == ["--send-test"]:
        phone = connect()
        with open(CONFIG) as f:
            chat = json.load(f).get("test_chat")
        if not chat:
            raise Stop("No test_chat in %s" % CONFIG)
        with PhoneLock():
            send_test(phone, chat)
        print("The test message was sent once and is in the chat.")
        return 0
    if args:
        print(__doc__)
        return 2
    if not os.path.exists(KEY_FILE):
        raise Stop("No key on this Mac yet: run with --make-key first")
    code, out = office("GET")
    if code != 200:
        raise Stop("Office refused this Mac's key (%s)" % code)
    if not out.get("sending"):
        print("Sending is switched off in Office")
        return 0
    if not out["messages"]:
        return 0
    phone = connect()
    with PhoneLock():
        for m in out["messages"]:
            send(phone, m)
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main(sys.argv[1:]))
    except (Stop, Refuse) as e:
        print("Stopped: %s" % e)
        sys.exit(1)
