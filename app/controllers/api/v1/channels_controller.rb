module Api
  module V1
    class ChannelsController < BaseController
      include MessagesHelper

      before_action :require_login
      before_action :require_organization
      before_action :require_organization_membership
      before_action :set_channel, only: [ :show, :update, :destroy, :archive, :unarchive, :join, :leave, :toggle_mute, :members ]

      def index
        member_channel_ids = current_user.channel_memberships.select(:channel_id)
        channels = current_organization.channels
          .non_direct
          .active
          .where(id: member_channel_ids)
          .includes(:channel_memberships)
          .order(:name)

        render json: { channels: channels.map { |c| channel_json(c) } }
      end

      def direct_messages
        member_channel_ids = current_user.channel_memberships.select(:channel_id)
        direct_messages = current_organization.channels
          .direct_messages
          .active
          .where(id: member_channel_ids)
          .includes(:channel_memberships, :users)
          .order(Arel.sql("last_message_at DESC NULLS LAST"))
          .limit(5)

        render json: {
          channels: direct_messages.map { |c| channel_json(c, include_dm_display_name: true) }
        }
      end

      def show
        membership = @channel.channel_memberships.find_by(user_id: current_user.id)
        unless membership
          return render json: { error: "Access denied" }, status: :forbidden
        end

        # Ensure users are loaded for DM channels
        if @channel.dm?
          @channel.users.load if @channel.users.loaded? == false
        end

        last_read_at = membership.last_read_at
        load_channel_messages(@channel)

        render json: {
          channel: channel_json(@channel, membership: membership, include_members: @channel.dm?),
          messages: @messages.map { |m| message_json(m) },
          last_read_at: last_read_at&.iso8601
        }
      end

      def create
        channel = current_organization.channels.build(channel_params)
        channel.created_by = current_user
        channel.kind = params[:channel][:private] == "1" ? :private_channel : :public_channel

        if channel.save
          current_user.ensure_membership_in(channel)

          if params[:member_ids].present?
            member_ids = Array(params[:member_ids]).map(&:to_i).uniq
            validated_member_ids = current_organization.users.where(id: member_ids).pluck(:id)
            validated_member_ids.each do |user_id|
              next if user_id == current_user.id
              ChannelMembership.find_or_create_by(channel: channel, user_id: user_id)
            end
          end

          render json: {
            success: true,
            channel: channel_json(channel),
            redirect_url: channel_path(channel)
          }
        else
          render json: { errors: channel.errors.full_messages }, status: :unprocessable_entity
        end
      end

      def update
        if @channel.update(channel_params)
          render json: { success: true, channel: channel_json(@channel) }
        else
          render json: { errors: @channel.errors.full_messages }, status: :unprocessable_entity
        end
      end

      def destroy
        if @channel.can_be_deleted_by?(current_user)
          @channel.destroy!
          render json: { success: true, message: "Channel deleted successfully" }
        else
          render json: { error: "Permission denied" }, status: :forbidden
        end
      end

      def archive
        if @channel.can_be_archived_by?(current_user)
          @channel.update!(archived_at: Time.current)
          render json: { success: true, message: "Channel archived successfully" }
        else
          render json: { error: "Permission denied" }, status: :forbidden
        end
      end

      def unarchive
        unless @channel.archived?
          return render json: { error: "Channel is not archived" }, status: :unprocessable_entity
        end

        @channel.update!(archived_at: nil)
        render json: { success: true, message: "Channel unarchived successfully" }
      end

      def join
        membership = current_user.ensure_membership_in(@channel)
        render json: { success: true, redirect_url: channel_path(@channel) }
      end

      def leave
        membership = current_user.channel_memberships.find_by(channel: @channel)
        if membership
          membership.destroy
          render json: { success: true, message: "You've left ##{@channel.name}" }
        else
          render json: { error: "Not a member" }, status: :forbidden
        end
      end

      def toggle_mute
        membership = current_user.channel_memberships.find_by(channel: @channel)
        unless membership
          return render json: { error: "Not a member" }, status: :forbidden
        end

        membership.update!(muted: !membership.muted)
        render json: { success: true, muted: membership.muted }
      end

      def members
        members = @channel.users.where.not(id: current_user.id).select(:id, :name, :email).order(:name)
        render json: members
      end

      private

      def set_channel
        @channel = current_organization.channels.includes(:users).find(params[:id])
      end

      def channel_params
        params.require(:channel).permit(:name)
      end

      def channel_json(channel, membership: nil, include_dm_display_name: false, include_members: false)
        # Map enum value to frontend-friendly string
        kind_string = case channel.kind
        when "dm"
          "direct_message"
        else
          channel.kind
        end

        json = {
          id: channel.id,
          name: channel.name,
          kind: kind_string,
          organization_id: channel.organization_id,
          archived: channel.archived?,
          archived_at: channel.archived_at&.iso8601,
          deleted: channel.deleted?,
          deleted_at: channel.deleted_at&.iso8601,
          created_at: channel.created_at.iso8601,
          updated_at: channel.updated_at.iso8601,
          membership: membership ? {
            id: membership.id,
            muted: membership.muted,
            last_read_at: membership.last_read_at&.iso8601
          } : nil
        }

        # For DM channels, compute display name
        if include_dm_display_name && channel.dm?
          other_users = channel.users.where.not(id: current_user.id)
          if other_users.size == 1
            json[:name] = other_users.first.name
          else
            json[:name] = other_users.limit(3).map(&:name).join(", ") + (other_users.count > 3 ? ", …" : "")
          end
        end

        # Include members for DM channels
        if include_members && channel.dm?
          # Ensure users are loaded
          channel.users.load if channel.users.loaded? == false
          json[:members] = channel.users.reject { |u| u.id == current_user.id }.sort_by(&:name).map do |user|
            {
              id: user.id,
              name: user.name,
              email: user.email
            }
          end
        end

        json
      end

      def message_json(message)
        {
          id: message.id,
          content: highlight_mentions(message.get_html_content, organization: current_organization),
          user_id: message.user_id,
          channel_id: message.channel_id,
          thread_root_id: message.thread_root_id,
          created_at: message.created_at.iso8601,
          updated_at: message.updated_at.iso8601,
          edited: message.edited?,
          user: {
            id: message.user.id,
            name: message.user.name,
            email: message.user.email,
            photo_url: message.user.photo.attached? ? PresignedUrlService.generate_for_user_photo(user: message.user)&.dig(:url) : nil
          }
        }
      end

      def load_channel_messages(channel)
        base_scope = channel.messages
          .where(thread_root_id: nil)
          .includes(user: { photo_attachment: :blob })
          .order(created_at: :desc, id: :desc)
          .limit(ApplicationConstants::MESSAGE_PAGE_SIZE)

        @messages = base_scope.reverse
      end
    end
  end
end
