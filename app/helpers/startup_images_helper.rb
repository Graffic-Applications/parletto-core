# The launch screen an installed iOS web app shows while it opens. iOS draws it
# before any page loads, so it can't know the user's Light/Dark setting; it
# picks the apple-touch-startup-image whose media query matches the device and
# the system appearance. Without a match it builds one from the manifest's
# white background_color, a white flash for anyone on a dark phone.
#
# Each device below gets a light and a dark image: the seal centred on the
# app's surface colour. bin/generate-startup-images writes them into
# app/assets/images/startup/; rerun it after changing this list or the colours.
module StartupImagesHelper
  # The app's bg-white surface: #fff, and oklch(21% 0.008 320) under .dark
  # (app/assets/tailwind/application.css)
  BACKGROUNDS = { "light" => "#ffffff", "dark" => "#1a171b" }.freeze

  # Seal width in CSS pixels, close to the size iOS uses for its own splash
  SEAL_SIZE = 128

  # [device-width, device-height, device-pixel-ratio] in portrait, CSS pixels
  IPHONES = [
    [ 440, 956, 3 ], # 16 Pro Max, 17 Pro Max
    [ 420, 912, 3 ], # Air
    [ 402, 874, 3 ], # 16 Pro, 17, 17 Pro
    [ 430, 932, 3 ], # 14 Pro Max, 15 Plus, 15 Pro Max, 16 Plus
    [ 393, 852, 3 ], # 14 Pro, 15, 15 Pro, 16
    [ 428, 926, 3 ], # 12 Pro Max, 13 Pro Max, 14 Plus
    [ 390, 844, 3 ], # 12, 12 Pro, 13, 13 Pro, 14, 16e
    [ 375, 812, 3 ], # X, XS, 11 Pro, 12 mini, 13 mini
    [ 414, 896, 3 ], # XS Max, 11 Pro Max
    [ 414, 896, 2 ], # XR, 11
    [ 414, 736, 3 ], # 6/7/8 Plus
    [ 375, 667, 2 ], # 6/7/8, SE 2nd and 3rd gen
    [ 320, 568, 2 ]  # SE 1st gen
  ].freeze

  IPADS = [
    [ 1032, 1376, 2 ], # Pro 13" (M4), Air 13"
    [ 1024, 1366, 2 ], # Pro 12.9"
    [ 834, 1210, 2 ],  # Pro 11" (M4)
    [ 834, 1194, 2 ],  # Pro 11"
    [ 820, 1180, 2 ],  # Air 10.9"/11", iPad 10th gen
    [ 834, 1112, 2 ],  # Air 10.5"
    [ 810, 1080, 2 ],  # iPad 10.2"
    [ 768, 1024, 2 ],  # iPad 9.7", mini 7.9"
    [ 744, 1133, 2 ]   # mini 8.3"
  ].freeze

  Image = Data.define(:scheme, :orientation, :width, :height, :ratio) do
    # Pixel size of the image, which iOS requires to match the screen exactly
    def pixel_size
      w, h = width * ratio, height * ratio
      orientation == "landscape" ? [ h, w ] : [ w, h ]
    end

    def filename
      "startup/#{scheme}-#{pixel_size.join("x")}.png"
    end

    # device-width/height stay the portrait values in landscape
    def media
      "screen and (device-width: #{width}px) and (device-height: #{height}px) " \
        "and (-webkit-device-pixel-ratio: #{ratio}) and (orientation: #{orientation}) " \
        "and (prefers-color-scheme: #{scheme})"
    end
  end

  # iPhone web apps launch in portrait; iPads in either orientation
  def self.images
    BACKGROUNDS.keys.flat_map do |scheme|
      IPHONES.map { |w, h, r| Image.new(scheme, "portrait", w, h, r) } +
        IPADS.flat_map do |w, h, r|
          %w[portrait landscape].map { |orientation| Image.new(scheme, orientation, w, h, r) }
        end
    end
  end

  def startup_image_links
    safe_join(StartupImagesHelper.images.map do |image|
      tag.link(rel: "apple-touch-startup-image", href: image_path(image.filename), media: image.media)
    end, "\n")
  end
end
