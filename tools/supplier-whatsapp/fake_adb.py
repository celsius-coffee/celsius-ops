#!/usr/bin/env python3
"""A pretend phone for test_samsung_sender.py: answers the adb commands the sender uses.
State is a JSON file (FAKE_PHONE); "sent" in it lists what left the phone."""
import json, os, re, shlex, sys
from urllib.parse import unquote
from xml.sax.saxutils import quoteattr

P = os.environ["FAKE_PHONE"]
s = json.load(open(P))
cmd = sys.argv[4]
I = "com.whatsapp:id/"


def node(rid, text, y, desc=""):
    s.setdefault("at", {})[str(y)] = rid + "|" + text
    return '<node resource-id=%s text=%s content-desc=%s bounds="[0,%d][100,%d]"/>' % (quoteattr(I + rid if rid else ""), quoteattr(text).replace("\n", "&#10;"), quoteattr(desc), y, y + 10)


def draw():
    s["at"] = {}
    v = s["view"]
    if v == "home": return node("menuitem_overflow", "", 0)
    if v == "menu": return node("", "New group", 0) + node("", "Settings", 20)
    if v == "settings": return node("menuitem_edit_profile", "", 0)
    if v == "profile": return node("", "Tito", 0) + node("", s["number"], 20)
    if v == "picker": return node("menuitem_search", "", 0) + "".join(node("contactpicker_row_name", g, 20 + 20 * i) for i, g in enumerate(s["groups"]) if g.lower().startswith(s.get("typed", "").lower()))
    if v == "chosen": return node("recipients", s["to"], 0) + node("send", "", 20)
    if v == "chat": return node("conversation_contact_name", s["to"], 0) + "".join(node("message_text", t["text"], 20) + node("status", "", 40, s.get("tick", "Delivered")) for t in s["sent"][-1:]) + node("entry", s["boxes"].get(s["to"]) or "Message", 60) + (node("send", "", 80) if s["boxes"].get(s["to"]) else "")


def tap(y):
    rid, text = s["at"].get(str(y - 5), "|").split("|", 1)
    v = s["view"]
    if rid == "menuitem_overflow": s["view"] = "menu"
    elif v == "menu" and text == "Settings": s["view"] = "settings"
    elif rid == "menuitem_edit_profile": s["view"] = "profile"
    elif rid == "contactpicker_row_name": s["to"], s["view"] = text, "chosen"
    elif rid == "send" and v == "chosen": s["view"] = "chat"; s["boxes"][s["to"]] = s["text"] + s.get("garble", "")
    elif rid == "entry": s["focus"] = True
    elif rid == "send" and v == "chat":
        s["sent"].append({"to": s["to"], "text": s["boxes"].pop(s["to"]), "user": s["user"]})
        s["view"] = s.get("after", "chat")


if cmd == "dumpsys power": print("mWakefulness=" + ("Awake" if s.get("awake", True) else "Asleep"))
elif cmd == "dumpsys window policy": print("showing=" + ("true" if s.get("locked") else "false"))
elif cmd == "dumpsys activity activities" and s.get("blank", 0) > 0: s["blank"] -= 1
elif cmd == "dumpsys activity activities" and s.get("app"): print("  topResumedActivity=ActivityRecord{1 u95 %s/.Main t1}" % s["app"])
elif cmd == "dumpsys activity activities":
    print("  topResumedActivity=ActivityRecord{1 u%d com.whatsapp/.%s t1}" % (s["user"], "profile.ProfileInfoActivity" if s["view"] == "profile" else "home.ui.HomeActivity"))
elif cmd.startswith("rm -f"): pass
elif cmd.startswith("uiautomator"): print("<hierarchy>" + draw() + "</hierarchy>")
elif cmd.startswith("am start"):
    a = shlex.split(cmd)
    s["user"] = s.get("force_user", int(a[a.index("--user") + 1]))
    if "android.intent.action.VIEW" in a: s["text"], s["view"], s["typed"] = unquote(a[a.index("-d") + 1].split("?text=")[1]), "picker", ""
    else: s["view"] = "home"
elif cmd.startswith("input tap"): tap(int(cmd.split()[3]))
elif cmd.startswith("input text"): s["typed"] = shlex.split(cmd)[2].replace("%s", " ")
elif cmd == "input keycombination KEYCODE_CTRL_LEFT KEYCODE_A": s["all"] = s.pop("focus", False)
elif cmd == "input keyevent KEYCODE_DEL":
    if s.pop("all", False) and not s.get("stuck"): s["boxes"].pop(s["to"], None)
elif cmd.startswith("input keyevent"): s["view"] = "home"
else: sys.exit("unknown: " + cmd)
json.dump(s, open(P, "w"))
