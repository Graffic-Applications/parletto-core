Rails.application.routes.draw do
  resource :session
  resources :passwords, param: :token

  # Mount Action Cable
  mount ActionCable.server => "/cable"

  root "channels#index"

  # Uploaded files when there is no assets CDN (self-host, local disk). See UploadsController.
  get "uploads/*key", to: "uploads#show", as: :upload, format: false
  # Active Storage's direct upload, for members only and through the
  # UploadPolicy; matched before Rails' own route. See DirectUploadsController.
  post "rails/active_storage/direct_uploads", to: "direct_uploads#create"

  # Authentication routes
  get    "login",  to: "sessions#new"
  post   "login", to: "sessions#create"
  delete "logout", to: "sessions#destroy"
  # Two-factor sign-in: the code step after a correct password
  get  "login/two-factor", to: "two_factor_sessions#new", as: :new_two_factor_session
  post "login/two-factor", to: "two_factor_sessions#create", as: :two_factor_session

  get "signup", to: "users#new"
  # Old sign-up URL: keep existing links and bookmarks working
  get "users/new", to: redirect(path: "/signup", status: 301)
  resources :users, only: [ :create ]

  # Android App Links and iOS Universal Links: invite links open the app. See AppLinksController.
  get ".well-known/assetlinks.json", to: "app_links#assetlinks", format: false
  get ".well-known/apple-app-site-association", to: "app_links#apple_app_site_association", format: false

  # "Share to Parletto" from another app: the installed web app's share
  # target (public/site.webmanifest) POSTs here, and the service worker keeps
  # the items and goes on to GET /share (SharesController). A POST that gets
  # past it (no worker yet) just opens the screen, storing nothing.
  get "share", to: "shares#show", as: :share
  post "share", to: redirect("/share", status: 303)

  # Shareable invite links: anyone with the link joins the organization
  get "join/:token", to: "join_links#show", as: :join_link
  post "join/:token", to: "join_links#create"

  # The invitation email's link: accept an invitation sent to your email
  get "invitations/:token", to: "invitations#show", as: :invitation
  post "invitations/:token", to: "invitations#create"

  # The away email's "Stop these emails" link: no sign-in, the token names the user
  get "email/unsubscribe/:token", to: "away_digest_unsubscribes#show", as: :away_digest_unsubscribe
  post "email/unsubscribe/:token", to: "away_digest_unsubscribes#create"

  # User Settings
  get "user/settings", to: "user_settings#index", as: "user_settings"
  patch "user/settings", to: "user_settings#update"
  post "user/settings/photo", to: "user_settings#upload_photo", as: "user_settings_photo_upload"
  get "user/settings/notifications", to: "user_settings#notifications", as: "user_settings_notifications"
  get "user/settings/about", to: "user_settings#index", as: "user_settings_about"
  get "user/settings/appearance", to: "user_settings#index", as: "user_settings_appearance"
  get "user/settings/blocked", to: "user_settings#index", as: "user_settings_blocked"
  # "Download my data": the current user's own data as JSON
  get "user/settings/export", to: "user_data_exports#show", as: "user_data_export"

  # The notification inbox (the bell), where an invitation push opens
  get "notifications", to: "notifications#index", as: :notifications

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

    # Members without two-factor sign-in, when the organization requires it
    get "two-factor-required", to: "two_factor_requirements#show", as: "two_factor_required"

    # Organization Settings
    get "settings", to: "organization_settings#index", as: "organization_settings"
    get "settings/details", to: "organization_settings#server_settings", as: "organization_settings_details"
    patch "settings/details", to: "organization_settings#update_server_settings"
    delete "settings/details", to: "organization_settings#destroy", as: "organization_settings_destroy"
    get "settings/export", to: "organization_settings#export", as: "organization_settings_export"
    get "settings/members", to: "organization_settings#members", as: "organization_settings_members"
    # Owners: user groups, managed through /api/v1/user_groups
    get "settings/groups", to: "organization_settings#groups", as: "organization_settings_groups"
    # Owners: incoming webhooks, managed through /api/v1/incoming_webhooks
    get "settings/integrations", to: "organization_settings#integrations", as: "organization_settings_integrations"
    # Owners: custom emoji, managed through /api/v1/custom_emojis
    get "settings/emoji", to: "organization_settings#emoji", as: "organization_settings_emoji"
    # Owners: default channels, managed through /api/v1/default_channels
    get "settings/channels", to: "organization_settings#default_channels", as: "organization_settings_default_channels"
    # Owners: reported messages and people, read through /api/v1/reports
    get "settings/reports", to: "organization_settings#reports", as: "organization_settings_reports"
    # Owners: the audit log, read through /api/v1/audit_events
    get "settings/audit-log", to: "organization_settings#audit_log", as: "organization_settings_audit_log"
    # Owners: members, messages per day, busiest channels and files, read
    # through /api/v1/organization/analytics. Insights was its earlier name
    get "settings/analytics", to: "organization_settings#analytics", as: "organization_settings_analytics"
    get "settings/insights", to: redirect { |params, _| "/organizations/#{params[:organization_id]}/settings/analytics" }
    # Server admins (see ServerAdmin): parletto:doctor's checks, read through /api/v1/server_health
    get "settings/health", to: "organization_settings#health", as: "organization_settings_health"
    # Any member: the page to leave the organization
    get "settings/membership", to: "organization_settings#index", as: "organization_settings_membership"
    post "settings/members/invite", to: "organization_settings#invite_member", as: "organization_settings_members_invite"
    delete "settings/members/:user_id", to: "organization_settings#remove_member", as: "organization_settings_remove_member"
    patch "settings/members/:user_id", to: "organization_settings#update_member_role", as: "organization_settings_update_member_role"
    post "settings/members/invitations/:invitation_id/resend", to: "organization_settings#resend_invitation", as: "organization_settings_resend_invitation"
    delete "settings/members/invitations/:invitation_id", to: "organization_settings#rescind_invitation", as: "organization_settings_rescind_invitation"

    # Icon upload
    post "settings/icon", to: "organization_settings#upload_icon", as: "organization_settings_icon_upload"

    # File uploads
    # The Files page (index, React), uploads and pending-upload deletes
    resources :files, only: [ :index, :create, :destroy ] do
      collection do
        get :download
      end
    end

    # Organization-scoped React routes (renders React app, React Router handles routing)
    get "", to: "channels#index", as: "organization_root"
    # The dashboard as a content page, opened from the phone sidebar's Home row
    get "home", to: "channels#index", as: "organization_home"
    get "channels/new", to: "channels#index", as: "organization_new_channel"
    get "channels/:id", to: "channels#show", as: "organization_channel"
    get "channels/:id/threads/:root_id", to: "channels#thread", as: "organization_channel_thread"
    get "dms/new", to: "channels#new_dm", as: "organization_new_dm"
    # The phone's DMs tab
    get "dms", to: "channels#new_dm", as: "organization_dms"
    get "mentions", to: "mentions#index", as: "organization_mentions"
    # The phone bell's page
    get "activity", to: "mentions#index", as: "organization_activity"
    get "saved", to: "saved_messages#index", as: "organization_saved_messages"
    get "drafts", to: "drafts#index", as: "organization_drafts"
    # Every channel and DM with unread messages on one page
    get "unreads", to: "unreads#index", as: "organization_unreads"
    # The same channels and DMs one card at a time
    get "catch-up", to: "unreads#catch_up", as: "organization_catch_up"
    # Threads the user started or replied to
    get "threads", to: "threads#index", as: "organization_threads"
    # "Share to…": pick the conversation for what another app shared
    get "share", to: "shares#index", as: "share"
    # Everyone in the organization
    get "people", to: "people#index", as: "organization_people"
  end

  # Legacy React routes (redirect to org-scoped versions or render React for backwards compat)
  get "channels", to: "channels#index"
  get "channels/:id", to: "channels#show", as: "channel"
  get "channels/:id/threads/:root_id", to: "channels#thread", as: "thread_channel"
  get "dms/new", to: "channels#new_dm", as: :new_dm
  get "mentions", to: "mentions#index", as: :mentions

  # Admin endpoint for viewing deleted message content
  resources :channels, only: [] do
    resources :messages, only: [] do
      member do
        get :show
      end
    end
  end

  # API routes
  namespace :api do
    namespace :v1 do
      post "auth/asset_token", to: "asset_auth#asset_token"
      # Asked by the asset Worker before serving organizations/:id/files/ from the CDN
      get "auth/asset_access", to: "asset_access#show"

      get "users/current", to: "users#current"
      # The session's CSRF token, for the Android app's notification actions
      get "csrf_token", to: "csrf_tokens#show"
      # The running build, for the web app's "Parletto was updated" toast
      get "version", to: "versions#show"
      patch "users/current", to: "users#update"
      delete "users/current", to: "users#destroy"
      post "users/current/photo", to: "users#upload_photo"
      # An emoji picked in the composer, for the quick reactions (PCORE-719)
      post "users/current/recent_emoji", to: "users#record_recent_emoji"
      # Two-factor sign-in: setup, turn on, turn off
      post "users/current/two_factor/setup", to: "two_factor#setup"
      post "users/current/two_factor", to: "two_factor#create"
      delete "users/current/two_factor", to: "two_factor#destroy"
      # Where you're signed in: list, sign out one, sign out all others
      resources :sessions, only: [ :index, :destroy ]
      delete "sessions", to: "sessions#destroy_others"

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
          delete :leave
          post :mark_all_read
        end
      end

      resources :channels, only: [ :index, :show, :create, :update, :destroy ] do
        collection do
          get :direct_messages
          get :search
          get :dm_members
          get :check_existing_dm
          post :create_dm
        end
        member do
          patch :archive
          patch :unarchive
          post :join
          delete :leave
          patch :toggle_mute
          patch :notification_level
          patch :star
          patch :sidebar_section
          # "Close conversation" on a DM (PCORE-827)
          post :close
          post :visit
          # "Convert to a private channel" on a group DM (PCORE-842)
          post :convert_to_channel
          # Mark as read from a notification, up to its message (PCORE-693)
          post :mark_read
          get :members
          delete "members/:user_id", to: "channels#remove_member", as: :remove_member
          # "Make channel manager" and "Remove as channel manager" (PCORE-980)
          patch "members/:user_id", to: "channels#update_member", as: :update_member
        end
        resources :messages, only: [ :index, :create, :update, :destroy, :show ] do
          # Text search in one channel
          get :search, on: :collection
          member do
            get :thread
            post :replies
            post :mark_read
            post :mark_unread
            patch "thread/mute", to: "messages#toggle_thread_mute"
            # Following the thread without replying, and unfollowing it (PCORE-858)
            post :follow, to: "messages#follow_thread"
            delete :follow, to: "messages#unfollow_thread"
            post :reactions
            # Who reacted, with photos: the long press on a reaction (PCORE-719)
            get :reactions, to: "messages#reaction_users"
            delete "reactions/:emoji", to: "messages#destroy_reaction", constraints: { emoji: /[^\/]+/ }
            get :edit_history
            # The author's × on the message's link preview
            delete :link_preview, to: "messages#destroy_link_preview"
            # The card of a link to this message, for the viewer
            get :unfurl, to: "message_unfurls#show"
            # A file in the message, for a bot token
            get "attachments/:attachment_id", to: "messages#attachment", as: :attachment
            # Clicking one of a bot's buttons under the message
            post "buttons/:button_id", to: "button_clicks#create", as: :button_click
          end
        end
        resources :pins, only: [ :index, :create, :destroy ], param: :message_id
        # The bots' slash commands in the "/" list, and running one
        get "commands", to: "channel_commands#index"
        post "commands/:name", to: "channel_commands#create", as: :command
        # Links in the bar under the channel header
        resources :bookmarks, only: [ :index, :create, :update, :destroy ], controller: "channel_bookmarks"
        # The Docs tab: the channel's documents, each saved against the
        # version it was based on, and their edit history
        resources :documents, only: [ :index, :create, :show, :update, :destroy ], controller: "channel_documents" do
          member do
            get :revisions
            get "revisions/:revision_id", action: :revision, as: :revision
          end
          # Comment threads anchored to its text, people only for now
          resources :comments, only: [ :index, :create, :update ], controller: "document_comments",
            param: :thread_id do
            member do
              post :replies
              delete "comments/:id", action: :destroy_comment, as: :comment
            end
          end
        end
        # Legacy: the one canvas a channel had before documents, now its
        # first document
        get "canvas", to: "channel_canvases#show"
        put "canvas", to: "channel_canvases#update"
        get "canvas/revisions", to: "channel_canvases#revisions"
        get "canvas/revisions/:revision_id", to: "channel_canvases#revision", as: :canvas_revision
        # "Send later", private to the author
        resources :scheduled_messages, only: [ :index, :create ]
        resources :polls, only: [ :create ] do
          member do
            post :vote
          end
        end
      end

      get "mentions", to: "mentions#index"
      # The Activity view: your mentions and the reactions to your messages
      get "activity", to: "activity#index"
      # Unsent composer drafts, private to the current user, in the current
      # organization: list, save one, remove one
      get "drafts", to: "drafts#index"
      put "drafts", to: "drafts#update"
      delete "drafts", to: "drafts#destroy"
      # Saved messages, private to the current user
      get "saved_messages", to: "saved_messages#index"
      post "messages/:message_id/save", to: "saved_messages#create", as: :save_message
      patch "messages/:message_id/save", to: "saved_messages#update"
      delete "messages/:message_id/save", to: "saved_messages#destroy"
      # "Remind me about this", private to the current user
      resources :message_reminders, only: [ :index, :destroy ]
      post "messages/:message_id/reminders", to: "message_reminders#create", as: :remind_message
      # Forward to another channel or DM the user is in
      post "messages/:message_id/forward", to: "message_forwards#create", as: :forward_message
      # Without a channel, the user's pending ones in the whole organization:
      # the Drafts page's Scheduled tab (PCORE-810)
      resources :scheduled_messages, only: [ :index, :update, :destroy ] do
        post :send_now, on: :member
      end
      get "messages/search", to: "message_search#index", as: :message_search
      # The user's own messages, newest first: the Drafts page's Sent tab
      # (PCORE-816)
      get "messages/sent", to: "sent_messages#index", as: :sent_messages
      # The Files page: files shared in the user's channels and DMs
      get "files", to: "files#index"
      # "@designers"; the organization is the current one
      resources :user_groups, only: [ :index, :create, :update, :destroy ]
      # "Block user", private to the current user, in every organization
      resources :blocks, only: [ :index, :create, :destroy ], param: :user_id
      # "Report message" and "Report user" in the current organization:
      # members send them, owners list and resolve them and delete the reported message
      resources :reports, only: [ :index, :create, :update ], controller: "content_reports" do
        delete :message, on: :member, action: :destroy_message
      end
      # The current user's notification inbox, in every organization:
      # invitations to join another one, answered right in the list
      get "notifications", to: "notifications#index"
      post "notifications/read", to: "notifications#read"
      post "notifications/:id/accept", to: "notifications#accept", as: :accept_notification
      post "notifications/:id/decline", to: "notifications#decline", as: :decline_notification
      # Words that notify the current user like a mention
      resources :notification_keywords, only: [ :index, :create, :destroy ]

      # Web Push on this device: the VAPID key to subscribe with,
      # then subscribe or unsubscribe by endpoint, or send this device a test
      # notification
      get "push/vapid_public_key", to: "push_subscriptions#vapid_public_key"
      post "push_subscriptions", to: "push_subscriptions#create"
      post "push_subscriptions/test", to: "push_subscriptions#send_test"
      delete "push_subscriptions", to: "push_subscriptions#destroy"
      # Native push in the iOS and Android apps: the platforms this server can
      # push to, then register or unregister the APNs/FCM token by token, or
      # send this device a test notification
      get "native_push/platforms", to: "native_push_devices#platforms"
      post "native_push_devices", to: "native_push_devices#create"
      post "native_push_devices/test", to: "native_push_devices#send_test"
      delete "native_push_devices", to: "native_push_devices#destroy"

      # Private to the current user, in the current organization
      resources :sidebar_sections, only: [ :index, :create, :update, :destroy ]
      # Owners only; the organization is the current one
      resources :incoming_webhooks, only: [ :index, :create, :destroy ]
      # Outgoing webhooks, owners only: enable turns one back on
      # after repeated failures disabled it
      resources :outgoing_webhooks, only: [ :index, :create, :destroy ] do
        post :enable, on: :member
      end
      # Bot tokens, owners only: destroy revokes. Owners add a bot
      # to channels here, not through the channel's member list.
      # Who the bot is: id, name, user_id, organization; bots only
      get "bot", to: "bot#show"
      # Everything new in the bot's channels, threads included; bots only
      get "bot/events", to: "bot_events#index"
      # The bot's slash commands: PUT replaces the list; bots only
      get "bot/commands", to: "bot_commands#index"
      put "bot/commands", to: "bot_commands#update"
      delete "bot/commands/:name", to: "bot_commands#destroy", as: :bot_command
      resources :bots, only: [ :index, :create, :destroy ] do
        member do
          post :channels, action: :add_channel
          delete "channels/:channel_id", action: :remove_channel, as: :channel
        end
      end
      # Shareable invite links of the current organization, owners only
      resources :join_links, only: [ :index, :create, :destroy ]
      # The current organization's custom emoji: members list them,
      # owners add and delete them
      resources :custom_emojis, only: [ :index, :create, :destroy ]
      # Public channels every new member joins, owners only
      resources :default_channels, only: [ :index, :update ]
      # How long the current organization keeps messages, owners only
      resource :message_retention, only: [ :show, :update ], controller: "message_retention"
      # Shown once to people who join the current organization, owners only
      resource :welcome_message, only: [ :show, :update ], controller: "welcome_message"
      # The current organization's audit log, owners only
      get "audit_events", to: "audit_events#index"
      # Active members, messages and busiest channels of the current organization, owners only
      get "insights", to: "insights#show"
      # Analytics of the current organization: members, messages per day, busiest
      # channels, files. Counts only, owners only, people only (not bots)
      get "organization/analytics", to: "organization_analytics#show"
      # parletto:doctor's checks, server admins only (see ServerAdmin); ?refresh=1 asks GitHub again
      get "server_health", to: "server_health#show"
      # "Send feedback": anyone signed in sends it, server admins read it (see ServerAdmin)
      post "feedback", to: "feedback#create"
      get "feedback", to: "feedback#index"
      get "dashboard", to: "dashboard#show"
      delete "dashboard/get_started", to: "dashboard#dismiss_get_started"
      delete "dashboard/welcome_message", to: "dashboard#dismiss_welcome_message"
      # The All unreads page of the current organization
      get "unreads", to: "unreads#index"
      # The Threads page of the current organization and its sidebar dot
      get "threads", to: "threads#index"
      get "threads/unread", to: "threads#unread"
      # The People directory of the current organization
      get "people", to: "people#index"

      # Any other /api/v1 path is a JSON 404, not Rails' HTML
      # page. Keep it last so it shadows no route above.
      match "(*path)", to: "not_found#show", via: :all, format: false
    end
  end

  # Incoming webhooks: the secret URL scripts post to. No session;
  # IncomingWebhookTokenFilter has already moved the token out of the path.
  post "hooks/:token", to: "incoming_webhooks#create", as: :incoming_webhook_post

  # Health check
  get "up" => "health#show", as: :rails_health_check
end
