#!/usr/bin/env bash
# A minimal Parletto bot: answers every @mention in a thread.
# See docs/bots-api.md, "Quick start: an agent loop".
#
#   PARLETTO_URL=https://parletto.example.com \
#   PARLETTO_BOT_TOKEN=pbot_... \
#   CHANNEL_ID=1 \
#   ./docs/examples/bot-loop.sh
#
# Needs curl and jq. test/integration/bot_docs_example_test.rb runs the same
# requests and checks every field read here.
set -euo pipefail

: "${PARLETTO_URL:?set PARLETTO_URL}"
: "${PARLETTO_BOT_TOKEN:?set PARLETTO_BOT_TOKEN}"
: "${CHANNEL_ID:?set CHANNEL_ID}"

# api METHOD PATH [JSON_BODY] [EXTRA_HEADER]
api() {
  local args=(-sS --fail-with-body -X "$1"
    -H "Authorization: Bearer $PARLETTO_BOT_TOKEN"
    -H "Accept: application/json")
  if [ -n "${3:-}" ]; then args+=(-H "Content-Type: application/json" -d "$3"); fi
  if [ -n "${4:-}" ]; then args+=(-H "$4"); fi
  curl "${args[@]}" "$PARLETTO_URL/api/v1$2"
}

# 1. Who am I?
me=$(api GET /bot)
echo "Running as $(jq -r '.bot.name' <<<"$me") (user $(jq -r '.bot.user_id' <<<"$me"))"

# 2. Start the event feed cursor at the newest message in CHANNEL_ID.
cursor=$(api GET "/channels/$CHANNEL_ID/messages?limit=1" | jq -r '.messages[-1].id // 0')

while true; do
  # 3. Read the event feed: new messages and thread replies in all the bot's channels.
  page=$(api GET "/bot/events?after_id=$cursor")

  while read -r event; do
    channel=$(jq -r '.channel_id' <<<"$event")
    id=$(jq -r '.id' <<<"$event")
    base="/channels/$channel/messages/$id"

    # 4. React, so people see the bot is on it. "add" makes a retry safe.
    api POST "$base/reactions" '{"emoji": "👀", "action": "add"}' >/dev/null

    # 5. Reply in the thread. The key makes a retry of this reply safe.
    body=$(jq -n '{message: {content: "On it…"}}')
    reply_id=$(api POST "$base/replies" "$body" "Idempotency-Key: reply-to-$id" |
      jq -r '.message.id')

    # 6. Read the thread, root and replies.
    replies=$(api GET "$base/thread" | jq '.replies | length')

    # 7. Edit the bot's own reply with the result.
    body=$(jq -n --arg n "$replies" '{message: {content: ("Done. This thread has " + $n + " replies.")}}')
    api PATCH "/channels/$channel/messages/$reply_id" "$body" |
      jq -r '"Edited message \(.message.id) (edited: \(.message.edited))"'
  done < <(jq -c '.events[] | select(.mentions_bot)' <<<"$page")

  # Keep the old cursor when the page is empty (newest_id is null).
  cursor=$(jq -r --arg c "$cursor" '.newest_id // $c' <<<"$page")
  # More waiting: ask again at once. Otherwise stay well under 300 reads a minute.
  if [ "$(jq -r '.has_more' <<<"$page")" != "true" ]; then sleep 5; fi
done
