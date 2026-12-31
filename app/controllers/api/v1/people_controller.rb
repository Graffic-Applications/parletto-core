module Api
  module V1
    # The People directory: every active member of the current
    # organization, by name, for any member to browse. ?q= matches the name
    # or the title. Emails go to owners only, as in Settings → Members. Guests
    # see only the people they share a channel with.
    # The organization's active bots are listed among them, marked
    # bot, with only their name and photo, and can_message when the current
    # user may DM them. A guest sees only the bots they share a
    # channel with.
    # Custom status and presence come from PresenceChannel, not from here.
    # A bot token reads it as a member who isn't an owner, so
    # without emails; a bot can't open DMs, so can_message is always false.
    class PeopleController < BaseController
      PER_PAGE = 50

      before_action :require_login
      before_action :require_organization
      before_action :require_organization_membership

      # GET /api/v1/people?q=&page=N
      def index
        page = [ params[:page].to_i, 1 ].max
        people = people_scope
          .order(Arel.sql("LOWER(users.name)"), :id)
          .offset((page - 1) * PER_PAGE).limit(PER_PAGE + 1)
          .includes(photo_attachment: :blob)
          .to_a
        has_more = people.size > PER_PAGE
        people = people.first(PER_PAGE)
        include_email = current_user.owner_of?(current_organization)
        messageable_bot_ids = people.any?(&:bot?) ? messageable_bots.where(id: people.map(&:id)).pluck(:id).to_set : Set.new

        render json: {
          people: people.map do |person|
            if person.bot?
              bot_json(person, can_message: messageable_bot_ids.include?(person.id))
            else
              person_json(person, include_email: include_email)
            end
          end,
          page: page,
          has_more: has_more
        }
      end

      private

      # A guest sees only the people they share a channel with,
      # and only the bots they share one with
      def people_scope
        guest = current_user.guest_of?(current_organization)
        people = User.where(id: current_organization.users.select(:id))
        people = people.where(id: current_user.channel_mates_in(current_organization).select(:id)) if guest
        bot_user_ids = guest ? messageable_bots.select(:id) : current_organization.bots.active.select(:user_id)
        scope = people.or(User.where(id: bot_user_ids)).active
        query = params[:q].to_s.squish.downcase
        return scope if query.empty?

        pattern = "%#{User.sanitize_sql_like(query)}%"
        scope.where("LOWER(users.name) LIKE :q OR LOWER(COALESCE(users.display_name, '')) LIKE :q OR LOWER(COALESCE(users.title, '')) LIKE :q", q: pattern)
      end

      # The bots the current user may DM: those in a channel with them
      def messageable_bots
        return User.none if current_bot

        @messageable_bots ||= Bot.users_sharing_channel_with(current_user, current_organization)
      end

      def person_json(user, include_email:)
        json = {
          id: user.id,
          name: user.name,
          display_name: user.display_name,
          title: user.title,
          pronouns: user.pronouns,
          description: user.description,
          time_zone: user.time_zone,
          # The Guest badge
          guest: current_organization.guest_user_ids.include?(user.id),
          photo_url: photo_url(user)
        }
        json[:email] = user.email if include_email
        json
      end

      # A bot's email is a placeholder, so never shown
      def bot_json(user, can_message:)
        { id: user.id, name: user.name, bot: true, can_message: can_message, photo_url: photo_url(user) }
      end

      def photo_url(user)
        user.photo.attached? ? PresignedUrlService.generate_for_user_photo(user: user)&.dig(:url) : nil
      end
    end
  end
end
