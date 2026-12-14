#!/usr/bin/env bash
# Regenerates the app icons and splash screens from the web app's icon, the
# wax seal in public/android-chrome-512x512.png (the PWA manifest icon).
# public/icon.svg is Rails' red-circle placeholder and is not the brand mark.
# Needs ImageMagick 7 (`brew install imagemagick`). Run from mobile/.
set -euo pipefail

cd "$(dirname "$0")/.."
SEAL=../public/android-chrome-512x512.png
BG="#FFFFFF" # ic_launcher_background, light launch_background / LaunchBackground
# The web app's dark surface (StartupImagesHelper::BACKGROUNDS["dark"]): dark
# mode splashes, values-night launch_background, LaunchBackground (dark)
DARK_BG="#1A171B"
RES=android/app/src/main/res
XCASSETS=ios/App/App/Assets.xcassets

# The seal, scaled to $2 px, centred on a $1 canvas of $3 (WxH), written to $4
place() {
  magick -size "$3" "xc:$1" \( "$SEAL" -resize "$2x$2" \) -gravity center -composite \
    -depth 8 -strip "$4"
}

# iOS: one 1024 px icon, opaque (App Store rejects alpha)
place "$BG" 820 1024x1024 "$XCASSETS/AppIcon.appiconset/AppIcon-512@2x.png"
magick "$XCASSETS/AppIcon.appiconset/AppIcon-512@2x.png" -alpha off \
  "$XCASSETS/AppIcon.appiconset/AppIcon-512@2x.png"

# iOS splash: the launch storyboard aspect-fills a 2732 px square, so the
# seal sits in the middle at about 130 pt on a phone. The -dark set is the
# dark appearance in Splash.imageset/Contents.json.
for name in splash-2732x2732 splash-2732x2732-1 splash-2732x2732-2; do
  place "$BG" 400 2732x2732 "$XCASSETS/Splash.imageset/$name.png"
  place "$DARK_BG" 400 2732x2732 "$XCASSETS/Splash.imageset/$name-dark.png"
done

# Android launcher icons: legacy square and round, and the adaptive icon's
# foreground (the seal inside the 66/108 safe zone; the background is
# @color/ic_launcher_background)
for density in mdpi:48 hdpi:72 xhdpi:96 xxhdpi:144 xxxhdpi:192; do
  dir="$RES/mipmap-${density%%:*}"
  size="${density##*:}"
  place "$BG" $((size * 82 / 100)) "${size}x${size}" "$dir/ic_launcher.png"
  magick "$dir/ic_launcher.png" \( -size "${size}x${size}" xc:none -fill white \
    -draw "circle $((size / 2)),$((size / 2)) $((size / 2)),0" \) \
    -compose CopyOpacity -composite -depth 8 "$dir/ic_launcher_round.png"
  fg=$((size * 108 / 48))
  place none $((fg * 60 / 100)) "${fg}x${fg}" "$dir/ic_launcher_foreground.png"
done

# Android splash (before Android 12; 12+ shows the launcher icon on
# @color/launch_background instead), and its dark mode copy: -night goes after
# the orientation qualifier (drawable-land-night-mdpi), as aapt2 requires
for spec in drawable:480x320 \
  drawable-land-mdpi:480x320 drawable-land-hdpi:800x480 drawable-land-xhdpi:1280x720 \
  drawable-land-xxhdpi:1600x960 drawable-land-xxxhdpi:1920x1280 \
  drawable-port-mdpi:320x480 drawable-port-hdpi:480x800 drawable-port-xhdpi:720x1280 \
  drawable-port-xxhdpi:960x1600 drawable-port-xxxhdpi:1280x1920; do
  dims="${spec##*:}"
  w="${dims%x*}"
  h="${dims#*x}"
  short=$((w < h ? w : h))
  dir="${spec%%:*}"
  place "$BG" $((short * 40 / 100)) "$dims" "$RES/$dir/splash.png"
  case "$dir" in
    drawable) night=drawable-night ;;
    *) night="${dir%-*}-night-${dir##*-}" ;;
  esac
  mkdir -p "$RES/$night"
  place "$DARK_BG" $((short * 40 / 100)) "$dims" "$RES/$night/splash.png"
done

# Android status-bar notification icon (24 dp): white where the seal is, the P
# cut out. Android draws only its alpha, so it must be one flat colour; the
# purple P is the only part with little green.
for density in mdpi:24 hdpi:36 xhdpi:48 xxhdpi:72 xxxhdpi:96; do
  dir="$RES/drawable-${density%%:*}"
  size="${density##*:}"
  mkdir -p "$dir"
  magick "$SEAL" \( +clone -alpha extract \) \
    \( -clone 0 -alpha off -channel G -separate +channel -threshold 22% \) \
    -delete 0 -compose Multiply -composite -background white -alpha shape \
    -resize $((size * 22 / 24))x$((size * 22 / 24)) -gravity center -background none \
    -extent "${size}x${size}" -depth 8 -strip "$dir/ic_stat_parletto.png"
done
