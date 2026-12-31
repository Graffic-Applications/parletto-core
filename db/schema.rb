# This file is auto-generated from the current state of the database. Instead
# of editing this file, please use the migrations feature of Active Record to
# incrementally modify your database, and then regenerate this schema definition.
#
# This file is the source Rails uses to define your schema when running `bin/rails
# db:schema:load`. When creating a new database, `bin/rails db:schema:load` tends to
# be faster and is potentially less error prone than running all of your
# migrations from scratch. Old migrations may fail to apply correctly if those
# migrations use external dependencies or application code.
#
# It's strongly recommended that you check this file into your version control system.

ActiveRecord::Schema[8.1].define(version: 2026_12_31_163742) do
  create_table "action_text_rich_texts", force: :cascade do |t|
    t.text "body"
    t.datetime "created_at", null: false
    t.string "name", null: false
    t.bigint "record_id", null: false
    t.string "record_type", null: false
    t.datetime "updated_at", null: false
    t.index ["record_type", "record_id", "name"], name: "index_action_text_rich_texts_uniqueness", unique: true
  end

  create_table "active_storage_attachments", force: :cascade do |t|
    t.bigint "blob_id", null: false
    t.datetime "created_at", null: false
    t.string "name", null: false
    t.bigint "record_id", null: false
    t.string "record_type", null: false
    t.index ["blob_id"], name: "index_active_storage_attachments_on_blob_id"
    t.index ["record_type", "name", "id"], name: "index_active_storage_attachments_on_record_type_name_id"
    t.index ["record_type", "record_id", "name", "blob_id"], name: "index_active_storage_attachments_uniqueness", unique: true
  end

  create_table "active_storage_blobs", force: :cascade do |t|
    t.bigint "byte_size", null: false
    t.string "checksum"
    t.string "content_type"
    t.datetime "created_at", null: false
    t.string "filename", null: false
    t.string "key", null: false
    t.text "metadata"
    t.string "service_name", null: false
    t.index ["key"], name: "index_active_storage_blobs_on_key", unique: true
  end

  create_table "active_storage_variant_records", force: :cascade do |t|
    t.bigint "blob_id", null: false
    t.string "variation_digest", null: false
    t.index ["blob_id", "variation_digest"], name: "index_active_storage_variant_records_uniqueness", unique: true
  end

  create_table "audit_events", force: :cascade do |t|
    t.integer "organization_id", null: false
    t.integer "actor_id", null: false
    t.string "action", null: false
    t.string "target_type"
    t.bigint "target_id"
    t.json "metadata", default: {}, null: false
    t.datetime "created_at", null: false
    t.index ["actor_id"], name: "index_audit_events_on_actor_id"
    t.index ["organization_id", "created_at", "id"], name: "index_audit_events_on_organization_id_and_created_at_and_id"
  end

  create_table "bot_commands", force: :cascade do |t|
    t.integer "bot_id", null: false
    t.integer "organization_id", null: false
    t.string "name", null: false
    t.string "args"
    t.string "hint"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["bot_id"], name: "index_bot_commands_on_bot_id"
    t.index ["organization_id", "name"], name: "index_bot_commands_on_organization_id_and_name", unique: true
  end

  create_table "bots", force: :cascade do |t|
    t.integer "organization_id", null: false
    t.integer "user_id", null: false
    t.integer "created_by_id", null: false
    t.string "name", null: false
    t.string "token_digest", null: false
    t.string "token_prefix", null: false
    t.datetime "last_used_at"
    t.datetime "revoked_at"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["created_by_id"], name: "index_bots_on_created_by_id"
    t.index ["organization_id"], name: "index_bots_on_organization_id"
    t.index ["token_digest"], name: "index_bots_on_token_digest", unique: true
    t.index ["user_id"], name: "index_bots_on_user_id", unique: true
  end

  create_table "button_clicks", force: :cascade do |t|
    t.integer "message_id", null: false
    t.integer "user_id", null: false
    t.string "button_id", null: false
    t.datetime "clicked_at", null: false
    t.index ["message_id", "user_id"], name: "index_button_clicks_on_message_id_and_user_id", unique: true
    t.index ["user_id"], name: "index_button_clicks_on_user_id"
  end

  create_table "channel_bookmarks", force: :cascade do |t|
    t.integer "channel_id", null: false
    t.integer "created_by_id", null: false
    t.string "title", null: false
    t.string "url", limit: 2048, null: false
    t.integer "position", default: 0, null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["channel_id", "position"], name: "index_channel_bookmarks_on_channel_id_and_position"
    t.index ["created_by_id"], name: "index_channel_bookmarks_on_created_by_id"
  end

  create_table "channel_document_revisions", force: :cascade do |t|
    t.integer "channel_document_id", null: false
    t.integer "editor_id"
    t.integer "version", null: false
    t.datetime "created_at", null: false
    t.index ["channel_document_id", "version"], name: "index_channel_document_revisions_on_document_and_version", unique: true
    t.index ["editor_id"], name: "index_channel_document_revisions_on_editor_id"
  end

  create_table "channel_documents", force: :cascade do |t|
    t.integer "channel_id", null: false
    t.integer "organization_id", null: false
    t.string "title", limit: 120, null: false
    t.integer "created_by_id"
    t.integer "last_edited_by_id"
    t.integer "lock_version", default: 0, null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["channel_id"], name: "index_channel_documents_on_channel_id"
    t.index ["created_by_id"], name: "index_channel_documents_on_created_by_id"
    t.index ["last_edited_by_id"], name: "index_channel_documents_on_last_edited_by_id"
    t.index ["organization_id"], name: "index_channel_documents_on_organization_id"
  end

  create_table "channel_memberships", force: :cascade do |t|
    t.integer "channel_id", null: false
    t.datetime "created_at", null: false
    t.datetime "last_read_at"
    t.integer "unread_count", default: 0, null: false
    t.datetime "updated_at", null: false
    t.integer "user_id", null: false
    t.datetime "starred_at"
    t.string "notification_level", default: "all", null: false
    t.integer "sidebar_section_id"
    t.datetime "closed_at"
    t.boolean "manager", default: false, null: false
    t.index ["channel_id"], name: "index_channel_memberships_on_channel_id"
    t.index ["last_read_at"], name: "index_channel_memberships_on_last_read_at"
    t.index ["sidebar_section_id"], name: "index_channel_memberships_on_sidebar_section_id"
    t.index ["unread_count"], name: "index_channel_memberships_on_unread_count"
    t.index ["user_id", "channel_id"], name: "index_channel_memberships_on_user_id_and_channel_id", unique: true
    t.index ["user_id"], name: "index_channel_memberships_on_user_id"
  end

  create_table "channels", force: :cascade do |t|
    t.datetime "archived_at"
    t.datetime "created_at", null: false
    t.integer "created_by_id"
    t.datetime "deleted_at"
    t.integer "kind", default: 0, null: false
    t.datetime "last_message_at"
    t.string "name"
    t.integer "organization_id", null: false
    t.datetime "updated_at", null: false
    t.text "description"
    t.boolean "default_for_new_members", default: false, null: false
    t.boolean "only_owners_can_post", default: false, null: false
    t.string "import_ref"
    t.integer "self_dm_user_id"
    t.boolean "join_leave_messages_enabled", default: true, null: false
    t.index "organization_id, lower(name)", name: "index_channels_on_organization_id_and_lower_name", unique: true, where: "name IS NOT NULL AND deleted_at IS NULL"
    t.index ["archived_at"], name: "index_channels_on_archived_at"
    t.index ["created_by_id"], name: "index_channels_on_created_by_id"
    t.index ["deleted_at"], name: "index_channels_on_deleted_at"
    t.index ["kind", "last_message_at"], name: "index_channels_on_kind_and_last_message_at"
    t.index ["kind"], name: "index_channels_on_kind"
    t.index ["organization_id", "self_dm_user_id"], name: "index_channels_on_organization_id_and_self_dm_user_id", unique: true, where: "self_dm_user_id IS NOT NULL"
    t.index ["organization_id"], name: "index_channels_on_organization_id"
  end

  create_table "command_invocations", force: :cascade do |t|
    t.integer "bot_id", null: false
    t.integer "user_id", null: false
    t.integer "channel_id", null: false
    t.string "name", null: false
    t.text "text", default: "", null: false
    t.datetime "created_at", null: false
    t.index ["bot_id", "created_at", "id"], name: "index_command_invocations_on_bot_id_and_created_at_and_id"
    t.index ["channel_id"], name: "index_command_invocations_on_channel_id"
    t.index ["user_id"], name: "index_command_invocations_on_user_id"
  end

  create_table "content_reports", force: :cascade do |t|
    t.integer "organization_id", null: false
    t.integer "reporter_id", null: false
    t.integer "reported_user_id", null: false
    t.integer "message_id"
    t.text "reason"
    t.string "status", default: "open", null: false
    t.integer "resolved_by_id"
    t.datetime "resolved_at"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["message_id"], name: "index_content_reports_on_message_id"
    t.index ["organization_id", "status", "created_at"], name: "index_content_reports_on_organization_status_created"
    t.index ["reported_user_id"], name: "index_content_reports_on_reported_user_id"
    t.index ["reporter_id"], name: "index_content_reports_on_reporter_id"
    t.index ["resolved_by_id"], name: "index_content_reports_on_resolved_by_id"
  end

  create_table "custom_emojis", force: :cascade do |t|
    t.integer "organization_id", null: false
    t.integer "created_by_id", null: false
    t.string "name", null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.integer "alias_target_id"
    t.string "alias_emoji"
    t.index ["alias_target_id"], name: "index_custom_emojis_on_alias_target_id"
    t.index ["created_by_id"], name: "index_custom_emojis_on_created_by_id"
    t.index ["organization_id", "name"], name: "index_custom_emojis_on_organization_id_and_name", unique: true
    t.index ["organization_id"], name: "index_custom_emojis_on_organization_id"
  end

  create_table "document_comment_threads", force: :cascade do |t|
    t.integer "channel_document_id", null: false
    t.integer "author_id"
    t.text "quoted_text", null: false
    t.integer "start_offset", null: false
    t.integer "end_offset", null: false
    t.datetime "resolved_at"
    t.integer "resolved_by_id"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["author_id"], name: "index_document_comment_threads_on_author_id"
    t.index ["channel_document_id"], name: "index_document_comment_threads_on_channel_document_id"
    t.index ["resolved_by_id"], name: "index_document_comment_threads_on_resolved_by_id"
  end

  create_table "document_comments", force: :cascade do |t|
    t.integer "document_comment_thread_id", null: false
    t.integer "author_id"
    t.text "body", null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["author_id"], name: "index_document_comments_on_author_id"
    t.index ["document_comment_thread_id"], name: "index_document_comments_on_document_comment_thread_id"
  end

  create_table "drafts", force: :cascade do |t|
    t.integer "user_id", null: false
    t.integer "organization_id", null: false
    t.integer "channel_id", null: false
    t.integer "parent_message_id"
    t.text "body", null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["channel_id"], name: "index_drafts_on_channel_id"
    t.index ["organization_id"], name: "index_drafts_on_organization_id"
    t.index ["parent_message_id"], name: "index_drafts_on_parent_message_id"
    t.index ["user_id", "channel_id", "parent_message_id"], name: "index_drafts_on_user_thread", unique: true, where: "parent_message_id IS NOT NULL"
    t.index ["user_id", "channel_id"], name: "index_drafts_on_user_channel", unique: true, where: "parent_message_id IS NULL"
    t.index ["user_id", "organization_id"], name: "index_drafts_on_user_id_and_organization_id"
  end

  create_table "feedback_items", force: :cascade do |t|
    t.integer "user_id", null: false
    t.integer "organization_id"
    t.text "body", null: false
    t.string "page_url", limit: 2048
    t.string "app_version"
    t.string "revision"
    t.string "user_agent"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["created_at"], name: "index_feedback_items_on_created_at"
    t.index ["organization_id"], name: "index_feedback_items_on_organization_id"
    t.index ["user_id"], name: "index_feedback_items_on_user_id"
  end

  create_table "incoming_webhooks", force: :cascade do |t|
    t.integer "organization_id", null: false
    t.integer "channel_id", null: false
    t.integer "created_by_id", null: false
    t.string "name", null: false
    t.string "token_digest", null: false
    t.datetime "last_used_at"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["channel_id"], name: "index_incoming_webhooks_on_channel_id"
    t.index ["created_by_id"], name: "index_incoming_webhooks_on_created_by_id"
    t.index ["organization_id"], name: "index_incoming_webhooks_on_organization_id"
    t.index ["token_digest"], name: "index_incoming_webhooks_on_token_digest", unique: true
  end

  create_table "link_previews", force: :cascade do |t|
    t.integer "message_id", null: false
    t.string "url", null: false
    t.string "title"
    t.text "description"
    t.string "image_url"
    t.string "site_name"
    t.datetime "fetched_at", null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["message_id"], name: "index_link_previews_on_message_id", unique: true
  end

  create_table "mentions", force: :cascade do |t|
    t.datetime "created_at", null: false
    t.integer "message_id", null: false
    t.datetime "updated_at", null: false
    t.integer "user_id", null: false
    t.index ["message_id", "user_id"], name: "index_mentions_on_message_id_and_user_id", unique: true
    t.index ["message_id"], name: "index_mentions_on_message_id"
    t.index ["user_id", "created_at", "id"], name: "index_mentions_on_user_id_and_created_at_and_id"
  end

  create_table "message_edits", force: :cascade do |t|
    t.datetime "created_at", null: false
    t.datetime "edited_at", null: false
    t.integer "message_id", null: false
    t.datetime "updated_at", null: false
    t.index ["message_id", "edited_at"], name: "index_message_edits_on_message_id_and_edited_at"
    t.index ["message_id"], name: "index_message_edits_on_message_id"
  end

  create_table "message_reminders", force: :cascade do |t|
    t.integer "user_id", null: false
    t.integer "message_id", null: false
    t.datetime "remind_at", null: false
    t.datetime "delivered_at"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["delivered_at", "remind_at"], name: "index_message_reminders_on_delivered_at_and_remind_at"
    t.index ["message_id"], name: "index_message_reminders_on_message_id"
    t.index ["user_id", "delivered_at", "remind_at"], name: "idx_on_user_id_delivered_at_remind_at_fa5463b7c3"
  end

  create_table "messages", force: :cascade do |t|
    t.integer "channel_id", null: false
    t.datetime "created_at", null: false
    t.datetime "deleted_at"
    t.datetime "edited_at"
    t.integer "replies_count", default: 0, null: false
    t.bigint "thread_root_id"
    t.datetime "updated_at", null: false
    t.integer "user_id", null: false
    t.text "plain_text", default: "", null: false
    t.string "import_ref"
    t.boolean "has_link", default: false, null: false
    t.integer "forwarded_message_id"
    t.string "app_name"
    t.boolean "also_in_channel", default: false, null: false
    t.string "kind", default: "message", null: false
    t.json "buttons"
    t.string "link_preview_removed_url", limit: 2048
    t.index ["channel_id", "created_at", "id"], name: "index_messages_on_channel_id_and_created_at_and_id"
    t.index ["channel_id", "import_ref"], name: "index_messages_on_channel_id_and_import_ref", unique: true, where: "import_ref IS NOT NULL"
    t.index ["channel_id"], name: "index_messages_on_channel_id"
    t.index ["deleted_at"], name: "index_messages_on_deleted_at"
    t.index ["edited_at"], name: "index_messages_on_edited_at"
    t.index ["forwarded_message_id"], name: "index_messages_on_forwarded_message_id"
    t.index ["thread_root_id", "created_at"], name: "index_messages_on_live_replies", where: "thread_root_id IS NOT NULL AND deleted_at IS NULL"
    t.index ["thread_root_id"], name: "index_messages_on_thread_root_id"
    t.index ["user_id"], name: "index_messages_on_user_id"
  end

  create_table "native_push_devices", force: :cascade do |t|
    t.integer "user_id", null: false
    t.integer "session_id"
    t.string "platform", limit: 16, null: false
    t.string "token", limit: 512, null: false
    t.string "user_agent"
    t.datetime "last_used_at"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.boolean "actions", default: false, null: false
    t.index ["session_id"], name: "index_native_push_devices_on_session_id"
    t.index ["token"], name: "index_native_push_devices_on_token", unique: true
    t.index ["user_id"], name: "index_native_push_devices_on_user_id"
  end

  create_table "notification_keywords", force: :cascade do |t|
    t.integer "user_id", null: false
    t.string "keyword", limit: 40, null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["user_id", "keyword"], name: "index_notification_keywords_on_user_id_and_keyword", unique: true
  end

  create_table "organization_get_started_steps", force: :cascade do |t|
    t.integer "organization_id", null: false
    t.string "step", null: false
    t.datetime "completed_at"
    t.datetime "created_at", null: false
    t.index ["organization_id", "step"], name: "index_organization_get_started_steps_on_organization_and_step", unique: true
  end

  create_table "organization_invitations", force: :cascade do |t|
    t.datetime "accepted_at"
    t.json "channel_ids", default: [], null: false
    t.datetime "created_at", null: false
    t.string "email", null: false
    t.boolean "emailed"
    t.datetime "expires_at"
    t.integer "invited_by_id", null: false
    t.integer "organization_id", null: false
    t.string "role", default: "member", null: false
    t.string "token", null: false
    t.datetime "updated_at", null: false
    t.index ["invited_by_id"], name: "index_organization_invitations_on_invited_by_id"
    t.index ["organization_id", "email"], name: "index_organization_invitations_on_organization_id_and_email", unique: true
    t.index ["organization_id"], name: "index_organization_invitations_on_organization_id"
    t.index ["token"], name: "index_organization_invitations_on_token", unique: true
  end

  create_table "organization_join_links", force: :cascade do |t|
    t.integer "organization_id", null: false
    t.integer "created_by_id", null: false
    t.string "token_digest", null: false
    t.datetime "expires_at"
    t.integer "max_uses"
    t.integer "uses_count", default: 0, null: false
    t.datetime "revoked_at"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["created_by_id"], name: "index_organization_join_links_on_created_by_id"
    t.index ["organization_id"], name: "index_organization_join_links_on_organization_id"
    t.index ["token_digest"], name: "index_organization_join_links_on_token_digest", unique: true
  end

  create_table "organization_memberships", force: :cascade do |t|
    t.datetime "created_at", null: false
    t.integer "organization_id", null: false
    t.string "role", default: "member", null: false
    t.datetime "updated_at", null: false
    t.integer "user_id", null: false
    t.datetime "get_started_dismissed_at"
    t.datetime "welcome_message_dismissed_at"
    t.datetime "away_digest_sent_at"
    t.integer "last_channel_id"
    t.index ["last_channel_id"], name: "index_organization_memberships_on_last_channel_id"
    t.index ["organization_id"], name: "index_organization_memberships_on_organization_id"
    t.index ["user_id", "organization_id"], name: "index_organization_memberships_on_user_id_and_organization_id", unique: true
    t.index ["user_id"], name: "index_organization_memberships_on_user_id"
  end

  create_table "organizations", force: :cascade do |t|
    t.datetime "created_at", null: false
    t.text "description"
    t.string "name", null: false
    t.string "slug", null: false
    t.datetime "updated_at", null: false
    t.integer "message_retention_days"
    t.text "welcome_message"
    t.datetime "welcome_message_set_at"
    t.boolean "require_two_factor", default: false, null: false
    t.boolean "join_messages_enabled", default: true, null: false
    t.boolean "link_previews_enabled", default: true, null: false
    t.index ["slug"], name: "index_organizations_on_slug", unique: true
  end

  create_table "outgoing_webhook_channels", force: :cascade do |t|
    t.integer "outgoing_webhook_id", null: false
    t.integer "channel_id", null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["channel_id"], name: "index_outgoing_webhook_channels_on_channel_id"
    t.index ["outgoing_webhook_id", "channel_id"], name: "index_outgoing_webhook_channels_unique", unique: true
    t.index ["outgoing_webhook_id"], name: "index_outgoing_webhook_channels_on_outgoing_webhook_id"
  end

  create_table "outgoing_webhooks", force: :cascade do |t|
    t.integer "organization_id", null: false
    t.integer "created_by_id", null: false
    t.string "name", null: false
    t.string "url", null: false
    t.text "token", null: false
    t.text "trigger_words"
    t.integer "last_status"
    t.string "last_error"
    t.datetime "last_error_at"
    t.datetime "last_delivered_at"
    t.integer "consecutive_failures", default: 0, null: false
    t.datetime "disabled_at"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["created_by_id"], name: "index_outgoing_webhooks_on_created_by_id"
    t.index ["organization_id"], name: "index_outgoing_webhooks_on_organization_id"
  end

  create_table "pins", force: :cascade do |t|
    t.integer "message_id", null: false
    t.integer "channel_id", null: false
    t.integer "pinned_by_id", null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["channel_id"], name: "index_pins_on_channel_id"
    t.index ["message_id"], name: "index_pins_on_message_id", unique: true
    t.index ["pinned_by_id"], name: "index_pins_on_pinned_by_id"
  end

  create_table "poll_options", force: :cascade do |t|
    t.integer "poll_id", null: false
    t.string "text", null: false
    t.integer "position", default: 0, null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["poll_id"], name: "index_poll_options_on_poll_id"
  end

  create_table "poll_votes", force: :cascade do |t|
    t.integer "poll_id", null: false
    t.integer "poll_option_id", null: false
    t.integer "user_id", null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["poll_id", "user_id"], name: "index_poll_votes_on_poll_id_and_user_id", unique: true
    t.index ["poll_id"], name: "index_poll_votes_on_poll_id"
    t.index ["poll_option_id"], name: "index_poll_votes_on_poll_option_id"
    t.index ["user_id"], name: "index_poll_votes_on_user_id"
  end

  create_table "polls", force: :cascade do |t|
    t.integer "message_id", null: false
    t.string "question", null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.datetime "closes_at"
    t.datetime "closed_at"
    t.index ["closes_at"], name: "index_polls_on_closes_at", where: "closed_at IS NULL"
    t.index ["message_id"], name: "index_polls_on_message_id", unique: true
  end

  create_table "push_subscriptions", force: :cascade do |t|
    t.integer "user_id", null: false
    t.integer "session_id"
    t.string "endpoint", limit: 2048, null: false
    t.string "p256dh", null: false
    t.string "auth", null: false
    t.string "user_agent"
    t.datetime "last_used_at"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["endpoint"], name: "index_push_subscriptions_on_endpoint", unique: true
    t.index ["session_id"], name: "index_push_subscriptions_on_session_id"
    t.index ["user_id"], name: "index_push_subscriptions_on_user_id"
  end

  create_table "reaction_events", force: :cascade do |t|
    t.integer "message_id", null: false
    t.integer "user_id", null: false
    t.string "emoji", null: false
    t.string "action", null: false
    t.datetime "created_at", null: false
    t.index ["message_id"], name: "index_reaction_events_on_message_id"
    t.index ["user_id"], name: "index_reaction_events_on_user_id"
  end

  create_table "reactions", force: :cascade do |t|
    t.datetime "created_at", null: false
    t.string "emoji", null: false
    t.integer "message_id", null: false
    t.datetime "updated_at", null: false
    t.integer "user_id", null: false
    t.index ["message_id", "user_id", "emoji"], name: "index_reactions_on_message_id_and_user_id_and_emoji", unique: true
    t.index ["message_id"], name: "index_reactions_on_message_id"
    t.index ["user_id"], name: "index_reactions_on_user_id"
  end

  create_table "saved_messages", force: :cascade do |t|
    t.integer "user_id", null: false
    t.integer "message_id", null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.datetime "completed_at"
    t.index ["message_id"], name: "index_saved_messages_on_message_id"
    t.index ["user_id", "message_id"], name: "index_saved_messages_on_user_id_and_message_id", unique: true
  end

  create_table "scheduled_messages", force: :cascade do |t|
    t.integer "user_id", null: false
    t.integer "channel_id", null: false
    t.text "content", null: false
    t.datetime "send_at", null: false
    t.datetime "sent_at"
    t.datetime "cancelled_at"
    t.integer "message_id"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.integer "thread_root_id"
    t.boolean "also_in_channel", default: false, null: false
    t.index ["channel_id"], name: "index_scheduled_messages_on_channel_id"
    t.index ["message_id"], name: "index_scheduled_messages_on_message_id"
    t.index ["sent_at", "cancelled_at", "send_at"], name: "index_scheduled_messages_on_pending"
    t.index ["thread_root_id"], name: "index_scheduled_messages_on_thread_root_id"
    t.index ["user_id", "sent_at", "cancelled_at", "send_at"], name: "index_scheduled_messages_on_user_pending"
  end

  create_table "sessions", force: :cascade do |t|
    t.datetime "created_at", null: false
    t.string "ip_address"
    t.datetime "last_seen_at"
    t.datetime "updated_at", null: false
    t.string "user_agent"
    t.integer "user_id", null: false
    t.index ["last_seen_at"], name: "index_sessions_on_last_seen_at"
    t.index ["user_id"], name: "index_sessions_on_user_id"
  end

  create_table "sidebar_sections", force: :cascade do |t|
    t.integer "user_id", null: false
    t.integer "organization_id", null: false
    t.string "name", null: false
    t.integer "position", default: 0, null: false
    t.boolean "collapsed", default: false, null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["organization_id"], name: "index_sidebar_sections_on_organization_id"
    t.index ["user_id", "organization_id", "position"], name: "idx_on_user_id_organization_id_position_d7d48299e2"
    t.index ["user_id"], name: "index_sidebar_sections_on_user_id"
  end

  create_table "thread_participations", force: :cascade do |t|
    t.datetime "created_at", null: false
    t.boolean "following"
    t.datetime "last_read_at"
    t.boolean "muted", default: false, null: false
    t.bigint "root_message_id", null: false
    t.integer "unread_count", default: 0, null: false
    t.datetime "updated_at", null: false
    t.integer "user_id", null: false
    t.index ["root_message_id"], name: "index_thread_participations_on_root_message_id"
    t.index ["user_id", "root_message_id"], name: "index_thread_participations_on_user_and_root", unique: true
    t.index ["user_id"], name: "index_thread_participations_on_user_id"
  end

  create_table "user_blocks", force: :cascade do |t|
    t.integer "blocker_id", null: false
    t.integer "blocked_id", null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["blocked_id"], name: "index_user_blocks_on_blocked_id"
    t.index ["blocker_id", "blocked_id"], name: "index_user_blocks_on_blocker_id_and_blocked_id", unique: true
  end

  create_table "user_group_memberships", force: :cascade do |t|
    t.integer "user_group_id", null: false
    t.integer "user_id", null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["user_group_id", "user_id"], name: "index_user_group_memberships_on_user_group_id_and_user_id", unique: true
    t.index ["user_id"], name: "index_user_group_memberships_on_user_id"
  end

  create_table "user_groups", force: :cascade do |t|
    t.integer "organization_id", null: false
    t.string "handle", null: false
    t.string "name", null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["organization_id", "handle"], name: "index_user_groups_on_organization_id_and_handle", unique: true
  end

  create_table "user_notifications", force: :cascade do |t|
    t.integer "user_id", null: false
    t.string "kind", null: false
    t.integer "organization_invitation_id"
    t.datetime "read_at"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["organization_invitation_id"], name: "index_user_notifications_on_organization_invitation_id"
    t.index ["user_id", "organization_invitation_id"], name: "index_user_notifications_on_user_and_invitation", unique: true
  end

  create_table "users", force: :cascade do |t|
    t.datetime "created_at", null: false
    t.text "description"
    t.string "email"
    t.string "name"
    t.string "password_digest"
    t.datetime "updated_at", null: false
    t.integer "last_organization_id"
    t.boolean "show_link_previews", default: true, null: false
    t.datetime "deleted_at"
    t.boolean "presence_visible", default: true, null: false
    t.string "status_emoji"
    t.string "status_text"
    t.datetime "status_expires_at"
    t.datetime "notifications_paused_until"
    t.string "theme", default: "system", null: false
    t.string "time_zone"
    t.string "title", limit: 80
    t.string "pronouns", limit: 30
    t.boolean "bot", default: false, null: false
    t.text "otp_secret"
    t.datetime "otp_enabled_at"
    t.bigint "otp_last_used_at"
    t.text "otp_recovery_code_digests"
    t.datetime "last_active_at"
    t.boolean "away_digest_enabled", default: true, null: false
    t.integer "notification_schedule_days", default: 127, null: false
    t.integer "notification_schedule_start_minute", default: 0, null: false
    t.integer "notification_schedule_end_minute", default: 1440, null: false
    t.json "notification_schedule_hours"
    t.json "recent_emoji", default: [], null: false
    t.string "time_format"
    t.string "skin_tone"
    t.boolean "notification_sound"
    t.string "message_display"
    t.boolean "convert_emoticons"
    t.string "quick_reactions"
    t.boolean "notification_previews", default: true, null: false
    t.index ["email"], name: "index_users_on_email", unique: true
    t.index ["last_organization_id"], name: "index_users_on_last_organization_id"
  end

  add_foreign_key "active_storage_attachments", "active_storage_blobs", column: "blob_id"
  add_foreign_key "active_storage_variant_records", "active_storage_blobs", column: "blob_id"
  add_foreign_key "audit_events", "organizations"
  add_foreign_key "audit_events", "users", column: "actor_id"
  add_foreign_key "bot_commands", "bots", on_delete: :cascade
  add_foreign_key "bot_commands", "organizations", on_delete: :cascade
  add_foreign_key "bots", "organizations"
  add_foreign_key "bots", "users"
  add_foreign_key "bots", "users", column: "created_by_id"
  add_foreign_key "button_clicks", "messages", on_delete: :cascade
  add_foreign_key "button_clicks", "users", on_delete: :cascade
  add_foreign_key "channel_bookmarks", "channels"
  add_foreign_key "channel_bookmarks", "users", column: "created_by_id"
  add_foreign_key "channel_document_revisions", "channel_documents"
  add_foreign_key "channel_document_revisions", "users", column: "editor_id"
  add_foreign_key "channel_documents", "channels"
  add_foreign_key "channel_documents", "organizations"
  add_foreign_key "channel_documents", "users", column: "created_by_id"
  add_foreign_key "channel_documents", "users", column: "last_edited_by_id"
  add_foreign_key "channel_memberships", "channels"
  add_foreign_key "channel_memberships", "sidebar_sections", on_delete: :nullify
  add_foreign_key "channel_memberships", "users"
  add_foreign_key "channels", "organizations"
  add_foreign_key "channels", "users", column: "created_by_id"
  add_foreign_key "command_invocations", "bots", on_delete: :cascade
  add_foreign_key "command_invocations", "channels", on_delete: :cascade
  add_foreign_key "command_invocations", "users", on_delete: :cascade
  add_foreign_key "content_reports", "messages", on_delete: :nullify
  add_foreign_key "content_reports", "organizations", on_delete: :cascade
  add_foreign_key "content_reports", "users", column: "reported_user_id", on_delete: :cascade
  add_foreign_key "content_reports", "users", column: "reporter_id", on_delete: :cascade
  add_foreign_key "content_reports", "users", column: "resolved_by_id", on_delete: :nullify
  add_foreign_key "custom_emojis", "custom_emojis", column: "alias_target_id", on_delete: :cascade
  add_foreign_key "custom_emojis", "organizations"
  add_foreign_key "custom_emojis", "users", column: "created_by_id"
  add_foreign_key "document_comment_threads", "channel_documents"
  add_foreign_key "document_comment_threads", "users", column: "author_id"
  add_foreign_key "document_comment_threads", "users", column: "resolved_by_id"
  add_foreign_key "document_comments", "document_comment_threads"
  add_foreign_key "document_comments", "users", column: "author_id"
  add_foreign_key "drafts", "channels"
  add_foreign_key "drafts", "messages", column: "parent_message_id"
  add_foreign_key "drafts", "organizations"
  add_foreign_key "drafts", "users"
  add_foreign_key "feedback_items", "organizations"
  add_foreign_key "feedback_items", "users"
  add_foreign_key "incoming_webhooks", "channels"
  add_foreign_key "incoming_webhooks", "organizations"
  add_foreign_key "incoming_webhooks", "users", column: "created_by_id"
  add_foreign_key "link_previews", "messages"
  add_foreign_key "mentions", "messages"
  add_foreign_key "mentions", "users"
  add_foreign_key "message_edits", "messages"
  add_foreign_key "message_reminders", "messages"
  add_foreign_key "message_reminders", "users"
  add_foreign_key "messages", "channels"
  add_foreign_key "messages", "messages", column: "forwarded_message_id", on_delete: :nullify
  add_foreign_key "messages", "users"
  add_foreign_key "native_push_devices", "sessions", on_delete: :nullify
  add_foreign_key "native_push_devices", "users"
  add_foreign_key "notification_keywords", "users"
  add_foreign_key "organization_get_started_steps", "organizations"
  add_foreign_key "organization_invitations", "organizations"
  add_foreign_key "organization_invitations", "users", column: "invited_by_id"
  add_foreign_key "organization_join_links", "organizations"
  add_foreign_key "organization_join_links", "users", column: "created_by_id"
  add_foreign_key "organization_memberships", "channels", column: "last_channel_id", on_delete: :nullify
  add_foreign_key "organization_memberships", "organizations"
  add_foreign_key "organization_memberships", "users"
  add_foreign_key "outgoing_webhook_channels", "channels"
  add_foreign_key "outgoing_webhook_channels", "outgoing_webhooks"
  add_foreign_key "outgoing_webhooks", "organizations"
  add_foreign_key "outgoing_webhooks", "users", column: "created_by_id"
  add_foreign_key "pins", "channels"
  add_foreign_key "pins", "messages"
  add_foreign_key "pins", "users", column: "pinned_by_id"
  add_foreign_key "poll_options", "polls", on_delete: :cascade
  add_foreign_key "poll_votes", "poll_options", on_delete: :cascade
  add_foreign_key "poll_votes", "polls", on_delete: :cascade
  add_foreign_key "poll_votes", "users", on_delete: :cascade
  add_foreign_key "polls", "messages", on_delete: :cascade
  add_foreign_key "push_subscriptions", "sessions", on_delete: :nullify
  add_foreign_key "push_subscriptions", "users"
  add_foreign_key "reaction_events", "messages"
  add_foreign_key "reaction_events", "users"
  add_foreign_key "reactions", "messages"
  add_foreign_key "reactions", "users"
  add_foreign_key "saved_messages", "messages"
  add_foreign_key "saved_messages", "users"
  add_foreign_key "scheduled_messages", "channels"
  add_foreign_key "scheduled_messages", "messages", column: "thread_root_id", on_delete: :cascade
  add_foreign_key "scheduled_messages", "messages", on_delete: :nullify
  add_foreign_key "scheduled_messages", "users"
  add_foreign_key "sessions", "users"
  add_foreign_key "sidebar_sections", "organizations"
  add_foreign_key "sidebar_sections", "users"
  add_foreign_key "thread_participations", "messages", column: "root_message_id"
  add_foreign_key "thread_participations", "users"
  add_foreign_key "user_blocks", "users", column: "blocked_id", on_delete: :cascade
  add_foreign_key "user_blocks", "users", column: "blocker_id", on_delete: :cascade
  add_foreign_key "user_group_memberships", "user_groups"
  add_foreign_key "user_group_memberships", "users"
  add_foreign_key "user_groups", "organizations"
  add_foreign_key "user_notifications", "organization_invitations", on_delete: :cascade
  add_foreign_key "user_notifications", "users", on_delete: :cascade
  add_foreign_key "users", "organizations", column: "last_organization_id", on_delete: :nullify

  # Message search's index: an FTS5 table and triggers on SQLite, pg_trgm on PostgreSQL
  Message::TextSearchIndex.create(connection)
end
