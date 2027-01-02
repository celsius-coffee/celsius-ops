# Supplier WhatsApp, 019-785 1512

| File | Runs on | What it does |
| --- | --- | --- |
| `sync-groups.sh` | the Mac with WhatsApp signed in as 1512 | copies the supplier groups' messages to Office; reads only |
| `samsung_sender.py` | the Mac with the Samsung on USB | sends what a person approved in Office |
| `import_exports.py` | the same Mac, once | puts the older exported chats into Office |
| `fake_adb.py`, `test_samsung_sender.py` | anywhere | a pretend phone and its tests: `python3 -m unittest tools/supplier-whatsapp/test_samsung_sender.py` |

## Switches

`app_settings.supplier_groups`, both off until an owner says so:

- `sending`: replies and follow-ups a person approved.
- `sendOrders`: purchase orders too. Without it they go out with the WhatsApp button in Office.

While `sending` is off, the sender gets nothing from Office and doesn't touch the phone.

## Setting up the sender

1. Copy `samsung_sender.py` to `~/celsius-supplier-sender/`.
2. `~/.celsius-supplier-sender.json`: `{"serial": "<adb devices>", "android_user": 95, "adb": "/opt/homebrew/bin/adb"}`.
   1512 is in the phone's second WhatsApp (Android user 95). Never user 0.
3. `samsung_sender.py --make-key` prints a fingerprint. Only that goes to Office, as `phoneKeySha256`. The key stays on the Mac.
4. `samsung_sender.py --check` opens WhatsApp, reads the number on its profile page and stops.
5. `samsung_sender.py --rehearse "<group>"` puts the test message in the chat, finds the Send button, clears the message again and backs out. Use a group of our own first.
   `samsung_sender.py --send-test` really sends one fixed test message, only to `test_chat` in the settings file. Office isn't involved.
6. Copy the `.plist` to `~/Library/LaunchAgents/` and `launchctl load` it: it asks Office every 5 minutes.

## When it stops

- Locked, asleep, another number, or the phone in use (`/Users/Shared/samsung-whatsapp.lock`): nothing is sent, the message waits.
- The group or the text on the screen isn't exactly the approved one: nothing is sent, Office shows why.
- "CHECK THE PHONE": our unsent text may still be in that chat's message box. Delete it there. A person's own draft is never deleted.
- "UNSURE": Send was tapped but the message wasn't seen in the group. It stays "being sent" in Office and is never sent again by
  itself. Look at the group on the phone.
- 1512 is a linked device there. If its main phone signs it out, the number check fails until someone links it again.
