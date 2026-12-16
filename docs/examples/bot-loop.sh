#!/usr/bin/env bash
# A minimal Parletto bot: answers every @mention in a thread, and follows
# edits, deletions and reactions in all its channels.
# See docs/bots-api.md, "Quick start: an agent loop" and "Following your channels".
# To ask for an approval with buttons instead of a ✅ reaction, post with
# "buttons" and poll with clicks_after: see "Buttons" and "Clicks" there.
#
#   PARLETTO_URL=https://parletto.example.com \
#   PARLETTO_BOT_TOKEN=pbot_... \
#   CHANNEL_ID=1 \
#   ./docs/examples/bot-loop.sh
#
# Its cursors live in STATE_FILE (default ./bot-loop.state.json), so a restart
# picks up where it stopped. Needs curl and jq.
# test/integration/bot_docs_example_test.rb runs the same requests and checks
# every field read here.
set -euo pipefail

: "${PARLETTO_URL:?set PARLETTO_URL}"
: "${PARLETTO_BOT_TOKEN:?set PARLETTO_BOT_TOKEN}"
: "${CHANNEL_ID:?set CHANNEL_ID}"
STATE_FILE=${STATE_FILE:-bot-loop.state.json}

# api METHOD PATH [JSON_BODY] [EXTRA_HEADER]
api() {
  local args=(-sS --fail-with-body -X "$1"
    -H "Authorization: Bearer $PARLETTO_BOT_TOKEN"
    -H "Accept: application/json")
  if [ -n "${3:-}" ]; then args+=(-H "Content-Type: application/json" -d "$3"); fi
  if [ -n "${4:-}" ]; then args+=(-H "$4"); fi
  curl "${args[@]}" "$PARLETTO_URL/api/v1$2"
}

# state [JQ_ARGS…] FILTER reads the state; save [JQ_ARGS…] FILTER rewrites it.
state() { jq -r "$@" "$STATE_FILE"; }
save() { jq "$@" "$STATE_FILE" >"$STATE_FILE.tmp" && mv "$STATE_FILE.tmp" "$STATE_FILE"; }

# catch_up CHANNEL ROOT reads the thread's replies after the last one the bot
# read, keeps the new cursor in .threads and prints how many there were.
catch_up() {
  local n=0 seen thread more=true
  while [ "$more" = true ]; do
    seen=$(state --arg r "$2" '.threads[$r] // 0')
    thread=$(api GET "/channels/$1/messages/$2/thread?after_id=$seen&limit=100")
    save --arg r "$2" --argjson s "$seen" --argjson t "$thread" '.threads[$r] = ($t.newest_id // $s)'
    n=$((n + $(jq '.replies | length' <<<"$thread")))
    more=$(jq -r '.has_more' <<<"$thread")
  done
  echo "$n"
}

# 1. Who am I?
me=$(api GET /bot)
echo "Running as $(jq -r '.bot.name' <<<"$me") (user $(jq -r '.bot.user_id' <<<"$me"))"

# 2. First run: start the event feed cursor at the newest message in CHANNEL_ID.
if [ ! -f "$STATE_FILE" ]; then
  cursor=$(api GET "/channels/$CHANNEL_ID/messages?limit=1" | jq '.messages[-1].id // 0')
  jq -n --argjson c "$cursor" '{after_id: $c, threads: {}}' >"$STATE_FILE"
fi

while true; do
  # 3. Read the event feed with every cursor. The first poll has only after_id;
  #    its answer starts the other three. wait=25 holds the request until
  #    something happens, up to 25 seconds, so the loop needs no sleep.
  query=$(state '"after_id=\(.after_id)"
    + (if .edits_after then "&edits_after=\(.edits_after | @uri)" else "" end)
    + (if .deletions_after then "&deletions_after=\(.deletions_after | @uri)" else "" end)
    + (if .reactions_after then "&reactions_after=\(.reactions_after)" else "" end)
    + "&wait=25"')
  page=$(api GET "/bot/events?$query")

  while read -r event; do
    channel=$(jq -r '.channel_id' <<<"$event")
    id=$(jq -r '.id' <<<"$event")
    root=$(jq -r '.thread_root_id // .id' <<<"$event")
    base="/channels/$channel/messages/$id"

    case "$(jq -r '.event' <<<"$event")" in
      new)
        [ "$(jq -r '.mentions_bot' <<<"$event")" = true ] || continue

        # 4. React, so people see the bot is on it. "add" makes a retry safe.
        api POST "$base/reactions" '{"emoji": "👀", "action": "add"}' >/dev/null

        # 5. Reply in the thread. The key makes a retry of this reply safe.
        body=$(jq -n '{message: {content: "On it…"}}')
        reply_id=$(api POST "$base/replies" "$body" "Idempotency-Key: reply-to-$id" |
          jq -r '.message.id')

        # 6. Read the thread's replies the bot hasn't read yet.
        replies=$(catch_up "$channel" "$root")

        # 7. Edit the bot's own reply with the result.
        body=$(jq -n --arg n "$replies" '{message: {content: ("Done. I read " + $n + " new replies.")}}')
        api PATCH "/channels/$channel/messages/$reply_id" "$body" |
          jq -r '"Edited message \(.message.id) (edited: \(.message.edited))"'
        ;;
      edited)
        [ "$(jq -r '.mentions_bot' <<<"$event")" = true ] || continue

        # 8. The instruction changed. On a top-level message, last_reply_id
        #    tells whether the thread moved on since the bot last read it.
        seen=$(state --arg r "$root" '.threads[$r] // 0')
        if [ "$(jq --argjson s "$seen" '.thread_root_id == null and (.last_reply_id // 0) == $s' <<<"$event")" = true ]; then
          replies=0
        else
          replies=$(catch_up "$channel" "$root")
        fi
        body=$(jq -n --arg n "$replies" '{message: {content: ("Saw your edit. " + $n + " new replies since I last looked.")}}')
        # The same id and edited_at is the same edit: one answer per edit.
        api POST "$base/replies" "$body" "Idempotency-Key: edit-$id-$(jq -r '.edited_at' <<<"$event")" >/dev/null
        ;;
      deleted)
        # 9. Withdrawn: stop following it.
        save --arg r "$id" 'del(.threads[$r])'
        echo "Message $id was deleted"
        ;;
      reaction)
        # 10. Someone reacted to one of the bot's messages. ✅ approves it.
        jq -r 'select(.emoji == "✅") | "\(.user.name) \(.action) ✅ on message \(.message_id)"' <<<"$event"
        ;;
    esac
  done < <(jq -c '.events[]' <<<"$page")

  # 11. Keep every cursor the page answered, empty or not. newest_id is null
  #     on a page without new messages: keep the old after_id then.
  save --argjson p "$page" '.after_id = ($p.newest_id // .after_id)
    | .edits_after = $p.edits_cursor
    | .deletions_after = $p.deletions_cursor
    | .reactions_after = $p.reactions_cursor'
done
