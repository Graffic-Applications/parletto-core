Rails.application.routes.draw do
  resource :session
  resources :passwords, param: :token
  # Define your application routes per the DSL in https://guides.rubyonrails.org/routing.html

  # Mount Action Cable
  mount ActionCable.server => "/cable"

  root "channels#index"

  # Authentication routes
  get    "login",  to: "sessions#new"
  post   "login", to: "sessions#create"
  delete "logout", to: "sessions#destroy"

  resources :users, only: [ :new, :create ]

  # User Settings
  get "user/settings", to: "user_settings#index", as: "user_settings"
  patch "user/settings", to: "user_settings#update"
  post "user/settings/photo", to: "user_settings#upload_photo", as: "user_settings_photo_upload"
  get "user/settings/notifications", to: "user_settings#notifications", as: "user_settings_notifications"

  # Onboarding routes
  namespace :onboarding do
    resources :organizations, only: [ :index ] do
      member do
        post :accept_invitation
      end
    end
    get "organizations/create", to: "organizations#create"
    post "organizations/create", to: "organizations#create_organization"
  end

  # Organization routes
  resources :organizations, only: [ :new, :create, :show ] do
    member do
      patch :switch
    end
    resources :organization_invitations, only: [ :create ], path: "invitations"

    # Organization Settings
    get "settings", to: "organization_settings#index", as: "organization_settings"
    get "settings/details", to: "organization_settings#server_settings", as: "organization_settings_details"
    patch "settings/details", to: "organization_settings#update_server_settings"
    delete "settings/details", to: "organization_settings#destroy", as: "organization_settings_destroy"
    get "settings/members", to: "organization_settings#members", as: "organization_settings_members"
    post "settings/members/invite", to: "organization_settings#invite_member", as: "organization_settings_members_invite"
    delete "settings/members/:user_id", to: "organization_settings#remove_member", as: "organization_settings_remove_member"
    patch "settings/members/:user_id", to: "organization_settings#update_member_role", as: "organization_settings_update_member_role"
    post "settings/members/invitations/:invitation_id/resend", to: "organization_settings#resend_invitation", as: "organization_settings_resend_invitation"
    delete "settings/members/invitations/:invitation_id", to: "organization_settings#rescind_invitation", as: "organization_settings_rescind_invitation"

    # Icon upload
    post "settings/icon", to: "organization_settings#upload_icon", as: "organization_settings_icon_upload"

    # File uploads
    resources :files, only: [ :create, :destroy ] do
      collection do
        get :download
      end
    end

    # Organization-scoped React routes (for client-side routing)
    # These routes render the React app and let React Router handle the routing
    get "", to: "channels#index", as: "organization_root"
    get "channels/:id", to: "channels#show", as: "organization_channel"
    get "channels/:id/threads/:root_id", to: "channels#thread", as: "organization_channel_thread"
    get "channels/new", to: "channels#index", as: "organization_new_channel"
    get "dms/new", to: "channels#new_dm", as: "organization_new_dm"
    get "mentions", to: "mentions#index", as: "organization_mentions"
  end

  # Channel search (must be before resources :channels to avoid route conflict)
  get "channels/search", to: "channels#search", as: :search_channels

  resources :channels do
    # Dedicated thread deep-link: /channels/:id/threads/:root_id
    get "threads/:root_id", to: "channels#thread", as: :thread
    resources :messages, only: [ :index ] do
      # NOTE: index kept for mention_autocomplete_controller.js (Phase 5.1 - not yet migrated)
      # create, thread, replies, edit_form, edit_history removed - use API endpoints instead
      member do
        post :mark_read
        patch "thread/mute", to: "messages#toggle_thread_mute", as: :toggle_thread_mute
        post :reactions
        delete "reactions/:emoji", to: "messages#destroy_reaction", as: :reaction, constraints: { emoji: /[^\/]+/ }
        patch :update
        get :show
        delete :destroy
      end
    end
    member do
      get :members
      patch :toggle_mute, as: :toggle_channel_mute
      post :join
      delete :leave, as: :leave_channel
      patch :archive, as: :archive_channel
      patch :unarchive, as: :unarchive_channel
      delete :destroy
    end
  end

  # Direct messages creation
  get "dms/new", to: "channels#new_dm", as: :new_dm
  get "dms/members", to: "channels#dm_members", as: :dm_members
  get "dms/check_existing", to: "channels#check_existing_dm", as: :check_existing_dm
  post "dms", to: "channels#create_dm", as: :create_dm

  # Mentions
  get "mentions", to: "mentions#index", as: :mentions

  # API routes
  namespace :api do
    namespace :v1 do
      get "users/current", to: "users#current"
      patch "users/current", to: "users#update"
      post "users/current/photo", to: "users#upload_photo"

      resources :organizations, only: [ :index, :show, :create ] do
        member do
          patch :switch
          post :icon, to: "organizations#upload_icon"
          get :members, to: "organizations#members"
          post :invite_member, to: "organizations#invite_member"
          delete "invitations/:invitation_id", to: "organizations#rescind_invitation", as: "rescind_invitation"
          post "invitations/:invitation_id/resend", to: "organizations#resend_invitation", as: "resend_invitation"
          delete "members/:user_id", to: "organizations#remove_member", as: "remove_member"
          patch "members/:user_id", to: "organizations#update_member_role", as: "update_member_role"
        end
        resources :files, only: [ :create, :destroy ] do
          collection do
            get :download
          end
        end
      end

      resources :channels, only: [ :index, :show, :create, :update, :destroy ] do
        collection do
          get :direct_messages
        end
        member do
          patch :archive
          patch :unarchive
          post :join
          delete :leave
          patch :toggle_mute
          get :members
        end
        resources :messages, only: [ :index, :create, :update, :destroy, :show ] do
          member do
            get :thread
            post :replies
            post :mark_read
            patch "thread/mute", to: "messages#toggle_thread_mute"
            post :reactions
            delete "reactions/:emoji", to: "messages#destroy_reaction", constraints: { emoji: /[^\/]+/ }
            get :edit_history
          end
        end
      end

      get "mentions", to: "mentions#index"
    end
  end

  # Reveal health status on /up that returns 200 if the app boots with no exceptions, otherwise 500.
  # Can be used by load balancers and uptime monitors to verify that the app is live.
  get "up" => "rails/health#show", as: :rails_health_check
end
