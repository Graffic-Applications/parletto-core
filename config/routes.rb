Rails.application.routes.draw do
  # Define your application routes per the DSL in https://guides.rubyonrails.org/routing.html

  # Mount Action Cable
  mount ActionCable.server => "/cable"

  # Chat application routes
  root "chat_rooms#index"

  # Authentication routes
  get    "login",  to: "sessions#new"
  post   "login", to: "sessions#create"
  delete "logout", to: "sessions#destroy"

  resources :users, only: [ :new, :create ]

  # Onboarding routes
  namespace :onboarding do
    resources :organizations, only: [ :index ]
    get "organizations/create", to: "organizations#create"
    post "organizations/create", to: "organizations#create_organization"
  end

  # Organization routes
  resources :organizations, only: [ :index, :new, :create, :show ] do
    member do
      patch :switch
    end
    resources :organization_invitations, only: [ :create ], path: "invitations"
  end

  # Invitation routes (public)
  resources :invitations, only: [ :show ], param: :token do
    member do
      patch :accept
    end
  end

  resources :chat_rooms, except: [ :new ] do
    resources :messages, only: [ :create ]
  end

  # Reveal health status on /up that returns 200 if the app boots with no exceptions, otherwise 500.
  # Can be used by load balancers and uptime monitors to verify that the app is live.
  get "up" => "rails/health#show", as: :rails_health_check

  # Render dynamic PWA files from app/views/pwa/* (remember to link manifest in application.html.erb)
  # get "manifest" => "rails/pwa#manifest", as: :pwa_manifest
  # get "service-worker" => "rails/pwa#service_worker", as: :pwa_service_worker
end
