#!/bin/zsh
# Copies what was said in the Celsius supplier groups on 019-785 1512 to Office.
#
# Reads only the folder WhatsApp for Mac saves on this computer, from a private
# copy that is deleted afterwards. It never opens WhatsApp, sends, replies or
# marks anything as read. Groups without "celsius"/"celcius" in the name (except
# the BGS Trading group), and every group with "gosam", are left out here, and Office drops any group that
# is not linked to a supplier.
#
#   sync-groups.sh --make-key     make this Mac's key; prints only its fingerprint
#   sync-groups.sh --dry-run      show how much it would send
#   sync-groups.sh [days]         send the last days (3 when left out)
set -eu
setopt PIPE_FAIL
umask 077

OFFICE="${OFFICE_URL:-https://backoffice.celsiuscoffee.com}"
SOURCE="${WHATSAPP_DIR:-$HOME/Library/Group Containers/group.net.whatsapp.WhatsApp.shared}"
KEY_FILE="${KEY_FILE:-$HOME/.celsius-whatsapp-reader-key}"

if [[ "${1:-}" == "--make-key" ]]; then
  [[ -e "$KEY_FILE" ]] || openssl rand -hex 32 > "$KEY_FILE"
  printf %s "$(<"$KEY_FILE")" | shasum -a 256 | cut -d' ' -f1
  exit 0
fi

DRY=""
if [[ "${1:-}" == "--dry-run" ]]; then DRY=1; shift; fi
DAYS="${1:-3}"
[[ "$DAYS" == <1-60> ]] || { echo "Days must be 1 to 60"; exit 1; }

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
[[ -f "$SOURCE/ChatStorage.sqlite" ]] || { echo "WhatsApp's saved chats were not found"; exit 1; }
cp "$SOURCE/ChatStorage.sqlite" "$TMP/chat.sqlite"
[[ -f "$SOURCE/ChatStorage.sqlite-wal" ]] && cp "$SOURCE/ChatStorage.sqlite-wal" "$TMP/chat.sqlite-wal"

# WhatsApp counts seconds from 2001-01-01. Types: 0 text, 1 photo, 7 link, 8 document; 6, 10 and 14 are notices and deleted messages.
/usr/bin/sqlite3 "$TMP/chat.sqlite" > "$TMP/out.json" <<SQL
WITH g AS (
  SELECT Z_PK, ZCONTACTJID AS jid, trim(ZPARTNERNAME) AS name FROM ZWACHATSESSION
  WHERE ZCONTACTJID LIKE '%@g.us' AND (ZPARTNERNAME LIKE '%celsius%' OR ZPARTNERNAME LIKE '%celcius%'
    OR ZCONTACTJID = '120363023866450015@g.us') AND ZPARTNERNAME NOT LIKE '%gosam%'
), m AS (
  SELECT m.ZSTANZAID AS id, g.jid, cast(m.ZMESSAGEDATE AS integer) + 978307200 AS at, m.ZISFROMME AS mine,
    gm.ZMEMBERJID AS sender_id, coalesce(p.ZPUSHNAME, gm.ZCONTACTNAME, gm.ZFIRSTNAME) AS sender,
    CASE WHEN m.ZMESSAGETYPE IN (0, 7) THEN 'text' WHEN m.ZMESSAGETYPE = 1 THEN 'image' WHEN m.ZMESSAGETYPE = 8 THEN 'document' ELSE 'other' END AS type,
    m.ZTEXT AS body, CASE WHEN m.ZMESSAGETYPE IN (1, 8) THEN mi.ZTITLE END AS title
  FROM ZWAMESSAGE m JOIN g ON g.Z_PK = m.ZCHATSESSION
  LEFT JOIN ZWAGROUPMEMBER gm ON gm.Z_PK = m.ZGROUPMEMBER
  LEFT JOIN (SELECT ZJID, max(ZPUSHNAME) AS ZPUSHNAME FROM ZWAPROFILEPUSHNAME GROUP BY ZJID) p ON p.ZJID = gm.ZMEMBERJID
  LEFT JOIN ZWAMEDIAITEM mi ON mi.Z_PK = m.ZMEDIAITEM
  WHERE m.ZSTANZAID IS NOT NULL AND m.ZMESSAGETYPE NOT IN (6, 10, 14)
    AND m.ZMESSAGEDATE >= strftime('%s', 'now') - 978307200 - $DAYS * 86400
  ORDER BY m.ZMESSAGEDATE DESC LIMIT 2000
)
SELECT json_object(
  'groups', json((SELECT json_group_array(json_object('jid', jid, 'name', name)) FROM g)),
  'messages', json((SELECT json_group_array(json_object('id', id, 'group', jid, 'at', at, 'fromUs', mine, 'senderId', sender_id,
    'sender', sender, 'type', type, 'body', body, 'fileName', title)) FROM m)));
SQL

if [[ -n "$DRY" ]]; then
  # counts only: message text stays off the screen
  /usr/bin/sqlite3 :memory: "SELECT json_array_length(j, '\$.groups') || ' groups, ' || json_array_length(j, '\$.messages') || ' messages in the last $DAYS days' FROM (SELECT cast(readfile('$TMP/out.json') AS text) AS j)"
  exit 0
fi

[[ -f "$KEY_FILE" ]] || { echo "No key on this Mac yet: run with --make-key first"; exit 1; }
# The key goes in through a file, so it never shows in the list of running programs.
print -r -- "header = \"Authorization: Bearer $(<"$KEY_FILE")\"" > "$TMP/curl.conf"
curl --silent --show-error --fail-with-body --max-time 60 --config "$TMP/curl.conf" \
  -H "Content-Type: application/json" --data-binary "@$TMP/out.json" "$OFFICE/api/inventory/supplier-groups/sync"
echo
