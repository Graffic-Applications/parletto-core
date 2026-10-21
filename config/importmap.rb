# Pin npm packages by running ./bin/importmap

pin "application"
pin "@hotwired/turbo-rails", to: "turbo.min.js"
pin "actioncable", to: "https://cdn.jsdelivr.net/npm/@rails/actioncable@8.1.0/app/assets/javascripts/actioncable.esm.js"
pin_all_from "app/javascript/utils", under: "utils"
pin "trix" # @2.1.19
pin "@rails/actiontext", to: "actiontext.esm.js"
pin "emoji-mart", to: "https://cdn.jsdelivr.net/npm/emoji-mart@latest/dist/browser.js"
pin "plyr" # @3.8.3
pin "loadjs" # @4.3.0
pin "rangetouch" # @2.0.1
