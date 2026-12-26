# Slack reaction names for the emoji most used as reactions. Parletto stores
# reactions as the emoji character and had no name mapping of its own. Names
# not listed here are imported as the organization's custom emoji of the same
# name, if it has one (SlackImport#custom_emoji), or skipped and counted.
class SlackImport
  module Emoji
    MAP = {
      "+1" => "👍", "thumbsup" => "👍", "-1" => "👎", "thumbsdown" => "👎",
      "heart" => "❤️", "joy" => "😂", "laughing" => "😆", "satisfied" => "😆",
      "smile" => "😄", "smiley" => "😃", "grinning" => "😀", "grin" => "😁",
      "slightly_smiling_face" => "🙂", "wink" => "😉", "blush" => "😊", "heart_eyes" => "😍",
      "sweat_smile" => "😅", "rolling_on_the_floor_laughing" => "🤣", "upside_down_face" => "🙃",
      "thinking_face" => "🤔", "face_with_rolling_eyes" => "🙄", "neutral_face" => "😐",
      "confused" => "😕", "disappointed" => "😞", "cry" => "😢", "sob" => "😭",
      "scream" => "😱", "open_mouth" => "😮", "astonished" => "😲", "flushed" => "😳",
      "sunglasses" => "😎", "sweat" => "😓", "rage" => "😡", "angry" => "😠",
      "pray" => "🙏", "clap" => "👏", "raised_hands" => "🙌", "wave" => "👋",
      "ok_hand" => "👌", "muscle" => "💪", "point_up" => "☝️", "eyes" => "👀",
      "100" => "💯", "fire" => "🔥", "tada" => "🎉", "rocket" => "🚀",
      "sparkles" => "✨", "star" => "⭐", "star2" => "🌟", "zap" => "⚡",
      "white_check_mark" => "✅", "heavy_check_mark" => "✔️", "ballot_box_with_check" => "☑️",
      "x" => "❌", "warning" => "⚠️", "question" => "❓", "exclamation" => "❗",
      "bulb" => "💡", "memo" => "📝", "pushpin" => "📌", "link" => "🔗",
      "coffee" => "☕", "beers" => "🍻", "beer" => "🍺", "pizza" => "🍕", "cake" => "🍰",
      "party_popper" => "🎉", "partying_face" => "🥳", "hugging_face" => "🤗",
      "facepalm" => "🤦", "shrug" => "🤷", "see_no_evil" => "🙈", "skull" => "💀",
      "broken_heart" => "💔", "yellow_heart" => "💛", "green_heart" => "💚",
      "blue_heart" => "💙", "purple_heart" => "💜", "black_heart" => "🖤",
      "heavy_plus_sign" => "➕", "heavy_minus_sign" => "➖", "arrow_up" => "⬆️",
      "arrow_down" => "⬇️", "white_circle" => "⚪", "red_circle" => "🔴",
      "large_green_circle" => "🟢", "trophy" => "🏆", "gift" => "🎁", "bug" => "🐛",
      "speech_balloon" => "💬", "thought_balloon" => "💭", "hourglass" => "⌛",
      "stopwatch" => "⏱️", "calendar" => "📆", "chart_with_upwards_trend" => "📈",
      "money_with_wings" => "💸", "lock" => "🔒", "key" => "🔑", "wrench" => "🔧",
      "hammer_and_wrench" => "🛠️", "gear" => "⚙️", "mag" => "🔍", "bell" => "🔔",
      "no_entry" => "⛔", "no_entry_sign" => "🚫", "raising_hand" => "🙋", "nerd_face" => "🤓"
    }.freeze

    # "thumbsup::skin-tone-2" maps like "thumbsup"
    def self.[](name)
      MAP[name.to_s.sub(/::skin-tone-\d\z/, "")]
    end
  end
end
