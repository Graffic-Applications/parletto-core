# Pin npm packages by running ./bin/importmap

pin "application"
pin "@hotwired/turbo-rails", to: "turbo.min.js"
pin "@hotwired/stimulus", to: "@hotwired--stimulus.js" # @3.2.2
pin "@hotwired/stimulus-loading", to: "stimulus-loading.js"
pin "actioncable", to: "https://cdn.jsdelivr.net/npm/@rails/actioncable@8.1.0/app/assets/javascripts/actioncable.esm.js"
pin_all_from "app/javascript/controllers", under: "controllers"
pin_all_from "app/javascript/utils", under: "utils"
pin "@stimulus-components/dropdown", to: "@stimulus-components--dropdown.js" # @3.0.0
pin "@stimulus-components/popover", to: "@stimulus-components--popover.js" # @7.0.0
pin "stimulus-use" # @0.52.3
pin "trix" # @2.1.15
pin "@rails/actiontext", to: "actiontext.esm.js"
pin "emoji-mart", to: "https://cdn.jsdelivr.net/npm/emoji-mart@latest/dist/browser.js"
pin "plyr" # @3.8.3
pin "loadjs" # @4.3.0
pin "rangetouch" # @2.0.1
pin "@stimulus-components/dialog", to: "@stimulus-components--dialog.js" # @1.0.1
