# Pin npm packages by running ./bin/importmap

pin "application"
pin "@hotwired/turbo-rails", to: "turbo.min.js"
pin "@hotwired/stimulus", to: "stimulus.min.js"
pin "@hotwired/stimulus-loading", to: "stimulus-loading.js"
pin "actioncable", to: "https://cdn.jsdelivr.net/npm/@rails/actioncable@8.1.0/app/assets/javascripts/actioncable.esm.js"
pin_all_from "app/javascript/controllers", under: "controllers"
