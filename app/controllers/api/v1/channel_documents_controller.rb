module Api
  module V1
    # The channel's documents (ChannelDocument) under its Docs tab, and each
    # one's edit history. Scoped like the channel's messages: anyone who can
    # see the channel can read them (a public channel's preview too), only
    # its members make, save and delete them; everyone else gets a 404. An
    # archived channel's documents can be read but not changed. Bots in the
    # channel do the same with their token; they can send body_markdown
    # (BotMarkdown) instead of the HTML body.
    class ChannelDocumentsController < BaseController
      include ChannelDocumentJson

      before_action :require_login
      before_action :require_organization
      before_action :require_organization_membership
      before_action :set_channel
      before_action :require_channel_visibility, only: [ :index, :show, :revisions, :revision ]
      before_action :require_channel_membership, only: [ :create, :update, :destroy ]
      before_action :require_unarchived_channel, only: [ :create, :update, :destroy ]
      before_action :set_document, except: [ :index, :create ]

      # Oldest first, without bodies
      def index
        documents = @channel.documents.includes(:created_by, :last_edited_by)
        render json: { success: true, documents: documents.map { |document| document_json(document) } }
      end

      # POST { title?, body? | body_markdown? }: a document at version 1,
      # "Untitled" and empty unless given
      def create
        title = params[:title].presence || "Untitled"
        body = body_param
        return if body.nil?

        body = body.presence || ""
        unless title.is_a?(String) && body.is_a?(String)
          return render json: { errors: [ "title and body must be text" ] }, status: :unprocessable_entity
        end

        document = ChannelDocument.create_for!(channel: @channel, user: current_user, title: title, body: body)
        document.broadcast_update
        render json: { success: true, document: document_json(document, body: true) }, status: :created
      end

      def show
        render json: { success: true, document: document_json(@document, body: true) }
      end

      # PUT { title?, body? | body_markdown?, version }: version is the one
      # the edit started from; a title or body left out stays as it is
      def update
        base_version = integer_param(:version)
        if base_version.nil? || base_version.negative?
          return render json: { errors: [ "version must be the document version the edit started from" ] },
            status: :unprocessable_entity
        end
        title = params[:title]
        body = body_param
        return if body.nil?

        body = nil if body == false
        if [ title, body ].all?(&:nil?) || [ title, body ].any? { |value| !value.nil? && !value.is_a?(String) }
          return render json: { errors: [ "send the document's title, its HTML body or both" ] },
            status: :unprocessable_entity
        end

        @document.save_edit!(user: current_user, base_version: base_version, body: body, title: title)
        @document.broadcast_update
        render json: { success: true, document: document_json(@document, body: true) }
      rescue ActiveRecord::StaleObjectError
        render json: {
          error: "Someone else saved this document since you started editing",
          document: document_json(@document.reload, body: true)
        }, status: :conflict
      end

      def destroy
        unless @document.deletable_by?(current_user, manages_channel: manages_channel?)
          return render json: { error: "Only whoever made this document, the channel's creator or an owner can delete it" },
            status: :forbidden
        end

        @document.destroy!
        @document.broadcast_update(deleted: true)
        render json: { success: true }
      end

      def revisions
        render_revisions(@document)
      end

      def revision
        render_revision(@document)
      end

      private

      # The HTML body, or body_markdown made into HTML; false when neither
      # was sent, nil after rendering the error
      def body_param
        markdown = params[:body_markdown]
        if !markdown.nil? && !params[:body].nil?
          render json: { errors: [ "send body or body_markdown, not both" ] }, status: :unprocessable_entity
          return
        end
        return params[:body].nil? ? false : params[:body] if markdown.nil?

        unless markdown.is_a?(String)
          render json: { errors: [ "body_markdown must be text" ] }, status: :unprocessable_entity
          return
        end
        # The HTML it makes is longer, so this is checked again on save
        if markdown.bytesize > ChannelDocument::MAX_BODY_BYTES
          render json: { errors: [ "body_markdown is too long (maximum is #{ChannelDocument::MAX_BODY_BYTES / 1.kilobyte} KB)" ] },
            status: :unprocessable_entity
          return
        end
        BotMarkdown.to_html(markdown)
      end

      def set_document
        @document = @channel.documents.find(params[:id])
      end

      def require_unarchived_channel
        return unless @channel.archived?

        render json: { error: "This channel is archived, so its documents can't be changed" }, status: :forbidden
      end

      def manages_channel?
        return @manages_channel if defined?(@manages_channel)

        @manages_channel = ChannelDocument.channel_managed_by?(@channel, current_user)
      end

      def document_json(document, body: false)
        json = {
          id: document.id,
          channel_id: document.channel_id,
          title: document.title,
          version: document.lock_version,
          created_by: person_json(document.created_by),
          last_edited_by: person_json(document.last_edited_by),
          created_at: document.created_at.iso8601,
          updated_at: document.updated_at.iso8601,
          can_delete: document.deletable_by?(current_user, manages_channel: manages_channel?)
        }
        json[:body] = render_body(document.body) if body
        json
      end
    end
  end
end
