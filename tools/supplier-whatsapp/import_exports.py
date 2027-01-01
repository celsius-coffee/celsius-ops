#!/usr/bin/env python3
"""Puts the supplier chats exported from WhatsApp into Office once, so the buyer agent knows the months before
019-785 1512 joined the groups. Text only: photos and files stay where they are, and only their names go in.

  import_exports.py --dry-run FOLDER MAP    count what would go in; sends nothing
  import_exports.py FOLDER MAP              send it (the same export twice adds nothing)

MAP is a JSON file: {"chats": {"<export's name>": {"jid": "...@g.us", "group": "...", "before": "2026-12-28T06:00:00Z"}},
"us": {"<our person's name in the export>": "<their WhatsApp id, or empty>"}}. Only chats in the map are read, and
only messages older than "before", where the live copy in Office starts. Undo: delete the rows whose id starts with "export:".
"""
import datetime as dt
import hashlib
import json
import os
import re
import sys
import urllib.request
import zipfile

OFFICE = os.environ.get("OFFICE_URL", "https://backoffice.celsiuscoffee.com")
KEY_FILE = os.path.expanduser(os.environ.get("KEY_FILE", "~/.celsius-supplier-sender-key"))
MYT = dt.timezone(dt.timedelta(hours=8))
LINE = re.compile(r"^\u200e?\[(\d{1,2})/(\d{1,2})/(\d{2,4}), (\d{1,2}):(\d{2}):(\d{2})(?:\s?([AP]M))?\] (.*?): ?(.*)$")
MARKS = re.compile("[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]")
MEDIA = re.compile(r"<attached: ([^>]*)>|(?:(.*?\.\w{2,5}) \u2022.*?)?\u200e?\b(image|document|audio|video|sticker|GIF|Contact card) omitted", re.S)


def messages(text):
    """(time, sender, body) in order. A line without a date belongs to the message above it."""
    out = []
    for raw in text.replace("\r", "").replace("\u202f", " ").split("\n"):
        m = LINE.match(raw)
        if m:
            d, mo, y, h, mi, s = (int(x) for x in m.groups()[:6])
            h = h % 12 + (12 if m[7] == "PM" else 0) if m[7] else h
            out.append([dt.datetime(y + 2000 if y < 100 else y, mo, d, h, mi, s, tzinfo=MYT), MARKS.sub("", m[8]).strip(" ~"), m[9]])
        elif out:
            out[-1][2] += "\n" + raw
    return out


def convert(name, text, chat, us):
    """What Office's sync takes, for one chat."""
    before = dt.datetime.fromisoformat(chat["before"].replace("Z", "+00:00"))
    out, seen = [], {}
    for at, sender, body in messages(text):
        media = MEDIA.search(body)
        # WhatsApp's own notices (joined, deleted, encrypted, calls) start with an invisible mark
        if at >= before or sender == chat["group"] or (body.startswith("\u200e") and not media):
            continue
        kind, file_name = "text", None
        if media:
            file_name = MARKS.sub("", media[1] or media[2] or "").strip() or None
            ext = (file_name or "").rsplit(".", 1)[-1].lower()
            kind = "image" if media[3] == "image" or ext in ("jpg", "jpeg", "png") else "document" if media[3] == "document" or ext in ("pdf", "xlsx", "docx", "csv") else "other"
            body = body[:media.start()] + body[media.end():]
        body = MARKS.sub("", body).replace("<This message was edited>", "").strip()
        # a file's line also carries its own title: "invoice.pdf • 1 page"
        titled = re.match(r"([^\n]+\.\w{2,5}) \u2022[^\n]*", body) if media else None
        if titled:
            file_name, body = titled[1], body[titled.end():].strip()
        if not body and kind == "text":
            continue
        key = "|".join([chat["jid"], at.isoformat(), sender, body, file_name or ""])
        seen[key] = seen.get(key, 0) + 1
        ours = sender in us
        out.append({"id": "export:" + hashlib.sha256(("%s|%d" % (key, seen[key])).encode()).hexdigest()[:40], "group": chat["jid"], "at": int(at.timestamp()),
                    "fromUs": ours and not us[sender], "senderId": us[sender] if ours and us[sender] else "export:" + sender,
                    "sender": sender, "type": kind, "body": body or None, "fileName": file_name})
    return out


def read(folder, name):
    txt = os.path.join(folder, name + ".txt")
    if os.path.exists(txt):
        with open(txt, encoding="utf-8", errors="replace") as f:
            return f.read()
    for base in (name, "WhatsApp Chat - " + name):
        path = os.path.join(folder, base + ".zip")
        if os.path.exists(path):
            with zipfile.ZipFile(path) as z:
                return z.read("_chat.txt").decode("utf-8", "replace")
    return None


def main(args):
    dry = args[:1] == ["--dry-run"]
    args = args[1:] if dry else args
    if len(args) != 2:
        print(__doc__)
        return 2
    with open(args[1], encoding="utf-8") as f:
        plan = json.load(f)
    missing = 0
    for name, chat in plan["chats"].items():
        text = read(args[0], name)
        if text is None:
            missing += 1
            print("%s: no export found" % name)
            continue
        found = convert(name, text, chat, plan["us"])
        if dry:
            print("%s: %d messages, %d from our side" % (name, len(found), sum(m["fromUs"] or m["sender"] in plan["us"] for m in found)))
            continue
        added = 0
        for i in range(0, len(found), 500):
            with open(KEY_FILE) as f:
                key = f.read().strip()
            req = urllib.request.Request(OFFICE + "/api/inventory/supplier-groups/sync", method="POST", data=json.dumps({"groups": [], "messages": found[i:i + 500]}).encode(),
                                         headers={"Authorization": "Bearer " + key, "Content-Type": "application/json", "User-Agent": "celsius-supplier-import"})
            with urllib.request.urlopen(req, timeout=60) as r:
                added += json.load(r)["added"]
        print("%s: %d added, %d already in" % (name, added, len(found) - added))
    return 1 if missing else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
